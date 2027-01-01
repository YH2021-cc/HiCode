import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ClockOverrides, GuiState, RccConfig } from '../../../shared/types';

import F4ClockView from './F4ClockView';
import PeripheralClocks from './PeripheralClocks';
import './F1Clock.css';
import { useClockMotion } from '../clockMotion';

export type Props = {
  state: GuiState;
  onClock: (o: ClockOverrides) => Promise<void>;
  onHse: (hz: number) => Promise<void>;
  onRcc: (r: Partial<RccConfig>) => Promise<void>;
  onPeripheral: (id: string, mode: string, params: Record<string, unknown>) => Promise<void>;
};
export const mhz = (hz: number) => +(hz / 1e6).toFixed(6);
const defaultColors = ['#cfdae6', '#90a8c4', '#1976d8', '#099989'];
const pos = (left: number, top: number, width?: number) => ({ left, top, width });
export const row = (x: number, y: number, width: number) => pos(x, y - 12.5, width);
export function Frequency({
  value,
  save,
  label,
}: {
  value: number;
  save: (n: number) => void;
  label: string;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  return (
    <input
      type="number"
      step="any"
      aria-label={label}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') setDraft(String(value));
      }}
      onBlur={() => {
        if (+draft !== value) save(+draft);
        setDraft(String(value));
      }}
    />
  );
}

export function useClockDiagram(
  { state, onClock }: Props,
  patch: (p: ClockOverrides) => void,
  cl = false,
  height = 1086,
) {
  const diagram = useClockMotion();
  const { clock: c, clockOverrides: o, project, clockLimits: lim, rcc } = state;
  const view = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(1),
    [zoom, setZoom] = useState(0),
    [table, setTable] = useState(false);
  const [target, setTarget] = useState(String(mhz(c.hclk))),
    [lock, setLock] = useState(0),
    [msg, setMsg] = useState('');
  const [history, setHistory] = useState<ClockOverrides[]>([]);
  useEffect(() => {
    const el = view.current;
    if (!el) return;
    const resize = new ResizeObserver(() => setFit(Math.max(0.72, (el.clientWidth - 2) / 1514)));
    resize.observe(el);
    return () => resize.disconnect();
  }, [table]);
  useEffect(() => setTarget(String(mhz(c.hclk))), [c.hclk]);
  const scale = zoom || fit;
  const errors = state.diagnostics
    .filter((d) => d.severity === 'error' && d.code.startsWith('CLOCK'))
    .map((d) => d.message);
  if (lock && lock !== c.hclk) errors.push('HCLK 已锁定为 ' + mhz(lock) + ' MHz');
  const commit = (next: ClockOverrides) => {
    setHistory((h) => [...h.slice(-19), o]);
    setMsg('');
    void onClock(next);
  };
  const drawing = clockCanvas(state, patch, cl, height, diagram);
  const { canvas, colors, f4 } = drawing;
  const render = (solve: (value: number, repair?: boolean) => void) =>
    f4 ? (
      <F4ClockView
        state={state}
        height={height}
        canvas={canvas}
        solve={solve}
        target={target}
        setTarget={setTarget}
        lock={lock}
        setLock={setLock}
        errors={errors}
        message={msg}
        undo={
          history.length
            ? () => {
                void onClock(history.at(-1)!);
                setHistory(history.slice(0, -1));
                setMsg('');
              }
            : undefined
        }
        reset={() => {
          setLock(0);
          setTarget(String(mhz(lim.deviceMax)));
          commit({});
        }}
      />
    ) : (
      <div className="f1clock">
        <div className="f1bar">
          <button className="btn" onClick={() => setTable(!table)}>
            {table ? '返回时钟树' : '外设时钟'}
          </button>
          <b>HCLK</b>
          <input
            type="number"
            step="any"
            aria-label="目标 HCLK"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') solve(+target);
            }}
          />{' '}
          MHz
          <button className="btn primary" onClick={() => solve(+target)}>
            自动配置
          </button>
          <label>
            <input type="checkbox" checked={!!lock} onChange={() => setLock(lock ? 0 : c.hclk)} /> 锁定 HCLK
          </label>
          <button
            className="btn"
            disabled={!history.length}
            onClick={() => {
              void onClock(history.at(-1)!);
              setHistory(history.slice(0, -1));
              setMsg('');
            }}
          >
            撤销参数
          </button>
          <button
            className="btn"
            onClick={() => {
              setLock(0);
              setTarget(String(mhz(lim.deviceMax)));
              commit({});
            }}
          >
            恢复默认
          </button>
        </div>
        {table ? (
          <PeripheralClocks state={state} />
        ) : (
          <>
            <div className="f1bar">
              <b>{project.deviceName}</b>　MHz
              {['主时钟', '外设分支', '备用', '未启用'].map((t, j) => (
                <span key={t}>
                  <i style={{ color: colors[[2, 3, 1, 0][j]!] }}>━▶</i> {t}
                </span>
              ))}
              <button
                className="btn"
                style={{ marginLeft: 'auto' }}
                onClick={() => setZoom(Math.max(0.55, scale - 0.1))}
              >
                −
              </button>
              {Math.round(scale * 100)}%
              <button className="btn" onClick={() => setZoom(Math.min(2, scale + 0.1))}>
                ＋
              </button>
              <button className="btn" onClick={() => setZoom(0)}>
                适应宽度
              </button>
            </div>
            <div ref={view} className="f1scroll">
              <div style={{ width: 1514 * scale, height: height * scale, overflow: 'hidden' }}>
                {canvas(scale)}
              </div>
            </div>
          </>
        )}
        <div className="f1bar" role="status">
          <b style={{ color: errors.length || msg ? '#bf4829' : '#087c69' }}>
            {msg || errors.join(' · ') || '✓ 时钟配置有效'}
          </b>
          <span>
            HCLK {mhz(c.hclk)} · PCLK1 {mhz(c.pclk1)} · PCLK2 {mhz(c.pclk2)} MHz · Flash {c.flashLatency} WS
          </span>
          <button
            className="btn"
            disabled={!errors.length}
            onClick={() => solve(lock ? mhz(lock) : +target, true)}
          >
            解决时钟冲突
          </button>
        </div>
      </div>
    );
  return {
    commit,
    setMsg,
    setTarget,
    lock,
    render,
    ...drawing,
  };
}

export function clockCanvas(
  state: GuiState,
  patch: (p: ClockOverrides) => void,
  cl = false,
  height = 1086,
  diagram?: React.Ref<HTMLDivElement>,
) {
  const { project, rcc } = state;
  const f4 = /^STM32F[014]/.test(project.family);
  const colors = f4 ? defaultColors.map((_, i) => 'var(--wire-' + i + ')') : defaultColors;
  const hasLse = state.pins.some((p) => p.candidates.includes('RCC_OSC32_IN'));
  const pc9 = state.pins.find((pin) => pin.name === 'PC9');
  const pc9Busy = (!!pc9?.signal && pc9.signal !== 'I2S_CKIN') || (!!rcc.mco2 && rcc.mco2 !== 'none');
  const hseOff = rcc.hse === 'off';
  const labels: ReactNode[] = [],
    controls: ReactNode[] = [],
    blocks: ReactNode[] = [],
    dots: ReactNode[] = [];
  const lines: ReactNode[][] = [[], [], [], []];
  function line(d: string, k = 2, arrow = true) {
    const group = lines[k]!;
    group.push(
      <path
        key={group.length}
        data-level={k}
        d={d}
        stroke={colors[k]}
        strokeDasharray={f4 && k === 0 ? '4 5' : undefined}
        strokeWidth={k >= 2 ? 2.35 : 1.75}
        markerEnd={arrow ? 'url(#f1arr' + k + ')' : undefined}
      />,
    );
  }
  function run(x: number, y: number, r: number, k = 2) {
    line('M' + x + ' ' + y + 'H' + r, k, Math.abs(x - r) >= 10);
  }
  function joint(x: number, y: number, k = 2) {
    dots.push(<circle key={dots.length} cx={x} cy={y} r={3.7} fill={colors[k]} stroke="white" />);
  }
  function label(x: number, y: number, t: ReactNode, on = true) {
    labels.push(
      <span
        key={labels.length}
        className={!on ? 'off' : f4 && typeof t === 'string' && /Mux$/.test(t) ? 'f4-mux-title' : ''}
        style={pos(x, y)}
      >
        {t}
      </span>,
    );
  }
  function out(x: number, y: number, v: string | number, on = true, w = 74, bad = false) {
    controls.push(
      <output key={controls.length} style={row(x, y, w)} className={!on ? 'off' : bad ? 'conflict' : ''}>
        <span className="clock-value">{on ? (typeof v === 'string' ? v : mhz(v)) : '—'}</span>
      </output>,
    );
  }
  function disabledHint(id: string) {
    if(project.family.startsWith('STM32F0')){
      if(/^mco/i.test(id))return '请先在芯片配置的 RCC 中启用 MCO，并选择相应的输出源';
      if(id==='adcDiv')return '启用 ADC 并选择 PCLK 后可调节分频';
      if(id==='xtpre')return '选择可预分频的 PLL 输入源后可调节';
      return '请先在芯片配置中启用 '+id.toUpperCase();
    }
    if (/^mco/i.test(id)) return '请先在芯片配置的 RCC 中启用 ' + (id.includes('2') ? 'MCO2' : 'MCO1');
    if (id === 'q') return '启用 USB、SDIO 或 RNG 后可配置 PLLQ';
    if (id === 'rtcDiv') return 'RTC 选择 HSE 后可配置分频';
    if (id === 'RTC') return '请先在芯片配置中启用 RTC';
    if (id === 'lcdDiv' || id === 'saiR') return 'LCD-TFT 时钟未启用';
    if (/^sai|^i2s(Q|Div)/i.test(id)) return '对应的 SAI 时钟路径未启用';
    return '请在芯片配置中启用对应外设，并选择此时钟源';
  }
  function select(
    x: number,
    y: number,
    id: keyof ClockOverrides | 'mcoDiv' | 'mco2Div' | 'mcoPllDiv',
    values: readonly number[],
    current: number,
    on = true,
    prefix = '/',
    w = 64,
    save?: (v: number) => void,
  ) {
    controls.push(
      <select
        key={id}
        aria-label={id}
        title={f4 ? (!on ? disabledHint(id) : id + ' · ' + prefix + current) : id}
        style={row(x, y, w)}
        value={current}
        disabled={!on}
        onChange={(e) => (save ? save(+e.target.value) : patch({ [id]: +e.target.value }))}
      >
        {values.map((n) => (
          <option key={n} value={n}>
            {prefix}
            {cl && id === 'usbDiv' ? n * 2 : n}
          </option>
        ))}
      </select>,
    );
  }
  function mux(
    x: number,
    y: number,
    step: number,
    key: string,
    opts: string[],
    current: string,
    on: boolean,
    change: (v: string) => void,
    main = false,
  ) {
    blocks.push(
      <rect
        key={key}
        className={!on ? 'mux-off' : main ? 'mux-main' : 'mux-branch'}
        x={x - 16}
        y={y - 16}
        width="32"
        height={(opts.length - 1) * step + 32}
        rx="15"
        fill={!on ? '#f1f5f9' : main ? '#e1efff' : '#dcf6f1'}
        stroke={!on ? '#cfdae5' : main ? '#82b5ed' : '#7fcac2'}
      />,
    );
    opts.forEach((v, i) =>
      controls.push(
        <input
          key={key + v}
          type="radio"
          name={key}
          aria-label={key + ' ' + v}
          title={
            !f4
              ? v
              : v === 'external' && pc9Busy
                ? 'PC9 已占用，不能使用 I2S_CKIN'
                : !on
                  ? disabledHint(key)
                  : key + ' ← ' + v.toUpperCase()
          }
          className={main ? 'primary-dot' : ''}
          style={pos(x, y + i * step)}
          checked={on && current === v}
          disabled={
            !on ||
            (v === 'lse' && !hasLse) ||
            (v === 'external' && pc9Busy) ||
            (hseOff && ['hse', 'pll2', 'pll3', 'xt1'].includes(v.toLowerCase()))
          }
          onChange={() => change(v)}
        />,
      ),
    );
    return (v: string) => (!on ? 0 : current === v ? (main ? 2 : 3) : 1);
  }
  function zone(x: number, y: number, w: number, h: number, on: boolean) {
    blocks.push(
      <rect
        key={blocks.length}
        x={x}
        y={y}
        width={w}
        height={h}
        className={on ? 'pll-active' : 'pll-off'}
        rx={14}
        fill={on ? '#ecf5ff' : '#f5f8fc'}
        stroke={on ? '#c2ddf9' : '#e0e8f0'}
      />,
    );
  }
  const oscillator = (y: number) => {
    dots.push(
      <g className="osc-glyph" key={dots.length} transform={'translate(135 ' + y + ')'}>
        <rect x="-12" y="-13" width="24" height="26" rx="7" fill="#f1f7ff" stroke="#a8c9eb" />
        <path d="M-6 0q3 -10 6 0t6 0" stroke="#257acd" strokeWidth="1.8" />
      </g>,
    );
  };
  const canvas = (scale: number) => (
    <div ref={diagram} className="f1diagram" style={{ height, transform: 'scale(' + scale + ')' }}>
      <svg width="1514" height={height} fill="none" strokeLinejoin="round" strokeLinecap="round">
        <defs>
          {colors.map((color, j) => (
            <marker
              key={j}
              id={'f1arr' + j}
              markerWidth="10"
              markerHeight="10"
              refX="9"
              refY="5"
              orient="auto"
              markerUnits="userSpaceOnUse"
            >
              <path d="M1 1.5 Q0 0 2 0.9 L9 4.4 Q10 5 9 5.6 L2 9.1 Q0 10 1 8.5 L2.6 5Z" fill={color} />
            </marker>
          ))}
        </defs>
        {blocks}
        {lines.map((group, j) => (
          <g key={j}>{group}</g>
        ))}
        {dots}
      </svg>
      {labels}
      {controls}
    </div>
  );
  return {
    canvas, colors, f4,
    line,
    run,
    joint,
    label,
    out,
    select,
    mux,
    zone,
    oscillator,
    controls,
  };
}
