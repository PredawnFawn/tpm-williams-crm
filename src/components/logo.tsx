/* eslint-disable @next/next/no-img-element -- small static brand files; both are rendered and CSS shows the one for the theme */
/** The official TPM Williams logo. The dark-theme file has the black lettering turned white. */
export function Logo({ width = 120 }: { width?: number }) {
  const height = Math.round((width * 498) / 800);
  return (
    <span className="inline-block shrink-0" style={{ width, height }}>
      <img src="/logo-light.png" alt="TPM Williams" width={width} height={height} className="only-light" />
      <img src="/logo-dark.png" alt="TPM Williams" width={width} height={height} className="only-dark" />
    </span>
  );
}
