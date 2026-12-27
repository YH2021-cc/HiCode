// Only these F0 device headers define both CRC_CR_POLYSIZE and CRC_POL.
export function hasCrcPolynomial(device:string) {
  return /STM32F0(71|72|78|91|98)/.test(device);
}

export const crcDefaults: Record<number,number> = {7:0x09,8:0x07,16:0x1021,32:0x04c11db7};

export function crcSettings(device:string, params:Record<string,unknown> = {}) {
  const f0 = device.includes('STM32F0');
  const programmable = hasCrcPolynomial(device);
  const requested = Number(params.width);
  const width = programmable && [7,8,16,32].includes(requested) ? requested : 32;
  const max = 2 ** width - 1;
  const value = (raw:unknown, fallback:number, min:number) => {
    const n = Number(raw);
    return Number.isInteger(n) && n>=min && n<=max ? n : fallback;
  };
  return {
    f0, programmable, width, max,
    polynomial: value(programmable ? params.polynomial : undefined, crcDefaults[width]!,1),
    initial: value(f0 ? params.initial : undefined,max,0),
    reverseIn: f0 && ['8bits','16bits','32bits'].includes(String(params.reverseIn)) ? String(params.reverseIn) : 'No',
    reverseOut: f0 && params.reverseOut === 'on' ? 'on' : 'off',
  };
}
