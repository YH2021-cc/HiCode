import { readdir, mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { repoRoot } from '../src/core/paths.js';
import { loadPack } from '../src/core/pack.js';
import { resolveProject } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';
import type { ProjectFile } from '../src/core/types.js';

interface Result {
  device: string;
  package: string;
  ok: boolean;
  error?: string;
}

const outDir = join(repoRoot, '.audit');
await mkdir(outDir, { recursive: true });
const results: Result[] = [];

for (const [packName, adapter] of [
  ['st.stm32f1', 'st-spl-f1'],
  ['st.stm32f4', 'st-spl-f4'],
] as const) {
  const pack = await loadPack(join(repoRoot, 'packs', packName));
  for (const device of pack.devices.values()) {
    const pkg = device.packages[0];
    if (!pkg) continue;
    const project: ProjectFile = {
      schema: 'mgcode.project/v1',
      name: `audit-${device.id.split('/')[1]}`,
      device: { id: device.id, package: pkg.name, pack: `${packName}@0.1.0` },
      sdk: {
        adapter,
        path: join(repoRoot, 'packages', adapter === 'st-spl-f1' ? 'st.spl.f1' : 'st.spl.f4'),
        mode: 'copy',
      },
      toolchain: { id: 'cmake-gcc', compiler: 'arm-none-eabi-gcc', heapSize: '0x200', stackSize: '0x400' },
      clocks: {
        sources: { HSE: { enabled: true, freq: 8_000_000 } },
        targets: { SYSCLK: device.core.maxClockHz },
      },
      pins: {},
      peripherals: {},
    };
    try {
      const resolved = await resolveProject(project);
      const errors = resolved.diagnostics.filter((item) => item.severity === 'error');
      if (errors.length > 0) throw new Error(errors.map((item) => item.message).join('; '));
      const files = renderProject(resolved);
      for (const required of ['Core/Inc/main.h', 'Core/Inc/mg_config.h', 'Core/Src/main.c', 'CMakeLists.txt']) {
        if (!files.some((file) => file.path === required)) throw new Error(`missing ${required}`);
      }
      results.push({ device: device.displayName, package: pkg.name, ok: true });
    } catch (error) {
      results.push({
        device: device.displayName,
        package: pkg.name,
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
}

const failures = results.filter((item) => !item.ok);
await writeFile(join(repoRoot, '.audit', 'devices.json'), JSON.stringify(results, null, 2), 'utf8');
console.log(JSON.stringify({ total: results.length, passed: results.length - failures.length, failed: failures.length }, null, 2));
for (const failure of failures.slice(0, 30)) console.log(`${failure.device} ${failure.package}: ${failure.error}`);
process.exitCode = failures.length ? 1 : 0;
