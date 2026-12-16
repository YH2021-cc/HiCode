// Shared by the desktop clock tree and the SPL solver. All values are in Hz.
export const f1Ahb = [1, 2, 4, 8, 16, 64, 128, 256, 512];
export const f1Apb = [1, 2, 4, 8, 16];
export const f1Aux = [8, 9, 10, 11, 12, 13, 14, 16, 20];
export const f1Pre = Array.from({length: 16}, (_, i) => i + 1);
export function f1Profile(device: string) {
  const cl = /STM32F10[57]/i.test(device);
  const value = /STM32F100/i.test(device);
  return {
    cl, value, usb: /STM32F10[2357]/i.test(device),
    pre: cl || value ? f1Pre : [1, 2],
    mul: cl ? [4, 5, 6, 6.5, 7, 8, 9] : f1Pre.slice(1),
    hseMax: cl ? 25 : 16,
  };
}

export function f1Target(device: string, source: 'HSI' | 'HSE', external: number,
  target: number, max: number, usb: boolean, currentDiv = 1) {
  const {pre, mul} = f1Profile(device);
  if (!(target > 0 && target <= max)) return;
  const dividers = [currentDiv, ...f1Ahb.filter(d => d !== currentDiv)];
  for (const ahbDiv of dividers) {
    const sys = target * ahbDiv;
    if (sys > max || (usb && sys !== 48e6 && sys !== 72e6)) continue;
    for (const xtpre of source === 'HSI' ? [1] : pre) {
      const input = source === 'HSI' ? 4e6 : external / xtpre;
      if (input < (f1Profile(device).cl ? 3e6 : 4e6) || input > (f1Profile(device).cl ? 12e6 : 16e6)) continue;
      const n = mul.find(m => Math.abs(input * m - sys) < 0.001);
      if (n !== undefined) return {
        sysSource: 'PLL' as const, source, xtpre, n, ahbDiv,
        apb1Div: target > 36e6 ? 2 : 1, apb2Div: 1,
        adcDiv: ([2,4,6,8] as const).find(d => target / d <= 14e6),
        usbDiv: sys === 48e6 ? 1 as const : 1.5 as const,
      };
    }
  }
}
