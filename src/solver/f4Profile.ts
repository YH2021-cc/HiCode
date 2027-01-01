import type { ClockOverrides, RccConfig } from '../core/types.js';

export const f4Ahb = [1, 2, 4, 8, 16, 64, 128, 256, 512];
export const f4Apb = [1, 2, 4, 8, 16];

export function f4Profile(id: string) {
  const small = /STM32F401/i.test(id);
  const advanced = /STM32F4[23][79]/i.test(id);
  const lcd = /STM32F4[23]9/i.test(id);
  return {
    small,
    advanced,
    lcd,
    max: small ? 84e6 : advanced ? 180e6 : 168e6,
    apb1: advanced ? 45e6 : 42e6,
    apb2: advanced ? 90e6 : 84e6,
  };
}

export function f4Target(
  id: string,
  source: 'HSI' | 'HSE',
  hse: number,
  target: number,
  usb: boolean,
  limit48: boolean,
): ClockOverrides | undefined {
  const { max, apb1, apb2 } = f4Profile(id);
  const input = source === 'HSI' ? 16e6 : hse;
  if (!(target > 0 && target <= max)) return;
  const apb1Div = f4Apb.find((d) => target / d <= apb1),
    apb2Div = f4Apb.find((d) => target / d <= apb2);
  let best: ClockOverrides | undefined,
    score = Infinity;
  for (const ahbDiv of f4Ahb) {
    if (target * ahbDiv > max) break;
    for (const p of [2, 4, 6, 8]) {
      const vco = target * ahbDiv * p;
      if (vco < 100e6 || vco > 432e6) continue;
      const q = Math.max(2, (limit48 ? Math.ceil : Math.round)(vco / 48e6));
      const exact = Math.abs(vco / q - 48e6) < 1;
      if (usb && !exact) continue;
      for (let m = 2; m <= 63; m++) {
        if (input / m < 1e6 || input / m > 2e6) continue;
        const n = Math.round((vco * m) / input);
        if (Math.abs((input * n) / m - vco) > 0.5 || n < 50 || n > 432) continue;
        const cost = (exact ? 0 : 100) + ahbDiv * 4 + p + Math.abs(input / m - 1e6) / 1e6;
        if (cost < score) {
          score = cost;
          best = { source, sysSource: 'PLL', m, n, p, q, ahbDiv, apb1Div, apb2Div };
        }
      }
    }
  }
  return best;
}

export function f4Clocks(
  id: string,
  o: ClockOverrides,
  rcc: Partial<RccConfig>,
  vcoIn: number,
  active: (id: string) => boolean,
  params: Record<string, unknown> = {},
  display: Record<string, unknown> = {},
) {
  const profile = f4Profile(id);
  const i2s = active('I2S2') || active('I2S3');
  const sai = profile.advanced && active('SAI1');
  const lcd = profile.lcd && active('LTDC');
  const i2sSource = o.i2sSource ?? 'plli2s';
  const saiA = o.saiA ?? 'plli2s',
    saiB = o.saiB ?? 'plli2s';
  // In synchronous mode B follows A and does not consume its own clock input.
  const saiKey = params.block === 'B' ? 'saiB' : 'saiA';
  const saiSource = saiKey === 'saiB' ? saiB : saiA;
  const useI2s =
    (i2s && i2sSource === 'plli2s') || rcc.mco2 === 'plli2s' || (sai && saiSource === 'plli2s');
  const useSai = lcd || (sai && saiSource === 'pllsai');
  const external = (i2s && i2sSource === 'external') || (sai && saiSource === 'external');
  const i2sDiv = o.i2sDiv ?? Number(params.saiDiv ?? 1);
  let i2sN = o.i2sN ?? Number(params.pllN ?? 192),
    i2sR = o.i2sR ?? Number(params.pllR ?? 2),
    i2sQ = o.i2sQ ?? Number(params.pllQ ?? 4);
  if (sai && saiSource === 'plli2s' && params.master !== false && params.autoPll !== false && o.i2sN === undefined && o.i2sQ === undefined) {
    const target = Number(params.audioFreq ?? 48000) * 256 * (Number(params.mclkDiv ?? 1) * 2 || 1) * i2sDiv;
    let error = Infinity;
    for (let q = 2; q <= 15; q++) {
      const n = Math.round((target * q) / vcoIn),
        hz = n * vcoIn;
      if (n < 50 || n > 432 || hz < 100e6 || hz > 432e6 || Math.abs(hz / q - target) >= error) continue;
      error = Math.abs(hz / q - target);
      i2sN = n;
      i2sQ = q;
    }
  }
  let saiN = o.saiN ?? 192,
    saiR = o.saiR ?? 4,
    saiQ = o.saiQ ?? 4,
    saiDiv = o.saiDiv ?? 1;
  let lcdDiv = o.lcdDiv ?? 8;
  // Respect the clock tree and keep the shared SAI audio clock stable.
  if (lcd && o.saiN === undefined && o.saiR === undefined && o.lcdDiv === undefined) {
    const target = Number(display.pixelClockHz ?? 33e6);
    const shared = sai && saiSource === 'pllsai';
    let error = Infinity;
    for (const div of [2, 4, 8, 16]) {
      for (let r = 2; r <= 7; r++) {
        const n = shared ? saiN : Math.max(Math.ceil(100e6 / vcoIn),
          Math.min(Math.floor(432e6 / vcoIn), Math.round(target * r * div / vcoIn)));
        const delta = Math.abs(n * vcoIn / r / div - target);
        if (n < 50 || n > 432 || !Number.isFinite(delta) || delta >= error) continue;
        error = delta;
        saiN = n;
        saiR = r;
        lcdDiv = div;
      }
    }
  }
  const externalHz = o.externalHz ?? 12288000;
  const i2sVco = vcoIn * i2sN,
    saiVco = vcoIn * saiN;
  return {
    ...profile,
    i2s,
    sai,
    lcd,
    useI2s,
    useSai,
    external,
    i2sSource,
    saiKey, saiSource,
    saiA,
    saiB,
    i2sN,
    i2sQ,
    i2sR,
    i2sDiv,
    saiN,
    saiQ,
    saiR,
    saiDiv,
    lcdDiv,
    externalHz,
    i2sVco,
    saiVco,
    rtcDiv: o.rtcDiv ?? 8,
    i2sHz: i2sSource === 'external' ? externalHz : i2sVco / i2sR,
    saiHz: { external: externalHz, plli2s: i2sVco / i2sQ / i2sDiv, pllsai: saiVco / saiQ / saiDiv },
    lcdHz: saiVco / saiR / lcdDiv,
    mco2: rcc.mco2 ?? 'none',
    mco2Div: rcc.mco2Div ?? 1,
    usb: active('USB_OTG_FS') || active('USB_OTG_HS') || active('USB'),
    sdio: active('SDIO'),
    rng: active('RNG'),
  };
}
