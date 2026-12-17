import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { randomUUID } from "node:crypto";
import { and, desc, eq, ilike, isNull, lt, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { CurrentUser } from "./session";
import { visible } from "./scope";
import { withDefaults, stageLabel, stageProbability, openStageKeys } from "./settings";
import { fullName } from "./format";
import { daysLate, draftReminder, paymentState } from "./contracts";
import { dealValueIn } from "./queries";
import { brand, mailName } from "./brand";
import { agencyTools, AGENCY_TOOL_NAMES, brainPrompt, runAgencyTool } from "./ai-agency";

type Ctx = { user: CurrentUser; runId: string; changes: ChangeSummary[] };
export type ChangeSummary = { id: string; summary: string };

const deals = schema.deals, contacts = schema.contacts, companies = schema.companies, tasks = schema.tasks;

async function record(
  ctx: Ctx,
  entity: (typeof schema.aiChanges.$inferInsert)["entity"],
  entityId: string,
  action: "create" | "update",
  before: unknown,
  after: unknown,
  summary: string,
) {
  const [row] = await db
    .insert(schema.aiChanges)
    .values({ orgId: ctx.user.orgId, userId: ctx.user.id, runId: ctx.runId, entity, entityId, action, before, after, summary })
    .returning({ id: schema.aiChanges.id });
  ctx.changes.push({ id: row.id, summary });
}

function pick<T extends Record<string, unknown>>(obj: T, keys: string[]) {
  const out: Record<string, unknown> = {};
  for (const k of keys) if (obj[k] !== undefined) out[k] = obj[k];
  return out;
}

const DEAL_FIELDS = [
  "title", "stage", "priority", "value", "currency", "probability", "closeDate", "source", "leadQuality", "region",
  "viaPartner", "partnerName", "inProcurement", "nextStep", "nextStepDate", "lostReason", "companyId", "contactId",
];
const CONTACT_FIELDS = ["firstName", "lastName", "jobTitle", "email", "phone", "country", "companyId", "nextStep", "nextStepDate"];
const COMPANY_FIELDS = ["name", "domain", "country", "industry", "companyType", "notes"];

const str = { type: "string" } as const;
const num = { type: "number" } as const;
const bool = { type: "boolean" } as const;
const dateStr = { type: "string", description: "YYYY-MM-DD" } as const;

export function crmTools(stageKeys: string[]): Anthropic.Tool[] {
  const dealProps = {
    title: str, stage: { type: "string", enum: stageKeys }, priority: { type: "string", enum: ["P1", "P2", "P3"] },
    value: num, currency: { type: "string", enum: ["AED", "SAR"], description: "Currency of the value: UAE dirham or Saudi riyal" }, probability: { type: "integer", minimum: 0, maximum: 100 }, closeDate: dateStr, source: str,
    leadQuality: { type: "string", enum: ["strong", "medium", "weak", "junk"] }, region: str, viaPartner: bool,
    partnerName: str, inProcurement: bool, nextStep: str, nextStepDate: dateStr, lostReason: str, companyId: str, contactId: str,
  };
  const contactProps = { firstName: str, lastName: str, jobTitle: str, email: str, phone: str, country: str, companyId: str, nextStep: str, nextStepDate: dateStr };
  const companyProps = { name: str, domain: str, country: str, industry: str, companyType: str, notes: str };
  return [
    {
      name: "search_crm",
      description: "Find deals, contacts, companies or open tasks by name, email, domain or words. Returns ids you can use in other tools.",
      input_schema: { type: "object", properties: { query: str, kind: { type: "string", enum: ["all", "deals", "contacts", "companies", "tasks"] } }, required: ["query"] },
    },
    {
      name: "list_payments",
      description: "Contract payments (instalments clients owe). filter: overdue | due_soon (next N days, default 30) | unpaid | all. Returns each payment with its contract, client, amount, currency, due date, days late and reminders already drafted.",
      input_schema: { type: "object", properties: { filter: { type: "string", enum: ["overdue", "due_soon", "unpaid", "all"] }, days: { type: "integer" }, contractId: str }, required: ["filter"] },
    },
    {
      name: "draft_payment_reminder",
      description: "Draft a payment reminder email to the client contact of a contract for one unpaid payment. The wording gets firmer with each reminder already sent. The draft waits for the user to review and send; nothing is sent.",
      input_schema: { type: "object", properties: { paymentId: str }, required: ["paymentId"] },
    },
    {
      name: "list_deals",
      description: "List deals for review. filter: open | stale (no activity for N+ days) | no_value | no_close_date | missing_links (no company or contact) | won_recent | lost_recent.",
      input_schema: { type: "object", properties: { filter: { type: "string", enum: ["open", "stale", "no_value", "no_close_date", "missing_links", "won_recent", "lost_recent"] }, days: { type: "integer" }, limit: { type: "integer" } }, required: ["filter"] },
    },
    {
      name: "get_deal",
      description: "Full details of one deal with its company, contact, latest activities and open tasks.",
      input_schema: { type: "object", properties: { id: str }, required: ["id"] },
    },
    { name: "create_company", description: "Create a company.", input_schema: { type: "object", properties: companyProps, required: ["name"] } },
    { name: "update_company", description: "Update fields on a company.", input_schema: { type: "object", properties: { id: str, ...companyProps }, required: ["id"] } },
    { name: "create_contact", description: "Create a contact (person).", input_schema: { type: "object", properties: contactProps, required: ["firstName"] } },
    { name: "update_contact", description: "Update fields on a contact.", input_schema: { type: "object", properties: { id: str, ...contactProps }, required: ["id"] } },
    { name: "create_deal", description: "Create a deal.", input_schema: { type: "object", properties: dealProps, required: ["title"] } },
    { name: "update_deal", description: "Update fields on a deal, including moving its stage.", input_schema: { type: "object", properties: { id: str, ...dealProps }, required: ["id"] } },
    {
      name: "log_activity",
      description: "Log something that happened (call, meeting, note, email) on a deal and/or contact. Updates last-contact dates.",
      input_schema: { type: "object", properties: { dealId: str, contactId: str, type: { type: "string", enum: ["note", "call", "meeting", "email"] }, subject: str, body: str, occurredAt: { type: "string", description: "ISO date-time; default now" } }, required: ["type", "body"] },
    },
    {
      name: "create_task",
      description: "Create a follow-up task. The owner gets an email reminder when it is due.",
      input_schema: { type: "object", properties: { title: str, kind: { type: "string", enum: ["email", "call", "todo", "meeting"] }, dueAt: { type: "string", description: "ISO date-time" }, dealId: str, contactId: str }, required: ["title"] },
    },
    { name: "complete_task", description: "Mark a task done.", input_schema: { type: "object", properties: { id: str }, required: ["id"] } },
    {
      name: "draft_email",
      description: "Write an email draft. It is NOT sent: the user reviews it and taps Send. Use for follow-ups and replies.",
      input_schema: { type: "object", properties: { to: str, subject: str, body: str, dealId: str, contactId: str }, required: ["to", "subject", "body"] },
    },
    { name: "pipeline_summary", description: "Totals by stage: count, value and weighted value of open deals, plus won/lost in the last 30 days.", input_schema: { type: "object", properties: {} } },
    ...agencyTools(),
  ];
}

/** Anthropic-hosted web research for the chat: search the web and read pages. */
const WEB_TOOLS = [
  { type: "web_search_20260318", name: "web_search", max_uses: 12 },
  { type: "web_fetch_20260318", name: "web_fetch", max_uses: 15 },
] as unknown as Anthropic.ToolUnion[];

async function getVisibleDeal(ctx: Ctx, id: string) {
  return db.query.deals.findFirst({ where: visible(ctx.user, deals.orgId, deals.ownerId, eq(deals.id, id)) });
}

async function run(ctx: Ctx, name: string, input: Record<string, unknown>): Promise<unknown> {
  const u = ctx.user;
  const s = withDefaults(u.org.settings);
  switch (name) {
    case "search_crm": {
      const q = `%${String(input.query)}%`;
      const kind = (input.kind as string) || "all";
      const out: Record<string, unknown> = {};
      if (kind === "all" || kind === "deals")
        out.deals = await db.select({ id: deals.id, title: deals.title, stage: deals.stage, value: deals.value, currency: deals.currency }).from(deals)
          .where(visible(u, deals.orgId, deals.ownerId, ilike(deals.title, q))).limit(10);
      if (kind === "all" || kind === "contacts")
        out.contacts = await db.select({ id: contacts.id, firstName: contacts.firstName, lastName: contacts.lastName, email: contacts.email, companyId: contacts.companyId }).from(contacts)
          .where(visible(u, contacts.orgId, contacts.ownerId, or(ilike(contacts.firstName, q), ilike(contacts.lastName, q), ilike(contacts.email, q), ilike(sql`${contacts.firstName} || ' ' || coalesce(${contacts.lastName}, '')`, q)))).limit(10);
      if (kind === "all" || kind === "companies")
        out.companies = await db.select({ id: companies.id, name: companies.name, domain: companies.domain }).from(companies)
          .where(and(eq(companies.orgId, u.orgId), or(ilike(companies.name, q), ilike(companies.domain, q)))).limit(10);
      if (kind === "all" || kind === "tasks")
        out.tasks = await db.select({ id: tasks.id, title: tasks.title, dueAt: tasks.dueAt, dealId: tasks.dealId }).from(tasks)
          .where(visible(u, tasks.orgId, tasks.ownerId, isNull(tasks.doneAt), ilike(tasks.title, q))).limit(10);
      return out;
    }
    case "list_deals": {
      const limit = Math.min(Number(input.limit) || 25, 50);
      const open = sql`${deals.stage} in ${openStageKeys(s)}`;
      const days = Number(input.days) || s.staleDays;
      const cond = {
        open,
        stale: and(open, lt(deals.lastActivityAt, sql`now() - make_interval(days => ${days})`)),
        no_value: and(open, isNull(deals.value)),
        no_close_date: and(open, isNull(deals.closeDate)),
        missing_links: and(open, or(isNull(deals.companyId), isNull(deals.contactId))),
        won_recent: and(eq(deals.stage, s.stages.find((x) => x.kind === "won")?.key ?? "won"), sql`${deals.closedAt} > now() - interval '90 days'`),
        lost_recent: and(eq(deals.stage, s.stages.find((x) => x.kind === "lost")?.key ?? "lost"), sql`${deals.closedAt} > now() - interval '90 days'`),
      }[input.filter as string];
      return db.select({
        id: deals.id, title: deals.title, stage: deals.stage, priority: deals.priority, value: deals.value, currency: deals.currency, probability: deals.probability,
        closeDate: deals.closeDate, nextStep: deals.nextStep, lastActivityAt: deals.lastActivityAt, companyId: deals.companyId, contactId: deals.contactId,
        lostReason: deals.lostReason, viaPartner: deals.viaPartner,
      }).from(deals).where(visible(u, deals.orgId, deals.ownerId, cond)).orderBy(deals.lastActivityAt).limit(limit);
    }
    case "get_deal": {
      const d = await getVisibleDeal(ctx, String(input.id));
      if (!d) return { error: "Deal not found" };
      const [company, contact, acts, open] = await Promise.all([
        d.companyId ? db.query.companies.findFirst({ where: eq(companies.id, d.companyId) }) : null,
        d.contactId ? db.query.contacts.findFirst({ where: eq(contacts.id, d.contactId) }) : null,
        db.select().from(schema.activities).where(eq(schema.activities.dealId, d.id)).orderBy(desc(schema.activities.occurredAt)).limit(15),
        db.select().from(tasks).where(and(eq(tasks.dealId, d.id), isNull(tasks.doneAt))),
      ]);
      return { deal: { ...d, stageLabel: stageLabel(s, d.stage) }, company, contact, activities: acts.map((a) => ({ ...a, body: a.body?.slice(0, 1500) })), openTasks: open };
    }
    case "create_company": {
      const [row] = await db.insert(companies).values({ orgId: u.orgId, ownerId: u.id, ...(pick(input, COMPANY_FIELDS) as { name: string }) }).returning();
      await record(ctx, "company", row.id, "create", null, row, `Created company ${row.name}`);
      return row;
    }
    case "update_company": {
      const before = await db.query.companies.findFirst({ where: and(eq(companies.orgId, u.orgId), eq(companies.id, String(input.id))) });
      if (!before) return { error: "Company not found" };
      const patch = pick(input, COMPANY_FIELDS);
      const [row] = await db.update(companies).set({ ...patch, updatedAt: new Date() }).where(eq(companies.id, before.id)).returning();
      await record(ctx, "company", row.id, "update", pick(before, Object.keys(patch)), patch, `Updated ${row.name}: ${Object.keys(patch).join(", ")}`);
      return row;
    }
    case "create_contact": {
      const [row] = await db.insert(contacts).values({ orgId: u.orgId, ownerId: u.id, ...(pick(input, CONTACT_FIELDS) as { firstName: string }) }).returning();
      await record(ctx, "contact", row.id, "create", null, row, `Created contact ${fullName(row)}`);
      return row;
    }
    case "update_contact": {
      const before = await db.query.contacts.findFirst({ where: visible(u, contacts.orgId, contacts.ownerId, eq(contacts.id, String(input.id))) });
      if (!before) return { error: "Contact not found" };
      const patch = pick(input, CONTACT_FIELDS);
      const [row] = await db.update(contacts).set({ ...patch, updatedAt: new Date() }).where(eq(contacts.id, before.id)).returning();
      await record(ctx, "contact", row.id, "update", pick(before, Object.keys(patch)), patch, `Updated ${fullName(row)}: ${Object.keys(patch).join(", ")}`);
      return row;
    }
    case "create_deal": {
      const v = pick(input, DEAL_FIELDS) as Record<string, unknown>;
      const stage = (v.stage as string) || s.stages[0].key;
      const [row] = await db.insert(deals).values({
        orgId: u.orgId, ownerId: u.id, title: String(v.title), ...v, stage,
        value: v.value !== undefined ? String(v.value) : null,
        probability: (v.probability as number | undefined) ?? stageProbability(s, stage),
      }).returning();
      await record(ctx, "deal", row.id, "create", null, row, `Created deal ${row.title}`);
      return row;
    }
    case "update_deal": {
      const before = await getVisibleDeal(ctx, String(input.id));
      if (!before) return { error: "Deal not found" };
      const patch = pick(input, DEAL_FIELDS) as Record<string, unknown>;
      if (patch.value !== undefined) patch.value = patch.value === null ? null : String(patch.value);
      const extra: Record<string, unknown> = { updatedAt: new Date(), lastActivityAt: new Date() };
      if (patch.stage && patch.stage !== before.stage) {
        const kind = s.stages.find((x) => x.key === patch.stage)?.kind;
        if (kind !== "open") extra.closedAt = new Date();
        if (patch.probability === undefined) patch.probability = stageProbability(s, String(patch.stage));
        await db.insert(schema.activities).values({ orgId: u.orgId, userId: u.id, dealId: before.id, type: "stage", body: `Stage: ${stageLabel(s, before.stage)} → ${stageLabel(s, String(patch.stage))} (by AI)` });
      }
      const [row] = await db.update(deals).set({ ...patch, ...extra }).where(eq(deals.id, before.id)).returning();
      const desc = Object.keys(patch).map((k) => (k === "stage" ? `stage → ${stageLabel(s, String(patch.stage))}` : k)).join(", ");
      await record(ctx, "deal", row.id, "update", pick(before, [...Object.keys(patch), "lastActivityAt", "closedAt"]), patch, `Updated ${row.title}: ${desc}`);
      return row;
    }
    case "log_activity": {
      const occurredAt = input.occurredAt ? new Date(String(input.occurredAt)) : new Date();
      const dealId = input.dealId ? String(input.dealId) : null;
      const contactId = input.contactId ? String(input.contactId) : null;
      if (dealId && !(await getVisibleDeal(ctx, dealId))) return { error: "Deal not found" };
      const [row] = await db.insert(schema.activities).values({
        orgId: u.orgId, userId: u.id, dealId, contactId, type: input.type as "note", subject: (input.subject as string) ?? null, body: String(input.body), occurredAt,
      }).returning();
      if (dealId) await db.update(deals).set({ lastActivityAt: occurredAt, firstResponseAt: sql`coalesce(${deals.firstResponseAt}, ${occurredAt})` }).where(eq(deals.id, dealId));
      if (contactId) await db.update(contacts).set({ lastContactAt: occurredAt }).where(eq(contacts.id, contactId));
      await record(ctx, "activity", row.id, "create", null, row, `Logged ${row.type}${row.subject ? `: ${row.subject}` : ""}`);
      return row;
    }
    case "create_task": {
      const [row] = await db.insert(tasks).values({
        orgId: u.orgId, ownerId: u.id, title: String(input.title), kind: (input.kind as "todo") || "todo",
        dueAt: input.dueAt ? new Date(String(input.dueAt)) : null, dealId: (input.dealId as string) || null, contactId: (input.contactId as string) || null,
      }).returning();
      await record(ctx, "task", row.id, "create", null, row, `Added task: ${row.title}`);
      return row;
    }
    case "complete_task": {
      const before = await db.query.tasks.findFirst({ where: visible(u, tasks.orgId, tasks.ownerId, eq(tasks.id, String(input.id))) });
      if (!before) return { error: "Task not found" };
      await db.update(tasks).set({ doneAt: new Date() }).where(eq(tasks.id, before.id));
      await record(ctx, "task", before.id, "update", { doneAt: null }, { doneAt: new Date() }, `Completed task: ${before.title}`);
      return { ok: true };
    }
    case "draft_email": {
      const [row] = await db.insert(schema.emailDrafts).values({
        orgId: u.orgId, userId: u.id, to: String(input.to), subject: String(input.subject), body: String(input.body),
        dealId: (input.dealId as string) || null, contactId: (input.contactId as string) || null, createdBy: "ai",
      }).returning();
      await record(ctx, "email_draft", row.id, "create", null, row, `Drafted email to ${row.to}: ${row.subject} (waiting for your tap)`);
      return { id: row.id, status: "draft — the user must review and tap Send" };
    }
    case "list_payments": {
      const { payments, contracts } = schema;
      const filter = String(input.filter);
      const days = Number(input.days) || 30;
      const conds = [
        input.contractId ? eq(contracts.id, String(input.contractId)) : undefined,
        filter === "all" ? undefined : sql`${payments.status} <> 'paid'`,
        filter === "overdue" ? sql`${payments.dueDate} < current_date` : undefined,
        filter === "due_soon" ? sql`${payments.dueDate} between current_date and current_date + ${days}::int` : undefined,
      ];
      const rows = await db.select({ payment: payments, contract: contracts, client: companies.name }).from(payments)
        .innerJoin(contracts, eq(payments.contractId, contracts.id)).leftJoin(companies, eq(contracts.companyId, companies.id))
        .where(visible(u, contracts.orgId, contracts.ownerId, sql`${contracts.status} <> 'cancelled'`, ...conds)).orderBy(payments.dueDate).limit(100);
      return rows.map(({ payment: p, contract: c, client }) => ({
        paymentId: p.id, contractId: c.id, contract: c.name, client, label: p.label, amount: Number(p.amount), currency: c.currency,
        dueDate: p.dueDate, status: paymentState(p), daysLate: Math.max(0, daysLate(p)), invoiceNumber: p.invoiceNumber,
        remindersDrafted: p.reminderCount, lastReminderAt: p.lastReminderAt,
      }));
    }
    case "draft_payment_reminder": {
      const { payments, contracts } = schema;
      const [own] = await db.select({ id: payments.id }).from(payments).innerJoin(contracts, eq(payments.contractId, contracts.id))
        .where(visible(u, contracts.orgId, contracts.ownerId, eq(payments.id, String(input.paymentId))));
      if (!own) return { error: "Payment not found" };
      const r = await draftReminder(u.orgId, u.org.name, own.id, u, "ai");
      if (!r) return { error: "No reminder drafted: the payment is already paid, or the contract has no client contact with an email address." };
      await record(ctx, "email_draft", r.draft.id, "create", null, r.draft, `Drafted payment reminder to ${r.draft.to}: ${r.draft.subject} (waiting for your tap)`);
      return { id: r.draft.id, to: r.draft.to, subject: r.draft.subject, status: "draft — the user must review and tap Send" };
    }
    case "pipeline_summary":
      return pipelineSummary(u);
    default:
      if (AGENCY_TOOL_NAMES.has(name)) {
        return runAgencyTool(u, (entity, entityId, action, before, after, summary) => record(ctx, entity, entityId, action, before, after, summary), name, input);
      }
      return { error: `Unknown tool ${name}` };
  }
}

/** Run one CRM tool outside the chat loop (used by the MCP connection). Changes are recorded for undo. */
export async function runCrmTool(user: CurrentUser, name: string, input: Record<string, unknown>) {
  const ctx: Ctx = { user, runId: randomUUID(), changes: [] };
  const result = await run(ctx, name, input);
  if (ctx.changes.length) {
    await db.insert(schema.aiRuns).values({ id: ctx.runId, orgId: user.orgId, userId: user.id, source: "teams", prompt: `MCP: ${name}`, reply: ctx.changes.map((c) => c.summary).join("\n") });
  }
  return result;
}

export async function pipelineSummary(u: CurrentUser) {
  const s = withDefaults(u.org.settings);
  const rows = await db.select({ stage: deals.stage, n: sql<number>`count(*)::int`, value: sql<number>`coalesce(sum(${dealValueIn(s.currency)}),0)::float` })
    .from(deals).where(visible(u, deals.orgId, deals.ownerId)).groupBy(deals.stage);
  return s.stages.map((st) => {
    const r = rows.find((x) => x.stage === st.key);
    return { stage: st.label, key: st.key, kind: st.kind, count: r?.n ?? 0, value: r?.value ?? 0, weighted: ((r?.value ?? 0) * st.probability) / 100 };
  });
}

function systemPrompt(u: CurrentUser) {
  const s = withDefaults(u.org.settings);
  const brain = brainPrompt(u);
  const agency = brand.modules.clients
    ? `
- ${u.org.name} is an agency. Clients (companies with a client status) each have a board of cards: backlog, todo, doing, waiting (on the client), done. When the user mentions work for a client, put it on that client's board. When a deal is won, mark the company an active client.
- Content: when asked for LinkedIn posts, articles or ideas, write them in the voice in the Company brain (or the client's voice for client work), save each with create_content and always design a visual for LinkedIn posts. Content is never posted by you; the user downloads and posts it.`
    : "";
  return `You are the AI assistant inside ${brand.appName}, the operating platform of ${u.org.name}. You work for ${u.name} (${u.role}).
Today is ${new Date().toISOString().slice(0, 10)}. Deal values are in UAE dirhams (AED) or Saudi riyals (SAR); each deal has its own currency, and totals are reported in ${s.currency} at the fixed peg. Never use any other currency.
Pipeline stages (key = label, win probability): ${s.stages.map((x) => `${x.key} = ${x.label} (${x.probability}%)`).join("; ")}.
Email and calendar come from ${mailName}.

How you work:
- When the user tells you what happened (a call, meeting, email, transcript), update the CRM yourself: find or create the company, contact and deal, log the activity, move the stage if it clearly changed, set the next step and create follow-up tasks with sensible due dates.
- Always search before creating, so you never create duplicates.
- Every change you make is saved and can be undone by the user, so act rather than ask, unless something is genuinely ambiguous.
- You NEVER send email and never post anything. You may write drafts with draft_email; the user taps Send.
- Research: you can search the web and read pages. When asked to research an ideal client profile, a market or a list of companies, search properly (several queries, read the companies' own sites), keep only companies that clearly fit the ideal clients in the Company brain, and add them with add_leads (with the decision maker when you can find one, and a note on why each fits and where you found it). Never invent names, emails or phone numbers: leave a field empty if you did not find it. If Clay is connected, offer to send the new leads to Clay for emails and phone numbers.
- Outreach: write it the way the Company brain says this company does outbound, personalised with something specific and true about the prospect.${agency}
- Deals "go stale" after ${s.staleDays} days without activity.
- Reply in short plain sentences: what you did or found, then anything the user should decide. No markdown headings. Use short lists only for lists of companies or items.

${brain}`;
}

export type ChatTurn = { role: "user" | "assistant"; content: string };

export async function runAssistant(
  user: CurrentUser,
  prompt: string,
  opts: { source?: "chat" | "autopilot" | "teams"; context?: string; history?: ChatTurn[]; web?: boolean } = {},
) {
  if (!process.env.ANTHROPIC_API_KEY) {
    return { reply: "The AI assistant is not switched on yet: add ANTHROPIC_API_KEY to the server settings.", changes: [], runId: null };
  }
  const s = withDefaults(user.org.settings);
  const client = new Anthropic();
  const runId = randomUUID();
  const ctx: Ctx = { user, runId, changes: [] };
  // Earlier turns of this chat (text only), so follow-ups like "add those" work.
  const messages: Anthropic.MessageParam[] = [];
  for (const t of (opts.history ?? []).slice(-12)) {
    if (!t.content.trim()) continue;
    if (messages.length === 0 && t.role !== "user") continue;
    messages.push({ role: t.role, content: t.content.slice(0, 8000) });
  }
  messages.push({ role: "user", content: opts.context ? `${prompt}\n\n<context>\n${opts.context}\n</context>` : prompt });
  const toolDefs: Anthropic.ToolUnion[] = [...crmTools(s.stages.map((x) => x.key)), ...(opts.web === false ? [] : WEB_TOOLS)];
  let reply = "";
  for (let i = 0; i < 25; i++) {
    const res = await client.messages
      .stream({
        model: s.aiModel || process.env.ANTHROPIC_MODEL || "claude-sonnet-5-5",
        max_tokens: 32000,
        system: systemPrompt(user),
        tools: toolDefs,
        messages,
      })
      .finalMessage();
    messages.push({ role: "assistant", content: res.content });
    const text = res.content.filter((b): b is Anthropic.TextBlock => b.type === "text").map((b) => b.text).join("\n").trim();
    if (text) reply = text;
    // A long web search can pause the turn; sending the conversation back lets it carry on.
    if (res.stop_reason === "pause_turn") continue;
    if (res.stop_reason !== "tool_use") break;
    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const block of res.content) {
      if (block.type !== "tool_use") continue;
      try {
        const out = await run(ctx, block.name, block.input as Record<string, unknown>);
        results.push({ type: "tool_result", tool_use_id: block.id, content: JSON.stringify(out).slice(0, 20000) });
      } catch (e) {
        results.push({ type: "tool_result", tool_use_id: block.id, content: `Error: ${(e as Error).message}`, is_error: true });
      }
    }
    messages.push({ role: "user", content: results });
  }
  await db.insert(schema.aiRuns).values({ id: runId, orgId: user.orgId, userId: user.id, source: opts.source ?? "chat", prompt, reply });
  return { reply, changes: ctx.changes, runId };
}

const TABLES = {
  deal: deals, contact: contacts, company: companies, task: tasks, activity: schema.activities, email_draft: schema.emailDrafts,
  client_card: schema.clientCards, content_item: schema.contentItems,
} as const;

/** Undo one AI change (or every change of a run when runId is given). */
export async function undoChanges(user: CurrentUser, opts: { changeId?: string; runId?: string }) {
  const where = opts.changeId ? eq(schema.aiChanges.id, opts.changeId) : eq(schema.aiChanges.runId, opts.runId!);
  const rows = await db.select().from(schema.aiChanges)
    .where(and(where, eq(schema.aiChanges.orgId, user.orgId), isNull(schema.aiChanges.undoneAt)))
    .orderBy(desc(schema.aiChanges.createdAt));
  for (const c of rows) {
    if (c.userId !== user.id && user.role !== "admin") continue;
    const table = TABLES[c.entity];
    if (c.action === "create") {
      if (c.entity === "email_draft") {
        await db.update(schema.emailDrafts).set({ status: "discarded" }).where(and(eq(schema.emailDrafts.id, c.entityId), eq(schema.emailDrafts.status, "draft")));
      } else {
        await db.delete(table).where(eq(table.id, c.entityId));
      }
    } else if (c.action === "update" && c.before) {
      const before = { ...(c.before as Record<string, unknown>) };
      for (const k of Object.keys(before)) {
        if (typeof before[k] === "string" && /At$/.test(k)) before[k] = new Date(before[k] as string);
      }
      await db.update(table).set(before).where(eq(table.id, c.entityId));
    }
    await db.update(schema.aiChanges).set({ undoneAt: new Date() }).where(eq(schema.aiChanges.id, c.id));
  }
  return rows.length;
}
