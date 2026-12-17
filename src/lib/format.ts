/** The two currencies TPM Williams prices in. Both are pegged to the US dollar, so the rate between them is fixed. */
export const CURRENCIES = [
  { code: "AED", label: "UAE dirham (AED)", perUsd: 3.6725 },
  { code: "SAR", label: "Saudi riyal (SAR)", perUsd: 3.75 },
] as const;
export type Currency = (typeof CURRENCIES)[number]["code"];
export const SAR_TO_AED = 3.6725 / 3.75;

export function isCurrency(c: unknown): c is Currency {
  return c === "AED" || c === "SAR";
}

/** Convert between dirhams and riyals at the fixed peg. */
export function convert(v: number, from: string, to: string) {
  if (from === to) return v;
  return from === "SAR" ? v * SAR_TO_AED : v / SAR_TO_AED;
}

export function money(v: number | string | null | undefined, currency = "AED", compact = false) {
  if (v === null || v === undefined || v === "") return "—";
  const n = typeof v === "string" ? Number(v) : v;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
    notation: compact && Math.abs(n) >= 10000 ? "compact" : "standard",
  }).format(n);
}

export function daysSince(d: Date | string | null | undefined) {
  if (!d) return null;
  const t = typeof d === "string" ? new Date(d).getTime() : d.getTime();
  return Math.floor((Date.now() - t) / 86400000);
}

export function relTime(d: Date | string | null | undefined) {
  if (!d) return "—";
  const date = typeof d === "string" ? new Date(d) : d;
  const diff = Date.now() - date.getTime();
  const abs = Math.abs(diff);
  const min = 60000, hr = 3600000, day = 86400000;
  if (abs < hr) return diff >= 0 ? `${Math.max(1, Math.round(abs / min))} min ago` : `in ${Math.round(abs / min)} min`;
  if (abs < day) return diff >= 0 ? `${Math.round(abs / hr)} h ago` : `in ${Math.round(abs / hr)} h`;
  if (abs < 7 * day) return diff >= 0 ? `${Math.round(abs / day)} d ago` : `in ${Math.round(abs / day)} d`;
  return shortDate(date);
}

export function shortDate(d: Date | string | null | undefined) {
  if (!d) return "—";
  const date = typeof d === "string" ? new Date(d) : d;
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

export function isoDate(d: Date) {
  return d.toISOString().slice(0, 10);
}

export function startOfWeek(d = new Date()) {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = (x.getUTCDay() + 6) % 7; // Monday = 0
  x.setUTCDate(x.getUTCDate() - day);
  return x;
}

export function fullName(c: { firstName: string; lastName: string | null }) {
  return [c.firstName, c.lastName].filter(Boolean).join(" ");
}

export function greeting(hour: number) {
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}
