import { spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const devicesDir = resolve('packs/st.stm32f1/devices');
const outDir = resolve('.audit/ui-f1');
mkdirSync(outDir, { recursive: true });

const devices = readdirSync(devicesDir)
  .filter((name) => name.endsWith('.json'))
  .sort()
  .map((file) => {
    const data = JSON.parse(readFileSync(join(devicesDir, file), 'utf8'));
    return {
      file,
      id: data.id ?? file.replace(/\.json$/, ''),
      displayName: data.displayName ?? file.replace(/\.json$/, ''),
    };
  });

const failures = [];
let ok = 0;

for (const device of devices) {
  const output = resolve(outDir, `${device.file.replace(/\.json$/, '')}.png`);
  const result = spawnSync(process.execPath, ['scripts/shot.mjs', output, 'device-search'], {
    cwd: resolve('.'),
    stdio: 'ignore',
    env: {
      ...process.env,
      MGCODE_UI_DEVICE: device.displayName,
    },
  });
  try {
    const image = readFileSync(output);
    const png = image.subarray(0, 8).equals(
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    );
    if (result.status !== 0 || !png || image.length < 10_000) {
      failures.push(`${device.file}: status=${result.status} bytes=${image.length} png=${png}`);
      continue;
    }
    ok += 1;
    console.log(`UI_OK ${device.displayName} ${image.length}`);
  } catch (error) {
    failures.push(`${device.file}: ${error instanceof Error ? error.message : String(error)}`);
  }
}

console.log(`F1_UI_SUMMARY ${ok}/${devices.length}`);
if (failures.length > 0) {
  console.error(`F1_UI_FAIL ${failures.length}`);
  console.error(failures.slice(0, 20).join('\n'));
  process.exit(1);
}
