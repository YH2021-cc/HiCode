import type { ClockOverrides, RccConfig } from '../../../shared/types';
import {
  f0Ahb,
  f0Apb,
  f0Branches,
  f0McoDiv,
  f0Mul,
  f0Pre,
  f0RtcParams,
  f0Sys,
  f0Target,
  f0Usb,
} from '../../../../src/solver/f0Profile';
import { useClockDiagram, Frequency, mhz, row, type Props } from './ClockDiagram';

export default function F0Clock(props: Props) {
  const { state, onHse, onRcc, onPeripheral } = props;
  const { clock: c, project, clockOverrides: o, rcc: r, pins, objectConfigs: cfg } = state;
  const active = (id: string) =>
    !!cfg[id]?.mode || state.peripherals.some((p) => p.instance === id && p.active);
  const exists = (id: string) => state.peripherals.some((p) => p.instance === id) || active(id);
  const has = (sig: string) => pins.some((p) => p.candidates.includes(sig));
  const lse = has('RCC_OSC32_IN'),
    hse = c.hseHz ?? 8e6,
    pll = c.inputHz * c.pllN,
    sys = f0Sys(o),
    usb = f0Usb(o);
  const f = f0Branches(project.deviceName, o, r, cfg.RTC?.params?.clockSource, active);
  const source = c.source as 'HSI' | 'HSI48' | 'HSE';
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
  } = useClockDiagram(props, patch);
  function patch(p: ClockOverrides) {
    commit({
      ...o,
      source,
      usbSource: usb,
      sysSource: sys,
      n: c.pllN,
      xtpre: c.pllM,
      ahbDiv: c.ahbDiv,
      apb1Div: c.apb1Div,
      ...p,
    });
  }
  function solve(value: number) {
    const hz = Math.round(value * 1e6);
    if (lock && lock !== hz) return setMsg('请先解除 HCLK 锁定');
    const next = f0Target(project.deviceName, source, hse, hz, f.usb && usb === 'pll');
    if (!next || (next.sysSource === 'HSE' && r.hse === 'off'))
      return setMsg('当前输入源或 USB 约束下没有精确解');
    commit({ ...o, ...next });
  }
  const k = (on: boolean) => (on ? 3 : 0);
  function sink(y: number, name: string, hz: number, on = true, bad = false) {
    out(1219, y, hz, on, 76, bad);
    label(1302, y - 8, name, on);
  }
  // CubeMX F0 changes the number of mux inputs with the die and package.
  const rtcOpts = lse ? ['hse', 'lse', 'lsi'] : ['hse', 'lsi'];
  const rt = mux(470, 64, lse ? 47 : 94, 'RTC', rtcOpts, f.rtcSrc, f.rtc, (v) => {
    if (cfg.RTC?.mode) void onPeripheral('RTC', cfg.RTC.mode, { ...cfg.RTC.params, ...f0RtcParams(v, hse) });
  });
  label(414, 19, 'RTC Clock Mux', f.rtc);
  label(256, 40, 'HSE', f.rtc);
  label(374, 40, 'HSE_RTC', f.rtc);
  run(256, 64, 301, rt('hse'));
  out(301, 64, '/32', f.rtc, 46);
  run(347, 64, 454, rt('hse'));
  if (lse) {
    label(18, 78, 'LSE (kHz)', f.lse);
    out(18, 111, '32.768', f.lse);
    oscillator(111);
    line('M92 111H123', rt('lse'), false);
    run(147, 111, 454, rt('lse'));
    label(409, 88, 'LSE', f.rtc);
  }
  label(147, 129, 'LSI RC (kHz)', f.lsi);
  out(147, 158, '40', f.lsi, 64);
  line('M211 158H269', k(f.lsi), false);
  run(269, 158, 454, rt('lsi'));
  joint(269, 158, k(f.lsi));
  label(410, 135, 'LSI', f.rtc);
  line('M269 158V192H533', k(f.wd));
  out(533, 192, '40', f.wd);
  label(614, 184, 'To IWDG (kHz)', f.wd);
  run(486, 111, 533, k(f.rtc));
  out(533, 111, String(f.rtcSrc === 'lse' ? 32.768 : f.rtcSrc === 'lsi' ? 40 : hse / 32000), f.rtc);
  label(614, 103, 'To RTC (kHz)', f.rtc);
  const opts = f.hsi48 ? ['HSI', 'HSI48', 'HSE'] : ['HSI', 'HSE'];
  const sy = f.hsi48 ? 332 : 337,
    step = f.hsi48 ? 33 : 47,
    py = f.hsi48 ? 511 : 531,
    ps = f.hsi48 ? 47 : 51,
    hy = py + ps * (opts.length - 1);
  const sm = mux(
    722,
    sy,
    step,
    'SYSCLK',
    [...opts, 'PLL'],
    sys,
    true,
    (v) => patch({ sysSource: v as ClockOverrides['sysSource'] }),
    true,
  );
  const pm = mux(
    366,
    py,
    ps,
    'PLL',
    opts,
    source,
    true,
    (v) =>
      patch({
        source: v as typeof source,
        xtpre: v === 'HSI48' ? 6 : v === 'HSI' ? 2 : 1,
        n: v === 'HSI' ? 12 : 6,
      }),
    true,
  );
  label(654, sy - 48, 'System Clock Mux');
  label(312, py - 51, 'PLL Source Mux');
  const syHse = sy + step * (opts.length - 1),
    syPll = sy + step * opts.length;
  [...opts, 'PLL'].forEach((v, i) => label(658, sy + i * step - 22, v === 'PLL' ? 'PLLCLK' : v));
  label(149, 221, 'HSI RC (MHz)');
  out(149, 253, 8e6, true, 66);
  run(215, 253, 534);
  joint(305, 253);
  out(534, 253, 8e6);
  label(615, 245, 'To FLITF (MHz)');
  line('M305 253V' + sy + 'H706', sm('HSI'));
  joint(305, sy);
  if (f.prediv) line('M305 ' + sy + 'V' + py + 'H350', pm('HSI'));
  else {
    line('M305 ' + sy + 'V' + py + 'H310', pm('HSI'), false);
    out(310, py, '/2', true, 34);
    run(344, py, 350, pm('HSI'));
  }
  label(313, py - 30, 'HSI');
  if (f.hsi48) {
    label(140, sy + step - 31, 'HSI48 RC (MHz)');
    out(148, sy + step, 48e6, true, 66);
    run(214, sy + step, 706, sm('HSI48'));
    joint(269, sy + step, pm('HSI48'));
    line('M269 ' + (sy + step) + 'V' + (py + ps) + 'H350', pm('HSI48'));
    label(293, py + ps - 22, 'HSI48');
  }
  label(18, hy - 32, 'HSE (MHz)', r.hse !== 'off');
  if (r.hse === 'off') out(18, hy, 'OFF');
  else
    controls.push(
      <div key="hse" style={row(18, hy, 76)}>
        <Frequency
          label="HSE"
          value={mhz(hse)}
          save={(v) => {
            const min = r.hse === 'bypass' ? 1 : 4;
            if (!(v >= min && v <= 32)) return setMsg('HSE 应为 ' + min + '–32 MHz');
            setMsg('');
            void onHse(Math.round(v * 1e6));
          }}
        />
      </div>,
    );
  oscillator(hy);
  const hk = r.hse === 'off' ? 0 : Math.max(sm('HSE'), pm('HSE'));
  line('M94 ' + hy + 'H123', hk, false);
  line('M147 ' + hy + 'H230', hk, false);
  joint(230, hy, hk);
  line('M230 ' + hy + 'V' + syHse + 'H706', r.hse === 'off' ? 0 : sm('HSE'));
  if (!f.prediv) {
    run(230, hy, 258, pm('HSE'));
    select(258, hy, 'xtpre', f0Pre, c.pllM, source === 'HSE');
    run(322, hy, 350, pm('HSE'));
  } else run(230, hy, 350, pm('HSE'));
  label(317, hy - 27, 'HSE', r.hse !== 'off');
  line('M656 ' + syHse + 'V479H677', r.css ? 3 : 0);
  label(681, 471, r.css ? '☑ CSS' : '☐ CSS', r.css);
  line('M724 466V450', r.css ? 3 : 0);
  const y = 557;
  zone(475, 509, 169, 90, f.pll);
  if (f.prediv) {
    run(382, y, 400);
    select(400, y, 'xtpre', f0Pre, c.pllM);
    label(403, y - 33, 'PREDIV');
    run(464, y, 485);
  } else {
    line('M382 ' + (py + ps / 2) + 'H485', 2);
  }
  out(485, y, c.inputHz, true, 68, c.inputHz < 1e6 || c.inputHz > 24e6);
  label(487, y - 32, 'VCO Input');
  run(553, y, 571);
  select(571, y, 'n', f0Mul, c.pllN, true, '×', 64);
  label(578, y - 32, 'PLLMul');
  line('M635 557H652V' + syPll + 'H706', sm('PLL'));
  label(485, 574, 'PLL · ' + mhz(pll) + ' MHz', f.pll);
  if (exists('USB')) {
    const u = f.hsi48
      ? mux(761, 557, 51, 'USB', ['pll', 'hsi48'], usb, f.usb, (v) =>
          patch({ usbSource: v as ClockOverrides['usbSource'] }),
        )
      : () => k(f.usb);
    if (f.hsi48) {
      run(652, 557, 745, u('pll'));
      joint(652, 557, k(f.usb && usb === 'pll') || sm('PLL'));
      run(680, 608, 745, u('hsi48'));
      label(680, 584, 'HSI48', f.usb);
      label(690, 534, 'PLLCLK', f.usb);
      label(723, 510, 'USB Clock Mux', f.usb);
      run(777, 582, 828, k(f.usb));
    } else line('M652 557H785V582H828', k(f.usb));
    const hz = usb === 'pll' ? pll : 48e6;
    out(828, 582, hz, f.usb, 74, Math.abs(hz - 48e6) > 1);
    label(909, 574, 'To USB (MHz)', f.usb);
  }
  run(738, 383, 756);
  out(756, 383, c.sysclk, true, 80, c.sysclk > 48e6);
  label(750, 350, 'SYSCLK (MHz)');
  run(836, 383, 868);
  select(868, 383, 'ahbDiv', f0Ahb, c.ahbDiv);
  label(850, 350, 'AHB Prescaler');
  run(932, 383, 962);
  label(955, 350, 'HCLK (MHz)');
  label(959, 406, '48 MHz max');
  controls.push(
    <div key="hclk" style={row(962, 383, 76)}>
      <Frequency label="HCLK" value={mhz(c.hclk)} save={solve} />
    </div>,
  );
  line('M1038 383H1048V239H1219');
  joint(1048, 383);
  sink(239, 'HCLK · AHB, core, DMA (MHz)', c.hclk);
  run(1048, 283, 1096);
  select(1096, 283, 'tickDiv', [1, 8], o.tickDiv ?? 1);
  run(1160, 283, 1219);
  sink(283, 'To Cortex System timer (MHz)', c.hclk / (o.tickDiv ?? 1));
  run(1048, 329, 1219);
  sink(329, 'FCLK Cortex clock (MHz)', c.hclk);
  run(1048, 383, 1066);
  select(1066, 383, 'apb1Div', f0Apb, c.apb1Div);
  label(1052, 350, 'APB Prescaler');
  label(1061, 406, '48 MHz max');
  run(1130, 383, 1219);
  sink(383, 'APB peripheral clocks (MHz)', c.pclk1);
  joint(1143, 383);
  line('M1143 383V429H1156');
  out(1156, 429, c.apb1Div === 1 ? '×1' : '×2', true, 40);
  run(1196, 429, 1219);
  sink(429, 'APB timer clocks (MHz)', c.pclk1 * (c.apb1Div === 1 ? 1 : 2));

  const i2c = mux(919, 63, 51, 'I2C1', ['hsi', 'sysclk'], o.i2c1Source ?? 'hsi', f.i2c, (v) =>
    patch({ i2c1Source: v as ClockOverrides['i2c1Source'] }),
  );
  label(851, 18, 'I2C1 Clock Mux', f.i2c);
  label(850, 41, 'HSI', f.i2c);
  label(850, 92, 'SYSCLK', f.i2c);
  run(847, 63, 903, i2c('hsi'));
  line('M849 383V114H903', i2c('sysclk'));
  joint(849, 383);
  run(935, 89, 1219, k(f.i2c));
  sink(89, 'To I2C1 (MHz)', o.i2c1Source === 'sysclk' ? c.sysclk : 8e6, f.i2c);
  if (exists('I2S1') || exists('I2S2')) {
    run(849, 181, 1219, k(f.i2s));
    joint(849, 181, k(f.i2s));
    sink(181, exists('I2S2') ? 'To I2S1 / I2S2 (MHz)' : 'To I2S1 (MHz)', c.sysclk, f.i2s);
  }
  const adcSrc = o.adcSource ?? 'hsi14',
    adcDiv = c.adcDiv ?? 4;
  const ad = mux(350, 689, 48, 'ADC', ['hsi14', 'pclk'], adcSrc, f.adc, (v) =>
    patch({ adcSource: v as ClockOverrides['adcSource'] }),
  );
  label(294, 645, 'ADC Clock Mux', f.adc);
  label(145, 658, 'HSI14 RC (MHz)', f.hsi14);
  out(146, 689, 14e6, f.hsi14);
  run(220, 689, 334, ad('hsi14'));
  label(155, 729, 'PCLK', f.adc);
  run(196, 737, 222, ad('pclk'));
  select(222, 737, 'adcDiv', [2, 4], adcDiv, f.adc && adcSrc === 'pclk');
  run(286, 737, 334, ad('pclk'));
  run(366, 713, 396, k(f.adc));
  const adcHz = adcSrc === 'pclk' ? c.pclk1 / adcDiv : 14e6;
  out(396, 713, adcHz, f.adc, 74, adcHz > 14e6);
  label(477, 705, 'To ADC (MHz)', f.adc);
  if (exists('HDMI_CEC') || exists('CEC')) {
    const pick = mux(763, 733, 53, 'CEC', lse ? ['hsi', 'lse'] : ['hsi'], o.cecSource ?? 'hsi', f.cec, (v) =>
      patch({ cecSource: v as ClockOverrides['cecSource'] }),
    );
    label(709, 688, 'CEC Clock Mux', f.cec);
    label(650, 709, 'HSI', f.cec);
    run(649, 733, 673, pick('hsi'));
    out(673, 733, '/244', f.cec, 52);
    run(725, 733, 747, pick('hsi'));
    if (lse) {
      label(650, 765, 'LSE', f.cec);
      run(650, 786, 747, pick('lse'));
    }
    const y = lse ? 760 : 733;
    run(779, y, 830, k(f.cec));
    out(830, y, o.cecSource === 'lse' ? '32.768' : '32.787', f.cec);
    label(912, y - 8, 'To CEC (kHz)', f.cec);
  }
  const clocks = { sysclk: c.sysclk, hsi: 8e6, lse: 32768, pclk: c.pclk1 };
  f.serial.forEach(({ name, key, on, source }, i) => {
    if (!exists(name)) return;
    const y = 534 + i * (f.usarts === 3 ? 189 : 219),
      inputs = lse ? ['sysclk', 'hsi', 'lse', 'pclk'] : ['sysclk', 'hsi', 'pclk'];
    const pick = mux(1174, y, 34, name, inputs, source, on, (v) => patch({ [key]: v }));
    label(1104, y - 46, name + ' Clock Mux', on);
    inputs.forEach((v, j) => {
      label(1036, y + j * 34 - 8, v.toUpperCase(), on);
      run(1100, y + j * 34, 1158, pick(v));
    });
    const mid = y + (inputs.length - 1) * 17;
    run(1190, mid, 1219, k(on));
    sink(mid, 'To ' + name + ' (MHz)', clocks[source], on);
  });
  if (has('RCC_MCO')) {
    const enabled = r.mco !== 'none',
      choices = [
        'pll',
        'hsi',
        ...(f.hsi48 ? ['hsi48'] : []),
        'hsi14',
        'hse',
        'lsi',
        ...(lse ? ['lse'] : []),
        'sysclk',
      ];
    const pick = mux(
      290,
      798,
      33,
      'MCO',
      choices,
      r.mco,
      enabled,
      (v) => void onRcc({ mco: v as RccConfig['mco'] }),
    );
    const pd = f.mcoDiv ? (r.mcoPllDiv ?? 2) : 2,
      div = f.mcoDiv ? r.mcoDiv : 1;
    const catalog: Record<string, number> = {
      ...clocks,
      hsi48: 48e6,
      hsi14: 14e6,
      hse,
      lsi: 40000,
      pll: pll / pd,
    };
    label(247, 759, 'MCO source Mux', enabled);
    choices.forEach((v, j) => {
      const y = 798 + 33 * j;
      label(445, y - 8, v === 'pll' ? 'PLLCLK' : v.toUpperCase(), enabled);
      if (v === 'pll') {
        run(432, y, 387, pick(v));
        if (f.mcoDiv)
          select(
            326,
            y,
            'mcoPllDiv',
            [1, 2],
            pd,
            r.mco === 'pll',
            '/',
            61,
            (n) => void onRcc({ mcoPllDiv: n as 1 | 2 }),
          );
        else out(326, y, '/2', enabled, 61);
        run(326, y, 306, pick(v));
      } else run(432, y, 306, pick(v));
    });
    const mid = 798 + (choices.length - 1) * 16.5;
    run(274, mid, 251, k(enabled));
    if (f.mcoDiv)
      select(182, mid, 'mcoDiv', f0McoDiv, div, enabled, '/', 69, (v) => void onRcc({ mcoDiv: v }));
    else run(251, mid, 182, k(enabled));
    run(182, mid, 161, k(enabled));
    out(74, mid, (catalog[r.mco] ?? 0) / div, enabled, 87);
    label(74, mid - 32, 'MCO (MHz)', enabled);
    run(74, mid, 40, k(enabled));
  }
  return render(solve);
}
