import "server-only";
import { and, asc, eq, gte, inArray, isNull, lte, ne, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { CurrentUser } from "./session";
import type { OrgSettings } from "@/db/schema";
import { brand, mailName } from "./brand";
import { listMail, sendMail } from "./mail";
import { withDefaults } from "./settings";
import { runAssistant } from "./ai";

/**
 * The AI agents. They run from the hourly job at the organization's autopilot hour.
 * - Outbound sync: emails you send from your own mailbox become contacts, deals and activities;
 *   replies move the deal to "Replied" and tell you. No AI needed.
 * - Morning briefing: one list of what needs you today, in the bell and by email to yourself.
 * - Follow-ups: prospects who have not replied after a few days get a follow-up drafted in your style.
 * - Content: once a week, LinkedIn posts with visuals for you and ideas for each active client.
 * Nothing is ever sent or posted by an agent: drafts wait for a person's tap.
 */

export type AgentSettings = NonNullable<OrgSettings["agents"]>;

export const DEFAULT_AGENTS: AgentSettings = {
  outboundSync: brand.modules.clients,
  briefing: brand.modules.clients,
  followups: brand.modules.clients,
  followupDays: 4,
  content: brand.modules.content,
  contentWeekday: 1,
};

export function agentsOf(s: Partial<OrgSettings> | null | undefined): AgentSettings {
  return { ...DEFAULT_AGENTS, ...(s?.agents ?? {}) };
}

function titleCase(x: string) {
  return x.replace(/[-_.]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()).trim();
}

const FREE_MAIL = /^(gmail|googlemail|yahoo|hotmail|outlook|live|icloud|me|aol|proton|protonmail)\./i;

/** Find the stage keys for "contacted" and "replied", whatever the admin named them. */
function outboundStages(s: OrgSettings) {
  const open = s.stages.filter((x) => x.kind === "open");
  const find = (re: RegExp) => open.find((x) => re.test(x.key) || re.test(x.label))?.key;
  return { first: open[0]?.key, contacted: find(/contact/i) ?? open[1]?.key ?? open[0]?.key, replied: find(/repl/i) ?? open[2]?.key };
}

export async function outboundSync(user: CurrentUser) {
  const s = withDefaults(user.org.settings);
  const { first, contacted, replied } = outboundStages(s);
  const own = new Set([user.email.split("@")[1], user.org.primaryDomain].filter(Boolean));
  let logged = 0, newLeads = 0, replies = 0;

  // 1. What you sent in the last three days.
  const sent = await listMail(user.id, "sent", "newer_than:3d", 50);
  for (const m of sent) {
    const exists = await db.query.activities.findFirst({ where: and(eq(schema.activities.orgId, user.orgId), eq(schema.activities.externalId, m.id)) });
    if (exists) continue;
    for (const r of (m.toRecipients ?? []).slice(0, 3)) {
      const email = r.emailAddress.address.toLowerCase();
      const domain = email.split("@")[1];
      if (!domain || own.has(domain)) continue;
      let contact = await db.query.contacts.findFirst({ where: and(eq(schema.contacts.orgId, user.orgId), eq(schema.contacts.email, email)) });
      if (!contact) {
        const fromSubject = m.subject.match(/idea for (?:the )?(.+?) (?:website|site|brand)/i)?.[1];
        const companyName = fromSubject ?? (FREE_MAIL.test(domain) ? null : titleCase(domain.split(".")[0]));
        let company = companyName
          ? await db.query.companies.findFirst({ where: and(eq(schema.companies.orgId, user.orgId), FREE_MAIL.test(domain) ? eq(schema.companies.name, companyName) : eq(schema.companies.domain, domain)) })
          : undefined;
        if (!company && companyName) {
          [company] = await db.insert(schema.companies).values({ orgId: user.orgId, ownerId: user.id, name: companyName, domain: FREE_MAIL.test(domain) ? null : domain, notes: `Added from ${mailName}: you emailed them.` }).returning();
        }
        const display = r.emailAddress.name && r.emailAddress.name !== email ? r.emailAddress.name : titleCase(email.split("@")[0]);
        const [firstName, ...rest] = display.split(/\s+/);
        [contact] = await db.insert(schema.contacts).values({ orgId: user.orgId, ownerId: user.id, companyId: company?.id ?? null, firstName, lastName: rest.join(" ") || null, email, source: `${mailName} outbound` }).returning();
        newLeads++;
      }
      let deal = await db.query.deals.findFirst({ where: and(eq(schema.deals.orgId, user.orgId), eq(schema.deals.contactId, contact.id)) });
      if (!deal && contact.companyId) deal = await db.query.deals.findFirst({ where: and(eq(schema.deals.orgId, user.orgId), eq(schema.deals.companyId, contact.companyId)) });
      const when = new Date(m.receivedDateTime);
      if (!deal && contacted) {
        const company = contact.companyId ? await db.query.companies.findFirst({ where: eq(schema.companies.id, contact.companyId) }) : null;
        [deal] = await db.insert(schema.deals).values({
          orgId: user.orgId, ownerId: user.id, companyId: contact.companyId, contactId: contact.id, title: company?.name ?? `${contact.firstName} ${contact.lastName ?? ""}`.trim(),
          stage: contacted, source: "Outbound email", probability: s.stages.find((x) => x.key === contacted)?.probability ?? 10, lastActivityAt: when,
        }).returning();
      } else if (deal && deal.stage === first && contacted) {
        await db.update(schema.deals).set({ stage: contacted, lastActivityAt: when }).where(eq(schema.deals.id, deal.id));
      }
      await db.insert(schema.activities).values({ orgId: user.orgId, userId: user.id, dealId: deal?.id ?? null, contactId: contact.id, type: "email", subject: m.subject, body: m.bodyPreview, externalId: m.id, occurredAt: when });
      await db.update(schema.contacts).set({ lastContactAt: when }).where(eq(schema.contacts.id, contact.id));
      if (deal && deal.lastActivityAt < when) await db.update(schema.deals).set({ lastActivityAt: when }).where(eq(schema.deals.id, deal.id));
      logged++;
      break;
    }
  }

  // 2. Replies from people you are chasing.
  const inbox = await listMail(user.id, "inbox", "newer_than:3d", 40);
  for (const m of inbox) {
    const from = m.from?.emailAddress.address.toLowerCase();
    if (!from) continue;
    const contact = await db.query.contacts.findFirst({ where: and(eq(schema.contacts.orgId, user.orgId), eq(schema.contacts.email, from)) });
    if (!contact) continue;
    const exists = await db.query.activities.findFirst({ where: and(eq(schema.activities.orgId, user.orgId), eq(schema.activities.externalId, m.id)) });
    if (exists) continue;
    const deal = await db.query.deals.findFirst({ where: and(eq(schema.deals.orgId, user.orgId), eq(schema.deals.contactId, contact.id)) });
    const when = new Date(m.receivedDateTime);
    await db.insert(schema.activities).values({ orgId: user.orgId, userId: user.id, dealId: deal?.id ?? null, contactId: contact.id, type: "email", subject: m.subject, body: m.bodyPreview, externalId: m.id, occurredAt: when });
    await db.update(schema.contacts).set({ lastContactAt: when }).where(eq(schema.contacts.id, contact.id));
    if (deal) {
      const moved = replied && (deal.stage === contacted || deal.stage === first);
      await db.update(schema.deals).set({ lastActivityAt: when, firstResponseAt: deal.firstResponseAt ?? when, ...(moved ? { stage: replied } : {}) }).where(eq(schema.deals.id, deal.id));
      if (moved) {
        await db.insert(schema.activities).values({ orgId: user.orgId, userId: user.id, dealId: deal.id, type: "stage", body: "Stage moved to Replied: they answered your email (outbound sync)" });
        await db.insert(schema.notifications).values({ orgId: user.orgId, userId: user.id, title: `${contact.firstName} replied: ${m.subject}`, body: m.bodyPreview.slice(0, 280), link: `/inbox?id=${m.id}` });
        replies++;
      }
    }
  }
  return { logged, newLeads, replies };
}

/** The morning briefing: what needs you today. Built from the data, so it costs nothing to run. */
export async function morningBriefing(user: CurrentUser) {
  const today = new Date().toISOString().slice(0, 10);
  const in3 = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10);
  const [tasks, cards, drafts, content, replies] = await Promise.all([
    db.select().from(schema.tasks).where(and(eq(schema.tasks.ownerId, user.id), isNull(schema.tasks.doneAt), lte(schema.tasks.dueAt, sql`date_trunc('day', now()) + interval '1 day'`))).orderBy(asc(schema.tasks.dueAt)).limit(10),
    brand.modules.clients
      ? db.select({ title: schema.clientCards.title, due: schema.clientCards.dueDate, client: schema.companies.name, column: schema.clientCards.column })
          .from(schema.clientCards).innerJoin(schema.companies, eq(schema.clientCards.companyId, schema.companies.id))
          .where(and(eq(schema.clientCards.orgId, user.orgId), ne(schema.clientCards.column, "done"), lte(schema.clientCards.dueDate, in3))).orderBy(asc(schema.clientCards.dueDate)).limit(12)
      : Promise.resolve([]),
    db.select({ n: sql<number>`count(*)::int` }).from(schema.emailDrafts).where(and(eq(schema.emailDrafts.userId, user.id), eq(schema.emailDrafts.status, "draft"))),
    brand.modules.content
      ? db.select({ title: schema.contentItems.title }).from(schema.contentItems).where(and(eq(schema.contentItems.orgId, user.orgId), inArray(schema.contentItems.status, ["ready", "scheduled"]), lte(schema.contentItems.scheduledFor, today)))
      : Promise.resolve([]),
    db.select({ n: sql<number>`count(*)::int` }).from(schema.notifications).where(and(eq(schema.notifications.userId, user.id), isNull(schema.notifications.readAt), gte(schema.notifications.createdAt, sql`now() - interval '1 day'`), sql`${schema.notifications.title} like '%replied%'`)),
  ]);
  const lines: string[] = [];
  if (replies[0]?.n) lines.push(`${replies[0].n} prospect${replies[0].n > 1 ? "s" : ""} replied since yesterday.`);
  if (tasks.length) lines.push(`Tasks due: ${tasks.map((t) => t.title).join("; ")}`);
  if (cards.length) lines.push(`Client work due by ${in3}: ${cards.map((c) => `${c.client}: ${c.title}${c.due && c.due < today ? " (late)" : ""}`).join("; ")}`);
  if (drafts[0]?.n) lines.push(`${drafts[0].n} email draft${drafts[0].n > 1 ? "s" : ""} waiting for your review.`);
  if (content.length) lines.push(`Content to post: ${content.map((c) => c.title).join("; ")}`);
  if (!lines.length) return false;
  await db.insert(schema.notifications).values({ orgId: user.orgId, userId: user.id, title: "Your morning briefing", body: lines.join("\n"), link: "/" });
  const appUrl = (process.env.APP_URL || "").replace(/\/$/, "");
  await sendMail(user.id, { to: user.email, subject: `Today: ${lines.length} thing${lines.length > 1 ? "s" : ""} need you`, body: `${lines.join("\n\n")}\n\nOpen ${brand.appName}: ${appUrl}` }).catch(() => {});
  return true;
}

export async function followupAgent(user: CurrentUser, days: number) {
  const s = withDefaults(user.org.settings);
  const { contacted } = outboundStages(s);
  if (!contacted) return 0;
  const quiet = await db.select({ id: schema.deals.id, title: schema.deals.title }).from(schema.deals)
    .where(and(eq(schema.deals.ownerId, user.id), eq(schema.deals.stage, contacted), lte(schema.deals.lastActivityAt, sql`now() - make_interval(days => ${days})`),
      sql`not exists (select 1 from email_drafts d where d.deal_id = ${schema.deals.id} and d.status = 'draft')`,
      sql`not exists (select 1 from tasks t where t.deal_id = ${schema.deals.id} and t.done_at is null)`,
      sql`(select count(*) from activities a where a.deal_id = ${schema.deals.id} and a.type = 'email') < 4`))
    .limit(8);
  if (!quiet.length) return 0;
  const out = await runAssistant(user, `Follow-up agent. These prospects got an email from me ${days}+ days ago and have not replied: ${quiet.map((d) => `"${d.title}" (deal id ${d.id})`).join(", ")}. For each: read the deal and the emails already sent, then draft one short, polite follow-up in my outbound style (a new angle or one useful detail, no guilt-tripping, under 80 words) addressed to the same contact. Do not change stages. End with one line per prospect.`, { source: "autopilot", web: false });
  if (out.changes.length) await db.insert(schema.notifications).values({ orgId: user.orgId, userId: user.id, title: `${out.changes.length} follow-up${out.changes.length > 1 ? "s" : ""} drafted`, body: out.reply, link: "/inbox?folder=drafts" });
  return out.changes.length;
}

export async function contentAgent(user: CurrentUser) {
  const clients = brand.modules.clients
    ? await db.select({ id: schema.companies.id, name: schema.companies.name }).from(schema.companies).where(and(eq(schema.companies.orgId, user.orgId), eq(schema.companies.clientStatus, "active"))).limit(8)
    : [];
  const out = await runAssistant(
    user,
    `Weekly content agent. 1) Write three LinkedIn posts for my personal profile this week, in my voice from the Company brain, each with a different format (a story, a practical tip, a point of view) about the problems our ideal clients have. Save each with create_content as status "ready", with a finished body and a visual, scheduled Tuesday, Wednesday and Thursday this week. 2) ${clients.length ? `For each active client (${clients.map((c) => `${c.name} id ${c.id}`).join(", ")}), save two content ideas for their own LinkedIn company page as status "idea" with a one-paragraph angle, using what you know about them (search the web for their recent news if useful).` : "There are no active clients yet, so skip client ideas."} Avoid repeating ideas already in list_content. End with a short list of what you saved.`,
    { source: "autopilot" },
  );
  if (out.changes.length) await db.insert(schema.notifications).values({ orgId: user.orgId, userId: user.id, title: "This week's content is ready", body: out.reply, link: "/content" });
  return out.changes.length;
}
