import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { and, eq, gte, isNull, lte, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { syncOrganizationUsers } from "@/lib/org";
import { withDefaults, openStageKeys } from "@/lib/settings";
import { graph, postToTeams } from "@/lib/microsoft";
import { dataHealth, dealStats, staleDeals } from "@/lib/queries";
import { runAssistant } from "@/lib/ai";
import { isoDate, money, startOfWeek } from "@/lib/format";
import type { CurrentUser } from "@/lib/session";

export const maxDuration = 300;

/**
 * Daily job. Call it once an hour from a scheduler (Azure Logic App, cron, Cloudflare/Vercel cron):
 *   curl -H "Authorization: Bearer $CRON_SECRET" $APP_URL/api/cron/daily
 * Hourly: task reminders by Outlook email. At the organization's autopilot hour: account sync,
 * renewal flags, weekly forecast snapshot and data-health note, AI autopilot, Teams digest.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET ?? "";
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer /i, "");
  const a = Buffer.from(given), b = Buffer.from(secret);
  if (!secret || a.length !== b.length || !timingSafeEqual(a, b)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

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
          await graph(owner.id, "/me/sendMail", {
            method: "POST",
            body: JSON.stringify({ message: { subject: `Task due: ${t.title}`, body: { contentType: "Text", content: `${t.title}\n\nOpen your tasks: ${appUrl}/tasks` }, toRecipients: [{ emailAddress: { address: owner.email } }] }, saveToSentItems: false }),
          });
        }
        reminded++;
      } catch {
        // Not signed in with Microsoft yet: the bell still gets it.
      }
      await db.insert(schema.notifications).values({ orgId: org.id, userId: owner.id, title: `Task due: ${t.title}`, link: "/tasks" });
      await db.update(schema.tasks).set({ remindedAt: new Date() }).where(eq(schema.tasks.id, t.id));
    }
    r.taskReminders = reminded;

    if (!force && new Date().getHours() !== s.autopilotHour) {
      report[org.name] = r;
      continue;
    }

    // 2. Keep accounts in step with Microsoft 365.
    if (org.tenantId && org.adminConsentAt) {
      try {
        r.userSync = await syncOrganizationUsers(org.id, org.tenantId);
      } catch (e) {
        r.userSync = (e as Error).message;
      }
    }

    // 3. Flag contracts ending within 60 days.
    const ending = await db.select().from(schema.subscriptions).where(and(eq(schema.subscriptions.orgId, org.id), isNull(schema.subscriptions.flaggedAt), sql`${schema.subscriptions.status} <> 'ended'`, lte(schema.subscriptions.endDate, sql`current_date + 60`), gte(schema.subscriptions.endDate, sql`current_date`)));
    for (const sub of ending) {
      const owner = sub.ownerId ?? users.find((u) => u.role === "admin")?.id;
      if (owner) await db.insert(schema.notifications).values({ orgId: org.id, userId: owner, title: `Renewal coming up: ${sub.name}`, body: `Ends ${sub.endDate}. Start the renewal conversation.`, link: "/renewals" });
      await db.update(schema.subscriptions).set({ flaggedAt: new Date() }).where(eq(schema.subscriptions.id, sub.id));
    }
    r.renewalsFlagged = ending.length;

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
      r.teamsDigest = await postToTeams(s.teamsWebhookUrl, "TPM Williams CRM · daily digest", lines.join("\n\n"), appUrl || undefined);
    }
    report[org.name] = r;
  }
  return NextResponse.json(report);
}
