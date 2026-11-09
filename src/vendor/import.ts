import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ClockSpec } from '../core/types.js';
import type { VendorPackDraft } from './types.js';

const GENERIC_CLOCK: ClockSpec = {
  schema: 'mgcode.clock/v1',
  solver: 'generic',
  sources: [{ id: 'HSI', type: 'osc', freq: 8_000_000, accuracy: 0.01, alwaysOn: true }],
  nodes: [
    { id: 'SYSCLK', type: 'mux', inputs: ['HSI'], max: 8_000_000 },
    { id: 'AHB', type: 'div', input: 'SYSCLK', div: [1], max: 8_000_000 },
    { id: 'APB1', type: 'div', input: 'AHB', div: [1], max: 8_000_000 },
    { id: 'APB2', type: 'div', input: 'AHB', div: [1], max: 8_000_000 },
  ],
  flashLatencyTable: [{ maxHz: 8_000_000, ws: 0 }],
};

/** 写出第一阶段可加载的器件包；引脚复用/时钟适配由后续 vendor adapter 补齐。 */
export async function writeVendorPack(draft: VendorPackDraft, outDir: string): Promise<void> {
  await mkdir(join(outDir, 'devices'), { recursive: true });
  await mkdir(join(outDir, 'clock'), { recursive: true });
  await mkdir(join(outDir, 'templates'), { recursive: true });
  await writeFile(join(outDir, 'pack.json'), JSON.stringify(draft.manifest, null, 2), 'utf8');
  await writeFile(join(outDir, 'clock', 'generic.json'), JSON.stringify(GENERIC_CLOCK, null, 2), 'utf8');
  for (const device of draft.devices) {
    const name = device.id.split('/')[1] ?? device.id.split('/')[1] ?? 'device';
    await writeFile(join(outDir, 'devices', `${name}.json`), JSON.stringify(device, null, 2), 'utf8');
  }
}
