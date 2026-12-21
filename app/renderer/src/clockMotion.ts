import { useLayoutEffect, useRef } from 'react';
import { motion } from './motionMode';

type Snapshot = {
  wires: Map<string, string>;
  sources: Map<string, HTMLInputElement>;
  values: Map<HTMLElement, string>;
};

// Clock paths are grouped by colour, so their React index can change when
// switching sources. Compare the route geometry instead of the child index.
export function useClockMotion() {
  const ref = useRef<HTMLDivElement>(null);
  const last = useRef<Snapshot | null>(null);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root || motion.mode !== 'full') { last.current = null; return; }
    const before = last.current;
    const next: Snapshot = {wires:new Map(), sources:new Map(), values:new Map()};
    last.current = next;
    root.querySelectorAll<SVGPathElement>('path[data-level]').forEach(path => {
      const key = path.getAttribute('d')!;
      const level = path.dataset.level!;
      next.wires.set(key,level);
      if (!before || before.wires.get(key) === level) return;
      const n = path.getTotalLength();
      if (+level >= 2 && n > 0) {
        path.animate([{strokeDasharray:n+' '+n, strokeDashoffset:n, opacity:.45},
          {strokeDasharray:n+' '+n, strokeDashoffset:0, opacity:1}], {duration:350,easing:'ease-out'});
      } else path.animate({opacity:[.4,1]},200);
    });
    root.querySelectorAll<HTMLInputElement>('input[type=radio]:checked').forEach(input => {
      next.sources.set(input.name,input);
      const prev = before?.sources.get(input.name);
      if (!prev || prev === input || !prev.isConnected) return;
      // Move only the painted dot, leaving both radio hit targets fixed.
      const dx = prev.offsetLeft-input.offsetLeft, dy = prev.offsetTop-input.offsetTop;
      input.animate([{translate:dx+'px '+dy+'px'},{translate:'0 0'}],
        {duration:250,easing:'cubic-bezier(.2,.72,.25,1)',pseudoElement:'::after'});
    });
    root.querySelectorAll<HTMLElement>('output,select').forEach(el => {
      const value = el instanceof HTMLSelectElement ? el.value : el.textContent ?? '';
      const old = before?.values.get(el);
      next.values.set(el,value);
      if (old === undefined || old === value) return;
      if (el.matches('.conflict')) {
        el.animate({translate:['0','-4px','4px','-2px','0']},290);
      } else {
        el.animate({boxShadow:['0 0 0 3px #2665ff55','0 0 0 0 #2665ff00']},430);
        el.firstElementChild?.matches('.clock-value') && el.firstElementChild.animate(
          {translate:['0 '+(Number(old)>Number(value)?'-65%':'65%'),'0 0'],opacity:[.3,1]},210);
      }
    });
  });
  return ref;
}
