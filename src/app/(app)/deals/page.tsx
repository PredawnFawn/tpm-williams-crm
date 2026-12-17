import Link from "next/link";
import { Columns3, Plus, FileDown } from "lucide-react";
import { requireUser } from "@/lib/session";
import { listDeals, settingsOf, type DealFilters } from "@/lib/queries";
import { stageLabel } from "@/lib/settings";
import { daysSince, money, shortDate } from "@/lib/format";
import { PageHeader, PriorityBadge, StageBadge, Tag, Empty } from "@/components/ui";
import { AiActions } from "@/components/ai";
import { FilterBar, QuickFilters } from "@/components/deal-filters";

export const metadata = { title: "Deals" };

export default async function DealsPage({ searchParams }: { searchParams: Promise<DealFilters> }) {
  const user = await requireUser();
  const f = await searchParams;
  const s = settingsOf(user);
  const rows = await listDeals(user, f);
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v) as [string, string][]).toString();

  return (
    <>
      <PageHeader title="Deals" subtitle={`${rows.length} deals`}>
        <Link href="/pipeline" className="btn"><Columns3 size={16} /> Board</Link>
        <Link href="/deals/new" className="btn-primary"><Plus size={16} /> New deal</Link>
      </PageHeader>
      <AiActions
        actions={[
          { label: "Re-rank by what will close", prompt: "Re-rank my open deals by how likely they are to close soon, and update their priorities (P1 = most likely this quarter). Explain the top 5." },
          { label: "Fill missing values and close dates", prompt: "For open deals missing a value or close date, fill them where the history, emails or notes make it clear. Tell me what you set and what you could not." },
          { label: "Draft follow-ups for deals quiet 14+ days", prompt: "Draft a short, specific follow-up email for every open deal with no activity for 14+ days, and add a follow-up task for each." },
        ]}
      />
      <div className="my-5 flex flex-wrap items-center justify-between gap-3">
        <FilterBar
          searchPlaceholder="Search deals or companies"
          selects={[
            { name: "stage", label: "Any stage", options: s.stages.map((x) => ({ value: x.key, label: x.label })) },
            { name: "sort", label: "Sort: Priority", options: [{ value: "value", label: "Sort: Value" }, { value: "closing", label: "Sort: Closing" }, { value: "recent", label: "Sort: Recent activity" }] },
          ]}
        />
        <a href={`/api/export/deals?${qs}`} className="btn-ghost"><FileDown size={16} /> Export to Excel</a>
      </div>
      <div className="mb-4">
        <QuickFilters
          items={[
            { value: "stale", label: "Going stale" },
            { value: "overdue", label: "Overdue tasks" },
            { value: "procurement", label: "In procurement" },
            { value: "partner", label: "Via a partner" },
            { value: "junk", label: "Likely fake or junk" },
            { value: "novalue", label: "No value" },
          ]}
        />
      </div>
      <div className="card overflow-x-auto">
        {rows.length === 0 ? (
          <Empty>No deals match. Create one, or tell the AI about a new enquiry.</Empty>
        ) : (
          <table className="w-full min-w-[960px]">
            <thead className="border-b border-border">
              <tr>
                <th className="th">Deal</th><th className="th">Stage</th><th className="th">Priority</th><th className="th">Value</th>
                <th className="th">Prob.</th><th className="th">Closing</th><th className="th">Owner</th><th className="th">Next step</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map(({ deal: d, companyName, ownerName }) => {
                const idx = s.stages.findIndex((x) => x.key === d.stage);
                const age = daysSince(d.lastActivityAt) ?? 0;
                const open = s.stages[idx]?.kind === "open";
                return (
                  <tr key={d.id} className="hover:bg-surface-2/50">
                    <td className="td">
                      <Link href={`/deals/${d.id}`} className="font-medium text-rose-300 hover:underline">{d.title}</Link>
                      {companyName && <div className="text-muted">{companyName}</div>}
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        {d.leadQuality === "weak" && <Tag>Weak lead</Tag>}
                        {d.leadQuality === "junk" && <Tag tone="bad">Likely junk</Tag>}
                        {open && age >= s.staleDays && <Tag tone="warn">Stale · {age} days</Tag>}
                        {d.viaPartner && <Tag>Via partner</Tag>}
                        {d.inProcurement && <Tag tone="good">In procurement</Tag>}
                      </div>
                    </td>
                    <td className="td"><StageBadge label={stageLabel(s, d.stage)} index={Math.max(idx, 0)} /></td>
                    <td className="td"><PriorityBadge p={d.priority} /></td>
                    <td className="td">{money(d.value, s.currency)}</td>
                    <td className="td">{d.probability !== null ? `${d.probability}%` : "—"}</td>
                    <td className="td">{d.closeDate ? shortDate(d.closeDate) : "—"}</td>
                    <td className="td text-muted">{ownerName ?? "—"}</td>
                    <td className="td max-w-md">{d.nextStep ?? <span className="text-muted">—</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
