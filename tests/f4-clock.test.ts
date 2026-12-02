import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { repoRoot } from '../src/core/paths.js';
import { loadProjectFile, resolveProject } from '../src/core/resolve.js';

describe('STM32F4 全型号时钟', () => {
  it('104 个 V1.9.0 支持的 F4 型号均可达到各自 SYSCLK 上限', async () => {
    const base = await loadProjectFile('workspace/STM32F407ZGTx/stm32f407zgtx.mgproj');
    const dir = join(repoRoot, 'packs', 'st.stm32f4', 'devices');
    for (const file of readdirSync(dir).filter((name) => name.endsWith('.json'))) {
      const device = JSON.parse(readFileSync(join(dir, file), 'utf8')) as {
        displayName: string;
        core: { maxClockHz: number };
        packages: { name: string }[];
      };
      const project = structuredClone(base);
      project.device = {
        id: `st.stm32f4/${file.replace(/\.json$/, '')}`,
        package: device.packages[0]!.name,
        pack: 'st.stm32f4@0.2.0',
      };
      project.pins = {};
      project.peripherals = {};
      project.clocks = {
        sources: { HSE: { enabled: true, freq: 8_000_000 } },
        targets: { SYSCLK: device.core.maxClockHz },
      };
      const resolved = await resolveProject(project);
      expect(resolved.clock.sysclk, device.displayName).toBe(device.core.maxClockHz);
      expect(
        resolved.diagnostics.filter((item) => item.severity === 'error'),
        device.displayName,
      ).toEqual([]);
    }
  });
});
