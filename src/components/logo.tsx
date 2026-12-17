/* eslint-disable @next/next/no-img-element -- small static brand files; both are rendered and CSS shows the one for the theme */
import { brand } from "@/lib/brand";

/** The company's logo: an image pair for light and dark themes, or a text wordmark (monogram when small). */
export function Logo({ width = 120 }: { width?: number }) {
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
