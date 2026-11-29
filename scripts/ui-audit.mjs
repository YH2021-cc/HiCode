import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const flows = [
  'f103-config',
  'f107-clock',
  'f103-adc',
  'f103-open-rtc',
  'f103-open-i2c',
  'f103-open-dma',
  'f103-open-tim',
  'f103-open-usart',
  'adc',
  'adc-dma',
  'dac',
  'tim1',
  'tim6',
  'i2c1',
  'i2s2',
  'i2s2-dma',
  'i2s2-switch',
  'i2c2-gpio',
  'can1',
  'can2',
  'fsmc',
  'spi1',
  'spi2-gpio',
  'spi3-gpio',
  'gpio-dialog',
  'nvic',
  'dma',
];

const outDir = resolve('.audit/ui-shots');
mkdirSync(outDir, { recursive: true });
const failures = [];

for (const flow of flows) {
  const output = resolve(outDir, `${flow}.png`);
  const result = spawnSync(process.execPath, ['scripts/shot.mjs', output, flow], {
    cwd: resolve('.'),
    stdio: 'ignore',
  });
  try {
    const image = readFileSync(output);
    const png = image.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    if (result.status !== 0 || !png || image.length < 10_000) {
      failures.push(`${flow}: status=${result.status} bytes=${image.length} png=${png}`);
      continue;
    }
    console.log(`UI_OK ${flow} ${image.length}`);
  } catch (error) {
    failures.push(`${flow}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

if (failures.length > 0) {
  console.error(`UI_FAIL ${failures.length}`);
  console.error(failures.slice(0, 20).join('\n'));
  process.exit(1);
}
console.log(`UI_SUMMARY ${flows.length}/${flows.length}`);
