"use client";

import Link from "next/link";
import { useOptimistic, useTransition } from "react";
import { moveDealStage } from "@/app/(app)/actions";
import { convert, money, shortDate } from "@/lib/format";

export type BoardDeal = {
  id: string;
  title: string;
  stage: string;
  priority: string;
  value: number | null;
  currency: string;
  leadQuality: string | null;
  companyName: string | null;
  nextStep: string | null;
  nextStepDate: string | null;
  staleDays: number | null;
};

const DOTS = ["bg-slate-400", "bg-sky-400", "bg-cyan-400", "bg-indigo-400", "bg-violet-400", "bg-emerald-400", "bg-rose-400"];

export function Board({ stages, deals, currency }: { stages: { key: string; label: string }[]; deals: BoardDeal[]; currency: string }) {
  const [, start] = useTransition();
  const [items, move] = useOptimistic(deals, (state, a: { id: string; stage: string }) =>
    state.map((d) => (d.id === a.id ? { ...d, stage: a.stage } : d)),
  );
  return (
    <div className="flex gap-4 overflow-x-auto pb-6">
      {stages.map((st, i) => {
        const col = items.filter((d) => d.stage === st.key);
        const total = col.reduce((a, d) => a + convert(d.value ?? 0, d.currency, currency), 0);
        return (
          <div
            key={st.key}
            className="card flex w-80 shrink-0 flex-col p-3"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              const id = e.dataTransfer.getData("text/deal");
              if (!id) return;
              start(async () => {
                move({ id, stage: st.key });
                await moveDealStage(id, st.key);
              });
            }}
          >
            <div className="mb-3 flex items-center justify-between border-b border-border px-2 pb-3">
              <span className="flex items-center gap-2 font-medium">
                <span className={`h-2.5 w-2.5 rounded-full ${DOTS[i % DOTS.length]}`} /> {st.label}
              </span>
              <span className="text-sm text-muted">{col.length} · {money(total, currency, true)}</span>
            </div>
            <div className="flex min-h-24 flex-col gap-3">
              {col.length === 0 && (
                <div className="flex h-24 items-center justify-center rounded-xl border border-dashed border-border text-sm text-muted">Drop a deal here</div>
              )}
              {col.map((d) => (
                <Link
                  key={d.id}
                  href={`/deals/${d.id}`}
                  draggable
                  onDragStart={(e) => e.dataTransfer.setData("text/deal", d.id)}
                  className="block cursor-grab rounded-xl border border-border bg-background p-4 hover:border-rose-400/50 active:cursor-grabbing"
                >
                  <p className="font-medium leading-snug">{d.title}</p>
                  {d.companyName && <p className="mt-1 text-sm text-muted">{d.companyName}</p>}
                  <div className="mt-3 flex items-center justify-between">
                    <span className={`badge ${d.priority === "P1" ? "bg-rose-500/15 text-rose-300" : d.priority === "P2" ? "bg-amber-500/15 text-amber-300" : "bg-teal-500/15 text-teal-300"}`}>{d.priority}</span>
                    <span className="text-sm">{money(d.value, d.currency, true)}</span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {d.leadQuality === "weak" && <span className="badge bg-surface-2 text-muted">Weak lead</span>}
                    {d.leadQuality === "junk" && <span className="badge bg-rose-500/15 text-rose-300">Likely junk</span>}
                    {d.staleDays !== null && <span className="badge bg-amber-500/15 text-amber-300">Stale · {d.staleDays} days</span>}
                  </div>
                  {d.nextStep && (
                    <p className="mt-3 border-t border-border pt-3 text-sm text-muted">
                      {d.nextStep}
                      {d.nextStepDate && <> · {shortDate(d.nextStepDate)}</>}
                    </p>
                  )}
                </Link>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
