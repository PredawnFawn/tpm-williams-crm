import Link from "next/link";
import { eq, gte, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { dataHealth, dealValueIn, settingsOf } from "@/lib/queries";
import { visible } from "@/lib/scope";
import { money, SAR_TO_AED } from "@/lib/format";
import { PageHeader, Stat } from "@/components/ui";
import { AiActions, AiButton } from "@/components/ai";
import { FilterBar } from "@/components/deal-filters";

export const metadata = { title: "Reports" };
const d = schema.deals;

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const user = await requireUser();
  const s = settingsOf(user);
  const days = Number((await searchParams).period) || 365;
  const wonKey = s.stages.find((x) => x.kind === "won")?.key ?? "won";
  const lostKey = s.stages.find((x) => x.kind === "lost")?.key ?? "lost";
  const since = gte(d.closedAt, sql`now() - make_interval(days => ${days})`);
  const m = (n: number) => money(n, s.currency, true);

  const [health, closed, reasons, partner, response] = await Promise.all([
    dataHealth(user),
    db.select({ stage: d.stage, n: sql<number>`count(*)::int`, value: sql<number>`coalesce(sum(${dealValueIn(s.currency)}),0)::float` }).from(d)
      .where(visible(user, d.orgId, d.ownerId, since, sql`${d.stage} in (${wonKey}, ${lostKey})`)).groupBy(d.stage),
    db.select({ reason: sql<string>`coalesce(nullif(${d.lostReason}, ''), 'No reason recorded')`, n: sql<number>`count(*)::int` }).from(d)
      .where(visible(user, d.orgId, d.ownerId, since, eq(d.stage, lostKey))).groupBy(sql`1`).orderBy(sql`2 desc`).limit(8),
    db.select({ partner: d.viaPartner, won: sql<number>`count(*) filter (where ${d.stage} = ${wonKey})::int`, lost: sql<number>`count(*) filter (where ${d.stage} = ${lostKey})::int`, value: sql<number>`coalesce(sum(${dealValueIn(s.currency)}) filter (where ${d.stage} = ${wonKey}),0)::float` }).from(d)
      .where(visible(user, d.orgId, d.ownerId, since)).groupBy(d.viaPartner),
    db.select({ hours: sql<number | null>`percentile_cont(0.5) within group (order by extract(epoch from (${d.firstResponseAt} - ${d.createdAt})) / 3600.0)::float`, answered: sql<number>`count(${d.firstResponseAt})::int`, total: sql<number>`count(*)::int` }).from(d)
      .where(visible(user, d.orgId, d.ownerId, gte(d.createdAt, sql`now() - make_interval(days => ${days})`))),
  ]);
  // Who pays late: unpaid-and-overdue money per client, plus how late their paid invoices were on average.
  const pay = schema.payments, con = schema.contracts;
  const amountInBase = sql`(${pay.amount} * case when ${con.currency} = ${s.currency} then 1 when ${con.currency} = 'SAR' then ${SAR_TO_AED}::numeric else ${1 / SAR_TO_AED}::numeric end)`;
  const latePayers = await db
    .select({
      companyId: con.companyId,
      client: sql<string>`coalesce(${schema.companies.name}, 'No client set')`,
      overdue: sql<number>`coalesce(sum(${amountInBase}) filter (where ${pay.status} <> 'paid' and ${pay.dueDate} < current_date), 0)::float`,
      overdueCount: sql<number>`count(*) filter (where ${pay.status} <> 'paid' and ${pay.dueDate} < current_date)::int`,
      oldest: sql<number>`coalesce(max(current_date - ${pay.dueDate}) filter (where ${pay.status} <> 'paid' and ${pay.dueDate} < current_date), 0)::int`,
      avgLate: sql<number | null>`avg(greatest(0, ${pay.paidAt}::date - ${pay.dueDate})) filter (where ${pay.status} = 'paid')::float`,
      paidCount: sql<number>`count(*) filter (where ${pay.status} = 'paid')::int`,
    })
    .from(pay)
    .innerJoin(con, eq(pay.contractId, con.id))
    .leftJoin(schema.companies, eq(con.companyId, schema.companies.id))
    .where(visible(user, con.orgId, con.ownerId, sql`${con.status} <> 'cancelled'`))
    .groupBy(con.companyId, schema.companies.name)
    .orderBy(sql`3 desc`, sql`6 desc nulls last`);
  const won = closed.find((c) => c.stage === wonKey) ?? { n: 0, value: 0 };
  const lost = closed.find((c) => c.stage === lostKey) ?? { n: 0, value: 0 };
  const winRate = won.n + lost.n ? Math.round((won.n / (won.n + lost.n)) * 100) : null;
  const failing = health.checks.filter((c) => c.failing > 0);
  const passing = health.checks.filter((c) => c.failing === 0);
  const tone = health.score >= 80 ? "text-emerald-400 bg-emerald-500/10" : health.score >= 60 ? "text-amber-300 bg-amber-500/10" : "text-rose-300 bg-rose-500/10";
  const r = response[0];

  return (
    <>
      <PageHeader title="Reports" subtitle="Why deals are won and lost, direct against partner deals, and how fast enquiries get an answer.">
        <FilterBar selects={[{ name: "period", label: "Last 12 months", options: [{ value: "30", label: "Last 30 days" }, { value: "90", label: "Last 90 days" }, { value: "180", label: "Last 6 months" }] }]} />
      </PageHeader>
      <AiActions
        actions={[
          { label: "Explain why we lose", prompt: "Look at deals lost recently: read their history and lost reasons and explain the patterns in why we lose, with what to change." },
          { label: "Compare wins and losses", prompt: "Compare recently won and lost deals: size, source, partner or direct, response speed, and how long they took. What separates the wins?" },
        ]}
      />

      <h2 className="mb-3 mt-8 text-xl font-semibold">Data health <span className="text-base font-normal text-muted">your records</span></h2>
      <section className="card p-6">
        <div className="flex items-center gap-5">
          <div className={`flex h-24 w-24 shrink-0 flex-col items-center justify-center rounded-full ${tone}`}>
            <span className="text-3xl font-semibold">{health.score}</span><span className="text-xs">of 100</span>
          </div>
          <div>
            <p className="font-medium">{health.score >= 90 ? "In good shape." : health.score >= 70 ? "Good, with a few gaps." : "Needs attention."}</p>
            <p className="text-muted">Checked {health.counts.deals} open deals, {health.counts.contacts} contacts and {health.counts.companies} companies.</p>
          </div>
        </div>
        <ul className="mt-5 divide-y divide-border">
          {failing.map((c) => (
            <li key={c.key} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <span className="flex items-center gap-3">
                <span className={`h-2.5 w-2.5 rounded-full ${c.penalty >= 5 ? "bg-rose-400" : "bg-amber-400"}`} />
                <Link href={c.href} className="text-rose-300 hover:underline">{c.label}</Link>
                <span className="text-sm text-muted">{c.failing} of {c.total}</span>
              </span>
              <span className="flex items-center gap-3">
                <span className="text-rose-300">−{c.penalty}</span>
                {c.fix && <AiButton label="Fix with AI" prompt={c.fix} />}
              </span>
            </li>
          ))}
        </ul>
        {passing.length > 0 && (
          <details className="mt-3 text-sm text-muted">
            <summary className="cursor-pointer">{passing.length} checks pass</summary>
            <ul className="mt-2 space-y-1">{passing.map((c) => <li key={c.key}>✓ {c.label}</li>)}</ul>
          </details>
        )}
        <p className="mt-4 text-sm text-muted">Counted fresh each time you open this page, and sent to your bell once a week. Every AI fix can be undone.</p>
      </section>

      <h2 className="mb-3 mt-8 text-xl font-semibold">Won and lost <span className="text-base font-normal text-muted">last {days} days</span></h2>
      <div className="grid gap-4 sm:grid-cols-4">
        <Stat label="Won" value={won.n} sub={m(won.value)} />
        <Stat label="Lost" value={lost.n} sub={m(lost.value)} />
        <Stat label="Win rate" value={winRate === null ? "—" : `${winRate}%`} sub="of closed deals" accent />
        <Stat label="Time to first answer" value={r?.hours == null ? "—" : r.hours < 48 ? `${Math.round(r.hours)} h` : `${Math.round(r.hours / 24)} d`} sub={`median · ${r?.answered ?? 0} of ${r?.total ?? 0} enquiries answered`} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <section className="card p-5">
          <h3 className="mb-3 font-medium">Why we lose</h3>
          {reasons.length === 0 ? <p className="text-sm text-muted">No lost deals in this period.</p> : (
            <ul className="space-y-2 text-sm">
              {reasons.map((x) => (
                <li key={x.reason} className="grid grid-cols-[1fr_120px_30px] items-center gap-3">
                  <span>{x.reason}</span>
                  <div className="h-2 rounded-full bg-surface-2"><div className="h-full rounded-full bg-rose-500" style={{ width: `${(x.n / reasons[0].n) * 100}%` }} /></div>
                  <span className="text-right">{x.n}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="card p-5">
          <h3 className="mb-3 font-medium">Direct against partner</h3>
          <table className="w-full text-sm">
            <thead><tr className="text-left text-muted"><th className="py-1 font-medium">Route</th><th className="font-medium">Won</th><th className="font-medium">Lost</th><th className="font-medium">Win rate</th><th className="text-right font-medium">Won value</th></tr></thead>
            <tbody>
              {[false, true].map((p) => {
                const x = partner.find((y) => y.partner === p) ?? { won: 0, lost: 0, value: 0 };
                return (
                  <tr key={String(p)} className="border-t border-border">
                    <td className="py-2">{p ? "Via a partner" : "Direct"}</td><td>{x.won}</td><td>{x.lost}</td>
                    <td>{x.won + x.lost ? `${Math.round((x.won / (x.won + x.lost)) * 100)}%` : "—"}</td><td className="text-right">{m(x.value)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      </div>

      <h2 className="mb-3 mt-8 text-xl font-semibold">Who pays late <span className="text-base font-normal text-muted">all contracts, in {s.currency}</span></h2>
      <section className="card overflow-x-auto p-5">
        {latePayers.length === 0 ? <p className="text-sm text-muted">No contracts yet. Add them under Contracts &amp; payments.</p> : (
          <table className="w-full min-w-[560px] text-sm">
            <thead><tr className="text-left text-muted"><th className="py-1 font-medium">Client</th><th className="font-medium">Overdue now</th><th className="font-medium">Late payments</th><th className="font-medium">Oldest</th><th className="text-right font-medium">Usually pays</th></tr></thead>
            <tbody>
              {latePayers.map((x) => (
                <tr key={x.companyId ?? "none"} className="border-t border-border">
                  <td className="py-2">{x.companyId ? <Link href={`/companies/${x.companyId}`} className="text-rose-300 hover:underline">{x.client}</Link> : x.client}</td>
                  <td className={x.overdue ? "font-medium text-rose-300" : ""}>{x.overdue ? m(x.overdue) : "—"}</td>
                  <td>{x.overdueCount || "—"}</td>
                  <td>{x.oldest ? `${x.oldest} days` : "—"}</td>
                  <td className="text-right">{x.paidCount === 0 || x.avgLate === null ? "No history yet" : x.avgLate < 0.5 ? "On time" : `${Math.round(x.avgLate)} days late`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
