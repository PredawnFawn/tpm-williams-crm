/* eslint-disable @next/next/no-img-element -- small static brand files; both are rendered and CSS shows the one for the theme */
import { brand } from "@/lib/brand";

/** The company's logo: an image pair for light and dark themes, or a text wordmark (monogram when small). */
export function Logo({ width = 120 }: { width?: number }) {
  if (brand.key === "aljindi") return <AlJindiLogo width={width} />;
  if (brand.logo) {
    const height = Math.round(width * brand.logo.ratio);
    return (
      <span className="inline-block shrink-0" style={{ width, height }}>
        <img src={brand.logo.light} alt={brand.name} width={width} height={height} className="only-light" />
        <img src={brand.logo.dark} alt={brand.name} width={width} height={height} className="only-dark" />
      </span>
    );
  }
  if (width < 90) {
    const initials = brand.wordmark.main.replace(/^Al\s+/i, "A").replace(/[^A-Z]/g, "").slice(0, 1) + brand.wordmark.main.split(/\s+/).pop()!.slice(0, 1);
    return (
      <span
        className="inline-flex shrink-0 items-center justify-center rounded-xl border border-accent/40 font-serif text-lg font-semibold tracking-tight text-foreground"
        style={{ width: Math.min(width, 44), height: Math.min(width, 44) }}
        aria-label={brand.name}
      >
        {initials.toUpperCase()}
      </span>
    );
  }
  return (
    <span className="inline-block shrink-0 whitespace-nowrap font-serif tracking-tight text-foreground" style={{ fontSize: Math.round(width / 7.5) }} aria-label={brand.name}>
      {brand.wordmark.main} <em className="text-accent-soft">{brand.wordmark.accent}</em>
    </span>
  );
}

/** Al Jindi Advisory's mark from aljindiadvisory.com: six tiles over a blue bar. */
function Mark({ size }: { size: number }) {
  return (
    <svg viewBox="0 0 30 30" width={size} height={size} aria-hidden className="shrink-0">
      <g fill="currentColor">
        <rect x="1" y="2" width="8" height="8" rx="2" /><rect x="11" y="2" width="8" height="8" rx="2" /><rect x="21" y="2" width="8" height="8" rx="2" />
        <rect x="1" y="12" width="8" height="8" rx="2" /><rect x="11" y="12" width="8" height="8" rx="2" /><rect x="21" y="12" width="8" height="8" rx="2" />
      </g>
      <rect x="1" y="23" width="28" height="5" rx="2.5" fill="#2b4bff" />
    </svg>
  );
}

function AlJindiLogo({ width }: { width: number }) {
  if (width < 90) {
    const box = Math.min(width, 44);
    return (
      <span className="inline-flex shrink-0 items-center justify-center rounded-xl border border-border bg-surface-2 text-foreground" style={{ width: box, height: box }} aria-label={brand.name}>
        <Mark size={Math.round(box * 0.55)} />
      </span>
    );
  }
  const size = Math.round(width / 7.5);
  return (
    <span className="inline-flex shrink-0 items-center whitespace-nowrap tracking-tight text-foreground" style={{ fontSize: size, gap: Math.round(size * 0.45) }} aria-label={brand.name}>
      <Mark size={Math.round(size * 1.35)} />
      <span><span className="font-semibold">{brand.wordmark.main}</span> <span className="text-muted">{brand.wordmark.accent}</span></span>
    </span>
  );
}
