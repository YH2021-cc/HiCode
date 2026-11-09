import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const dir = path.join(process.cwd(), 'packs/st.stm32f1/devices');
const sizes: Record<string, number> = {
  '4': 16,
  '6': 32,
  '8': 64,
  B: 128,
  C: 256,
  D: 384,
  E: 512,
  F: 768,
  G: 1024,
};
let changed = 0;
for (const file of await readdir(dir)) {
  if (!file.endsWith('.json')) continue;
  const full = path.join(dir, file);
  const device = JSON.parse(await readFile(full, 'utf8')) as {
    id: string;
    memory: { flash: number };
  };
  const match = /STM32F10[0-9][A-Z]([0-9A-Z])/.exec(device.id);
  const kb = match ? sizes[match[1]!] : undefined;
  if (kb && device.memory.flash !== kb * 1024) {
    device.memory.flash = kb * 1024;
    await writeFile(full, `${JSON.stringify(device, null, 2)}\n`, 'utf8');
    changed += 1;
  }
}
console.log(JSON.stringify({ changed }));
