import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const deviceDir = 'packs/st.stm32f4/devices';
const devices = readdirSync(deviceDir)
  .filter((file) => file.endsWith('.json'))
  .map((file) => JSON.parse(readFileSync(join(deviceDir, file), 'utf8')) as {
    id: string;
    peripherals: Array<{ instance: string }>;
  });

const count = (name: string) =>
  devices.filter((device) => device.peripherals.some((item) => item.instance === name)).length;

describe('STM32F4 CubeMX 外设能力', () => {
  it('标准库 F4 型号数量为 104', () => {
    expect(devices).toHaveLength(104);
  });

  it('SAI2 不属于当前标准库支持型号', () => {
    expect(count('SAI2')).toBe(0);
  });

  it('F407ZGT6 不包含 SAI/DMA2D/LTDC/FMC/SPI4-6/UART7-8', () => {
    const device = devices.find((item) => item.id.endsWith('/STM32F407ZGTx'));
    expect(device).toBeDefined();
    const instances = new Set(device!.peripherals.map((item) => item.instance));
    for (const name of ['SAI1', 'SAI2', 'DMA2D', 'LTDC', 'FMC', 'SPI4', 'SPI5', 'SPI6', 'UART7', 'UART8']) {
      expect(instances.has(name)).toBe(false);
    }
  });

  it('只有实际存在的 F4 外设才会出现在能力统计中', () => {
    expect(count('SAI1')).toBeGreaterThan(0);
    expect(count('DMA2D')).toBeGreaterThan(0);
    expect(count('LTDC')).toBeGreaterThan(0);
    expect(count('FMC')).toBeGreaterThan(0);
    expect(count('SPI4')).toBeGreaterThan(0);
    expect(count('UART7')).toBeGreaterThan(0);
  });
});
