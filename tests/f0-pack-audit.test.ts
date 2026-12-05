import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { repoRoot } from '../src/core/paths.js';

const dir = join(repoRoot, 'packs', 'st.stm32f0', 'devices');
const flashByCode: Record<string, number> = { '4': 16384, '6': 32768, '8': 65536, B: 131072, C: 262144 };

describe('STM32F0 器件包一致性', () => {
  it('111 个器件的 AF、Flash、封装引脚和外设实例无重复/缺失', () => {
    const files = readdirSync(dir).filter((name) => name.endsWith('.json'));
    expect(files).toHaveLength(111);
    for (const file of files) {
      const device = JSON.parse(readFileSync(join(dir, file), 'utf8')) as any;
      const name = String(device.displayName);
      for (const pkg of device.packages ?? []) {
        expect(pkg.pinCount, `${name} pinCount`).toBe(pkg.pins.length);
        for (const pin of pkg.pins) {
          for (const mux of pin.mux ?? []) {
            expect(mux.af, `${name} ${pin.name} ${mux.signal}`).not.toBe('AF');
          }
        }
      }
      const code = /^STM32F\d{3}[A-Z]([0-9A-Z])(?:T|U|H|Y|P)x$/.exec(name)?.[1];
      if (code && flashByCode[code]) {
        expect(device.memory.flash, `${name} flash`).toBe(flashByCode[code]);
      }
      const instances = (device.peripherals ?? []).map((peripheral: any) => peripheral.instance);
      expect(instances, `${name} duplicate TSC alias`).not.toContain('TOUCHSENSING');
      expect(new Set(instances).size, `${name} duplicate instances`).toBe(instances.length);
      for (const peripheral of device.peripherals ?? []) {
        if (['SYS', 'IRTIM'].includes(peripheral.instance)) continue;
        expect(peripheral.base, `${name} ${peripheral.instance} base`).toMatch(/^0x[0-9A-F]+$/i);
        expect(peripheral.base, `${name} ${peripheral.instance} zero base`).not.toBe('0x0');
      }
    }
  });
});
