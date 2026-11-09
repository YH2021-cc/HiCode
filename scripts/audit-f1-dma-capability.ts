import path from 'node:path';
import { loadPack } from '../src/core/pack.js';
import { F1_REQUESTS } from '../app/shared/dma.js';

const pack = await loadPack(path.join(process.cwd(), 'packs/st.stm32f1'));
const failures: { device: string; request: string; reason: string }[] = [];
let checked = 0;

const hasDma2 = (chip: string, flashBytes: number): boolean => {
  if (/^STM32F10[57]/.test(chip)) return true;
  return flashBytes / 1024 >= 256;
};

for (const device of pack.devices.values()) {
  const chip = device.id.split('/')[1] ?? '';
  const dma2 = hasDma2(chip, device.memory.flash);
  const instances = new Set(device.peripherals.map((peripheral) => peripheral.instance));
  for (const request of F1_REQUESTS) {
    if (!instances.has(request.instance)) continue;
    checked += 1;
    if (!dma2 && request.streams.every((stream) => stream.startsWith('DMA2'))) {
      failures.push({ device: device.id, request: request.request, reason: '型号没有 DMA2' });
    }
  }
}

console.log(JSON.stringify({ checked, failures: failures.length, list: failures }, null, 2));
