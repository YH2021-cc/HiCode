export const I2C_DEFAULTS = {
  speedMode: 'fast',
  mode: 'i2c',
  clockSpeed: 400000,
  dutyCycle: '2',
  ownAddress1: 0,
  addressingMode: '7',
  ack: true,
  dualAddress: false,
  ownAddress2: 0,
  generalCall: false,
  noStretch: false,
  riseNs: 100,
  fallNs: 10,
  analogFilter: true,
  digitalFilter: 0,
  smbusAlert: false,
  smbusDeviceAddress: 0x61,
  smbusAlertAddress: 0x0c,
  packetErrorCheck: false,
};

export const I2C_MODES = [
  { value: 'i2c', label: 'I2C' },
  { value: 'smbus-alert', label: 'SMBus-Alert-mode' },
  { value: 'smbus-two-wire', label: 'SMBus-two-wire-Interface' },
];

type Params = Record<string, unknown>;

export function i2cParams(raw: Params = {}) {
  const mode = raw.mode === 'smbus-device' ? 'smbus-two-wire'
    : raw.mode === 'smbus-host' ? 'smbus-alert' : String(raw.mode ?? 'i2c');
  const speedMode = raw.speedMode ?? (Number(raw.clockSpeed) <= 100000 ? 'standard' : 'fast');
  const limit = speedMode === 'standard' ? 100000 : 400000;
  const clockSpeed = Math.min(limit, Math.max(10000, Math.trunc(Number(raw.clockSpeed) || limit)));
  return {
    ...I2C_DEFAULTS, ...raw, mode, speedMode, clockSpeed,
    dutyCycle: ['16', '16_9'].includes(String(raw.dutyCycle)) ? '16' : '2',
    addressingMode: String(raw.addressingMode) === '10' ? '10' : '7',
    digitalFilter: Math.max(0, Math.min(15, Math.trunc(Number(raw.digitalFilter) || 0))),
  };
}

export function i2cSignals(raw: Params = {}) {
  return i2cParams(raw).mode === 'smbus-alert' ? ['SCL', 'SDA', 'SMBA'] : ['SCL', 'SDA'];
}

// The UI uses unshifted slave addresses. These SPL drivers write OAR1/OAR2
// directly, with 7-bit addresses in bits 7:1 and 10-bit addresses in bits 9:0.
export function i2cRegisters(raw: Params = {}, pclk1?: number) {
  const p = i2cParams(raw);
  const smbus = p.mode.startsWith('smbus');
  const ten = !smbus && p.addressingMode === '10';
  const address = (x: unknown, wide = false) => {
    const value = Number(x);
    if (!Number.isInteger(value) || value < 0 || value > (wide ? 1023 : 127))
      throw new Error('I2C 从机地址超出 ' + (wide ? 10 : 7) + ' 位范围');
    return wide ? value : value << 1;
  };
  const target = smbus ? 100000 : p.clockSpeed;
  return {
    ...p, smbus,
    clockSpeed: pclk1 ? legacyI2cClock(pclk1, target, p.dutyCycle).setting : target,
    addressingMode: ten ? '10' : '7',
    ownAddress1: address(p.ownAddress1, ten),
    ownAddress2: !smbus && p.dualAddress ? address(p.ownAddress2) : 0,
    dualAddress: !smbus && p.dualAddress,
  };
}

// F1/F4 SPL truncates CCR. Choose the first divider that does not exceed
// the requested SCL frequency, then pass the corresponding integer to SPL.
export function legacyI2cClock(pclk: number, target: number, duty: string): { setting: number; actual: number } {
  const fast = target > 100000;
  const factor = fast ? (duty === '16' ? 25 : 3) : 2;
  const divider = Math.max(fast ? 1 : 4, Math.ceil(pclk / (factor * target)));
  const actual = pclk / (factor * divider);
  const setting = Math.floor(actual);
  if (fast && setting <= 100000) return legacyI2cClock(pclk, 100000, '2');
  return { setting, actual };
}

export function f0I2cClock(instance: string, source: unknown, sysclk: number, pclk1: number) {
  return instance === 'I2C1' ? (source === 'sysclk' ? sysclk : 8e6) : pclk1;
}

export function i2cTiming(pclkHz: number, speedHz: number, p: Record<string, unknown>): string {
  const period = 1e9 / Math.max(10000, Math.min(400000, speedHz));
  const fast = speedHz > 100000;
  const rise = Number(p.riseNs ?? 100), fall = Number(p.fallNs ?? 10);
  const clk = 1e9 / pclkHz;
  const filter = p.analogFilter === false ? 0 : 50;
  const digital = Math.max(0, Math.min(15, Number(p.digitalFilter ?? 0)));
  const sync = filter + (digital + 2) * clk;
  const lowMin = (fast ? 1300 : 4700) - sync;
  const highMin = (fast ? 600 : 4000) - sync;
  let best: { timing: number; error: number } | undefined;
  for (let presc = 0; presc < 16; presc++) {
    const tick = (presc + 1) * clk;
    const scldel = Math.ceil((rise + (fast ? 100 : 250)) / tick) - 1;
    const sdadel = Math.max(0, Math.ceil((fall - filter - (digital + 3) * clk) / tick));
    const total = Math.ceil((period - rise - fall - 2 * sync) / tick);
    const low = Math.max(1, Math.ceil(lowMin / tick), Math.ceil(total / 2));
    const high = Math.max(1, Math.ceil(highMin / tick), total - low);
    if (low > 256 || high > 256 || scldel > 15 || sdadel > 15) continue;
    const error = (low + high) * tick + rise + fall + 2 * sync - period;
    if (!best || error < best.error) {
      best = { timing: (presc << 28) | (scldel << 20) | (sdadel << 16) | ((high - 1) << 8) | (low - 1), error };
    }
  }
  if (!best) throw new Error('I2C 时钟与时序参数无法匹配，请检查上升和下降时间');
  return '0x' + (best.timing >>> 0).toString(16).toUpperCase().padStart(8, '0');
}
