import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ClockOverrides, GuiState, RccConfig } from '../../../shared/types';
import { f1Ahb, f1Apb, f1Aux, f1Pre, f1Profile, f1Target } from '../../../../src/solver/f1Profile';
import PeripheralClocks from './PeripheralClocks';
import './F1Clock.css';

type Props = {
  state: GuiState;
  onClock: (o: ClockOverrides) => Promise<void>;
  onHse: (hz: number) => Promise<void>;
  onRcc: (r: Partial<RccConfig>) => Promise<void>;
  onPeripheral: (id: string, mode: string, params: Record<string, unknown>) => Promise<void>;
};
const mhz = (hz: number) => +(hz / 1e6).toFixed(6);
const colors = ['#cfdae6', '#90a8c4', '#1976d8', '#099989'];
const pos = (left: number, top: number, width?: number) => ({ left, top, width });
const row = (x: number, y: number, width: number) => pos(x, y - 12.5, width);
function Frequency({ value, save, label }: { value: number; save: (n: number) => void; label: string }) {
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

export function F1Rcc({ state, onRcc }: Pick<Props, 'state' | 'onRcc'>) {
  const r = state.rcc;
  return (
    <div className="f1-rcc">
      <div className="cfg-head">
        <strong>RCC</strong>
        <span className="badge">System Core</span>
      </div>
      <label>
        HSE 外部高速时钟
        <select value={r.hse} onChange={(e) => void onRcc({ hse: e.target.value as RccConfig['hse'] })}>
          <option value="on">外部晶振</option>
          <option value="bypass">外部旁路</option>
        </select>
      </label>
      {(['lse', 'lsi', 'css', 'mco'] as const).map((k, i) => (
        <label key={k}>
          {['LSE 外部低速晶振', 'LSI 内部低速时钟', 'CSS 时钟安全系统', 'MCO 时钟输出 · PA8'][i]}
          <input
            type="checkbox"
            checked={k === 'mco' ? r.mco !== 'none' : !!r[k]}
            onChange={(e) =>
              void onRcc(k === 'mco' ? { mco: e.target.checked ? 'hsi' : 'none' } : { [k]: e.target.checked })
            }
          />
        </label>
      ))}
      <p>启用 MCO 后，在时钟树选择输出源。RTC 与 IWDG 使用的低速时钟由外设初始化。</p>
    </div>
  );
}

export default function F1Clock({ state, onClock, onHse, onRcc, onPeripheral }: Props) {
  const { clock: c, clockOverrides: o, project, clockLimits: lim, rcc } = state;
  const profile = f1Profile(project.deviceName);
  const { cl, usb: hasUsb, pre, mul } = profile;
  const hseMin = rcc.hse === 'bypass' ? 1 : profile.hseMin;
  const hseMax = rcc.hse === 'bypass' ? profile.bypassMax : profile.hseMax;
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
  const active = (id: string) =>
    (id === 'FSMC' &&
      Object.entries(state.objectConfigs).some(
        ([key, cfg]) => key.startsWith('FSMC_') && cfg.mode === 'Enabled',
      )) ||
    !!state.objectConfigs[id]?.mode ||
    state.peripherals.some((p) => p.instance === id && p.active);
  const exists = (id: string) => state.peripherals.some((p) => p.instance === id) || active(id);
  const usb = hasUsb && (active('USB') || active('USB_OTG_FS')),
    adc = ['ADC', 'ADC1', 'ADC2', 'ADC3'].some(active);
  const rtc = active('RTC'),
    wd = active('IWDG'),
    mco = rcc.mco !== 'none';
  const rtcCfg = state.objectConfigs.RTC;
  const rtcSrc = String(rtcCfg?.params?.clockSource ?? 'lse');
  const sys = o.sysSource ?? 'PLL',
    src = c.source === 'HSI' ? 'HSI' : 'HSE',
    pd = o.prediv1Source ?? 'HSE';
  const ext = c.hseHz ?? 8e6,
    pll = c.inputHz * c.pllN,
    div = o.usbDiv ?? c.usbDiv ?? 1.5;
  const pd2 = o.pll3Prediv2 ?? (cl ? Math.max(1, Math.ceil(ext / 5e6)) : 1),
    m2 = o.pll2Mul ?? 8,
    m3 = o.pll3Mul ?? 16;
  const pll2 = (ext / pd2) * m2,
    pll3 = (ext / pd2) * m3;
  const aux2 = cl && ((src === 'HSE' && pd === 'PLL2') || rcc.mco === 'pll2');
  const aux3 =
    cl &&
    (rcc.mco.startsWith('pll3') ||
      [2, 3].some((i) => active('I2S' + i) && (i === 2 ? o.i2s2Source : o.i2s3Source) === 'pll3'));
  const adcDiv = o.adcDiv ?? c.adcDiv ?? 6,
    tick = o.tickDiv ?? 1;
  const errors = state.diagnostics
    .filter((d) => d.severity === 'error' && d.code.startsWith('CLOCK'))
    .map((d) => d.message);
  if (lock && lock !== c.hclk) errors.push('HCLK 已锁定为 ' + mhz(lock) + ' MHz');
  const commit = (next: ClockOverrides) => {
    setHistory((h) => [...h.slice(-19), o]);
    setMsg('');
    void onClock(next);
  };
  const patch = (p: ClockOverrides) =>
    commit({
      ...o,
      ...(cl ? { pll3Prediv2: pd2 } : {}),
      n: c.pllN,
      xtpre: c.xtpre,
      ahbDiv: c.ahbDiv,
      apb1Div: c.apb1Div,
      apb2Div: c.apb2Div,
      ...p,
    });
  function solve(value: number) {
    const hz = Math.round(value * 1e6);
    if (lock && lock !== hz) return setMsg('请先解除 HCLK 锁定');
    let answer = f1Target(
      project.deviceName,
      src,
      cl && pd === 'PLL2' ? pll2 : ext,
      hz,
      lim.deviceMax,
      usb,
      c.ahbDiv,
    );
    let extra: ClockOverrides = {};
    if (cl && src === 'HSE' && pd === 'PLL2' && (pll2 < 40e6 || pll2 > 74e6)) answer = undefined;
    if (!answer && cl && src === 'HSE') {
      for (const divisor of f1Pre) {
        if (ext / divisor < 3e6 || ext / divisor > 5e6) continue;
        for (const n of f1Aux) {
          const feed = (ext / divisor) * n;
          if (feed < 40e6 || feed > 74e6) continue;
          answer = f1Target(project.deviceName, src, feed, hz, lim.deviceMax, usb);
          if (answer) {
            extra = { prediv1Source: 'PLL2', pll3Prediv2: divisor, pll2Mul: n };
            break;
          }
        }
        if (answer) break;
      }
    }
    if (!answer && !usb && (hz === 8e6 || hz === ext)) {
      patch({ sysSource: hz === 8e6 ? 'HSI' : 'HSE', ahbDiv: 1, apb1Div: 1, apb2Div: 1 });
      return;
    }
    if (!answer) return setMsg('当前 PLL 输入及 USB 约束下没有精确解');
    setTarget(String(value));
    commit({ ...o, ...answer, ...extra });
  }
  // Geometry uses the approved 1514 × 1086 diagram. Coordinates are wire
  // centerlines, so zoom never changes the relative position of controls.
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
        d={d}
        stroke={colors[k]}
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
      <span key={labels.length} className={on ? '' : 'off'} style={pos(x, y)}>
        {t}
      </span>,
    );
  }
  function out(x: number, y: number, v: string | number, on = true, w = 74, bad = false) {
    controls.push(
      <output key={controls.length} style={row(x, y, w)} className={!on ? 'off' : bad ? 'conflict' : ''}>
        {on ? (typeof v === 'string' ? v : mhz(v)) : '—'}
      </output>,
    );
  }
  function select(
    x: number,
    y: number,
    id: keyof ClockOverrides,
    values: readonly number[],
    current: number,
    on = true,
    prefix = '/',
    w = 64,
  ) {
    controls.push(
      <select
        key={id}
        aria-label={id}
        title={id}
        style={row(x, y, w)}
        value={current}
        disabled={!on}
        onChange={(e) => patch({ [id]: +e.target.value })}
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
          title={v}
          className={main ? 'primary-dot' : ''}
          style={pos(x, y + i * step)}
          checked={on && current === v}
          disabled={!on}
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
        rx={14}
        fill={on ? '#ecf5ff' : '#f5f8fc'}
        stroke={on ? '#c2ddf9' : '#e0e8f0'}
      />,
    );
  }
  const oscillator = (y: number) => {
    dots.push(
      <g key={dots.length} transform={'translate(135 ' + y + ')'}>
        <rect x="-12" y="-13" width="24" height="26" rx="7" fill="#f1f7ff" stroke="#a8c9eb" />
        <path d="M-6 0q3 -10 6 0t6 0" stroke="#257acd" strokeWidth="1.8" />
      </g>,
    );
  };
  oscillator(113);
  oscillator(cl ? 724 : 603);
  const sy = mux(
    cl ? 662 : 663,
    341,
    48,
    'SYSCLK',
    ['HSI', 'HSE', 'PLL'],
    sys,
    true,
    (v) => patch({ sysSource: v as ClockOverrides['sysSource'] }),
    true,
  );
  const ps = mux(
    373,
    cl ? 527 : 558,
    51,
    'PLL',
    ['HSI', 'HSE'],
    src,
    true,
    (v) => patch({ source: v as 'HSI' | 'HSE' }),
    true,
  );
  const rs = mux(cl ? 470 : 469, cl ? 71 : 73, 47, 'RTC', ['hse', 'lse', 'lsi'], rtcSrc, rtc, (v) => {
    if (rtcCfg?.mode)
      void onPeripheral('RTC', rtcCfg.mode, {
        ...rtcCfg.params,
        clockSource: v,
        prescaler: Math.round(v === 'lse' ? 32768 : v === 'lsi' ? 40000 : ext / 128) - 1,
      });
  });
  label(420, 26, 'RTC Clock Mux', rtc);
  label(258, 53, 'HSE', rtc);
  label(380, 53, 'HSE_RTC', rtc);
  out(299, 71, '/128', rtc && rtcSrc === 'hse', 42);
  run(258, 71, 299, rs('hse'));
  run(341, 71, 451, rs('hse'));
  label(19, 80, 'LSE (kHz)');
  out(19, 113, '32.768', rcc.lse || (rtc && rtcSrc === 'lse'), 76);
  label(412, 97, 'LSE', rtc);
  run(95, 113, 451, rs('lse'));
  label(412, 145, 'LSI', rtc);
  label(148, 137, 'LSI RC');
  out(148, 167, '40');
  run(222, 167, 451, rs('lsi'));
  label(148, 190, '40 kHz');
  out(532, 116, String(rtcSrc === 'lse' ? 32.768 : rtcSrc === 'lsi' ? 40 : ext / 128000), rtc);
  run(486, 116, 532, rtc ? 3 : 0);
  label(618, 111, 'To RTC (kHz)', rtc);
  const wy = cl ? 200 : 217;
  line('M302 167V' + wy + 'H532', wd ? 3 : 0);
  joint(302, 167, wd ? 3 : 1);
  out(532, wy, '40', wd);
  label(612, wy - 7, 'To IWDG (kHz)', wd);
  const fy = cl ? 263 : 269;
  line('M270 341V' + fy + 'H532');
  out(532, fy, 8e6);
  label(612, fy - 6, 'To FLITFCLK (MHz)');
  label(148, 311, 'HSI RC');
  out(148, 340, 8e6);
  label(148, 364, '8 MHz');
  run(222, 341, 270);
  run(270, 341, 645, sy('HSI'));
  joint(270, 341);
  label(612, cl ? 295 : 302, 'System Clock Mux');
  ['HSI', 'HSE', 'PLLCLK'].forEach((k, j) => label(596, 320 + j * 48, k));
  const hy = cl ? 724 : 603;
  label(19, hy - 33, 'HSE (MHz)');
  controls.push(
    <div key="hse" style={row(19, hy, 76)}>
      <Frequency
        label="HSE"
        value={mhz(ext)}
        save={(v) => {
          if (v < hseMin || v > hseMax) return setMsg('HSE 应为 ' + hseMin + '–' + hseMax + ' MHz');
          setMsg('');
          void onHse(Math.round(v * 1e6));
        }}
      />
    </div>,
  );
  run(95, hy, 231, src === 'HSE' || sys === 'HSE' ? 2 : 1);
  joint(231, hy);
  if (cl) {
    label(568, 370, 'HSE');
    run(568, 389, 644, sy('HSE'));
  } else line('M231 603V389H645', sy('HSE'));
  const py = cl ? 553 : 583,
    iy = cl ? 527 : 558;
  label(318, iy - 47, 'PLL Source Mux');
  label(319, iy - 21, 'HSI');
  label(318, iy + 29, cl ? 'PREDIV1' : 'HSE');
  line('M270 341V' + iy + 'H' + (cl ? 271 : 276), ps('HSI'), false);
  out(cl ? 271 : 276, iy, '/2', true, 42);
  run(cl ? 313 : 318, iy, 355, ps('HSI'));
  select(cl ? 248 : 249, cl ? 580 : 609, 'xtpre', pre, c.xtpre ?? 1, src === 'HSE');
  if (!cl) line('M231 603V609H249', ps('HSE'));
  run(313, iy + 51, 355, ps('HSE'));
  zone(396, cl ? 523 : 553, 178, 92, true);
  run(389, py, 397);
  out(397, py, c.inputHz);
  run(471, py, 489);
  label(492, py - 31, '× PLLMul');
  label(407, py + 29, 'PLL');
  select(489, py + 4, 'n', mul, c.pllN, true, '×');
  const branch = cl ? 582 : 580;
  line('M553 ' + (py + 4) + 'H' + branch + 'V437H645', sy('PLL'));
  const cssY = cl ? 485 : 489;
  run(branch, cssY, 628, rcc.css ? 3 : 0);
  label(631, cssY - 8, rcc.css ? '☑ CSS' : '☐ CSS', rcc.css);
  line('M663 ' + (cssY - 14) + 'V455', rcc.css ? 3 : 0);
  if (hasUsb) {
    joint(branch, py + 4);
    const x = cl ? 719 : 607;
    if (cl) {
      out(592, 553, '×2', usb, 42);
      label(645, 532, 'PLL_VCO', usb);
      run(582, 553, 592, usb ? 3 : 0);
    }
    run(cl ? 634 : 580, py + 4, x, usb ? 3 : 0);
    label(x - 5, py - 26, 'USB Prescaler', usb);
    select(x, py + 4, 'usbDiv', [1, 1.5], div, usb);
    const u = cl ? 819 : 723;
    run(x + 64, py + 4, u, usb ? 3 : 0);
    out(u, py + 1, pll / div, usb, 74, !c.usbHz);
    label(u + 82, py - 6, 'To USB (MHz)', usb);
  }
  run(679, 387, 697);
  out(697, 387, c.sysclk, true, 74, c.sysclk > lim.sysclk);
  label(698, 355, 'SYSCLK (MHz)');
  run(771, 387, 812);
  select(cl ? 812 : 815, 388, 'ahbDiv', f1Ahb, c.ahbDiv);
  label(804, 355, 'AHB Prescaler');
  run(879, 387, 917);
  label(922, 355, 'HCLK (MHz)');
  label(922, 408, mhz(lim.hclk) + ' MHz max');
  controls.push(
    <div key="hclk" style={row(917, 387, 76)}>
      <Frequency label="HCLK" value={mhz(c.hclk)} save={solve} />
    </div>,
  );
  run(993, 387, 1007);
  line('M1007 240V529', 2, false);
  for (const [y, title, hz] of [
    [
      240,
      <>
        HCLK to AHB bus, core,
        <br />
        memory and DMA (MHz)
      </>,
      c.hclk,
    ],
    [284, 'To Cortex System timer (MHz)', c.hclk / tick],
    [333, 'FCLK (MHz)', c.hclk],
  ] as const) {
    joint(1007, y);
    if (y === 284) {
      run(1007, y, 1059);
      select(1059, y, 'tickDiv', [1, 8], tick);
      run(1123, y, 1215);
    } else run(1007, y, 1215);
    out(1215, y, hz);
    label(1296, y - (y === 240 ? 15 : 7), title);
  }
  for (const j of [1, 2]) {
    const y = j === 1 ? 388 : 529,
      ty = j === 1 ? 429 : 569,
      d = j === 1 ? c.apb1Div : c.apb2Div,
      hz = j === 1 ? c.pclk1 : c.pclk2,
      max = j === 1 ? lim.pclk1 : lim.pclk2;
    joint(1007, y);
    run(1007, y, 1025);
    label(1018, y - 33, 'APB' + j + ' Prescaler');
    select(1025, y, j === 1 ? 'apb1Div' : 'apb2Div', f1Apb, d);
    run(1089, y, 1215);
    joint(1100, y);
    label(1145, y - 21, 'PCLK' + j);
    label(1107, y + 8, mhz(max) + ' MHz max');
    out(1215, y, hz, true, 74, hz > max);
    label(1296, y - 7, 'APB' + j + ' peripheral clocks (MHz)');
    line('M1100 ' + y + 'V' + ty + 'H1112');
    out(1112, ty, d === 1 ? '×1' : '×2', true, 42);
    run(1154, ty, 1215);
    out(1215, ty, hz * (d === 1 ? 1 : 2));
    label(1296, ty - 7, 'APB' + j + ' timer clocks (MHz)');
  }
  line('M1100 569V627H1124', adc ? 3 : 0);
  label(1110, 595, 'ADC Prescaler', adc);
  select(1124, 627, 'adcDiv', [2, 4, 6, 8], adcDiv, adc);
  run(1188, 627, 1215, adc ? 3 : 0);
  out(1215, 624, c.pclk2 / adcDiv, adc, 74, c.pclk2 / adcDiv > 14e6);
  label(1296, 618, 'To ADC (MHz)', adc);
  const mx = cl ? 309 : 335,
    my = cl ? 813 : 847;
  const choices = cl
    ? ['hse', 'hsi', 'sysclk', 'pll', 'pll2', 'pll3', 'xt1']
    : ['pll', 'hsi', 'hse', 'sysclk'];
  const pick = mux(
    mx,
    my,
    33,
    'MCO',
    choices,
    rcc.mco === 'pll3div2' ? 'pll3' : rcc.mco,
    mco,
    (v) => void onRcc({ mco: v as RccConfig['mco'] }),
  );
  const sources = {
    hse: ext,
    hsi: 8e6,
    sysclk: c.sysclk,
    pll: pll / 2,
    pll2,
    pll3,
    pll3div2: pll3 / 2,
    xt1: ext,
    none: 0,
    lse: 0,
  };
  label(mx - 45, my - 51, 'MCO source Mux', mco);
  choices.forEach((v, j) => {
    const y = my + j * 33,
      x = cl ? 475 : 450;
    label(cl ? 430 : 416, y - 20, v.toUpperCase(), mco);
    if (v === 'pll') {
      out(cl ? 353 : 367, y, '/2', mco, 42);
      run(x, y, cl ? 395 : 409, pick(v));
      run(cl ? 353 : 367, y, mx + 17, pick(v));
    } else if (v === 'pll3') {
      controls.push(
        <select
          key="pll3mco"
          aria-label="PLL3 MCO"
          style={row(345, y, 64)}
          disabled={!rcc.mco.startsWith('pll3')}
          value={rcc.mco === 'pll3div2' ? 2 : 1}
          onChange={(e) => void onRcc({ mco: e.target.value === '1' ? 'pll3' : 'pll3div2' })}
        >
          <option value="1">/1</option>
          <option value="2">/2</option>
        </select>,
      );
      run(x, y, 409, pick(v));
      run(345, y, mx + 17, pick(v));
    } else run(x, y, mx + 17, pick(v));
  });
  const myOut = cl ? 931 : 889;
  run(mx - 16, myOut, 243, mco ? 3 : 0);
  out(169, myOut, sources[rcc.mco], mco);
  run(169, myOut, 136, mco ? 3 : 0);
  label(44, myOut - 7, '(MHz) MCO', mco);
  if (cl) {
    const prePick = mux(
      909,
      675,
      51,
      'PREDIV1',
      ['HSE', 'PLL2'],
      pd,
      src === 'HSE',
      (v) => patch({ prediv1Source: v as 'HSE' | 'PLL2' }),
      true,
    );
    label(839, 635, 'Prediv1 Source Mux');
    label(833, 654, 'HSE');
    line('M231 724V675H891', prePick('HSE'));
    run(839, 726, 891, prePick('PLL2'));
    line('M925 701H1000V623H224V580H248', ps('HSE'));
    label(262, 548, 'Prediv1');
    const ak = aux2 ? 2 : aux3 ? 3 : 0;
    run(231, 724, 248, ak);
    select(248, 724, 'pll3Prediv2', f1Pre, pd2, !!ak);
    label(252, 693, 'Prediv2', !!ak);
    run(312, 724, 497, ak);
    out(497, 724, ext / pd2, !!ak);
    label(505, 693, 'VCOInput2', !!ak);
    run(571, 724, 585, ak);
    joint(585, 724, ak);
    for (const j of [2, 3]) {
      const second = j === 2,
        y = second ? 727 : 891,
        oy = second ? 724 : 953,
        vy = second ? 793 : 889,
        hz = second ? pll2 : pll3,
        on = second ? aux2 : aux3,
        k = on ? (second ? 2 : 3) : 0;
      zone(613, second ? 694 : 856, 239, second ? 118 : 121, on);
      line('M585 724V' + y + 'H621', k);
      select(621, y, second ? 'pll2Mul' : 'pll3Mul', f1Aux, second ? m2 : m3, on, '×');
      label(624, y - 31, '× PLL' + j + 'Mul', on);
      run(685, y, 702, k);
      joint(702, y, k);
      line('M702 ' + y + 'V' + oy + 'H765', k);
      out(765, oy, hz, on);
      label(771, oy - 30, 'PLL' + j + 'CLK', on);
      line('M702 ' + y + 'V' + vy + 'H711', k, false);
      out(711, vy, '×2', on, 42);
      run(753, vy, 765, k);
      out(765, vy, hz * 2, on);
      label(765, vy - 30, 'PLL' + j + '_VCO', on);
      const id = 'I2S' + j,
        enabled = active(id),
        key = second ? 'i2s2Source' : 'i2s3Source',
        audio = o[key] ?? 'sysclk',
        ay = second ? 837 : 983;
      const sel = mux(1123, ay, 51, id, ['sysclk', 'pll3'], audio, enabled, (v) => patch({ [key]: v }));
      label(1078, ay - 50, id + ' Clock Mux', enabled);
      label(1040, ay - 20, 'SYSCLK', enabled);
      label(1030, ay + 32, 'PLL3_VCO', enabled);
      run(1043, ay, 1105, sel('sysclk'));
      line('M839 889H944V' + (ay + 51) + 'H1105', sel('pll3'));
      run(1139, ay + 24, 1215, enabled ? 3 : 0);
      out(1215, ay + 24, audio === 'pll3' ? pll3 * 2 : c.sysclk, enabled);
      label(1296, ay + 17, 'To ' + id + ' (MHz)', enabled);
    }
  } else {
    ['I2S2', 'I2S3', 'FSMC', 'SDIO'].forEach((id, j) => {
      if (!exists(id)) return;
      const y = 38 + j * 51,
        enabled = active(id),
        k = enabled ? 3 : 0;
      run(1080, y, 1215, k);
      label(1080, y - 20, j < 2 ? 'SYSCLK' : 'HCLK', enabled);
      out(1215, y, j < 2 ? c.sysclk : c.hclk, enabled);
      label(1296, y - 7, 'To ' + id + ' (MHz)', enabled);
    });
  }
  return (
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
            <div style={{ width: 1514 * scale, height: 1086 * scale, overflow: 'hidden' }}>
              <div className="f1diagram" style={{ transform: 'scale(' + scale + ')' }}>
                <svg width="1514" height="1086" fill="none" strokeLinejoin="round" strokeLinecap="round">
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
                        <path
                          d="M1 1.5 Q0 0 2 0.9 L9 4.4 Q10 5 9 5.6 L2 9.1 Q0 10 1 8.5 L2.6 5Z"
                          fill={color}
                        />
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
        <button className="btn" disabled={!errors.length} onClick={() => solve(lock ? mhz(lock) : +target)}>
          解决时钟冲突
        </button>
      </div>
    </div>
  );
}
