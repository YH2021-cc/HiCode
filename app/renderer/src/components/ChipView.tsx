import { useEffect, useMemo, useRef, useState } from 'react';
import type { GuiPin } from '../../../shared/types';

interface Props {
  pins: GuiPin[];
  deviceName?: string;
  packageName?: string;
  coreLabel?: string;
  clockHz?: number;
  selected: string | null;
  related: string[];
  onSelect: (name: string) => void;
  onAssign: (pin: string, signal: string | null) => void | Promise<void>;
  onPinConfig: (
    pin: string,
    patch: {
      extiLine?: number;
      extiMode?: 'interrupt' | 'event';
      extiEdge?: 'rising' | 'falling' | 'both';
    },
  ) => void;
  onLabel: (pin: string, label: string) => void;
}

const PIN_COLORS: Record<string, string> = {
  'gpio-in': '#2563eb',
  'gpio-out': '#16a34a',
  usart: '#06b6d4',
  spi: '#8b5cf6',
  i2c: '#ec4899',
  tim: '#f97316',
  adc: '#a855f7',
  dac: '#d946ef',
  can: '#ef4444',
  usb: '#6366f1',
  sdio: '#f43f5e',
  fsmc: '#a16207',
  eth: '#84cc16',
  rcc: '#f59e0b',
  sys: '#64748b',
  exti: '#eab308',
  analog: '#8b5cf6',
  af: '#f59e0b',
};

function pinColor(pin: GuiPin): string {
  return pin.signal || pin.extiMode ? 'var(--pin-assigned, #00c853)' : 'var(--pin-default, #cfd8e3)';
}


export default function ChipView({
  pins,
  deviceName,
  packageName,
  coreLabel,
  clockHz,
  selected,
  related,
  onSelect,
  onAssign,
  onPinConfig,
  onLabel,
}: Props) {
  const container = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 });
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<string[]>([]);
  const [menu, setMenu] = useState<{ pin: GuiPin; x: number; y: number } | null>(null);
  const [labelEdit, setLabelEdit] = useState<{ pin: GuiPin; x: number; y: number } | null>(null);
  const [labelText, setLabelText] = useState('');
  const [extiOpen, setExtiOpen] = useState(false);
  const [extiMode, setExtiMode] = useState<'interrupt' | 'event'>('interrupt');
  const [extiEdge, setExtiEdge] = useState<'rising' | 'falling' | 'both'>('rising');
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);

  const byPort = (ports: string[]) =>
    pins.filter((p) => ports.includes(p.port)).sort((a, b) => a.index - b.index);

  const left = byPort(['A', 'B']);
  const right = byPort(['E', 'F']);
  const top = byPort(['C', 'D']);
  const bottom = byPort(['G', 'H']);
  const ordered = [...pins].sort(
    (a, b) => a.port.localeCompare(b.port) || a.index - b.index,
  );
  const balanced =
    right.length === 0 || bottom.length === 0
      ? (() => {
          const size = Math.ceil(ordered.length / 4);
          return [
            ordered.slice(0, size),
            ordered.slice(size, size * 2),
            ordered.slice(size * 2, size * 3),
            ordered.slice(size * 3),
          ] as const;
        })()
      : null;
  const twoSided = /TSSOP|SSOP|SOIC|DIP|SO-/i.test(packageName ?? '');
  const half = Math.ceil(ordered.length / 2);
  const sides = twoSided
    ? { left: ordered.slice(0, half), top: [], right: ordered.slice(half), bottom: [] }
    : balanced
      ? { left: balanced[0], top: balanced[1], right: balanced[2], bottom: balanced[3] }
      : { left, top, right, bottom };

  const bga = /BGA|WLCSP/i.test(packageName ?? '');
  const maxSide = Math.max(sides.left.length, sides.right.length, sides.top.length, sides.bottom.length, 1);
  const bodySize = bga ? 500 : Math.min(760, Math.max(400, maxSide * 21 + 60));
  const BODY = { x: (1000 - bodySize) / 2, y: 450 - bodySize / 2, w: bodySize, h: bodySize };
  const PIN_THICK = bga ? 0 : Math.max(5, Math.min(17, (bodySize / maxSide) * 0.62));
  const PIN_LEN = bga ? 0 : Math.max(28, Math.min(52, PIN_THICK * 2.8));
  const pinFont = Math.max(5.2, Math.min(8.2, PIN_THICK * 0.58));

  const place = (list: GuiPin[], side: 'left' | 'right' | 'top' | 'bottom') => {
    const span = side === 'left' || side === 'right' ? BODY.h : BODY.w;
    const pitch = span / Math.max(list.length, 1);
    return list.map((pin, i) => {
      const offset = i * pitch + pitch / 2;
      if (side === 'left') {
        return {
          pin,
          x: BODY.x - PIN_LEN,
          y: BODY.y + offset - PIN_THICK / 2,
          w: PIN_LEN,
          h: PIN_THICK,
        };
      }
      if (side === 'right') {
        return {
          pin,
          x: BODY.x + BODY.w,
          y: BODY.y + offset - PIN_THICK / 2,
          w: PIN_LEN,
          h: PIN_THICK,
        };
      }
      if (side === 'top') {
        return {
          pin,
          x: BODY.x + offset - PIN_THICK / 2,
          y: BODY.y - PIN_LEN,
          w: PIN_THICK,
          h: PIN_LEN,
        };
      }
      return {
        pin,
        x: BODY.x + offset - PIN_THICK / 2,
        y: BODY.y + BODY.h,
        w: PIN_THICK,
        h: PIN_LEN,
      };
    });
  };

  const placed = useMemo(
    () => bga ? [] : [
      ...place(sides.left, 'left'),
      ...place(sides.right, 'right'),
      ...place(sides.top, 'top'),
      ...place(sides.bottom, 'bottom'),
    ],
    [pins, packageName, BODY.w, bga],
  );

  const bgaPlaced = useMemo(() => {
    if (!bga) return [];
    const cols = Math.ceil(Math.sqrt(pins.length));
    const rows = Math.ceil(pins.length / cols);
    const inset = 48;
    const gapX = (BODY.w - inset * 2) / Math.max(cols - 1, 1);
    const gapY = (BODY.h - inset * 2) / Math.max(rows - 1, 1);
    return pins.map((pin, index) => ({
      pin,
      cx: BODY.x + inset + (index % cols) * gapX,
      cy: BODY.y + inset + Math.floor(index / cols) * gapY,
      r: Math.max(2.4, Math.min(5.2, Math.min(gapX, gapY) * 0.28)),
    }));
  }, [pins, bga, BODY.w, BODY.h, BODY.x, BODY.y]);

  const unused = pins.filter((p) => !p.signal).length;
  const signalCounts = new Map<string, number>();
  for (const pin of pins) {
    if (pin.signal && !pin.signal.startsWith('GPIO_')) signalCounts.set(pin.signal, (signalCounts.get(pin.signal) ?? 0) + 1);
  }
  const conflictSignals = new Set([...signalCounts.entries()].filter(([, count]) => count > 1).map(([signal]) => signal));

  useEffect(() => {
    if (!query.trim()) {
      setHits([]);
      return;
    }
    const q = query.trim().toLowerCase();
    const matched = pins
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          (p.signal ?? '').toLowerCase().includes(q) ||
          (p.label ?? '').toLowerCase().includes(q),
      )
      .map((p) => p.name);
    setHits(matched);
  }, [query, pins]);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [menu]);

  useEffect(() => {
    if (hits.length === 0) return;
    const clearOutside = (event: MouseEvent) => {
      if ((event.target as Element | null)?.closest?.('.chip-search')) return;
      setHits([]);
    };
    window.addEventListener('mousedown', clearOutside);
    return () => window.removeEventListener('mousedown', clearOutside);
  }, [hits.length]);

  const onWheel = (event: React.WheelEvent<SVGSVGElement>) => {
    const factor = event.deltaY < 0 ? 1.12 : 0.89;
    setView((v) => ({ ...v, scale: Math.min(3, Math.max(0.6, v.scale * factor)) }));
  };

  const onPointerDown = (event: React.PointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) return;
    setHits([]);
    drag.current = { x: event.clientX, y: event.clientY, ox: view.x, oy: view.y };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* capture is best-effort; ignore if the pointer already ended */
    }
  };

  const onPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    const start = drag.current;
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    setView((v) => ({ ...v, x: start.ox + dx, y: start.oy + dy }));
  };

  const onPointerUp = () => {
    drag.current = null;
  };

  const position = (event: React.MouseEvent) => {
    const rect = container.current?.getBoundingClientRect();
    return {
      x: event.clientX - (rect?.left ?? 0),
      y: event.clientY - (rect?.top ?? 0),
    };
  };

  const openMenu = (event: React.MouseEvent, pin: GuiPin) => {
    event.stopPropagation();
    setHits([]);
    onSelect(pin.name);
    setMenu({ pin, ...position(event) });
    setExtiOpen(false);
    setExtiMode(pin.extiMode ?? 'interrupt');
    setExtiEdge(pin.extiEdge ?? 'rising');
    setLabelEdit(null);
  };

  const openLabel = (event: React.MouseEvent, pin: GuiPin) => {
    event.preventDefault();
    event.stopPropagation();
    onSelect(pin.name);
    setLabelText(pin.label ?? '');
    setLabelEdit({ pin, ...position(event) });
    setMenu(null);
  };

  const commitLabel = (clear = false) => {
    if (!labelEdit) return;
    onLabel(labelEdit.pin.name, clear ? '' : labelText.trim());
    setLabelEdit(null);
  };

  return (
    <div className="chip-view" ref={container}>
      <div className="chip-toolbar">
        <label className="chip-search">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <circle cx="11" cy="11" r="7" />
            <path d="M20 20l-3.6-3.6" />
          </svg>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索引脚或功能，如 PF10 / USART1_TX"
          />
        </label>
        <span className="chip-unused">
          Unused GPIOs: <b>{unused}</b> / {pins.length}
        </span>
        <div className="chip-zoom">
          <button
            className="btn"
            title="放大"
            onClick={() => setView((v) => ({ ...v, scale: Math.min(3, v.scale * 1.2) }))}
          >
            +
          </button>
          <span>{Math.round(view.scale * 100)}%</span>
          <button
            className="btn"
            title="缩小"
            onClick={() => setView((v) => ({ ...v, scale: Math.max(0.6, v.scale / 1.2) }))}
          >
            −
          </button>
        </div>
        <button className="btn" onClick={() => setView({ scale: 1, x: 0, y: 0 })}>
          重置视图
        </button>
      </div>

      <svg
        className="chip-svg"
        viewBox="0 0 1000 900"
        onWheel={onWheel}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerLeave={onPointerUp}
      >
        <g transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}>
          <rect x={BODY.x - 17} y={BODY.y - 17} width={BODY.w + 34} height={BODY.h + 34} rx="28" className="chip-shell" />
          <rect x={BODY.x} y={BODY.y} width={BODY.w} height={BODY.h} rx="18" className="chip-body" />
          <rect x={BODY.x + 8} y={BODY.y + 8} width={BODY.w - 16} height={BODY.h - 16} rx="13" className="chip-inner" />
          <rect x={BODY.x + 52} y={BODY.y + 72} width={BODY.w - 104} height={BODY.h - 144} rx="9" className="chip-core" />
          <circle cx={BODY.x + 28} cy={BODY.y + 28} r="4" className="chip-dot" />
          {!bga && (
          <>
          <g transform={`translate(${BODY.x + BODY.w / 2}, ${BODY.y + BODY.h / 2 - 72})`} className="chip-mark">
            <rect x="-17" y="-17" width="34" height="34" rx="9" />
            <rect x="-7" y="-7" width="14" height="14" rx="3" />
            <path d="M-10-20v-7M0-20v-7M10-20v-7M-10 20v7M0 20v7M10 20v7M-20-10h-7M-20 0h-7M-20 10h-7M20-10h7M20 0h7M20 10h7" />
          </g>
          <text x={BODY.x + BODY.w / 2} y={BODY.y + BODY.h / 2 - 12} className="chip-name">
            {deviceName ?? 'STM32'}
          </text>
          <text x={BODY.x + BODY.w / 2} y={BODY.y + BODY.h / 2 + 14} className="chip-package">
            {coreLabel ?? 'CORTEX-M3'} · {clockHz ? `${(clockHz / 1_000_000).toFixed(0)} MHz` : '—'}
          </text>
          <text x={BODY.x + BODY.w / 2} y={BODY.y + BODY.h / 2 + 32} className="chip-package">
            {packageName ?? 'Package'}
          </text>
          </>
          )}

          {!bga && placed.map(({ pin, x, y, w, h }) => {
            const hit = hits.includes(pin.name);
            const peripheralClass = pin.extiMode
              ? 'exti'
              : pin.mode === 'gpio-in'
                ? 'gpio-in'
                : pin.mode === 'gpio-out'
                  ? 'gpio-out'
                  : /^ADC/.test(pin.signal ?? '')
                    ? 'adc'
                    : /^DAC/.test(pin.signal ?? '')
                      ? 'dac'
                      : /^(USART|UART)/.test(pin.signal ?? '')
                        ? 'usart'
                        : /^(SPI|I2S)/.test(pin.signal ?? '')
                          ? 'spi'
                          : /^I2C/.test(pin.signal ?? '')
                            ? 'i2c'
                            : /^TIM/.test(pin.signal ?? '')
                              ? 'tim'
                              : /^CAN/.test(pin.signal ?? '')
                                ? 'can'
                                : /^USB/.test(pin.signal ?? '')
                                  ? 'usb'
                                  : /^SDIO/.test(pin.signal ?? '')
                                    ? 'sdio'
                                    : /^(FSMC|FMC)/.test(pin.signal ?? '')
                                      ? 'fsmc'
                                      : /^ETH/.test(pin.signal ?? '')
                                        ? 'eth'
                                        : /^RCC/.test(pin.signal ?? '')
                                          ? 'rcc'
                                          : /^SYS/.test(pin.signal ?? '')
                                            ? 'sys'
                                            : pin.mode === 'analog'
                                              ? 'analog'
                                              : 'af';
            const cls = [
              peripheralClass,
              'chip-pin',
              pin.mode,
              pin.extiMode ? 'exti' : '',
              pin.name === selected ? 'selected' : '',
              related.includes(pin.name) ? 'related' : '',
              hit ? 'hit' : '',
              pin.signal && conflictSignals.has(pin.signal) ? 'conflict' : '',
            ]
              .filter(Boolean)
              .join(' ');
            const vertical = w < h;
            const cx = x + w / 2;
            const cy = y + h / 2;
            const labelX = cx;
            const labelY = cy;
            const labelAnchor = 'middle';
            const signalName = pin.extiMode ? `EXTI${pin.index}` : pin.signal?.replace('_', '-') || (pin.mode === 'gpio-in' ? 'GPIO Input' : pin.mode === 'gpio-out' ? 'GPIO Output' : pin.mode === 'analog' ? 'Analog' : '');
            const functionText = pin.label || signalName || '';
            return (
              <g
                key={pin.name}
                className="chip-pin-group"
                onClick={(event) => openMenu(event, pin)}
                onContextMenu={(event) => openLabel(event, pin)}
                onPointerDown={(event) => event.stopPropagation()}
              >
                <rect
                  data-pin={pin.name}
                  x={x}
                  y={y}
                  width={w}
                  height={h}
                  rx={2}
                  className={cls}
                  style={{ fill: pinColor(pin) }}
                >
                  <title>{`${pin.name} · ${pin.signal ?? 'Reset_State'}${pin.label ? ` · ${pin.label}` : ''}`}</title>
                </rect>
                <text
                  x={labelX}
                  y={labelY}
                  className={`chip-pin-label ${hit ? 'hit' : ''} ${pin.signal || pin.extiMode ? 'assigned' : ''}`}
                  fontSize={pinFont}
                  textAnchor={labelAnchor}
                  dominantBaseline="central"
                  transform={vertical ? `rotate(-90 ${cx} ${cy})` : undefined}
                  pointerEvents="none"
                >
                  {pin.name}
                </text>
                {functionText && (() => {
                  const isTop = vertical && y < BODY.y;
                  const isBottom = vertical && y >= BODY.y + BODY.h;
                  const fx = vertical ? cx : x < BODY.x ? x - 7 : x + w + 7;
                  const fy = isTop ? y - 7 : isBottom ? y + h + 7 : cy;
                  const anchor = vertical ? (isTop ? 'start' : 'end') : x < BODY.x ? 'end' : 'start';
                  return (
                    <text
                      x={fx}
                      y={fy}
                      className="chip-pin-function"
                      textAnchor={anchor}
                      dominantBaseline="central"
                      transform={vertical ? `rotate(-90 ${fx} ${fy})` : undefined}
                      pointerEvents="none"
                    >
                      {functionText}
                    </text>
                  );
                })()}
              </g>
            );
          })}
          {bga && bgaPlaced.map(({ pin, cx, cy, r }) => {
            const hit = hits.includes(pin.name);
            const assigned = Boolean(pin.signal || pin.extiMode);
            return (
              <g key={pin.name} className="chip-ball-group" onClick={(event) => openMenu(event, pin)} onPointerDown={(event) => event.stopPropagation()}>
                <circle data-pin={pin.name} cx={cx} cy={cy} r={r} className={`chip-ball ${assigned ? 'assigned' : ''} ${pin.name === selected ? 'selected' : ''} ${hit ? 'hit' : ''}`}>
                  <title>{`${pin.name} · ${pin.signal ?? 'Reset_State'}`}</title>
                </circle>
                <text x={cx} y={cy + r + 5} className={`chip-ball-label ${assigned ? 'assigned' : ''} ${pin.name === selected ? 'selected' : ''} ${hit ? 'hit' : ''}`} fontSize={Math.max(6, Math.min(8, r * 1.4))} textAnchor="middle">{pin.name}</text>
              </g>
            );
          })}
        </g>
      </svg>

      {menu && (
        <div
          className="pin-menu"
          style={{ left: Math.min(menu.x, (container.current?.clientWidth ?? 800) - 190), top: menu.y }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <div className="pin-menu-head">{menu.pin.name}</div>
          <button
            className={!menu.pin.signal ? 'active' : ''}
            onClick={() => {
              onAssign(menu.pin.name, null);
              onPinConfig(menu.pin.name, { extiLine: undefined, extiMode: undefined, extiEdge: undefined });
              setMenu(null);
            }}
          >
            Reset_State
          </button>
          {menu.pin.candidates.map((signal) => (
            <button
              key={signal}
              className={menu.pin.signal === signal ? 'active' : ''}
              onClick={() => {
                onAssign(menu.pin.name, signal);
                if (menu.pin.extiLine !== undefined) onPinConfig(menu.pin.name, { extiLine: undefined, extiMode: undefined, extiEdge: undefined });
                setMenu(null);
              }}
            >
              {signal}
            </button>
          ))}
          <div className="pin-menu-exti">
            <button className={menu.pin.extiMode ? 'active' : ''} onClick={() => setExtiOpen((v) => !v)}>
              EXTI {menu.pin.extiMode ? `· ${menu.pin.extiMode}` : 'Interrupt / Event'}
            </button>
            {extiOpen && (
              <div className="pin-exti-form">
                <label>Mode
                  <select value={extiMode} onChange={(e) => setExtiMode(e.target.value as 'interrupt' | 'event')}>
                    <option value="interrupt">Interrupt</option>
                    <option value="event">Event</option>
                  </select>
                </label>
                <label>Edge
                  <select value={extiEdge} onChange={(e) => setExtiEdge(e.target.value as 'rising' | 'falling' | 'both')}>
                    <option value="rising">Rising</option>
                    <option value="falling">Falling</option>
                    <option value="both">Both</option>
                  </select>
                </label>
                <button className="btn primary" onClick={async () => {
                  if (!menu.pin.signal) await onAssign(menu.pin.name, 'GPIO_Input');
                  onPinConfig(menu.pin.name, { extiLine: menu.pin.index, extiMode, extiEdge });
                  setMenu(null);
                }}>应用 EXTI{menu.pin.index}</button>
              </div>
            )}
          </div>
        </div>
      )}

      {labelEdit && (
        <div
          className="pin-menu label-menu"
          style={{ left: Math.min(labelEdit.x, (container.current?.clientWidth ?? 800) - 240), top: labelEdit.y }}
          onMouseDown={(e) => e.stopPropagation()}
        >
          <div className="pin-menu-head">{labelEdit.pin.name} · 标签</div>
          {labelEdit.pin.signal ? (
            <>
              <input
                value={labelText}
                onChange={(e) => setLabelText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitLabel();
                  }
                }}
                placeholder="例如 LED / KEY"
                autoFocus
              />
              <div className="label-actions">
                <button className="btn primary" onClick={() => commitLabel()}>
                  保存
                </button>
                <button className="btn" onClick={() => commitLabel(true)}>
                  清除
                </button>
                <button className="btn" onClick={() => setLabelEdit(null)}>
                  取消
                </button>
              </div>
            </>
          ) : (
            <p className="hint">请先为引脚分配功能，再设置标签。</p>
          )}
        </div>
      )}
    </div>
  );
}
