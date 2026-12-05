export default function AppLogo({ size = 38 }: { size?: number }) {
  return (
    <svg className="app-logo" width={size} height={size} viewBox="0 0 38 38" aria-hidden="true">
      <defs>
        <linearGradient id={`hicode-logo-${size}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--accent)" />
          <stop offset="1" stopColor="var(--accent-2)" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="36" height="36" rx="10" fill={`url(#hicode-logo-${size})`} />
      <g fill="var(--logo-ink, #06111f)">
        <path d="M10 11h4v6h5v-6h4v16h-4v-6h-5v6h-4z" />
        <circle cx="28" cy="11.5" r="2.2" />
        <rect x="25.8" y="16" width="4.4" height="11" rx="1.8" />
      </g>
      <g fill="var(--logo-ink, #06111f)" opacity="0.75">
        <circle cx="5" cy="14" r="1.3" /><circle cx="5" cy="19" r="1.3" /><circle cx="5" cy="24" r="1.3" />
        <circle cx="33" cy="14" r="1.3" /><circle cx="33" cy="19" r="1.3" /><circle cx="33" cy="24" r="1.3" />
      </g>
    </svg>
  );
}
