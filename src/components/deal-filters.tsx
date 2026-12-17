"use client";

import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { useTransition } from "react";

type Opt = { value: string; label: string };

export function FilterBar({ selects, searchPlaceholder }: { selects: { name: string; label: string; options: Opt[] }[]; searchPlaceholder?: string }) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const [, start] = useTransition();
  const set = (k: string, v: string) => {
    const p = new URLSearchParams(params.toString());
    if (v) p.set(k, v);
    else p.delete(k);
    start(() => router.replace(`${path}?${p.toString()}`));
  };
  return (
    <div className="flex flex-wrap gap-3">
      {searchPlaceholder && (
        <input
          defaultValue={params.get("q") ?? ""}
          placeholder={searchPlaceholder}
          aria-label="Search"
          className="input max-w-sm"
          onChange={(e) => set("q", e.target.value)}
        />
      )}
      {selects.map((s) => (
        <select
          key={s.name}
          aria-label={s.label}
          className="input w-auto min-w-40"
          value={params.get(s.name) ?? ""}
          onChange={(e) => set(s.name, e.target.value)}
        >
          <option value="">{s.label}</option>
          {s.options.map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
      ))}
    </div>
  );
}

export function QuickFilters({ items, param = "quick" }: { items: Opt[]; param?: string }) {
  const router = useRouter();
  const path = usePathname();
  const params = useSearchParams();
  const active = params.get(param);
  return (
    <div className="flex flex-wrap gap-2">
      {items.map((i) => (
        <button
          key={i.value}
          className={`chip ${active === i.value ? "border-rose-400 bg-rose-500/10" : "text-muted"}`}
          onClick={() => {
            const p = new URLSearchParams(params.toString());
            if (active === i.value) p.delete(param);
            else p.set(param, i.value);
            router.replace(`${path}?${p.toString()}`);
          }}
        >
          {i.label}
        </button>
      ))}
    </div>
  );
}
