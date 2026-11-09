import path from 'node:path';
import { loadPack } from '../src/core/pack.js';

const pack = await loadPack(path.join(process.cwd(), 'packs/st.stm32f1'));
const expected: Record<string, number> = {
  STM32F100: 24_000_000,
  STM32F101: 36_000_000,
  STM32F102: 48_000_000,
  STM32F103: 72_000_000,
  STM32F105: 72_000_000,
  STM32F107: 72_000_000,
};
const failures: { device: string; actual: number; expected: number }[] = [];
let checked = 0;
for (const device of pack.devices.values()) {
  const chip = device.id.split('/')[1] ?? '';
  const key = Object.keys(expected).find((prefix) => chip.startsWith(prefix));
  if (!key) continue;
  checked += 1;
  const want = expected[key]!;
  if (device.core.maxClockHz !== want) {
    failures.push({ device: device.id, actual: device.core.maxClockHz, expected: want });
  }
}
console.log(JSON.stringify({ checked, failures: failures.length, list: failures }, null, 2));
