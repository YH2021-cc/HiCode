import { ethSignals } from '../../src/core/eth.js';
import { sdioSettings, sdioSignals } from '../../src/core/sdio.js';
import { i2cSignals } from '../../src/core/i2c';
import { busSignals } from '../../src/core/spi';
import type { GuiState, GuiPin } from './types';
export function match(k: string | null | undefined, x?: string | null) {
  if (!k || !x) return false;
  if (k === 'IRTIM') return x === 'IR_OUT';
  if (k === 'Debug') return /^SYS_(SW|JT|NJ|TRACE)/.test(x);
  if (k === 'HDMI_CEC' || k === 'CEC') return /^(HDMI_CEC|CEC)(_|$)/.test(x);
  if (k === 'FSMC' || k === 'FMC') return /^(FMC|FSMC)_/.test(x);
  if (k === 'USB') return /^USB_(?!OTG)/.test(x);
  return x === k || x.startsWith(k + '_');
}
export function owner(s: GuiState, x?: string | null) {
  if (!x) return null;
  if (match('Debug', x)) return 'Debug';
  if (x === 'CEC' && s.project.family.startsWith('STM32F0')) return 'HDMI_CEC';
  return (
    s.peripherals.filter((a) => match(a.instance, x)).sort((a, b) => b.instance.length - a.instance.length)[0]
      ?.instance ?? x.match(/^(USB_OTG_FS|USB_OTG_HS|HDMI_CEC|[^_]+)/)?.[1]
  );
}
export function requirements(s: GuiState, k: string) {
  const p = s.objectConfigs[k]?.params ?? {};
  let suffix: string[] = [];
  if (k === 'IRTIM') return ['IR_OUT'];
  if (k === 'SAI1') suffix = ['FS_A', 'SCK_A', 'SD_A'];
  if (k === 'LTDC') {
    // RGB565 plus the four timing signals. Wider panels can add the remaining low bits.
    suffix = ['CLK', 'HSYNC', 'VSYNC', 'DE', 'R3', 'R4', 'R5', 'R6', 'R7',
      'G2', 'G3', 'G4', 'G5', 'G6', 'G7', 'B3', 'B4', 'B5', 'B6', 'B7'];
  }
  if (/^(SPI|I2S)\d+$/.test(k)) suffix = busSignals(k, p);
  if (/^I2C\d/.test(k)) suffix = i2cSignals(p);
  if (/^FMPI2C\d/.test(k)) suffix = ['SCL', 'SDA'];
  if (/^CAN\d*$/.test(k)) suffix = ['RX', 'TX'];
  if (k === 'USB_DEVICE' || k === 'USB_HOST') return [];
  if (/^USB/.test(k)) suffix = ['DM', 'DP'];
  if (k === 'HDMI_CEC' || k === 'CEC') return [s.pins.some((q) => q.candidates.includes('CEC')) ? 'CEC' : k];
  if (k === 'SDIO') return sdioSignals(sdioSettings({mode:s.objectConfigs[k]?.mode??'Enabled',params:p}).busWidth);
  if (/^DAC\d*$/.test(k)) suffix = [...(p.out1 === false ? [] : ['OUT1']), ...(p.out2 ? ['OUT2'] : [])];
  if (k === 'ETH') return ethSignals(String(p.interface??'rmii'));
  if (k === 'DCMI')
    suffix = [
      'PIXCLK',
      ...Array.from({ length: 8 }, (_, i) => 'D' + i),
      ...(p.syncMode === 'external' ? ['HSYNC', 'VSYNC'] : []),
    ];
  if (/^(USART|UART)/.test(k)) {
    let c = s.peripherals.find((x) => x.instance === k),
      m = c?.mode || '';
    suffix =
      m.includes('Single Wire') || m === 'SmartCard' || c?.params.dataDirection === 'tx'
        ? ['TX']
        : c?.params.dataDirection === 'rx'
          ? ['RX']
          : ['TX', 'RX'];
    if (c?.params.flowControl === 'rtscts') suffix.push('RTS', 'CTS');
    if (['SmartCard', 'Synchronous'].includes(m)) suffix.push('CK');
  }
  return suffix.map((x) => k + '_' + x);
}
export function autoRoute(s: GuiState, k: string, signals = requirements(s, k)) {
  const wanted = signals.filter((x) => !s.pins.some((p) => p.signal === x));
  const free = s.pins.filter((p) => !p.signal && !p.extiMode && !p.label);
  const byPin = new Map<GuiPin, string>();
  function find(x: string, seen: Set<GuiPin>): boolean {
    for (const p of free
      .filter((p) => p.candidates.includes(x))
      .sort((a, b) => Number(byPin.has(a)) - Number(byPin.has(b)))) {
      if (seen.has(p)) continue;
      seen.add(p);
      if (!byPin.has(p) || find(byPin.get(p)!, seen)) {
        byPin.set(p, x);
        return true;
      }
    }
    return false;
  }
  for (const x of wanted) find(x, new Set());
  return byPin;
}
export function routes(s: GuiState, k?: string | null) {
  if (!k) return { linked: [] as GuiPin[], options: [] as { p: GuiPin; x: string }[], missing: [] as string[] };
  const pins = s.pins,
    linked = pins.filter((p) => (k === 'EXTI' ? !!p.extiMode : match(k, p.signal)));
  const want = requirements(s, k),
    missing = want.filter((x) => !linked.some((p) => p.signal === x));
  linked.sort((a, b) => want.indexOf(a.signal!) - want.indexOf(b.signal!));
  const options = [];
  for (const p of pins)
    for (let x of p.candidates)
      if (
        match(k, x) &&
        (!want.length || missing.includes(x)) &&
        !pins.some((t) => t.signal === x) &&
        !/_EXTI/.test(x)
      )
        options.push({ p, x });
  options.sort(
    (a, b) => Number(!!a.p.signal) - Number(!!b.p.signal) || a.x.localeCompare(b.x, 'en', { numeric: true }),
  );
  return { linked, options, missing };
}
