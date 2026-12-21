import { motion } from './motionMode';

// React removes the actual interactive element immediately. A short-lived,
// inert copy lets the last painted frame fade out without delaying a click.
export function exitMotion(node: HTMLElement | null) {
  if (!node) return;
  return () => {
    const parent = node.parentElement;
    if (!parent || motion.mode !== 'full' || !node.isConnected) return;
    const copy = node.cloneNode(true) as HTMLElement;
    copy.inert = true;
    copy.setAttribute('aria-hidden','true');
    copy.dataset.leaving = '';
    copy.querySelectorAll('[id],[name]').forEach(el => {
      el.removeAttribute('id');
      el.removeAttribute('name');
    });
    if (node.matches('.recent-entry')) {
      const {left,top,width,height} = node.getBoundingClientRect();
      Object.assign(copy.style,{position:'fixed',margin:0,left:left+'px',top:top+'px',width:width+'px',height:height+'px'});
    }
    const list = copy.querySelector('.dropdown-list,.property-editor');
    const top = node.querySelector('.dropdown-list,.property-editor')?.scrollTop ?? 0;
    queueMicrotask(() => {
      if (node.isConnected || !parent.isConnected) return;
      parent.append(copy);
      if (list) list.scrollTop = top;
      const editor = node.matches('.editor');
      const frames = editor ? [{opacity:1,translate:'0 0'},{opacity:0,translate:'30px 0'}]
        : [{opacity:1,scale:1},{opacity:0,scale:.975}];
      const anim = copy.animate(frames,{duration:editor ? 185 : 145, easing:'ease-in',fill:'forwards'});
      anim.finished.then(()=>copy.remove(),()=>copy.remove());
    });
  };
}

const containers = '.recent-list,.rows,.tree-items,.property-fields,.frtos-table tbody,.route-grid,.frtos2-rows,.lvgl-card,.toast-stack,.dropdown-list,.pm-tree';
const heights = new WeakMap<Element,number>();
const last = new WeakMap<Element,Map<Element,number>>();
function arrange(parent: Element, animate: boolean) {
  const prev = last.get(parent);
  const next = new Map<Element,number>();
  last.set(parent,next);
  if (!parent.isConnected || motion.mode !== 'full') return;
  if (parent.matches('.property-fields,.frtos2-rows,.route-grid,.frtos-table tbody')) {
    const height = parent.getBoundingClientRect().height;
    const from = heights.get(parent);
    heights.set(parent,height);
    if (animate && from && height && from !== height) {
      parent.animate([{height:from+'px',overflow:'clip'},{height:height+'px',overflow:'clip'}],
        {duration:215,easing:'ease-out'});
    }
  }
  for (const child of parent.children) {
    if (!(child instanceof HTMLElement) || child.dataset.leaving !== undefined) continue;
    const y = child.offsetTop;
    next.set(child,y);
    if (!animate || !prev) continue;
    const old = prev.get(child);
    if (old !== undefined && old !== y) {
      child.animate([{translate:'0 '+(old-y)+'px'},{translate:'0 0'}],{duration:210,easing:'ease-out'});
    } else if (old === undefined && !child.matches('.toast')) {
      child.animate([{opacity:0,translate:'0 6px'},{opacity:1,translate:'0 0'}],190);
    }
  }
}

function flashPin(pin: SVGElement, conflict: boolean, delay: number) {
  const land = pin.querySelector('.land');
  if (!land) return;
  const color = conflict ? '#ef374e' : pin.dataset.picked === 'true' ? '#2864ff' : '#00ac89';
  land.animate([{filter:'drop-shadow(0 0 0 transparent)'},{filter:'drop-shadow(0 0 6px '+color+')',stroke:color,strokeWidth:2.6},{filter:'drop-shadow(0 0 0 transparent)'}],
    {duration:390,delay,iterations:conflict?2:1});
}

const observer = new MutationObserver(records => {
  if (motion.mode !== 'full') return;
  const lists = new Set<Element>(), pins = new Set<SVGElement>();
  for (const r of records) {
    const el = r.target;
    if (!(el instanceof Element) || !el.isConnected || el.closest('[data-leaving]')) continue;
    if (r.type === 'attributes') {
      if (el instanceof SVGElement && el.matches('.lead') && (r.attributeName==='data-signal' || el.getAttribute(r.attributeName!)==='true')) pins.add(el);
      continue;
    }
    if (el.matches(containers)) lists.add(el);
    for (const child of r.addedNodes) {
      if (!(child instanceof HTMLElement) || child.hasAttribute('data-leaving')) continue;
      if (child.matches(containers)) arrange(child,false);
      child.querySelectorAll(containers).forEach(c=>arrange(c,false));
      if (child.matches('.conflict-dialog') || child.querySelector('.conflict-dialog')) {
        const affected = new Set(child.textContent?.match(/P[A-K]\d{1,2}/g));
        document.querySelectorAll<SVGElement>('.canvas [data-pin]').forEach(pin=>{
          if (affected.has(pin.dataset.pin!)) flashPin(pin,true,0);
        });
      }
    }
  }
  lists.forEach(list=>arrange(list,true));
  let n=0;
  pins.forEach(pin=>flashPin(pin,pin.dataset.conflict==='true',Math.min(n++*35,180)));
});
observer.observe(document.body,{subtree:true,childList:true,attributeFilter:['data-signal','data-picked','data-conflict']});

export function slideContent(group: HTMLElement, from: HTMLElement, to: HTMLElement) {
  const step = from.compareDocumentPosition(to) & Node.DOCUMENT_POSITION_FOLLOWING ? 1 : -1;
  const panel = group.matches('.config-header .config-tabs') ? document.querySelector('.config-body')
    : group.matches('.pm-nav') ? group.closest('.project-manager,.pm-side')?.parentElement?.querySelector('.pm-main')
    : group.closest('.property-editor')?.querySelector('.uart-pane,.adc-params,.route-grid,.frtos-pane,.rtc-panel,.lvgl-main,.can-param-detail,.usb-guide');
  if (!panel || panel.contains(group)) return;
  panel.animate([{opacity:.45,translate:step*14+'px 0'},{opacity:1,translate:'0 0'}],
    {duration:240,easing:'cubic-bezier(.22,.72,.24,1)'});
}
