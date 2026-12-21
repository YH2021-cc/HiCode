export type MotionMode = 'full' | 'simple' | 'off';
const preference = matchMedia('(prefers-reduced-motion: reduce)');
const key = 'hicode.motion';
function readMode(): MotionMode {
  const saved = localStorage.getItem(key);
  return saved === 'full' || saved === 'simple' || saved === 'off'
    ? saved : preference.matches ? 'simple' : 'full';
}
export const motion = {
  get mode(): MotionMode { return document.documentElement.dataset.motion as MotionMode; },
  set(mode: MotionMode) {
    localStorage.setItem(key, mode);
    document.documentElement.dataset.motion = mode;
  },
};
function refresh() { document.documentElement.dataset.motion = readMode(); }
refresh();
preference.addEventListener('change',refresh);
window.addEventListener('storage',refresh);
