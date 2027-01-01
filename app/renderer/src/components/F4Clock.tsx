import type { ClockOverrides, RccConfig } from '../../../shared/types';
import { f4Ahb, f4Apb, f4Clocks, f4Target } from '../../../../src/solver/f4Profile';
import { useClockDiagram, Frequency, row, mhz, type Props } from './ClockDiagram';

const range = (lo: number, hi: number) => Array.from({ length: hi - lo + 1 }, (_, i) => i + lo);
const multipliers = range(50, 432);
const qDivs = range(2, 15),
  rDivs = range(2, 7);

export default function F4Clock(props: Props) {
  const { state, onRcc, onHse, onPeripheral } = props;
  const { clock: c, clockOverrides: o, project, rcc, pins, objectConfigs: cfg } = state;
  const active = (id: string) =>
    !!cfg[id]?.mode || state.peripherals.some((p) => p.instance === id && p.active);
  const hasPin = (sig: string) => pins.some((p) => p.candidates.includes(sig));
  const f = f4Clocks(project.deviceName, o, rcc, c.inputHz / c.pllM, active, cfg.SAI1?.params, cfg.LTDC?.params);
  const a = f.advanced,
    ext = c.hseHz ?? 8e6,
    source = c.source === 'HSI' ? 'HSI' : 'HSE',
    sys = o.sysSource ?? 'PLL';
  const vco = (c.inputHz * c.pllN) / c.pllM,
    pll = vco / c.pllP,
    clk48 = vco / c.pllQ;
  const rtc = active('RTC'),
    wd = active('IWDG'),
    eth = active('ETH'),
    uses48 = f.usb || f.sdio || f.rng;
  const rtcSrc = String(cfg.RTC?.params?.clockSource ?? 'lse');
  const {
    commit,
    setMsg,
    lock,
    render,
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
  } = useClockDiagram(props, patch, false, a ? 1126 : 1086);
  function patch(p: ClockOverrides) {
    commit({
      ...o,
      source,
      m: c.pllM,
      n: c.pllN,
      p: c.pllP,
      q: c.pllQ,
      ahbDiv: c.ahbDiv,
      apb1Div: c.apb1Div,
      apb2Div: c.apb2Div,
      ...p,
    });
  }
  function solve(value: number, repair = false) {
    const hz = Math.round(value * 1e6);
    if (lock && hz !== lock) return setMsg('请先解除 HCLK 锁定');
    const next = f4Target(project.deviceName, source, ext, hz, f.usb, uses48);
    if (next) return commit({ ...o, ...next });
    if (repair && !lock && f.usb && hz > 168e6) {
      const usbPlan = f4Target(project.deviceName, source, ext, 168e6, true, true);
      if (usbPlan) return commit({ ...o, ...usbPlan });
    }
    if (!f.usb && (hz === 16e6 || hz === ext))
      return patch({ sysSource: hz === 16e6 ? 'HSI' : 'HSE', ahbDiv: 1, apb1Div: 1, apb2Div: 1 });
    setMsg(
      f.usb
        ? '当前频率无法满足 USB 48 MHz，请调整 HCLK 或使用解决时钟冲突'
        : '当前输入源无法精确达到目标 HCLK',
    );
  }
  function input(x: number, y: number, key: string, hz: number, save: (v: number) => void, w = 76) {
    controls.push(
      <div key={key} style={row(x, y, w)}>
        <Frequency label={key} value={mhz(hz)} save={save} />
      </div>,
    );
  }
  function sink(y: number, title: React.ReactNode, hz: number, on = true, bad = false) {
    out(1217, y, hz, on, 76, bad);
    label(1301, y - 8, title, on);
  }
  const ry = a ? 81 : 87,
    sy = a ? 341 : 346,
    py = a ? 450 : 455,
    hy = a ? 476 : 482,
    qy = a ? 525 : 529;
  const rt = mux(467, ry, 47, 'RTC', ['hse', 'lse', 'lsi'], rtcSrc, rtc, (v) => {
    if (cfg.RTC?.mode) void onPeripheral('RTC', cfg.RTC.mode, { ...cfg.RTC.params, clockSource: v });
  });
  label(412, ry - 50, 'RTC Clock Mux', rtc);
  label(258, ry - 23, 'HSE', rtc);
  label(378, ry - 23, 'HSE_RTC', rtc);
  run(258, ry, 298, rt('hse'));
  select(298, ry, 'rtcDiv', range(2, 31), f.rtcDiv, rtc && rtcSrc === 'hse');
  run(362, ry, 451, rt('hse'));
  const ly = ry + 47,
    iy = ry + 124;
  oscillator(ly);
  oscillator(hy);
  label(19, ly - 33, 'LSE (kHz)');
  out(19, ly, '32.768', rcc.lse || rcc.mco === 'lse' || (rtc && rtcSrc === 'lse'));
  line('M93 ' + ly + 'H123', rt('lse'), false);
  run(147, ly, 451, rt('lse'));
  label(409, ly - 22, 'LSE', rtc);
  label(147, iy - 33, 'LSI RC (kHz)');
  out(148, iy, '32', wd || (rtc && rtcSrc === 'lsi') || !!rcc.lsi, 64);
  line('M212 ' + iy + 'H303V' + (ry + 94) + 'H451', rt('lsi'));
  joint(303, iy, wd ? 3 : rt('lsi'));
  label(406, ry + 72, 'LSI', rtc);
  run(483, ly, 529, rtc ? 3 : 0);
  out(529, ly, rtcSrc === 'hse' ? ext / f.rtcDiv : rtcSrc === 'lsi' ? 32000 : 32768, rtc);
  label(611, ly - 8, 'To RTC (MHz)', rtc);
  run(212, iy, 529, wd ? 3 : 0);
  out(529, iy, '32', wd);
  label(611, iy - 8, 'To IWDG (kHz)', wd);
  const sm = mux(
    653,
    sy - 50,
    50,
    'SYSCLK',
    ['HSI', 'HSE', 'PLL'],
    sys,
    true,
    (v) => patch({ sysSource: v as ClockOverrides['sysSource'] }),
    true,
  );
  const pm = mux(
    283,
    hy - 51,
    51,
    'PLL',
    ['HSI', 'HSE'],
    source,
    true,
    (v) => patch({ source: v as 'HSI' | 'HSE' }),
    true,
  );
  label(596, sy - 100, 'System Clock Mux');
  label(251, hy - 103, 'PLL Source Mux');
  label(147, sy - 83, 'HSI RC (MHz)');
  out(148, sy - 50, 16e6, true, 60);
  const hsiPath = Math.max(sm('HSI'), pm('HSI'));
  line('M208 ' + (sy - 50) + 'H234', hsiPath, false);
  run(234, sy - 50, 637, sm('HSI'));
  joint(234, sy - 50, hsiPath);
  line('M234 ' + (sy - 50) + 'V' + (hy - 51) + 'H267', pm('HSI'));
  label(19, hy - 33, 'HSE (MHz)');
  input(19, hy, 'HSE', ext, (v) => {
    const [lo, hi] = rcc.hse === 'bypass' ? ([1, 50] as const) : ([4, 26] as const);
    if (!(v >= lo && v <= hi)) return setMsg('HSE 应为 ' + lo + '–' + hi + ' MHz');
    setMsg('');
    void onHse(Math.round(v * 1e6));
  });
  const hsePath = Math.max(sm('HSE'), pm('HSE'));
  line('M95 ' + hy + 'H123', hsePath, false);
  line('M147 ' + hy + 'H220', hsePath, false);
  run(220, hy, 267, pm('HSE'));
  joint(220, hy, hsePath);
  line('M220 ' + hy + 'V' + sy + 'H637', sm('HSE'));
  ['HSI', 'HSE', 'PLLCLK'].forEach((t, i) => label(584, sy - 72 + i * 50, t));
  label(243, hy - 73, 'HSI');
  label(231, hy - 24, 'HSE');
  zone(409, py - 34, 175, 149, true);
  run(299, py, 319);
  select(319, py, 'm', range(2, 63), c.pllM, true, '/', 70);
  label(327, py - 30, 'PLLM');
  run(389, py, 419);
  joint(403, py);
  select(419, py, 'n', multipliers, c.pllN, true, '×', 71);
  label(431, py - 30, 'PLLN');
  run(490, py, 509);
  select(509, py, 'p', [2, 4, 6, 8], c.pllP);
  label(520, py - 30, 'PLLP');
  line('M573 ' + py + 'H603V' + (sy + 50) + 'H637', sm('PLL'));
  line('M494 ' + py + 'V' + qy + 'H508', uses48 ? 3 : 0);
  select(508, qy, 'q', qDivs, c.pllQ, uses48);
  label(520, qy - 31, 'PLLQ', uses48);
  label(422, qy - 12, 'Main PLL');
  joint(494, py);
  run(572, qy, 1217, uses48 ? 3 : 0);
  sink(qy, '48 MHz clocks (MHz)', clk48, uses48, f.usb ? Math.abs(clk48 - 48e6) > 1 : clk48 > 48e6);
  line('M591 ' + sy + 'V' + (py - 14) + 'H630', rcc.css ? 3 : 0);
  label(632, py - 22, rcc.css ? '☑ CSS' : '☐ CSS', rcc.css);
  line('M654 ' + (py - 24) + 'V' + (sy + 66), rcc.css ? 3 : 0);
  run(669, sy, 690);
  out(690, sy, c.sysclk, true, 76, c.sysclk > f.max);
  label(686, sy - 33, 'SYSCLK (MHz)');
  run(766, sy, 811);
  select(811, sy, 'ahbDiv', f4Ahb, c.ahbDiv);
  label(795, sy - 33, 'AHB Prescaler');
  run(875, sy, 918);
  input(918, sy, 'HCLK', c.hclk, solve);
  label(911, sy - 33, 'HCLK (MHz)');
  label(909, sy + 22, mhz(f.max) + ' MHz max');
  run(994, sy, 999);
  joint(999, sy);
  line('M999 ' + (sy - 137) + 'V' + (sy + 91), 2, false);
  if (!f.small) {
    line('M999 ' + (sy - 137) + 'V' + (sy - 181) + 'H1217', eth ? 3 : 0);
    sink(sy - 181, 'Ethernet PTP clock (MHz)', c.hclk, eth);
  }
  run(999, sy - 137, 1217);
  sink(
    sy - 137,
    <>
      HCLK to AHB bus, core,
      <br />
      memory and DMA (MHz)
    </>,
    c.hclk,
  );
  run(999, sy - 93, 1032);
  select(1032, sy - 93, 'tickDiv', [1, 8], o.tickDiv ?? 1);
  run(1096, sy - 93, 1217);
  sink(sy - 93, 'To Cortex System timer (MHz)', c.hclk / (o.tickDiv ?? 1));
  run(999, sy - 49, 1217);
  sink(sy - 49, 'FCLK Cortex clock (MHz)', c.hclk);
  for (const i of [1, 2]) {
    const y = sy + (i === 1 ? 1 : 91),
      div = i === 1 ? c.apb1Div : c.apb2Div,
      hz = i === 1 ? c.pclk1 : c.pclk2,
      max = i === 1 ? f.apb1 : f.apb2;
    joint(999, y);
    run(999, y, 1022);
    select(1022, y, i === 1 ? 'apb1Div' : 'apb2Div', f4Apb, div);
    label(1011, y - 30, 'APB' + i + ' Prescaler');
    label(1016, y + 19, mhz(max) + ' MHz max');
    run(1086, y, 1217);
    sink(y, 'APB' + i + ' peripheral clocks (MHz)', hz, true, hz > max);
    joint(1119, y);
    line('M1119 ' + y + 'V' + (y + 44) + 'H1140');
    out(1140, y + 44, div === 1 ? '×1' : '×2', true, 42);
    run(1182, y + 44, 1217);
    sink(y + 44, 'APB' + i + ' timer clocks (MHz)', hz * (div === 1 ? 1 : 2));
  }

  const ay = a ? 630 : 626,
    ak = f.useI2s ? 3 : 0,
    sk = f.useSai ? 3 : 0;
  const ck = hasPin('I2S_CKIN');
  zone(a ? 542 : 568, ay - 42, a ? 184 : 270, a ? 154 : 90, f.useI2s);
  const ix = a ? 551 : 643,
    rx = a ? 651 : 748;
  line('M403 ' + py + 'V' + ay + 'H490', ak || sk, false);
  run(490, ay, ix, ak);
  label(a ? 551 : 582, ay - 65, 'PLLI2S', f.useI2s);
  select(ix, ay, 'i2sN', multipliers, f.i2sN, f.useI2s, '×', 72);
  label(ix + 14, ay - 31, '× N', f.useI2s);
  run(ix + 72, ay, rx, ak);
  const useR = (f.i2s && f.i2sSource === 'plli2s') || f.mco2 === 'plli2s';
  select(rx, ay, 'i2sR', rDivs, f.i2sR, useR);
  label(rx + 14, ay - 31, '/ R', useR);
  if (ck) {
    const cy = a ? 580 : 680;
    const pick = mux(
      1124,
      a ? 580 : 626,
      a ? 50 : 54,
      'I2S',
      a ? ['external', 'plli2s'] : ['plli2s', 'external'],
      f.i2sSource,
      f.i2s,
      (v) => patch({ i2sSource: v as ClockOverrides['i2sSource'] }),
    );
    label(1063, a ? 541 : 581, 'I2S Clock Mux', f.i2s);
    label(1026, ay - 23, 'PLLI2SCLK', f.i2s);
    run(rx + 64, ay, 1108, pick('plli2s'));
    const ex = a ? 950 : 148;
    label(ex, cy - 33, 'I2S_CKIN (MHz)', f.external);
    if (f.external)
      input(ex, cy, 'I2S_CKIN', f.externalHz, (v) => {
        if (v > 0 && v <= 192) patch({ externalHz: Math.round(v * 1e6) });
        else setMsg('外部音频时钟应大于 0 且不超过 192 MHz');
      });
    else out(ex, cy, 0, false, 76);
    run(ex + 76, cy, 1108, pick('external'));
    run(1140, a ? 605 : 653, 1217, f.i2s ? 3 : 0);
    sink(a ? 605 : 653, 'I2S clocks (MHz)', f.i2sHz, f.i2s);
  } else {
    run(rx + 64, ay, 1217, ak);
    sink(ay, 'I2S clocks (MHz)', f.i2sHz, f.i2s);
  }
  if (a) {
    zone(546, 949, 184, 150, f.useSai);
    joint(490, 630, ak || sk);
    line('M490 630V985H555', sk);
    label(556, 922, 'PLLSAI', f.useSai);
    select(555, 985, 'saiN', multipliers, f.saiN, f.useSai, '×', 70);
    label(575, 956, '× N', f.useSai);
    for (const top of [true, false]) {
      const y = top ? 700 : 985,
        on = f.sai && f.saiSource === (top ? 'plli2s' : 'pllsai'),
        k = on ? 3 : 0;
      if (top) line('M635 630V700H650', k);
      else run(625, 985, 650, k);
      select(650, y, top ? 'i2sQ' : 'saiQ', qDivs, top ? f.i2sQ : f.saiQ, on);
      label(666, y - 30, '/ Q', on);
      run(714, y, 821, k);
      select(821, y, top ? 'i2sDiv' : 'saiDiv', range(1, 32), top ? f.i2sDiv : f.saiDiv, on);
      label(785, y - 33, top ? 'PLLI2S / DIVQ' : 'PLLSAI / DIVQ', on);
    }
    label(155, 725, 'I2S_CKIN', f.external);
    run(145, 750, 876, f.external ? 3 : 0);
    for (const first of [true, false]) {
      const y = first ? 750 : 936,
        key = first ? 'saiA' : 'saiB',
        s = f[key], enabled = f.sai && f.saiKey === key;
      const pick = mux(1034, y - 50, 50, key, ['plli2s', 'external', 'pllsai'], s, enabled, (v) =>
        patch({ [key]: v }),
      );
      label(981, y - 92, 'SAI-' + (first ? 'A' : 'B') + ' Clock Mux', enabled);
      line('M885 700H917V' + (y - 50) + 'H1018', pick('plli2s'));
      line('M876 750H880V' + y + 'H1018', pick('external'));
      line('M885 985H927V' + (y + 50) + 'H1018', pick('pllsai'));
      run(1050, y, 1217, enabled ? 3 : 0);
      sink(y, 'SAI-' + (first ? 'A' : 'B') + ' clocks (MHz)', f.saiHz[s], enabled);
    }
    if (/F4[23]9/.test(project.deviceName)) {
      line('M639 985V1062H650', f.lcd ? 3 : 0);
      select(650, 1062, 'saiR', rDivs, f.saiR, f.lcd);
      label(661, 1030, '/ R', f.lcd);
      run(714, 1062, 821, f.lcd ? 3 : 0);
      select(821, 1062, 'lcdDiv', [2, 4, 8, 16], f.lcdDiv, f.lcd);
      label(791, 1030, 'PLLSAI / DIVR', f.lcd);
      run(885, 1062, 1217, f.lcd ? 3 : 0);
      sink(1062, 'LCD-TFT clocks (MHz)', f.lcdHz, f.lcd);
    }
  }
  for (const second of [true, false]) {
    if (second && !hasPin('RCC_MCO_2')) continue;
    const y = (a ? 810 : 742) + (second ? 0 : 176),
      x = a ? 375 : 369,
      mid = y + 52;
    const opts = second ? ['sysclk', 'plli2s', 'hse', 'pll'] : ['lse', 'hse', 'hsi', 'pll'];
    const cur = second ? f.mco2 : rcc.mco,
      enabled = cur !== 'none',
      k = enabled ? 3 : 0;
    const div = second ? f.mco2Div : rcc.mcoDiv,
      key = second ? 'MCO2' : 'MCO1';
    const pick = mux(
      x,
      y,
      33,
      key,
      opts,
      cur,
      enabled,
      (v) => void onRcc(second ? { mco2: v as RccConfig['mco2'] } : { mco: v as RccConfig['mco'] }),
    );
    label(314, y - 43, key + ' source Mux', enabled);
    opts.forEach((v, j) => {
      run(451, y + j * 33, x + 16, pick(v));
      label(
        456,
        y + j * 33 - 8,
        v === 'plli2s' ? 'PLLI2SCLK' : v === 'pll' ? 'PLLCLK' : v.toUpperCase(),
        enabled,
      );
    });
    const sources: Record<string, number> = {
      sysclk: c.sysclk,
      hse: ext,
      hsi: 16e6,
      lse: 32768,
      plli2s: f.i2sVco / f.i2sR,
      pll,
    };
    run(x - 16, mid, 332, k);
    select(
      262,
      mid,
      second ? 'mco2Div' : 'mcoDiv',
      [1, 2, 3, 4, 5],
      div,
      enabled,
      '/',
      70,
      (v) => void onRcc(second ? { mco2Div: v } : { mcoDiv: v }),
    );
    run(262, mid, 240, k);
    label(157, mid - 34, key + ' (MHz)', enabled);
    out(158, mid, (sources[cur] ?? 0) / div, enabled, 82);
    run(158, mid, 136, k);
  }
  return render(solve);
}
