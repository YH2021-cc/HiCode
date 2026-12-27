import { expect, it } from 'vitest';
import { f0I2cClock, i2cParams, i2cRegisters, i2cSignals, i2cTiming, legacyI2cClock } from '../src/core/i2c.js';

it('encodes 7-bit addresses once and preserves the entire 10-bit address', () => {
  const p = { ownAddress1: 0x45, dualAddress: true, ownAddress2: 0x23 };
  expect(i2cRegisters(p)).toMatchObject({ ownAddress1: 0x8a, ownAddress2: 0x46 });
  expect(i2cRegisters({ ...p, addressingMode: '10', ownAddress1: 1023 }).ownAddress1).toBe(1023);
  expect(() => i2cRegisters({ ownAddress1: 128 })).toThrow(/7 位/);
  expect(() => i2cRegisters({ ...p, ownAddress2: -1 })).toThrow(/7 位/);
  expect(p.ownAddress1).toBe(0x45);
});

it('retains previous mode aliases and only routes the alert line in alert mode', () => {
  expect(i2cParams({ dutyCycle: '16_9' }).dutyCycle).toBe('16');
  expect(i2cSignals({ mode: 'smbus-host' })).toEqual(['SCL', 'SDA', 'SMBA']);
  expect(i2cSignals({ mode: 'smbus-device' })).toEqual(['SCL', 'SDA']);
  expect(i2cRegisters({ mode: 'smbus-alert', dualAddress: true }).dualAddress).toBe(false);
});

it('matches the F1/F4 SPL integer divider without exceeding the target', () => {
  for (const pclk of [8e6, 24e6, 36e6, 42e6, 45e6]) {
    for (const duty of ['2', '16']) {
      for (const target of [10000, 50000, 100000, 100001, 200000, 350000, 400000]) {
        const { setting, actual } = legacyI2cClock(pclk, target, duty);
        const factor = setting <= 100000 ? 2 : duty === '2' ? 3 : 25;
        const ccr = Math.floor(pclk / (factor * setting));
        expect(actual).toBe(pclk / (factor * ccr));
        expect(actual).toBeLessThanOrEqual(target);
      }
    }
  }
});

it('selects the F0 peripheral clock and recalculates timing for the filter', () => {
  expect(f0I2cClock('I2C1', 'sysclk', 48e6, 24e6)).toBe(48e6);
  expect(f0I2cClock('I2C1', 'hsi', 48e6, 24e6)).toBe(8e6);
  expect(f0I2cClock('I2C2', 'sysclk', 48e6, 24e6)).toBe(24e6);
  expect(i2cTiming(8e6, 400000, {})).toBe('0x00100607');
  expect(i2cTiming(8e6, 400000, { digitalFilter: 1 })).toBe('0x00100506');
});
