import Link from "next/link";

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-4xl font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-2 text-muted">{subtitle}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-3">{children}</div>}
    </div>
  );
}

export function Stat({ label, value, sub, accent }: { label: string; value: React.ReactNode; sub?: React.ReactNode; accent?: boolean }) {
  return (
    <div className="card p-5">
      <p className="text-sm text-muted">{label}</p>
      <p className={`mt-1 text-3xl font-semibold ${accent ? "text-rose-400" : ""}`}>{value}</p>
      {sub && <p className="mt-1 text-sm text-muted">{sub}</p>}
    </div>
  );
}

export function Empty({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-4 py-14 text-center text-muted">
      <div className="h-16 w-16 rounded-2xl border border-dashed border-border bg-surface-2/50" aria-hidden />
      <p>{children}</p>
    </div>
  );
}

const STAGE_COLORS = ["bg-slate-400", "bg-sky-400", "bg-cyan-400", "bg-indigo-400", "bg-violet-400", "bg-emerald-400", "bg-rose-400"];
export function StageBadge({ label, index }: { label: string; index: number }) {
  return (
    <span className="badge rounded-full bg-surface-2 px-3 py-1 text-sm">
      <span className={`h-1.5 w-1.5 rounded-full ${STAGE_COLORS[index % STAGE_COLORS.length]}`} /> {label}
    </span>
  );
}
export function stageDot(index: number) {
  return STAGE_COLORS[index % STAGE_COLORS.length];
}

export function PriorityBadge({ p }: { p: string }) {
  const c = p === "P1" ? "bg-rose-500/15 text-rose-300" : p === "P2" ? "bg-amber-500/15 text-amber-300" : "bg-teal-500/15 text-teal-300";
  return <span className={`badge ${c}`}>{p}</span>;
}

export function Tag({ children, tone = "muted" }: { children: React.ReactNode; tone?: "muted" | "warn" | "bad" | "good" }) {
  const c = {
    muted: "bg-surface-2 text-muted",
    warn: "bg-amber-500/15 text-amber-300",
    bad: "bg-rose-500/15 text-rose-300",
    good: "bg-emerald-500/15 text-emerald-300",
  }[tone];
  return <span className={`badge ${c}`}>{children}</span>;
}

export function Tabs({ items, active }: { items: { href: string; label: string; key: string }[]; active: string }) {
  return (
    <div className="inline-flex rounded-xl border border-border bg-surface p-1">
      {items.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          className={`rounded-lg px-4 py-1.5 text-sm ${t.key === active ? "bg-surface-2 font-medium text-foreground ring-1 ring-border" : "text-muted hover:text-foreground"}`}
        >
          {t.label}
        </Link>
      ))}
    </div>
  );
}
