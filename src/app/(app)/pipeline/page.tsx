import Link from "next/link";
import { List, Plus } from "lucide-react";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/session";
import { dealStats, listDeals, settingsOf, type DealFilters } from "@/lib/queries";
import { daysSince, money } from "@/lib/format";
import { PageHeader, Stat } from "@/components/ui";
import { AiActions } from "@/components/ai";
import { FilterBar } from "@/components/deal-filters";
import { Board } from "@/components/board";

export const metadata = { title: "Pipeline" };

async function distinct(orgId: string) {
  const { deals, companies } = schema;
  const opts = (rows: { v: string | null }[]) => rows.filter((r) => r.v).map((r) => ({ value: r.v!, label: r.v! }));
  const [regions, sources, industries, types] = await Promise.all([
    db.selectDistinct({ v: deals.region }).from(deals).where(eq(deals.orgId, orgId)).orderBy(deals.region),
    db.selectDistinct({ v: deals.source }).from(deals).where(eq(deals.orgId, orgId)).orderBy(deals.source),
    db.selectDistinct({ v: companies.industry }).from(companies).where(eq(companies.orgId, orgId)).orderBy(companies.industry),
    db.selectDistinct({ v: companies.companyType }).from(companies).where(eq(companies.orgId, orgId)).orderBy(companies.companyType),
  ]);
  return { regions: opts(regions), sources: opts(sources), industries: opts(industries), types: opts(types) };
}

export default async function PipelinePage({ searchParams }: { searchParams: Promise<DealFilters> }) {
  const user = await requireUser();
  const f = await searchParams;
  const s = settingsOf(user);
  const [rows, stats, { regions, sources, industries, types }] = await Promise.all([
    listDeals(user, f),
    dealStats(user),
    distinct(user.orgId),
  ]);
  const deals = rows.map((r) => {
    const age = daysSince(r.deal.lastActivityAt);
    const open = s.stages.find((x) => x.key === r.deal.stage)?.kind === "open";
    return {
      id: r.deal.id,
      title: r.deal.title,
      stage: r.deal.stage,
      priority: r.deal.priority,
      value: r.deal.value ? Number(r.deal.value) : null,
      currency: r.deal.currency,
      leadQuality: r.deal.leadQuality,
      companyName: r.companyName,
      nextStep: r.deal.nextStep,
      nextStepDate: r.deal.nextStepDate,
      staleDays: open && age !== null && age >= s.staleDays ? age : null,
    };
  });

  return (
    <>
      <PageHeader title="Pipeline" subtitle={`${stats.openDeals} open deals · ${money(stats.pipeline, s.currency)}`}>
        <Link href="/deals" className="btn"><List size={16} /> List</Link>
        <Link href="/deals/new" className="btn-primary"><Plus size={16} /> New deal</Link>
      </PageHeader>
      <AiActions
        actions={[
          { label: "Review my pipeline", prompt: "Review my pipeline. Which deals need attention, which look unlikely, and what should I do this week? Be specific per deal." },
          { label: "Nudge quiet deals", prompt: `Find my open deals with no activity for ${s.staleDays}+ days, draft a short follow-up email for each and add a follow-up task.` },
          { label: "Fill missing close dates", prompt: "For open deals with no close date, set a realistic close date based on the stage and history. Tell me what you set." },
          { label: "Forecast this month", prompt: "Which deals can realistically close this month, and what is the weighted value? Explain briefly." },
        ]}
      />
      <div className="my-5">
        <FilterBar
          searchPlaceholder="Search deals, companies, contacts"
          selects={[
            { name: "created", label: "Created any time", options: [{ value: "7", label: "Last 7 days" }, { value: "30", label: "Last 30 days" }, { value: "90", label: "Last 90 days" }, { value: "365", label: "Last 12 months" }] },
            { name: "quality", label: "Lead quality", options: ["strong", "medium", "weak", "junk"].map((v) => ({ value: v, label: v[0].toUpperCase() + v.slice(1) })) },
            { name: "region", label: "Region", options: regions },
            { name: "industry", label: "Industry", options: industries },
            { name: "companyType", label: "Company type", options: types },
            { name: "minValue", label: "Value", options: [10000, 50000, 100000, 500000].map((v) => ({ value: String(v), label: `${money(v, s.currency, true)}+` })) },
            { name: "source", label: "Source", options: sources },
          ]}
        />
      </div>
      <div className="mb-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Stat label="Open deals" value={stats.openDeals} />
        <Stat label="Pipeline" value={money(stats.pipeline, s.currency, true)} />
        <Stat label="Weighted" value={money(stats.weighted, s.currency, true)} sub="value × probability" accent />
        <Stat label="P1 deals" value={stats.p1} />
        <Stat label="Won · 30 days" value={money(stats.won30.value, s.currency, true)} sub={`${stats.won30.n} deal${stats.won30.n === 1 ? "" : "s"}`} />
      </div>
      <Board stages={s.stages.filter((x) => x.kind === "open").concat(s.stages.filter((x) => x.kind !== "open"))} deals={deals} currency={s.currency} />
    </>
  );
}
