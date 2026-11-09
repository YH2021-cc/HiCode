export default function Splash() {
  return (
    <div className="splash">
      <svg
        className="splash-icon"
        viewBox="0 0 120 120"
        role="img"
        aria-label="MGCode"
      >
        <defs>
          <linearGradient id="mg-chip" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#2563eb" />
            <stop offset="0.55" stopColor="#3b82f6" />
            <stop offset="1" stopColor="#06b6d4" />
          </linearGradient>
          <linearGradient id="mg-core" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ffffff" stopOpacity="0.22" />
            <stop offset="1" stopColor="#ffffff" stopOpacity="0.04" />
          </linearGradient>
        </defs>
        <g className="splash-pins">
          <path d="M42 26V14M52 26V14M68 26V14M78 26V14" />
          <path d="M42 94V106M52 94V106M68 94V106M78 94V106" />
          <path d="M26 42H14M26 52H14M26 68H14M26 78H14" />
          <path d="M94 42H106M94 52H106M94 68H106M94 78H106" />
        </g>
        <rect x="26" y="26" width="68" height="68" rx="18" fill="url(#mg-chip)" />
        <rect x="33" y="33" width="54" height="54" rx="13" fill="url(#mg-core)" />
        <rect
          x="33"
          y="33"
          width="54"
          height="54"
          rx="13"
          fill="none"
          stroke="#ffffff"
          strokeOpacity="0.32"
        />
        <path
          d="M49 51l-9 9 9 9M71 51l9 9-9 9M65 43l-10 34"
          fill="none"
          stroke="#ffffff"
          strokeWidth="5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="36" cy="36" r="2.4" fill="#ffffff" fillOpacity="0.85" />
        <circle cx="84" cy="84" r="2.4" fill="#ffffff" fillOpacity="0.55" />
      </svg>
      <div className="splash-bar">
        <i />
      </div>
    </div>
  );
}
