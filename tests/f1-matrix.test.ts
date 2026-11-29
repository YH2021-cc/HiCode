import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { repoRoot } from '../src/core/paths.js';
import { loadProjectFile, resolveProject } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';

const devicesDir = join(repoRoot, 'packs', 'st.stm32f1', 'devices');
const baseProject = join(repoRoot, 'workspace', 'STM32F103C8Tx', 'STM32F103C8Tx.mgproj');

describe('STM32F1 全型号生成矩阵', () => {
  it('125 个 F1 型号均可解析并生成代码', async () => {
    const base = await loadProjectFile(baseProject);
    const devices = readdirSync(devicesDir).filter((name) => name.endsWith('.json'));
    const failures: string[] = [];

    for (const file of devices) {
      const device = JSON.parse(readFileSync(join(devicesDir, file), 'utf8')) as {
        name: string;
        packages?: { name: string }[];
        core?: { maxClockHz?: number };
      };
      const project = structuredClone(base);
      project.name = file.replace(/\.json$/, '').toLowerCase();
      project.device.id = `st.stm32f1/${file.replace(/\.json$/, '')}`;
      project.device.package = device.packages?.[0]?.name ?? project.device.package;
      project.pins = {};
      project.peripherals = {};
      if (project.clocks) {
        project.clocks.targets = {
          SYSCLK: device.core?.maxClockHz ?? 8_000_000,
        };
      }

      try {
        const resolved = await resolveProject(project);
        const errors = resolved.diagnostics.filter((item) => item.severity === 'error');
        if (errors.length > 0) {
          failures.push(`${file}: ${errors.map((item) => item.code).join(',')}`);
          continue;
        }
        const files = renderProject(resolved);
        if (!files.some((item) => item.path === 'Core/Src/main.c')) {
          failures.push(`${file}: missing main.c`);
        }
      } catch (error) {
        failures.push(`${file}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    expect(devices).toHaveLength(125);
    expect(failures).toEqual([]);
  }, 120_000);
});
