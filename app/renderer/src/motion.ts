// One moving background per selection group. Only paint during a change so
// normal scrolling, resizing and reflow never need a position cache.
import { slideContent } from './transitions';
import { motion } from './motionMode';
const groups = [
  '.workbench .scroll.table', '.motion-modes', '.pm-tree', '.usb-topics', '.links .wrap', '.config-tabs', '.pinout-tree', '.pin-options', '.tabs', '.seg', '.uart-tabs',
  '.frtos-tabs', '.route-tabs', '.rtc-nav', '.dcmi-tabs', '.f1-rcc nav',
  '.can-param-nav', '.lvgl-nav', '.lvgl-seg', '.pm-nav', '.pm-options',
  '.pm-structure-modes', '.code-tabs', '.clock-v2-tabs', '.dropdown-list',
].join(',');
const active = '.on,.sel,.active,.current,.chosen,.selected,[data-selected=true],[aria-pressed=true],[aria-selected=true]';
const running = new WeakMap<HTMLElement, { target: HTMLElement; frame: number }>();

function container(item: HTMLElement) {
  if (item.matches('.packline,.cols.line,.can-filter-item')) return item.parentElement;
  if (item.matches('.frtos-table tr')) return item.closest<HTMLElement>('.frtos-table-wrap');
  if (item.matches('.route-line') && item.querySelector('.route-name')) return item.parentElement;
  if (!item.matches('button,.item,.ps-node')) return null;
  return item.parentElement?.closest<HTMLElement>(groups);
}

function move(group: HTMLElement, from: HTMLElement, to: HTMLElement) {
  const prev = running.get(group);
  if (motion.mode !== 'full' || prev?.target === to || (!prev && from === to)) return;
  if (!to.offsetWidth || !from.offsetWidth) return;
  const line = group.matches('.config-header .config-tabs,.pin-panel .tabs,.ref-ui .tabs');
  const inset = group.matches('.config-header .config-tabs') ? 7 : 0;
  const outer = group.getBoundingClientRect();
  // Ignore the small transient press scale when measuring a destination.
  const visibleHeight = group.clientHeight;
  const position = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    const x = r.left + (r.width - el.offsetWidth) / 2;
    const y = r.top + (r.height - el.offsetHeight) / 2;
    const left = x - outer.left - group.clientLeft + group.scrollLeft + inset;
    let localY = (line ? y + el.offsetHeight - 2 : y) - outer.top - group.clientTop;
    if (el === from && !line) localY = Math.max(-r.height, Math.min(visibleHeight, localY));
    const top = localY + group.scrollTop;
    group.style.setProperty('--slide-x', left + 'px');
    group.style.setProperty('--slide-y', top + 'px');
    group.style.setProperty('--slide-w', (el.offsetWidth - inset * 2) + 'px');
    group.style.setProperty('--slide-h', (line ? (inset ? 3 : 2) : el.offsetHeight) + 'px');
  };
  if (prev) {
    cancelAnimationFrame(prev.frame);
    prev.target.removeAttribute('data-slide-target');
  } else {
    group.dataset.slide = line ? 'line' : group.matches('.pinout-tree,.route-grid') ? 'rail'
      : group.matches('.seg,.lvgl-seg') ? 'pill' : 'fill';
    position(from);
    // Commit the starting geometry before setting the destination.
    void getComputedStyle(group, '::before').transform;
    if (!inset) group.dataset.glide = '';
  }
  to.dataset.slideTarget = '';
  // Wait for real animation frames. Mounting a clock tree can delay paint
  // past a wall-clock timeout, especially on the first visit.
  const glideState = {target: to, frame: 0};
  running.set(group, glideState);
  let start: number | undefined;
  function finish(time: number) {
    start ??= time;
    if (group.isConnected && time - start < 340 && motion.mode === 'full') {
      glideState.frame = requestAnimationFrame(finish);
      return;
    }
    cleanup();
  }
  function cleanup() {
    group.removeAttribute('data-glide');
    group.removeAttribute('data-slide');
    to.removeAttribute('data-slide-target');
    for (const axis of ['x','y','w','h']) group.style.removeProperty('--slide-' + axis);
    running.delete(group);
  }
  if (inset) {
    // A first clock-tree layout can block the renderer for several hundred ms.
    // Advance the underline by painted frames, capping any single long gap.
    // Read its live position so a second click reverses without a jump.
    const x = parseFloat(group.style.getPropertyValue('--slide-x'));
    const width = parseFloat(group.style.getPropertyValue('--slide-w'));
    const gap = to.offsetWidth - 2 * inset - width;
    const r = to.getBoundingClientRect();
    const dx = r.left + (r.width - to.offsetWidth) / 2 - outer.left + inset - x;
    let last = performance.now(), elapsed = 0;
    const glide = (now: number) => {
      elapsed += Math.max(0, Math.min(34, now - last));
      last = now;
      const t = Math.min(1, elapsed / 285);
      const progress = t * t * (3 - 2 * t);
      group.style.setProperty('--slide-x', (x + dx * progress) + 'px');
      group.style.setProperty('--slide-w', (width + gap * progress) + 'px');
      if (t < 1 && group.isConnected && motion.mode === 'full') glideState.frame = requestAnimationFrame(glide);
      else cleanup();
    };
    glideState.frame = requestAnimationFrame(glide);
  } else {
    position(to);
    glideState.frame = requestAnimationFrame(finish);
  }
}

// React commits the outgoing and incoming selection together, including
// changes made via keyboard, pin assignment or an asynchronous project update.
const observer = new MutationObserver(records => {
  if (motion.mode !== 'full') return;
  const changes = new Map<HTMLElement, {from?: HTMLElement; to?: HTMLElement}>();
  for (const record of records) {
    const el = record.target;
    if (!(el instanceof HTMLElement) || !el.isConnected) continue;
    const was = record.attributeName === 'class'
      ? /(?:^|\s)(?:on|sel|active|current|chosen|selected)(?:\s|$)/.test(record.oldValue ?? '')
      : record.oldValue === 'true';
    const now = el.matches(active);
    if (was === now) continue;
    const group = container(el);
    if (!group) continue;
    const pair = changes.get(group) ?? {};
    pair[now ? 'to' : 'from'] = el;
    changes.set(group,pair);
  }
  for (const [group,{from,to}] of changes) {
    if (from && to) { move(group,from,to); slideContent(group,from,to); }
  }
});
observer.observe(document.body, {
  subtree:true, attributeOldValue:true, attributeFilter:['class','data-selected','aria-pressed','aria-selected'],
});

// The menu selection only commits on click. Keep its check mark separate
// from the preview that follows pointer and keyboard navigation.
function preview(event: Event) {
  if (!(event.target instanceof Element)) return;
  const option = event.target.closest<HTMLElement>('.dropdown-item');
  const list = option?.parentElement;
  if (!option || !list) return;
  const selected = list.querySelector<HTMLElement>('.dropdown-item.active');
  const current = running.get(list)?.target ?? list.querySelector<HTMLElement>('[data-preview]') ?? selected;
  if (current === option) return;
  current?.removeAttribute('data-preview');
  option.dataset.preview = '';
  if (current) move(list,current,option);
}
document.addEventListener('pointerover', preview);
document.addEventListener('focusin', preview);
document.addEventListener('pointerout', e => {
  if (!(e.target instanceof Element)) return;
  const list = e.target.closest<HTMLElement>('.dropdown-list');
  if (!list || (e.relatedTarget instanceof Node && list.contains(e.relatedTarget))) return;
  const prev = list.querySelector<HTMLElement>('[data-preview]');
  const selected = list.querySelector<HTMLElement>('.active');
  prev?.removeAttribute('data-preview');
  if (prev && selected) move(list,prev,selected);
});

const presses = new WeakMap<Element, Animation>();
document.addEventListener('click', e => {
  if (motion.mode !== 'full' || !(e.target instanceof Element)) return;
  const el = e.target.closest('button,summary,[role=button],[role=switch],input[type=checkbox],input[type=radio],.ps-node,.route-name,.frtos-table tbody tr');
  if (!el || el.matches(':disabled,[aria-disabled=true]')) return;
  presses.get(el)?.cancel();
  const scale = el.clientWidth > 180 ? ['.984','1.006','1'] : ['.93','1.035','1'];
  // Let the click handler measure the unscaled control for portal positioning.
  requestAnimationFrame(() => {
    if (el.isConnected) presses.set(el,el.animate({scale}, {duration:260,easing:'cubic-bezier(.2,.72,.3,1)'}));
  });
},true);
