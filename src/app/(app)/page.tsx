import Link from "next/link";
import { and, asc, eq, gte, isNotNull, isNull, lt, lte, ne, sql } from "drizzle-orm";
import { ArrowUpRight, Briefcase, CalendarDays, Megaphone, CheckSquare, Clock, Mail, Plus, Sparkles, UserPlus } from "lucide-react";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { visible } from "@/lib/scope";
import { dealStats, dealValueIn, openCond, staleDeals, settingsOf } from "@/lib/queries";
import { stageLabel } from "@/lib/settings";
import { SAR_TO_AED, daysSince, greeting, money, shortDate } from "@/lib/format";
import { AiBar, AiButton } from "@/components/ai";
import { stageDot } from "@/components/ui";
import { todaysEvents } from "@/lib/mail";
import { brand, calendarName } from "@/lib/brand";
import { CHANNEL_LABEL } from "./content/labels";

export const metadata = { title: "Home" };

async function todaysMeetings(userId: string) {
  try {
    return await todaysEvents(userId);
  } catch {
    return null;
  }
}

/** Unpaid money already past its due date, in the reporting currency. */
async function overduePayments(user: Awaited<ReturnType<typeof requireUser>>, base: string) {
  const pay = schema.payments, con = schema.contracts;
  const [r] = await db
    .select({
      n: sql<number>`count(*)::int`,
      value: sql<number>`coalesce(sum(${pay.amount} * case when ${con.currency} = ${base} then 1 when ${con.currency} = 'SAR' then ${SAR_TO_AED}::numeric else ${1 / SAR_TO_AED}::numeric end), 0)::float`,
    })
    .from(pay)
    .innerJoin(con, eq(pay.contractId, con.id))
    .where(visible(user, con.orgId, con.ownerId, ne(pay.status, "paid"), ne(con.status, "cancelled"), lt(pay.dueDate, sql`current_date`)));
  return r;
}

function Kpi({ href, label, value, sub, tone }: { href: string; label: string; value: React.ReactNode; sub: React.ReactNode; tone?: "bad" }) {
  return (
    <Link href={href} className="card group block p-3.5 transition-colors hover:border-accent/50 sm:p-5">
      <p className="flex items-center justify-between text-sm text-muted">
        {label}
        <ArrowUpRight size={15} className="opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
      </p>
      <p className={`mt-2 whitespace-nowrap text-xl font-semibold tracking-tight tabular-nums sm:text-3xl ${tone === "bad" ? "text-rose-400" : ""}`}>{value}</p>
      <p className="mt-1 truncate text-sm text-muted">{sub}</p>
    </Link>
  );
}

function Panel({ title, count, href, linkLabel, children }: { title: string; count?: number; href?: string; linkLabel?: string; children: React.ReactNode }) {
  return (
    <section className="card min-w-0 p-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="font-medium">{title}{count !== undefined && <span className="ml-2 text-sm font-normal text-muted">{count}</span>}</h2>
        {href && <Link href={href} className="shrink-0 whitespace-nowrap text-sm text-muted hover:text-foreground">{linkLabel ?? "View all"}</Link>}
      </div>
      {children}
    </section>
  );
}

export default async function HomePage() {
  const user = await requireUser();
  const s = settingsOf(user);
  const { deals, companies, tasks, emailDrafts } = schema;
  const [stats, stale, closing, dueToday, drafts, meetings, overdue] = await Promise.all([
    dealStats(user),
    staleDeals(user, 5),
    db
      .select({ id: deals.id, title: deals.title, stage: deals.stage, closeDate: deals.closeDate, value: sql<number | null>`${dealValueIn(s.currency)}::float`, companyName: companies.name })
      .from(deals)
      .leftJoin(companies, eq(deals.companyId, companies.id))
      .where(visible(user, deals.orgId, deals.ownerId, openCond(user), isNotNull(deals.closeDate), lte(deals.closeDate, sql`current_date + 30`)))
      .orderBy(asc(deals.closeDate))
      .limit(5),
    db.select().from(tasks).where(and(eq(tasks.ownerId, user.id), isNull(tasks.doneAt), lt(tasks.dueAt, sql`date_trunc('day', now()) + interval '1 day'`))).orderBy(asc(tasks.dueAt)).limit(5),
    db.select().from(emailDrafts).where(and(eq(emailDrafts.userId, user.id), eq(emailDrafts.status, "draft"), gte(emailDrafts.createdAt, sql`now() - interval '14 days'`))).limit(5),
    user.org.settings.integrations?.outlookCalendar !== false ? todaysMeetings(user.id) : Promise.resolve(null),
    brand.modules.contracts ? overduePayments(user, s.currency) : Promise.resolve(null),
  ]);
  const [clientWork, content] = await Promise.all([
    brand.modules.clients ? clientWorkDue(user.orgId) : Promise.resolve(null),
    brand.modules.content ? contentReady(user.orgId) : Promise.resolve(null),
  ]);
  const first = user.name.split(" ")[0];
  const now = new Date();
  // The firm works on Gulf time, wherever the server runs.
  const hour = Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: "Asia/Dubai" }).format(now));
  const todayIso = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dubai" }).format(now);
  const m = (v: number) => money(v, s.currency, true);
  const apiOn = Boolean(process.env.ANTHROPIC_API_KEY);
  const openStages = s.stages.filter((x) => x.kind === "open").map((x) => {
    const row = stats.byStage.find((r) => r.stage === x.key);
    return { ...x, n: row?.n ?? 0, value: row?.value ?? 0, index: s.stages.findIndex((y) => y.key === x.key) };
  });
  const maxStage = Math.max(1, ...openStages.map((x) => x.value));

  return (
    <div className="mx-auto max-w-6xl">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-sm text-muted">{now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "Asia/Dubai" })}</p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight sm:text-4xl">{greeting(hour)}, {first}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/contacts/new" className="btn"><UserPlus size={16} /> New contact</Link>
          <Link href="/deals/new" className="btn-primary"><Plus size={16} /> New deal</Link>
        </div>
      </header>

      <div className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4 [&>*]:min-w-0">
        <Kpi href="/pipeline" label="Open pipeline" value={m(stats.pipeline)} sub={`${stats.openDeals} open deal${stats.openDeals === 1 ? "" : "s"}`} />
        <Kpi href="/forecast" label="Weighted forecast" value={m(stats.weighted)} sub="By chance of winning" />
        <Kpi href="/reports" label="Won, last 30 days" value={m(stats.won30.value)} sub={`${stats.won30.n} deal${stats.won30.n === 1 ? "" : "s"} won`} />
        {overdue ? (
          <Kpi href="/contracts" label="Overdue payments" value={m(overdue.value)} sub={overdue.n ? `${overdue.n} payment${overdue.n === 1 ? "" : "s"} to chase` : "Nothing late"} tone={overdue.n ? "bad" : undefined} />
        ) : (
          <Kpi href="/tasks" label="Tasks due" value={dueToday.length} sub="Today or overdue" tone={dueToday.length ? "bad" : undefined} />
        )}
      </div>

      <section className="card mt-4 p-4 sm:p-5" aria-label="Assistant">
        <p className="mb-3 flex items-center gap-2 text-sm font-medium"><Sparkles size={15} className="text-rose-300" aria-hidden /> Ask your AI</p>
        <AiBar variant="hero" apiOn={apiOn} />
        <div className="mt-3 flex flex-wrap gap-2">
          <AiButton className="chip font-medium" label="Plan my day" prompt="Plan my day: look at my tasks due today or overdue, deals that are closing soon or going stale, and email drafts waiting for me. Give me a short ordered list of what to do first and why." />
          <AiButton className="chip font-medium" label="Review my pipeline" prompt="Review my pipeline. Which deals need attention this week, and what should I do about each?" />
          {stale.length > 0 && (
            <AiButton className="chip font-medium" label={`Revive ${stale.length} quiet deal${stale.length === 1 ? "" : "s"}`} prompt={`Look at my open deals that have gone quiet for ${s.staleDays}+ days. For each, read its history, then draft a short, specific follow-up email and create a follow-up task. Tell me what you drafted.`} />
          )}
        </div>
        <p className="mt-3 text-xs text-muted">
          {apiOn
            ? "Changes are saved for you and can be undone. Emails wait for your tap."
            : "Opens your Claude app, which works here through its connector (set up once in Admin, under Claude connection)."}
        </p>
      </section>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <div className="min-w-0 space-y-4 lg:col-span-2">
          <Panel title="Pipeline by stage" href="/pipeline" linkLabel="Open board">
            {stats.openDeals === 0 ? (
              <p className="text-sm text-muted">No open deals yet. <Link href="/deals/new" className="text-rose-300 hover:underline">Add your first deal</Link>.</p>
            ) : (
              <ul className="space-y-3">
                {openStages.map((x) => (
                  <li key={x.key} className="grid grid-cols-[minmax(0,6rem)_minmax(2rem,1fr)_auto] items-center gap-3 text-sm sm:grid-cols-[minmax(0,9rem)_1fr_auto]">
                    <span className="flex items-center gap-2 truncate"><span className={`h-2 w-2 shrink-0 rounded-full ${stageDot(x.index)}`} />{x.label}</span>
                    <span className="h-2 overflow-hidden rounded-full bg-surface-2" aria-hidden>
                      <span className={`block h-full rounded-full ${stageDot(x.index)}`} style={{ width: `${x.value ? Math.max(3, (x.value / maxStage) * 100) : 0}%` }} />
                    </span>
                    <span className="whitespace-nowrap text-right tabular-nums"><span className="font-medium">{m(x.value)}</span> <span className="text-muted">· {x.n}</span></span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Closing in the next 30 days" count={closing.length} href="/deals">
            {closing.length === 0 ? <p className="text-sm text-muted">No open deals have a close date in the next 30 days.</p> : (
              <ul className="divide-y divide-border">
                {closing.map((d) => {
                  const late = d.closeDate! < todayIso;
                  return (
                    <li key={d.id} className="flex items-center justify-between gap-4 py-2.5 text-sm">
                      <Link href={`/deals/${d.id}`} className="min-w-0 hover:underline">
                        <span className="block truncate font-medium">{d.title}</span>
                        <span className="block truncate text-muted">{d.companyName ? `${d.companyName} · ` : ""}{stageLabel(s, d.stage)}</span>
                      </Link>
                      <span className="shrink-0 text-right tabular-nums">
                        <span className="block font-medium">{d.value ? m(d.value) : "—"}</span>
                        <span className={`block ${late ? "text-rose-300" : "text-muted"}`}>{late ? "Was due " : ""}{shortDate(d.closeDate)}</span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

          <Panel title="Going quiet" count={stale.length} href="/deals">
            {stale.length === 0 ? <p className="text-sm text-muted">Every open deal has had activity in the last {s.staleDays} days.</p> : (
              <ul className="divide-y divide-border">
                {stale.map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-4 py-2.5 text-sm">
                    <Link href={`/deals/${d.id}`} className="min-w-0 hover:underline">
                      <span className="block truncate font-medium">{d.title}</span>
                      <span className="block truncate text-muted">{d.companyName ? `${d.companyName} · ` : ""}{stageLabel(s, d.stage)}</span>
                    </Link>
                    <span className="flex shrink-0 items-center gap-1.5 text-amber-300"><Clock size={14} aria-hidden />{daysSince(d.lastActivityAt)} days</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>

        <div className="min-w-0 space-y-4">
          <Panel title="Today">
            <h3 className="mb-2 flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted"><CalendarDays size={14} aria-hidden /> Meetings</h3>
            {meetings === null ? (
              <p className="text-sm text-muted">Connect {calendarName} to see today&apos;s meetings here.</p>
            ) : meetings.length === 0 ? (
              <p className="text-sm text-muted">No meetings today.</p>
            ) : (
              <ul className="space-y-2">
                {meetings.map((mt) => (
                  <li key={mt.id} className="flex items-center justify-between gap-3 text-sm">
                    <a href={mt.link} target="_blank" rel="noreferrer" className="truncate hover:underline">{mt.subject}</a>
                    <span className="shrink-0 tabular-nums text-muted">{mt.start.length > 10 ? new Date(mt.start).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dubai" }) : "All day"}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          {clientWork && (
            <Panel title="Client work due this week" count={clientWork.length} href="/clients" linkLabel="All clients">
              {clientWork.length === 0 ? <p className="text-sm text-muted">Nothing due on the client boards this week.</p> : (
                <ul className="space-y-2 text-sm">
                  {clientWork.map((k) => (
                    <li key={k.id} className="flex items-start gap-2">
                      <Briefcase size={15} className="mt-0.5 shrink-0 text-muted" aria-hidden />
                      <Link href={`/clients/${k.companyId}`} className="min-w-0 hover:underline">
                        <span className="block truncate">{k.title}</span>
                        <span className={`block truncate ${k.dueDate && k.dueDate < todayIso ? "text-red-300" : "text-muted"}`}>{k.client}{k.dueDate ? ` · ${shortDate(k.dueDate)}` : ""}{k.column === "waiting" ? " · waiting on them" : ""}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          )}

          {content && (
            <Panel title="Content to post" count={content.length} href="/content" linkLabel="Open content">
              {content.length === 0 ? <p className="text-sm text-muted">No drafts ready. Ask your AI for post ideas.</p> : (
                <ul className="space-y-2 text-sm">
                  {content.map((c) => (
                    <li key={c.id} className="flex items-start gap-2">
                      <Megaphone size={15} className="mt-0.5 shrink-0 text-muted" aria-hidden />
                      <Link href={`/content/${c.id}`} className="min-w-0 hover:underline">
                        <span className="block truncate">{c.title}</span>
                        <span className="block truncate text-muted">{CHANNEL_LABEL[c.channel]} · {c.status}{c.scheduledFor ? ` · ${shortDate(c.scheduledFor)}` : ""}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
          )}

          <Panel title="Tasks due" count={dueToday.length} href="/tasks">
            {dueToday.length === 0 ? <p className="text-sm text-muted">Nothing due today.</p> : (
              <ul className="space-y-2 text-sm">
                {dueToday.map((t) => (
                  <li key={t.id} className="flex items-start gap-2">
                    <CheckSquare size={15} className="mt-0.5 shrink-0 text-muted" aria-hidden />
                    <Link href="/tasks" className="min-w-0 hover:underline">{t.title}</Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <Panel title="Emails waiting for your tap" count={drafts.length} href="/inbox?folder=drafts" linkLabel="Open drafts">
            {drafts.length === 0 ? <p className="text-sm text-muted">No drafts waiting.</p> : (
              <ul className="space-y-2 text-sm">
                {drafts.map((d) => (
                  <li key={d.id} className="flex items-start gap-2">
                    <Mail size={15} className="mt-0.5 shrink-0 text-muted" aria-hidden />
                    <Link href="/inbox?folder=drafts" className="min-w-0 hover:underline">
                      <span className="block truncate">{d.subject || "(no subject)"}</span>
                      <span className="block truncate text-muted">to {d.to}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}

async function clientWorkDue(orgId: string) {
  const k = schema.clientCards;
  return db
    .select({ id: k.id, title: k.title, dueDate: k.dueDate, column: k.column, companyId: k.companyId, client: schema.companies.name })
    .from(k)
    .innerJoin(schema.companies, eq(k.companyId, schema.companies.id))
    .where(and(eq(k.orgId, orgId), ne(k.column, "done"), ne(k.column, "backlog"), isNotNull(k.dueDate), lte(k.dueDate, sql`current_date + 7`)))
    .orderBy(asc(k.dueDate))
    .limit(6);
}

async function contentReady(orgId: string) {
  const c = schema.contentItems;
  return db
    .select({ id: c.id, title: c.title, channel: c.channel, status: c.status, scheduledFor: c.scheduledFor })
    .from(c)
    .where(and(eq(c.orgId, orgId), sql`${c.status} in ('drafting','ready','scheduled')`))
    .orderBy(sql`case ${c.status} when 'scheduled' then 0 when 'ready' then 1 else 2 end`, asc(c.scheduledFor))
    .limit(5);
}
