import "server-only";
import { and, asc, desc, eq, gte, ilike, inArray, isNotNull, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { db, schema } from "@/db";
import type { CurrentUser } from "./session";
import { visible } from "./scope";
import { openStageKeys, withDefaults } from "./settings";
import { SAR_TO_AED } from "./format";

const { deals, contacts, companies, tasks } = schema;

export function settingsOf(u: CurrentUser) {
  return withDefaults(u.org.settings);
}

export function openCond(u: CurrentUser) {
  return inArray(deals.stage, openStageKeys(settingsOf(u)));
}

export type DealFilters = {
  q?: string;
  quick?: string;
  sort?: string;
  stage?: string;
  quality?: string;
  region?: string;
  industry?: string;
  companyType?: string;
  source?: string;
  created?: string;
  minValue?: string;
  owner?: string;
};

export async function listDeals(u: CurrentUser, f: DealFilters = {}, opts: { openOnly?: boolean } = {}) {
  const s = settingsOf(u);
  const conds: (SQL | undefined)[] = [];
  if (opts.openOnly) conds.push(openCond(u));
  if (f.q) {
    const q = `%${f.q}%`;
    conds.push(or(ilike(deals.title, q), ilike(companies.name, q), ilike(contacts.firstName, q), ilike(contacts.lastName, q)));
  }
  if (f.stage) conds.push(eq(deals.stage, f.stage));
  if (f.quality) conds.push(eq(deals.leadQuality, f.quality as "weak"));
  if (f.region) conds.push(eq(deals.region, f.region));
  if (f.industry) conds.push(eq(companies.industry, f.industry));
  if (f.companyType) conds.push(eq(companies.companyType, f.companyType));
  if (f.source) conds.push(eq(deals.source, f.source));
  if (f.owner) conds.push(eq(deals.ownerId, f.owner));
  if (f.minValue) conds.push(gte(deals.value, f.minValue));
  if (f.created) conds.push(gte(deals.createdAt, sql`now() - make_interval(days => ${Number(f.created)})`));
  switch (f.quick) {
    case "stale":
      conds.push(openCond(u), lt(deals.lastActivityAt, sql`now() - make_interval(days => ${s.staleDays})`));
      break;
    case "overdue":
      conds.push(sql`exists (select 1 from tasks t where t.deal_id = "deals"."id" and t.done_at is null and t.due_at < now())`);
      break;
    case "procurement":
      conds.push(eq(deals.inProcurement, true));
      break;
    case "partner":
      conds.push(eq(deals.viaPartner, true));
      break;
    case "junk":
      conds.push(eq(deals.leadQuality, "junk"));
      break;
    case "novalue":
      conds.push(openCond(u), isNull(deals.value));
      break;
  }
  const order =
    f.sort === "value" ? [desc(sql`coalesce(${deals.value}, 0)`)]
    : f.sort === "closing" ? [sql`${deals.closeDate} asc nulls last`]
    : f.sort === "recent" ? [desc(deals.lastActivityAt)]
    : [asc(deals.priority), desc(deals.lastActivityAt)];
  return db
    .select({
      deal: deals,
      companyName: companies.name,
      companyIndustry: companies.industry,
      contactFirst: contacts.firstName,
      contactLast: contacts.lastName,
      ownerName: schema.users.name,
    })
    .from(deals)
    .leftJoin(companies, eq(deals.companyId, companies.id))
    .leftJoin(contacts, eq(deals.contactId, contacts.id))
    .leftJoin(schema.users, eq(deals.ownerId, schema.users.id))
    .where(visible(u, deals.orgId, deals.ownerId, ...conds))
    .orderBy(...order)
    .limit(500);
}

/** A deal's value expressed in the reporting currency (dirham and riyal are both pegged, so the rate is fixed). */
export function dealValueIn(base: string) {
  return sql`(${deals.value} * case when ${deals.currency} = ${base} then 1 when ${deals.currency} = 'SAR' then ${SAR_TO_AED}::numeric else ${1 / SAR_TO_AED}::numeric end)`;
}

export async function dealStats(u: CurrentUser) {
  const s = settingsOf(u);
  const rows = await db
    .select({ stage: deals.stage, n: sql<number>`count(*)::int`, value: sql<number>`coalesce(sum(${dealValueIn(s.currency)}),0)::float`, p1: sql<number>`count(*) filter (where ${deals.priority} = 'P1')::int` })
    .from(deals)
    .where(visible(u, deals.orgId, deals.ownerId))
    .groupBy(deals.stage);
  const wonKey = s.stages.find((x) => x.kind === "won")?.key ?? "won";
  const [won] = await db
    .select({ n: sql<number>`count(*)::int`, value: sql<number>`coalesce(sum(${dealValueIn(s.currency)}),0)::float` })
    .from(deals)
    .where(visible(u, deals.orgId, deals.ownerId, eq(deals.stage, wonKey), gte(deals.closedAt, sql`now() - interval '30 days'`)));
  const open = openStageKeys(s);
  let openDeals = 0, pipeline = 0, weighted = 0, p1 = 0;
  for (const r of rows) {
    if (!open.includes(r.stage)) continue;
    openDeals += r.n;
    pipeline += r.value;
    p1 += r.p1;
    weighted += (r.value * (s.stages.find((x) => x.key === r.stage)?.probability ?? 0)) / 100;
  }
  // Use each deal's own probability where set.
  const [w] = await db
    .select({ w: sql<number>`coalesce(sum(coalesce(${dealValueIn(s.currency)},0) * coalesce(${deals.probability}, 0) / 100.0),0)::float` })
    .from(deals)
    .where(visible(u, deals.orgId, deals.ownerId, openCond(u)));
  weighted = w.w || weighted;
  return { openDeals, pipeline, weighted, p1, won30: won, byStage: rows };
}

export async function staleDeals(u: CurrentUser, limit = 10) {
  const s = settingsOf(u);
  return db
    .select({ id: deals.id, title: deals.title, stage: deals.stage, lastActivityAt: deals.lastActivityAt, companyName: companies.name })
    .from(deals)
    .leftJoin(companies, eq(deals.companyId, companies.id))
    .where(visible(u, deals.orgId, deals.ownerId, openCond(u), lt(deals.lastActivityAt, sql`now() - make_interval(days => ${s.staleDays})`)))
    .orderBy(asc(deals.lastActivityAt))
    .limit(limit);
}

export async function listContacts(u: CurrentUser, f: { q?: string; company?: string; country?: string; quiet?: string }) {
  const conds: (SQL | undefined)[] = [];
  if (f.q) {
    const q = `%${f.q}%`;
    conds.push(or(ilike(contacts.firstName, q), ilike(contacts.lastName, q), ilike(contacts.email, q), ilike(contacts.jobTitle, q), ilike(contacts.phone, q), ilike(companies.name, q)));
  }
  if (f.company) conds.push(eq(contacts.companyId, f.company));
  if (f.country) conds.push(eq(contacts.country, f.country));
  if (f.quiet) conds.push(or(isNull(contacts.lastContactAt), lt(contacts.lastContactAt, sql`now() - interval '30 days'`)), sql`exists (select 1 from deals d where d.contact_id = "contacts"."id")`);
  const openKeys = openStageKeys(settingsOf(u));
  return db
    .select({
      contact: contacts,
      companyName: companies.name,
      openDeals: sql<number>`(select count(*)::int from deals d where d.contact_id = "contacts"."id" and d.stage in ${openKeys})`,
      dealNextStep: sql<string | null>`(select d.next_step from deals d where d.contact_id = "contacts"."id" and d.stage in ${openKeys} order by d.last_activity_at desc limit 1)`,
      dealNextDate: sql<string | null>`(select d.next_step_date::text from deals d where d.contact_id = "contacts"."id" and d.stage in ${openKeys} order by d.last_activity_at desc limit 1)`,
    })
    .from(contacts)
    .leftJoin(companies, eq(contacts.companyId, companies.id))
    .where(visible(u, contacts.orgId, contacts.ownerId, ...conds))
    .orderBy(asc(contacts.firstName))
    .limit(1000);
}

export async function listCompanies(u: CurrentUser, q?: string) {
  return db
    .select({
      company: companies,
      deals: sql<number>`(select count(*)::int from deals d where d.company_id = "companies"."id")`,
    })
    .from(companies)
    .where(and(eq(companies.orgId, u.orgId), q ? or(ilike(companies.name, `%${q}%`), ilike(companies.domain, `%${q}%`)) : undefined))
    .orderBy(asc(companies.name));
}

export async function listTasks(u: CurrentUser) {
  return db
    .select({ task: tasks, dealTitle: deals.title })
    .from(tasks)
    .leftJoin(deals, eq(tasks.dealId, deals.id))
    .where(visible(u, tasks.orgId, tasks.ownerId, isNull(tasks.doneAt)))
    .orderBy(sql`${tasks.dueAt} asc nulls last`);
}

export type HealthCheck = { key: string; label: string; failing: number; total: number; penalty: number; fix?: string; href: string };

/** Data-health score out of 100 with the checks that fail. */
export async function dataHealth(u: CurrentUser) {
  const s = settingsOf(u);
  const open = and(visible(u, deals.orgId, deals.ownerId), openCond(u));
  const cnt = async (extra?: SQL) => (await db.select({ n: sql<number>`count(*)::int` }).from(deals).where(and(open, extra)))[0].n;
  const total = await cnt();
  const [noValue, untouched, noLinks, noClose, noNext] = await Promise.all([
    cnt(isNull(deals.value)),
    cnt(lt(deals.lastActivityAt, sql`now() - make_interval(days => ${s.staleDays})`)),
    cnt(or(isNull(deals.companyId), isNull(deals.contactId))),
    cnt(isNull(deals.closeDate)),
    cnt(or(isNull(deals.nextStep), eq(deals.nextStep, ""))),
  ]);
  const [{ contactsTotal, contactsNoEmail }] = await db
    .select({ contactsTotal: sql<number>`count(*)::int`, contactsNoEmail: sql<number>`count(*) filter (where ${contacts.email} is null or ${contacts.email} = '')::int` })
    .from(contacts)
    .where(visible(u, contacts.orgId, contacts.ownerId));
  const [{ companiesTotal, companiesGaps }] = await db
    .select({ companiesTotal: sql<number>`count(*)::int`, companiesGaps: sql<number>`count(*) filter (where ${companies.country} is null or ${companies.industry} is null or ${companies.domain} is null)::int` })
    .from(companies)
    .where(eq(companies.orgId, u.orgId));
  const [{ overdue }] = await db
    .select({ overdue: sql<number>`count(*)::int` })
    .from(tasks)
    .where(visible(u, tasks.orgId, tasks.ownerId, isNull(tasks.doneAt), lt(tasks.dueAt, sql`now()`)));
  const pen = (failing: number, of: number, weight: number) => (of ? Math.round((failing / of) * weight) : 0);
  const checks: HealthCheck[] = [
    { key: "no_value", label: "Open deals with no value", failing: noValue, total, penalty: pen(noValue, total, 10), fix: "Fill in missing deal values and close dates where the emails and notes say them.", href: "/deals?quick=novalue" },
    { key: "untouched", label: `Open deals untouched for ${s.staleDays}+ days`, failing: untouched, total, penalty: pen(untouched, total, 20), fix: `Suggest a check-in task for every open deal untouched for ${s.staleDays}+ days.`, href: "/deals?quick=stale" },
    { key: "links", label: "Open deals with no company or no contact", failing: noLinks, total, penalty: pen(noLinks, total, 10), fix: "Link every open deal to its company and main contact.", href: "/deals" },
    { key: "close", label: "Open deals with no close date", failing: noClose, total, penalty: pen(noClose, total, 8), fix: "Fill missing close dates on open deals based on their history.", href: "/deals" },
    { key: "next", label: "Open deals with no next step", failing: noNext, total, penalty: pen(noNext, total, 8), fix: "Write a clear next step on every open deal that has none.", href: "/deals" },
    { key: "email", label: "Contacts with no email", failing: contactsNoEmail, total: contactsTotal, penalty: pen(contactsNoEmail, contactsTotal, 6), href: "/contacts" },
    { key: "company", label: "Companies missing country, industry or domain", failing: companiesGaps, total: companiesTotal, penalty: pen(companiesGaps, companiesTotal, 6), fix: "Fill in country, industry and domain for companies that are missing them.", href: "/companies" },
    { key: "overdue", label: "Overdue tasks", failing: overdue, total: overdue, penalty: Math.min(overdue * 2, 10), href: "/tasks" },
  ];
  const score = Math.max(0, 100 - checks.reduce((a, c) => a + c.penalty, 0));
  return { score, checks, counts: { deals: total, contacts: contactsTotal, companies: companiesTotal } };
}

export async function forecastData(u: CurrentUser) {
  const s = settingsOf(u);
  const stats = await dealStats(u);
  const months = await db
    .select({
      month: sql<string>`to_char(date_trunc('month', ${deals.closeDate}), 'YYYY-MM')`,
      value: sql<number>`coalesce(sum(${dealValueIn(s.currency)}),0)::float`,
      weighted: sql<number>`coalesce(sum(coalesce(${dealValueIn(s.currency)},0) * coalesce(${deals.probability},0) / 100.0),0)::float`,
      n: sql<number>`count(*)::int`,
    })
    .from(deals)
    .where(visible(u, deals.orgId, deals.ownerId, openCond(u), isNotNull(deals.closeDate), gte(deals.closeDate, sql`date_trunc('month', now())::date`), lt(deals.closeDate, sql`(date_trunc('month', now()) + interval '6 months')::date`)))
    .groupBy(sql`1`)
    .orderBy(sql`1`);
  const byStage = await db
    .select({
      stage: deals.stage,
      value: sql<number>`coalesce(sum(${dealValueIn(s.currency)}),0)::float`,
      weighted: sql<number>`coalesce(sum(coalesce(${dealValueIn(s.currency)},0) * coalesce(${deals.probability},0) / 100.0),0)::float`,
      n: sql<number>`count(*)::int`,
    })
    .from(deals)
    .where(visible(u, deals.orgId, deals.ownerId, openCond(u)))
    .groupBy(deals.stage);
  const snapshots = await db
    .select()
    .from(schema.forecastSnapshots)
    .where(eq(schema.forecastSnapshots.orgId, u.orgId))
    .orderBy(desc(schema.forecastSnapshots.weekStart))
    .limit(12);
  return { stats, months, byStage, snapshots: snapshots.reverse(), settings: s };
}
