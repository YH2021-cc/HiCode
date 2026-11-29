import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { repoRoot } from '../src/core/paths.js';

const devicesDir = join(repoRoot, 'packs', 'st.stm32f1', 'devices');

describe('STM32F1 器件包 IRQ 完整性', () => {
  it('封装引脚数量完整', () => {
    const failures: string[] = [];
    for (const file of readdirSync(devicesDir).filter((name) => name.endsWith('.json'))) {
      const device = JSON.parse(readFileSync(join(devicesDir, file), 'utf8')) as {
        packages: { name: string; pinCount?: number; pins: unknown[] }[];
      };
      for (const pkg of device.packages) {
        const match = /(\d+)/.exec(pkg.name);
        const expected = match ? Number(match[1]) : undefined;
        if (pkg.pinCount !== undefined && pkg.pinCount !== pkg.pins.length) {
          failures.push(`${file}: ${pkg.name} pinCount ${pkg.pinCount} != ${pkg.pins.length}`);
        }
        if (expected !== undefined && pkg.pins.length !== expected) {
          failures.push(`${file}: ${pkg.name} ${pkg.pins.length} pins != ${expected}`);
        }
      }
    }
    expect(failures).toEqual([]);
  });

  it('I2S 能力按型号标记', () => {
    const read = (name: string) =>
      JSON.parse(readFileSync(join(devicesDir, `${name}.json`), 'utf8')) as { i2s?: Record<string, boolean> };
    expect(read('STM32F103C8Tx').i2s).toEqual({ I2S2: false, I2S3: false });
    expect(read('STM32F100C8Tx').i2s).toEqual({ I2S2: false, I2S3: false });
    expect(read('STM32F103ZETx').i2s).toEqual({ I2S2: true, I2S3: true });
    expect(read('STM32F105RBTx').i2s).toEqual({ I2S2: true, I2S3: true });
    expect(read('STM32F107VCTx').i2s).toEqual({ I2S2: true, I2S3: true });
  });

  it('F103x8B 数据手册 FT 标记', () => {
    const device = JSON.parse(
      readFileSync(join(devicesDir, 'STM32F103C8Tx.json'), 'utf8'),
    ) as { packages: { pins: { name: string; ft?: boolean }[] }[] };
    const pins = new Map(device.packages[0]!.pins.map((pin) => [pin.name, pin.ft]));
    expect(pins.get('PA0')).toBe(false);
    expect(pins.get('PA8')).toBe(true);
    expect(pins.get('PC13')).toBe(false);
    expect(pins.get('PB6')).toBe(true);
  });

  it('ADC3 / SDIO / FSMC / CAN 均带对应 IRQ', () => {
    const failures: string[] = [];

    for (const file of readdirSync(devicesDir).filter((name) => name.endsWith('.json'))) {
      const device = JSON.parse(readFileSync(join(devicesDir, file), 'utf8')) as {
        peripherals: { instance: string; irq?: string[] }[];
      };
      for (const peripheral of device.peripherals) {
        const irqs = peripheral.irq ?? [];
        if (peripheral.instance === 'ADC3' && !irqs.includes('ADC3_IRQn')) {
          failures.push(`${file}: ADC3 missing ADC3_IRQn`);
        }
        if (peripheral.instance === 'SDIO' && !irqs.includes('SDIO_IRQn')) {
          failures.push(`${file}: SDIO missing SDIO_IRQn`);
        }
        if (peripheral.instance === 'FSMC' && !irqs.includes('FSMC_IRQn')) {
          failures.push(`${file}: FSMC missing FSMC_IRQn`);
        }
        if (peripheral.instance === 'CAN1' && !irqs.some((irq) => irq.startsWith('CAN1_'))) {
          failures.push(`${file}: CAN1 missing CAN1 IRQs`);
        }
        if (peripheral.instance === 'CAN2' && !irqs.some((irq) => irq.startsWith('CAN2_'))) {
          failures.push(`${file}: CAN2 missing CAN2 IRQs`);
        }
        const i2s = (device as { i2s?: Record<string, boolean> }).i2s;
        if (peripheral.instance === 'SPI2' && i2s?.I2S2 && !JSON.stringify(device).includes('I2S2_WS')) {
          failures.push(`${file}: SPI2 missing I2S2 pins`);
        }
        if (peripheral.instance === 'SPI3' && i2s?.I2S3 && !JSON.stringify(device).includes('I2S3_WS')) {
          failures.push(`${file}: SPI3 missing I2S3 pins`);
        }
      }
    }

    expect(failures).toEqual([]);
  });
});
