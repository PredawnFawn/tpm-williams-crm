/** Simple TPM Williams mark for the app. Swap for the official logo file in /public when available. */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-label="TPM Williams">
      <rect x="1" y="1" width="30" height="30" rx="8" fill="#c8232c" />
      <text x="16" y="17" textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif" fontWeight="900" fontSize="11" fill="#fff">TPM</text>
      <rect x="6" y="21" width="20" height="2.5" rx="1.25" fill="#111" />
    </svg>
  );
}
