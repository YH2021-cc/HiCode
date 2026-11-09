export default function AppLogo({ size = 38 }: { size?: number }) {
  return (
    <svg className="app-logo" width={size} height={size} viewBox="0 0 38 38" aria-hidden="true">
      <defs>
        <linearGradient id={`mg-logo-${size}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--accent)" />
          <stop offset="1" stopColor="var(--accent-2)" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="36" height="36" rx="10" fill={`url(#mg-logo-${size})`} />
      <path d="M11 26V12l8 9 8-9v14" fill="none" stroke="var(--logo-ink, #06111f)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <g fill="var(--logo-ink, #06111f)">
        <circle cx="6" cy="14" r="1.7" /><circle cx="6" cy="19" r="1.7" /><circle cx="6" cy="24" r="1.7" />
        <circle cx="32" cy="14" r="1.7" /><circle cx="32" cy="19" r="1.7" /><circle cx="32" cy="24" r="1.7" />
      </g>
    </svg>
  );
}
