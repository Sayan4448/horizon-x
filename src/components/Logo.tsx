/** Emblème Horizon X : un horizon (arc + soleil) traversé d'un X néon. */
export function Logo({ className = "size-9" }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden>
      <defs>
        <linearGradient id="hx-grad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--color-accent)" />
          <stop offset="1" stopColor="var(--color-accent-2)" />
        </linearGradient>
      </defs>
      <rect x="2" y="2" width="44" height="44" rx="13" fill="#0f0f14" stroke="url(#hx-grad)" strokeWidth="2" />
      <path d="M10 30a14 14 0 0 1 28 0" fill="none" stroke="url(#hx-grad)" strokeWidth="2.5" strokeLinecap="round" />
      <path d="M8 30h32" stroke="url(#hx-grad)" strokeWidth="2" strokeLinecap="round" opacity="0.6" />
      <path d="M17 13l14 22M31 13 17 35" stroke="url(#hx-grad)" strokeWidth="3.2" strokeLinecap="round" />
    </svg>
  );
}
