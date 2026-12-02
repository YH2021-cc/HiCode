import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { repoRoot } from '../src/core/paths.js';

const dir = join(repoRoot, 'packs', 'st.stm32f4', 'devices');
const files = readdirSync(dir).filter((file) => file.endsWith('.json'));

function read(name: string) {
  return JSON.parse(readFileSync(join(dir, `${name}.json`), 'utf8')) as {
    displayName: string;
    family: string;
    series: string;
    core: { maxClockHz: number };
    memory: { flash: number; ram: number };
    packages: { name: string; pins: unknown[] }[];
    peripherals: { instance: string }[];
    i2s?: Record<string, boolean>;
    usb?: string;
    eth?: boolean;
  };
}

describe('STM32F4 标准库型号覆盖', () => {
  it('包含标准库支持的 F4 系列', () => {
    const families = new Set(files.map((file) => {
      const device = read(file.replace(/\.json$/, ''));
      return device.series.replace(/\d{1,2}$/, '');
    }));
    expect(families.size).toBeGreaterThanOrEqual(9);
  });

  it('包含 104 个 V1.9.0 支持的 F4 型号', () => {
    expect(files.length).toBe(104);
  });

  it('只包含 V1.9.0 标准库支持的系列', () => {
    for (const prefix of ['STM32F410', 'STM32F411', 'STM32F412', 'STM32F413', 'STM32F423', 'STM32F446', 'STM32F469', 'STM32F479']) {
      expect(files.some((file) => file.startsWith(prefix)), prefix).toBe(false);
    }
  });

  it('I2S/USB/ETH 能力字段与 CubeMX 一致', () => {
    const f401 = read('STM32F401CCUx');
    expect(f401.i2s?.I2S2).toBe(true);
    expect(f401.i2s?.I2S3).toBe(true);
    expect(f401.usb).toBe('otg');

    const f407 = read('STM32F407ZGTx');
    expect(f407.eth).toBe(true);
    expect(f407.i2s?.I2S2).toBe(true);

  });

  it('F407 速度后缀文件与通配型号一致', () => {
    const explicit = read('STM32F407VGT6');
    const canonical = read('STM32F407VGTx');
    expect(explicit.packages).toEqual(canonical.packages);
    expect(explicit.peripherals.map((item) => item.instance)).toEqual(
      canonical.peripherals.map((item) => item.instance),
    );
  });
});
