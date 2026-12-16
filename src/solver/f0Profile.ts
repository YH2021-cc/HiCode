import type { ClockOverrides, ClockSolution, Diagnostic, RccConfig } from '../core/types.js';

export const f0Ahb = [1, 2, 4, 8, 16, 64, 128, 256, 512];
export const f0Apb = [1, 2, 4, 8, 16];
export const f0Mul = Array.from({ length: 15 }, (_, i) => i + 2);
export const f0Pre = Array.from({ length: 16 }, (_, i) => i + 1);
export const f0McoDiv = [1, 2, 4, 8, 16, 32, 64, 128];
export const f0Serial = ['usart1Source', 'usart2Source', 'usart3Source'] as const;

// CubeMX STM32F0 and STM32F091 trees. Pin availability is checked separately.
export function f0Profile(id: string) {
  const die442 = /F0(9[18]|30[CR]C)/i.test(id);
  const die440 = /F0(5[18]|30[CR]8)/i.test(id);
  const die448 = /F07[128]/i.test(id);
  const hsi48 = !id || die448 || /F04[28]/i.test(id) || /F09[18]/i.test(id);
  return {
    hsi48,
    prediv: hsi48 || die442 || /F070/i.test(id),
    mcoDiv: !die440,
    usb: /F0(4[28]|7[028])/i.test(id),
    usarts: /F09[18]/i.test(id) ? 3 : die448 ? 2 : 1,
  };
}
export const f0Sys = (o: ClockOverrides) => o.sysSource ?? (o.source === 'HSI48' ? 'HSI48' : 'PLL');
export const f0Usb = (o: ClockOverrides) => o.usbSource ?? (o.source === 'HSI48' ? 'hsi48' : 'pll');

export function f0RtcParams(source: string, hse: number) {
  const hz = source === 'hse' ? hse / 32 : source === 'lsi' ? 40000 : 32768;
  let div = 128;
  while (div > 1 && !Number.isInteger(hz / div)) div--;
  return {
    clockSource: source,
    asyncPrescaler: div - 1,
    syncPrescaler: Math.min(32767, Math.round(hz / div) - 1),
  };
}

export function f0Branches(
  id: string,
  o: ClockOverrides,
  r: Partial<RccConfig>,
  rtcSource: unknown,
  active: (name: string) => boolean,
) {
  const profile = f0Profile(id);
  const rtc = active('RTC'),
    wd = active('IWDG'),
    cec = active('HDMI_CEC') || active('CEC');
  const adc = active('ADC') || active('ADC1'),
    usb = profile.usb && active('USB');
  const serial = f0Serial
    .slice(0, profile.usarts)
    .map((key, i) => ({
      key,
      name: 'USART' + (i + 1),
      source: o[key] ?? 'pclk',
      on: active('USART' + (i + 1)),
    }));
  const rtcSrc = String(rtcSource ?? 'lse');
  const pll = f0Sys(o) === 'PLL' || (usb && f0Usb(o) === 'pll') || r.mco === 'pll';
  return {
    ...profile,
    rtc,
    rtcSrc,
    wd,
    cec,
    adc,
    usb,
    serial,
    pll,
    i2c: active('I2C1'),
    i2s: active('I2S1') || active('I2S2'),
    hse:
      f0Sys(o) === 'HSE' ||
      (pll && (o.source ?? 'HSE') === 'HSE') ||
      r.mco === 'hse' ||
      (rtc && rtcSrc === 'hse') ||
      !!r.css,
    use48:
      f0Sys(o) === 'HSI48' ||
      (pll && o.source === 'HSI48') ||
      (usb && f0Usb(o) === 'hsi48') ||
      r.mco === 'hsi48',
    lse:
      !!r.lse ||
      r.mco === 'lse' ||
      (rtc && rtcSrc === 'lse') ||
      (cec && o.cecSource === 'lse') ||
      serial.some((u) => u.on && u.source === 'lse'),
    lsi: !!r.lsi || wd || r.mco === 'lsi' || (rtc && rtcSrc === 'lsi'),
    hsi14: (adc && o.adcSource !== 'pclk') || r.mco === 'hsi14',
  };
}

function f0Plan(
  id: string,
  source: ClockSolution['source'],
  hse: number,
  target: number,
  pre?: number,
  n?: number,
) {
  const hz = source === 'HSI' ? 8e6 : source === 'HSI48' ? 48e6 : hse;
  const fixed = source === 'HSI' && !f0Profile(id).prediv;
  const divs = fixed ? [2] : pre !== undefined ? [pre] : f0Pre;
  let best = { div: divs[0]!, mul: n ?? 2, hz: 0 },
    score = Infinity;
  for (const div of divs) {
    const input = hz / div;
    for (const mul of n === undefined ? f0Mul : [n]) {
      const out = input * mul;
      const cost =
        (out > 48e6 || out < 16e6 || input < 1e6 || input > 24e6 ? 1e10 : 0) + Math.abs(out - target);
      if (cost < score) {
        best = { div, mul, hz: out };
        score = cost;
      }
    }
  }
  return { ...best, input: hz / best.div };
}

export function f0Target(
  id: string,
  source: ClockSolution['source'],
  hse: number,
  target: number,
  usbPll: boolean,
): ClockOverrides | undefined {
  if (!(target > 0 && target <= 48e6)) return;
  for (const ahbDiv of f0Ahb) {
    const sys = target * ahbDiv;
    if (sys > 48e6) break;
    const plan = f0Plan(id, source, hse, usbPll ? 48e6 : sys);
    const sysSource =
      Math.abs(plan.hz - sys) < 0.5 && sys >= 16e6
        ? 'PLL'
        : sys === 8e6
          ? 'HSI'
          : sys === hse
            ? 'HSE'
            : sys === 48e6 && f0Profile(id).hsi48
              ? 'HSI48'
              : undefined;
    if (!sysSource || (usbPll && Math.abs(plan.hz - 48e6) > 0.5)) continue;
    return {
      source,
      sysSource,
      xtpre: plan.div,
      n: plan.mul,
      ahbDiv,
      apb1Div: 1,
      adcDiv: target > 28e6 ? 4 : 2,
    };
  }
}

export function solveF0Clock(
  target: number,
  hse: number,
  o: ClockOverrides = {},
  id = '',
): { solution: ClockSolution; diagnostics: Diagnostic[] } {
  const diagnostics: Diagnostic[] = [];
  const error = (message: string) =>
    diagnostics.push({ severity: 'error', code: 'CLOCK_F0_INVALID', message });
  const source = o.source ?? 'HSE',
    sys = f0Sys(o),
    profile = f0Profile(id);
  const plan = f0Plan(id, source, hse, Math.min(target, 48e6), o.xtpre, o.n);
  const { div, mul, input, hz: pll } = plan;
  const sysclk = sys === 'PLL' ? pll : sys === 'HSI' ? 8e6 : sys === 'HSI48' ? 48e6 : hse;
  const ahbDiv = o.ahbDiv ?? 1,
    apb1Div = o.apb1Div ?? 1,
    hclk = sysclk / ahbDiv,
    pclk1 = hclk / apb1Div;
  const adcDiv = o.adcDiv ?? (pclk1 > 28e6 ? 4 : 2);
  const adcHz = o.adcSource === 'pclk' ? pclk1 / adcDiv : 14e6;
  const usbSource = f0Usb(o);
  if (!profile.hsi48 && (source === 'HSI48' || sys === 'HSI48' || usbSource === 'hsi48'))
    error('当前型号不支持 HSI48');
  if (!f0Pre.includes(div) || !f0Mul.includes(mul) || !f0Ahb.includes(ahbDiv) || !f0Apb.includes(apb1Div))
    error('时钟倍频或分频值无效');
  if (sysclk > 48e6 || sysclk <= 0) error('SYSCLK 应大于 0 且不超过 48 MHz');
  if (sys === 'PLL' && (pll < 16e6 || input < 1e6 || input > 24e6))
    error('PLL 输入应为 1–24 MHz，输出应为 16–48 MHz');
  if (!o.sysSource && !o.n && Math.abs(sysclk - target) > 0.5)
    diagnostics.push({
      severity: 'warning',
      code: 'CLOCK_APPROXIMATED',
      message: '当前配置不能精确达到目标频率',
    });
  // The legacy APB2 field remains an undivided HCLK alias. Both peripheral groups use PCLK.
  return {
    diagnostics,
    solution: {
      source,
      inputHz: input,
      pll: { m: div, n: mul, p: 1, q: 0 },
      xtpre: div,
      vcoInHz: input,
      vcoOutHz: pll,
      sysclk,
      hclk,
      pclk1,
      pclk2: hclk,
      usbHz: usbSource === 'hsi48' || Math.abs(pll - 48e6) < 0.5 ? 48e6 : null,
      usbSource,
      adcHz,
      adcDiv,
      ahbDiv,
      apb1Div,
      apb2Div: 1,
      flashLatency: hclk > 24e6 ? 1 : 0,
    },
  };
}
