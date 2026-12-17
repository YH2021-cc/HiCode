import { mark } from './PackageDrawing';
export default function AppLogo({ size = 33 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 60 60" aria-hidden="true">
      <rect width="60" height="60" rx="16" fill="#255df4" />
      <path d={mark} fill="white" transform="translate(10 13)" />
    </svg>
  );
}
