import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { GuiState } from '../../../shared/types';
import PeripheralClocks from './PeripheralClocks';
import './F4ClockView.css';

type ViewProps = {
  state: GuiState;
  height: number;
  canvas: (scale: number) => ReactNode;
  solve: (value: number, repair?: boolean) => void;
  target: string;
  setTarget: (v: string) => void;
  lock: number;
  setLock: (value: number) => void;
  errors: string[];
  message: string;
  undo?: () => void;
  reset: () => void;
};
const icons = {
  chip: 'M5 5h14v14H5z M9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3 M9 9h6v6H9z',
  table: 'M3 4h18v16H3zM3 9h18M3 14h18M10 9v11',
  tree: 'M4 4h6v5H4zM14 15h6v5h-6zM14 4h6v5h-6zM10 6h4M7 9v8h7',
  undo: 'M8 4 3 9l5 5M3 9h11a6 6 0 1 1 0 12h-3',
  reset: 'M4 4v6h6M4 10a8.5 8.5 0 1 1 1 7',
  fit: 'M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5',
  width: 'M3 4v16M21 4v16M6 12h12M9 9l-3 3 3 3m6-6 3 3-3 3',
  plus: 'M5 12h14M12 5v14',
  minus: 'M5 12h14',
  check: 'M4 12l5 5L20 6',
  warn: 'M12 7v6m0 4v.1',
  auto: 'M3 19 14 8l3 3L6 22zM7 4v5M4.5 6.5h5M18 2v4m-2-2h4M19 15v5m-2.5-2.5h5',
};
function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={icons[name]} />
    </svg>
  );
}

const width = 1514;
const mhz = (v: number) => +(v / 1e6).toFixed(6);
type Zoom = 'width' | 'fit' | number;
export default function F4ClockView({
  state,
  height,
  canvas,
  solve,
  target,
  setTarget,
  lock,
  setLock,
  errors,
  message,
  undo,
  reset,
}: ViewProps) {
  const { clock: c, project } = state;
  const [table, setTable] = useState(false);
  const [zoom, setZoom] = useState<Zoom>('width');
  const [size, setSize] = useState({ w: width, h: height });
  const view = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; id: number } | undefined>(undefined);
  const anchor = useRef<{ x: number; y: number; left: number; top: number } | undefined>(undefined);
  const scale =
    typeof zoom === 'number' ? zoom : Math.min(size.w / width, zoom === 'fit' ? size.h / height : Infinity);
  useLayoutEffect(() => {
    const el = view.current;
    if (!el) return;
    const measure = () => {
      if (el.clientWidth && el.clientHeight) setSize({ w: el.clientWidth, h: el.clientHeight });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, [table]);
  function changeZoom(next: Zoom, left = size.w / 2, top = size.h / 2) {
    const el = view.current;
    if (!el) return;
    if (typeof next === 'number') next = Math.min(2.5, Math.max(0.3, Math.round(next * 100) / 100));
    if (next === zoom) return;
    const rect = el.firstElementChild!.getBoundingClientRect();
    const port = el.getBoundingClientRect();
    anchor.current = {
      x: (port.left + left - rect.left) / scale,
      y: (port.top + top - rect.top) / scale,
      left,
      top,
    };
    setZoom(next);
  }
  useLayoutEffect(() => {
    const el = view.current,
      point = anchor.current;
    if (!el || !point) return;
    el.scrollLeft = point.x * scale - point.left;
    el.scrollTop = point.y * scale - point.top;
    anchor.current = undefined;
  }, [zoom, scale]);
  useLayoutEffect(() => {
    const el = view.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      changeZoom(scale * (e.deltaY < 0 ? 1.12 : 1 / 1.12), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [scale, zoom, table]);
  const sysSource=state.clockOverrides.sysSource??(c.source==='HSI48'?'HSI48':'PLL');
  const issue = message || errors.join(' · ');
  const tool = (name: keyof typeof icons, title: string, action?: () => void, selected = false) => (
    <button
      className="f4-tool"
      aria-label={title}
      key={name}
      title={title}
      disabled={!action}
      data-selected={selected}
      onClick={action}
    >
      <Icon name={name} />
    </button>
  );
  return (
    <div className="f4-view">
      <div className="f4-top">
        <strong className="f4-device">
          <Icon name="chip" />
          {project.deviceName}
        </strong>
        <button onClick={() => setTable(!table)} className="f4-btn">
          <Icon name={table ? 'tree' : 'table'} />
          {table ? '返回时钟树' : '外设时钟'}
        </button>
        <div className="f4-group">
          <label className="f4-target">
            HCLK
            <input
              type="number"
              step="any"
              aria-label="目标 HCLK"
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') solve(+target);
                if (e.key === 'Escape') setTarget(String(mhz(c.hclk)));
              }}
            />
            MHz
          </label>
          <button className="f4-btn f4-primary" onClick={() => solve(+target)}>
            <Icon name="auto" />
            自动配置
          </button>
          <label className="f4-lock">
            <input type="checkbox" checked={!!lock} onChange={() => setLock(lock ? 0 : c.hclk)} />
            锁定 HCLK
          </label>
        </div>
        <div className="f4-group">
          {tool('undo', '撤销参数', undo)}
          {tool('reset', '恢复默认', reset)}
        </div>
        {!table && (
          <div className="f4-group f4-zoom">
            {tool('minus', '缩小', () => changeZoom(scale - 0.1))}
            <button className="f4-percent" title="原始大小" onClick={() => changeZoom(1)}>
              {Math.round(scale * 100)}%
            </button>
            {tool('plus', '放大', () => changeZoom(scale + 0.1))}
            {tool('width', '适应宽度', () => changeZoom('width'), zoom === 'width')}
            {tool('fit', '显示完整时钟树', () => changeZoom('fit'), zoom === 'fit')}
          </div>
        )}
      </div>
      {table ? (
        <PeripheralClocks state={state} />
      ) : (
        <>
          <div className="f4-sub">
            <div className="f4-route">
              {sysSource === 'PLL'
                ? c.source + '  →  PLL'
                : sysSource}
              　→　SYSCLK <b>{mhz(c.sysclk)} MHz</b>
            </div>
            <div className="f4-legend">
              {['主时钟', '外设分支', '备用', '未启用'].map((text, i) => (
                <span key={text}>
                  <i style={{ background: 'var(--wire-' + (i === 0 ? 2 : i === 1 ? 3 : 3 - i) + ')' }} />
                  {text}
                </span>
              ))}
            </div>
            <span className="f4-help">拖动画布 · Ctrl + 滚轮缩放</span>
          </div>
          <div
            className="f4-port"
            ref={view}
            onPointerDown={(e) => {
              if (e.button !== 0 || (e.target as Element).closest('input,select,button,label')) return;
              const el = e.currentTarget;
              el.setPointerCapture(e.pointerId);
              drag.current = { x: e.clientX + el.scrollLeft, y: e.clientY + el.scrollTop, id: e.pointerId };
            }}
            onPointerMove={(e) => {
              if (drag.current?.id !== e.pointerId) return;
              e.currentTarget.scrollTo(drag.current.x - e.clientX, drag.current.y - e.clientY);
            }}
            onLostPointerCapture={() => {
              drag.current = undefined;
            }}
          >
            <div style={{ width: width * scale, height: height * scale, overflow: 'hidden', margin: 'auto' }}>
              {canvas(scale)}
            </div>
          </div>
        </>
      )}
      <div className="f1bar f4-status" role="status">
        <strong data-error={!!issue} title={issue}>
          <Icon name={issue ? 'warn' : 'check'} />
          <span>{issue || '时钟配置有效'}</span>
        </strong>
        <div className="f4-metrics">
          {[
            ['HCLK', c.hclk],
            ...(project.family.startsWith('STM32F0')
              ? [['PCLK', c.pclk1]]
              : [['PCLK1', c.pclk1], ['PCLK2', c.pclk2]]),
          ].map(([id, hz]) => (
            <span key={id}>
              {id} <b>{mhz(Number(hz))}</b> MHz
            </span>
          ))}
          <span>
            Flash <b>{c.flashLatency}</b> WS
          </span>
        </div>
        {errors.length > 0 && (
          <button className="f4-btn" onClick={() => solve(lock ? mhz(lock) : +target, true)}>
            解决时钟冲突
          </button>
        )}
      </div>
    </div>
  );
}
