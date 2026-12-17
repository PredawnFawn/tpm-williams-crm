import { requireUser } from "@/lib/session";
import { forecastData } from "@/lib/queries";
import { money } from "@/lib/format";
import { PageHeader, Stat, Empty } from "@/components/ui";
import { AiActions } from "@/components/ai";

export const metadata = { title: "Forecast" };

function delta(now: number, prev: number | undefined, fmt: (n: number) => string) {
  if (prev === undefined) return "No week to compare yet";
  const d = now - prev;
  if (d === 0) return "Same as last week";
  return `${d > 0 ? "+" : "−"}${fmt(Math.abs(d))} vs last week`;
}

export default async function ForecastPage() {
  const user = await requireUser();
  const { stats, months, byStage, snapshots, settings: s } = await forecastData(user);
  const last = snapshots.at(-1);
  const prev = last && new Date(last.weekStart).getTime() > new Date().getTime() - 7 * 86400000 ? snapshots.at(-2) : last;
  const m = (n: number) => money(n, s.currency, true);
  const maxStage = Math.max(1, ...byStage.map((b) => b.value));
  const maxMonth = Math.max(1, ...months.map((b) => b.value));
  const maxSnap = Math.max(1, ...snapshots.map((x) => Number(x.weighted)));
  const monthList = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + i);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    return { key, label: d.toLocaleDateString("en-GB", { month: "short", year: "2-digit" }), ...(months.find((x) => x.month === key) ?? { value: 0, weighted: 0, n: 0 }) };
  });

  return (
    <>
      <PageHeader title="Forecast" subtitle={`Your pipeline, weighted by chance to close, in ${s.currency}.`} />
      <AiActions
        actions={[
          { label: "Explain my forecast", prompt: "Explain my forecast in plain words: what the weighted number is made of, which deals drive it, and what could move it most this month." },
          { label: "What can close this month?", prompt: "Which open deals can realistically close this month? For each, say what has to happen and create a task if nothing is scheduled." },
        ]}
      />
      <div className="my-6 grid gap-4 sm:grid-cols-3">
        <Stat label="Open value" value={m(stats.pipeline)} sub={delta(stats.pipeline, prev ? Number(prev.openValue) : undefined, m)} />
        <Stat label="Weighted" value={m(stats.weighted)} sub={delta(stats.weighted, prev ? Number(prev.weighted) : undefined, m)} accent />
        <Stat label="Open deals" value={stats.openDeals} sub={delta(stats.openDeals, prev?.openDeals, String)} />
      </div>
      <div className="grid gap-6 xl:grid-cols-[3fr_2fr]">
        <div className="space-y-6">
          <section className="card p-5">
            <div className="mb-4 flex justify-between"><h2 className="font-medium">By stage</h2><span className="text-sm text-muted">weighted of total</span></div>
            <ul className="space-y-3">
              {s.stages.filter((x) => x.kind === "open").map((st) => {
                const b = byStage.find((x) => x.stage === st.key) ?? { value: 0, weighted: 0, n: 0 };
                return (
                  <li key={st.key} className="grid grid-cols-[140px_1fr_170px] items-center gap-4 text-sm">
                    <span>{st.label} <span className="text-muted">{b.n}</span></span>
                    <div className="h-3 overflow-hidden rounded-full bg-surface-2" role="img" aria-label={`${st.label}: ${m(b.weighted)} weighted of ${m(b.value)}`}>
                      <div className="relative h-full rounded-full bg-rose-500/25" style={{ width: `${(b.value / maxStage) * 100}%` }}>
                        <div className="absolute inset-y-0 left-0 rounded-full bg-rose-500" style={{ width: `${b.value ? (b.weighted / b.value) * 100 : 0}%` }} />
                      </div>
                    </div>
                    <span className="text-right font-medium">{m(b.weighted)} of {m(b.value)}</span>
                  </li>
                );
              })}
            </ul>
          </section>
          <section className="card p-5">
            <div className="mb-4 flex justify-between"><h2 className="font-medium">By expected close</h2><span className="text-sm text-muted">next 6 months</span></div>
            {months.length === 0 ? <Empty>No open deal has a close date in the next 6 months.</Empty> : (
              <div className="flex h-48 items-end gap-3">
                {monthList.map((x) => (
                  <div key={x.key} className="flex h-full flex-1 flex-col items-center justify-end gap-1 text-xs" title={`${x.label}: ${m(x.weighted)} weighted of ${m(x.value)} (${x.n} deals)`}>
                    <span className="text-muted">{x.value ? m(x.value) : ""}</span>
                    <div className="relative w-full rounded-t-md bg-rose-500/25" style={{ height: `${(x.value / maxMonth) * 75}%`, minHeight: x.value ? 4 : 0 }}>
                      <div className="absolute inset-x-0 bottom-0 rounded-t-md bg-rose-500" style={{ height: `${x.value ? (x.weighted / x.value) * 100 : 0}%` }} />
                    </div>
                    <span className="text-muted">{x.label}</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
        <section className="card h-fit p-5">
          <h2 className="mb-4 font-medium">Weighted, week by week</h2>
          {snapshots.length < 2 ? <Empty>The trend fills in as a snapshot is taken each week.</Empty> : (
            <div className="flex h-48 items-end gap-2">
              {snapshots.map((x) => (
                <div key={x.id} className="flex h-full flex-1 flex-col items-center justify-end gap-1 text-xs" title={`Week of ${x.weekStart}: ${m(Number(x.weighted))}`}>
                  <div className="w-full rounded-t-md bg-rose-500" style={{ height: `${(Number(x.weighted) / maxSnap) * 85}%`, minHeight: 3 }} />
                  <span className="text-muted">{new Date(x.weekStart).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </>
  );
}
