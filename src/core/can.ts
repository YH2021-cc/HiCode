// Shared by the classic and native editors and the three SPL backends.
export const CAN_DEFAULTS = {
  prescaler: 16, bs1: 1, bs2: 1, sjw: 1, ttcm: false, abom: false, awum: false,
  nart: true, rflm: false, txfrq: false, operatingMode: 'normal',
  filterEnabled: false, filterBank: 0, filterMode: 'mask', filterScale: '32',
  filterId: 0, filterMask: 0, can2StartBank: 14,
};

type Params = Record<string, unknown>;

export function canParams(raw: Params) {
  return {
    ...CAN_DEFAULTS, ...raw,
    txfrq: raw.txfrq ?? raw.txfp ?? false,
    operatingMode: raw.operatingMode === 'silent_loopback' ? 'silent-loopback' : raw.operatingMode ?? 'normal',
    filterEnabled: raw.filterEnabled ?? (Array.isArray(raw.filters) && raw.filters.length > 0),
  };
}

export function canFilterRows(params: Params, instance: string): Params[] {
  if (Array.isArray(params.filters) && params.filters.length) return params.filters;
  const bank = instance === 'CAN2' ? params.can2StartBank ?? 14 : params.filterBank ?? 0;
  return [{ bank, mode: params.filterMode ?? 'mask', scale: params.filterScale ?? '32',
    id: params.filterId ?? 0, mask: params.filterMask ?? 0, fifo: 'fifo0' }];
}

// Explicit 16-bit register halves take precedence over legacy logical identifiers.
export function canWords(row: Params) {
  const sixteen = row.scale === '16';
  const extended = !!row.extended && !sixteen;
  const id = Number(row.id ?? 0), mask = Number(row.mask ?? 0);
  const high = (v: number) => extended ? v >>> 13 : v << 5;
  const low = (v: number) => extended ? (v << 3) | 4 : 0;
  return {
    idHigh: Number(row.idHigh ?? high(id)) & 0xffff,
    idLow: Number(row.idLow ?? (sixteen ? Number(row.id2 ?? 0) << 5 : low(id))) & 0xffff,
    maskHigh: Number(row.maskHigh ?? high(mask)) & 0xffff,
    maskLow: Number(row.maskLow ?? low(mask)) & 0xffff,
  };
}

export function canFilters(params: Params, instance: string) {
  if (!canParams(params).filterEnabled) return [];
  return canFilterRows(params, instance).map((row, i) => ({
    bank: Number(row.bank ?? i), mode: String(row.mode ?? 'mask'), scale: String(row.scale ?? '32'),
    ...canWords(row), fifo: String(row.fifo ?? 'fifo0'),
  }));
}
