import { NextResponse } from "next/server";
import { hasBearer } from "@/lib/bearer";
import { and, eq, isNull, lte, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { syncOrganizationUsers } from "@/lib/org";
import { withDefaults, openStageKeys } from "@/lib/settings";
import { postToTeams } from "@/lib/microsoft";
import { sendMail } from "@/lib/mail";
import { brand, isGoogle } from "@/lib/brand";
import { agentsOf, contentAgent, followupAgent, morningBriefing, outboundSync } from "@/lib/agents";
import { dataHealth, dealStats, staleDeals } from "@/lib/queries";
import { runAssistant } from "@/lib/ai";
import { isoDate, money, startOfWeek } from "@/lib/format";
import { daysLate, draftReminder } from "@/lib/contracts";
import type { CurrentUser } from "@/lib/session";

export const maxDuration = 300;

/**
 * Daily job. Call it once an hour from a scheduler (Azure Logic App, cron, Cloudflare/Vercel cron):
 *   curl -H "Authorization: Bearer $CRON_SECRET" $APP_URL/api/cron/daily
 * Hourly: task reminders by Outlook email. At the organization's autopilot hour: account sync,
 * payment flags and reminder drafts, weekly forecast snapshot and data-health note, AI autopilot, Teams digest.
 */
export async function GET(req: Request) {
  if (!hasBearer(req, process.env.CRON_SECRET)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const force = new URL(req.url).searchParams.get("force") === "1";
  const report: Record<string, unknown> = {};
  const appUrl = (process.env.APP_URL || "").replace(/\/$/, "");

  for (const org of await db.select().from(schema.organizations)) {
    const s = withDefaults(org.settings);
    const users = await db.select().from(schema.users).where(and(eq(schema.users.orgId, org.id), eq(schema.users.active, true)));
    const asUser = (u: (typeof users)[number]): CurrentUser => ({ ...u, org });
    const r: Record<string, unknown> = {};

    // 1. Task reminders: an Outlook email to yourself when a task is due.
    const due = await db.select().from(schema.tasks).where(and(eq(schema.tasks.orgId, org.id), isNull(schema.tasks.doneAt), isNull(schema.tasks.remindedAt), lte(schema.tasks.dueAt, sql`now()`)));
    let reminded = 0;
    for (const t of due) {
      const owner = users.find((u) => u.id === t.ownerId);
      if (!owner) continue;
      try {
        if (s.integrations.outlookMail) {
          await sendMail(owner.id, { to: owner.email, subject: `Task due: ${t.title}`, body: `${t.title}\n\nOpen your tasks: ${appUrl}/tasks` });
        }
        reminded++;
      } catch {
        // Not signed in with Microsoft yet: the bell still gets it.
      }
      await db.insert(schema.notifications).values({ orgId: org.id, userId: owner.id, title: `Task due: ${t.title}`, link: "/tasks" });
      await db.update(schema.tasks).set({ remindedAt: new Date() }).where(eq(schema.tasks.id, t.id));
    }
    r.taskReminders = reminded;

    // Outbound sync every hour, so replies show up quickly.
    const ag = agentsOf(org.settings);
    if (ag.outboundSync) {
      for (const u of users) {
        try {
          r[`outbound:${u.email}`] = await outboundSync(asUser(u));
        } catch (e) {
          r[`outbound:${u.email}`] = (e as Error).message;
        }
      }
    }

    if (!force && new Date().getHours() !== s.autopilotHour) {
      report[org.name] = r;
      continue;
    }

    // 2. Keep accounts in step with Microsoft 365.
    if (!isGoogle && org.tenantId && org.adminConsentAt) {
      try {
        r.userSync = await syncOrganizationUsers(org.id, org.tenantId);
      } catch (e) {
        r.userSync = (e as Error).message;
      }
    }

    // 3. Payments: tell the owner what falls due in the next 3 days, and for late ones
    //    draft a reminder to the client (at most three, a week apart). Nothing is sent.
    const { payments, contracts } = schema;
    const open = await db.select({ payment: payments, contract: contracts }).from(payments).innerJoin(contracts, eq(payments.contractId, contracts.id))
      .where(and(eq(payments.orgId, org.id), eq(contracts.status, "active"), sql`${payments.status} <> 'paid'`, lte(payments.dueDate, sql`current_date + 3`)));
    let dueSoon = 0, chased = 0;
    for (const { payment: p, contract: c } of open) {
      const owner = users.find((u) => u.id === c.ownerId) ?? users.find((u) => u.role === "admin");
      if (!owner) continue;
      const late = daysLate(p);
      const amount = money(p.amount, c.currency);
      const link = `/contracts/${c.id}`;
      if (late <= 0) {
        if (p.notifiedAt) continue;
        await db.insert(schema.notifications).values({ orgId: org.id, userId: owner.id, title: `Payment due ${late === 0 ? "today" : `in ${-late} day${late === -1 ? "" : "s"}`}: ${c.name}`, body: `${p.label}, ${amount}.${p.status === "upcoming" ? " It has not been invoiced yet." : ""}`, link });
        await db.update(payments).set({ notifiedAt: new Date() }).where(eq(payments.id, p.id));
        dueSoon++;
        continue;
      }
      const weekAgo = Date.now() - 7 * 86400000;
      if (p.reminderCount >= 3 || (p.lastReminderAt && p.lastReminderAt.getTime() > weekAgo)) continue;
      const drafted = await draftReminder(org.id, org.name, p.id, owner, "ai");
      const toldSinceLate = p.notifiedAt && p.notifiedAt.getTime() > new Date(`${p.dueDate}T23:59:59Z`).getTime();
      if (drafted) {
        await db.insert(schema.notifications).values({ orgId: org.id, userId: owner.id, title: `Payment ${late} days late: ${c.name}`, body: `${p.label}, ${amount}. A reminder to ${drafted.to} is drafted and waiting for your tap.`, link: "/inbox?folder=drafts" });
        chased++;
      } else if (!toldSinceLate) {
        await db.insert(schema.notifications).values({ orgId: org.id, userId: owner.id, title: `Payment ${late} days late: ${c.name}`, body: `${p.label}, ${amount}. No reminder was drafted because the contract has no client contact with an email.`, link });
      }
      await db.update(payments).set({ notifiedAt: new Date() }).where(eq(payments.id, p.id));
    }
    r.paymentsDueSoon = dueSoon;
    r.paymentRemindersDrafted = chased;

    // 4. Weekly forecast snapshot (whole organization) and data-health note.
    const viewer = users.find((u) => u.role === "admin") ?? users[0];
    if (viewer) {
      const week = isoDate(startOfWeek());
      const have = await db.query.forecastSnapshots.findFirst({ where: and(eq(schema.forecastSnapshots.orgId, org.id), eq(schema.forecastSnapshots.weekStart, week)) });
      if (!have) {
        const stats = await dealStats(asUser(viewer));
        const open = openStageKeys(s);
        const byStage = Object.fromEntries(stats.byStage.filter((x) => open.includes(x.stage)).map((x) => [x.stage, { value: x.value, count: x.n, weighted: (x.value * (s.stages.find((y) => y.key === x.stage)?.probability ?? 0)) / 100 }]));
        await db.insert(schema.forecastSnapshots).values({ orgId: org.id, weekStart: week, openValue: String(stats.pipeline), weighted: String(stats.weighted), openDeals: stats.openDeals, byStage });
        r.snapshot = week;
        for (const u of users) {
          const h = await dataHealth(asUser(u));
          const worst = h.checks.filter((c) => c.failing).sort((x, y) => y.penalty - x.penalty).slice(0, 3);
          if (h.counts.deals + h.counts.contacts > 0) {
            await db.insert(schema.notifications).values({ orgId: org.id, userId: u.id, title: `Data health this week: ${h.score} of 100`, body: worst.map((c) => `${c.label}: ${c.failing} of ${c.total}`).join("\n") || "All checks pass.", link: "/reports" });
          }
        }
      }
    }

    // 5. AI autopilot: each person's quiet deals get a drafted follow-up and a task. Nothing is sent.
    let autopilotRuns = 0;
    if (process.env.ANTHROPIC_API_KEY) {
      for (const u of users) {
        const cu = asUser({ ...u, role: "member" }); // own deals only
        const quiet = await staleDeals(cu, 5);
        if (quiet.length === 0) continue;
        try {
          const out = await runAssistant(cu, `Morning autopilot. These deals of mine have gone quiet: ${quiet.map((d) => `"${d.title}" (id ${d.id})`).join(", ")}. For each one that has no open task: read its history, set a clear next step, create one follow-up task due in the next two working days, and if there is a contact email, draft a short specific follow-up email. Skip deals that already have an open task. Finish with a three-line summary.`, { source: "autopilot" });
          if (out.changes.length) {
            await db.insert(schema.notifications).values({ orgId: org.id, userId: u.id, title: `Autopilot made ${out.changes.length} change${out.changes.length > 1 ? "s" : ""}`, body: out.reply, link: "/assistant" });
            autopilotRuns++;
          }
        } catch (e) {
          r.autopilotError = (e as Error).message;
        }
      }
    }
    r.autopilotRuns = autopilotRuns;

    // 6. Teams digest for the organization.
    if (s.integrations.teams && s.teamsWebhookUrl && viewer) {
      const stats = await dealStats(asUser(viewer));
      const quietAll = await staleDeals(asUser(viewer), 5);
      const lines = [
        `Open deals: ${stats.openDeals} · Pipeline ${money(stats.pipeline, s.currency, true)} · Weighted ${money(stats.weighted, s.currency, true)}`,
        `Won in the last 30 days: ${stats.won30.n} (${money(stats.won30.value, s.currency, true)})`,
        quietAll.length ? `Going stale: ${quietAll.map((d) => d.title).join(", ")}` : "No deals going stale.",
      ];
      r.teamsDigest = await postToTeams(s.teamsWebhookUrl, `${brand.appName} · daily digest`, lines.join("\n\n"), appUrl || undefined);
    }
    // 7. Agents (agency mode): outbound sync, follow-ups, weekly content, then the morning briefing.
    const people = users.filter((u) => u.role !== "member" || brand.modules.clients);
    for (const u of people) {
      const cu = asUser(u);
      const out: Record<string, unknown> = {};
      if (process.env.ANTHROPIC_API_KEY) {
        try {
          if (ag.followups) out.followups = await followupAgent(asUser({ ...u, role: "member" }), ag.followupDays);
          if (ag.content && u.role === "admin" && new Date().getDay() === ag.contentWeekday) out.content = await contentAgent(cu);
        } catch (e) {
          out.agentError = (e as Error).message;
        }
      }
      try {
        if (ag.briefing) out.briefing = await morningBriefing(cu);
      } catch (e) {
        out.briefing = (e as Error).message;
      }
      if (Object.keys(out).length) r[`agents:${u.email}`] = out;
    }

    report[org.name] = r;
  }
  return NextResponse.json(report);
}
