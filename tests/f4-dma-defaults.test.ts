import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { repoRoot } from '../src/core/paths.js';
import { requestSpec } from '../app/shared/dma.js';

describe('STM32F4 默认 DMA 表逐型号校验', () => {
  it('所有默认 DMA 行的请求、Stream、Channel、方向都与 F4 DMA 表一致', () => {
    const dir = join(repoRoot, 'packs', 'st.stm32f4', 'devices');
    let checked = 0;
    for (const file of readdirSync(dir).filter((name) => name.endsWith('.json'))) {
      const device = JSON.parse(readFileSync(join(dir, file), 'utf8')) as {
        displayName: string;
        peripherals: {
          instance: string;
          dma?: { request: string; stream: string; channel?: number; direction: string }[];
        }[];
      };
      for (const peripheral of device.peripherals) {
        for (const row of peripheral.dma ?? []) {
          const spec = requestSpec(row.request, 'STM32F4');
          expect(spec, `${device.displayName} ${peripheral.instance} ${row.request}`).toBeTruthy();
          expect(spec!.instance, `${device.displayName} ${row.request} owner`).toBe(peripheral.instance);
          expect(spec!.streams, `${device.displayName} ${row.request} stream`).toContain(row.stream);
          expect(spec!.channel, `${device.displayName} ${row.request} channel`).toBe(row.channel);
          expect(spec!.direction, `${device.displayName} ${row.request} direction`).toBe(row.direction === 'P2M' ? 'p2m' : 'm2p');
          checked += 1;
        }
      }
    }
    expect(checked).toBeGreaterThan(0);
  });
});
