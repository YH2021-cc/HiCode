import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { repoRoot } from '../src/core/paths.js';
import { loadProjectFile, resolveProject } from '../src/core/resolve.js';

describe('STM32F0 全型号时钟', () => {
  it('111 个型号均可达到各自 SYSCLK 上限，ADC/APB/Flash 不超限', async () => {
    const base = await loadProjectFile('workspace/STM32F103C8Tx/STM32F103C8Tx.mgproj');
    const dir = join(repoRoot, 'packs', 'st.stm32f0', 'devices');
    for (const file of readdirSync(dir).filter((name) => name.endsWith('.json'))) {
      const device = JSON.parse(readFileSync(join(dir, file), 'utf8')) as {
        displayName: string;
        core: { maxClockHz: number };
        packages: { name: string }[];
      };
      const project = structuredClone(base);
      project.device = {
        id: `st.stm32f0/${file.replace(/\.json$/, '')}`,
        package: device.packages[0]!.name,
        pack: 'st.stm32f0@0.1.0',
      };
      project.pins = {};
      project.peripherals = {};
      project.clocks = {
        sources: { HSE: { enabled: true, freq: 8_000_000 } },
        targets: { SYSCLK: device.core.maxClockHz },
      };
      const resolved = await resolveProject(project, { packsRoot: join(repoRoot, 'packs') });
      expect(resolved.clock.sysclk, device.displayName).toBe(device.core.maxClockHz);
      expect(resolved.clock.adcHz, device.displayName).toBeLessThanOrEqual(14_000_000);
      expect(resolved.clock.pclk1, device.displayName).toBeLessThanOrEqual(48_000_000);
      expect(resolved.clock.pclk2, device.displayName).toBeLessThanOrEqual(48_000_000);
      expect(resolved.clock.apb2Div, device.displayName).toBe(1);
      expect(resolved.clock.pclk2, device.displayName).toBe(resolved.clock.hclk);
      expect(resolved.clock.flashLatency, device.displayName).toBe(device.core.maxClockHz > 24_000_000 ? 1 : 0);
      expect(
        resolved.diagnostics.filter((item) => item.severity === 'error'),
        device.displayName,
      ).toEqual([]);
    }
  });

  it('HSI/HSI48 源也满足 F0 时钟约束', async () => {
    const base = await loadProjectFile('workspace/STM32F103C8Tx/STM32F103C8Tx.mgproj');
    for (const [source, pattern] of [
      ['HSI', /^STM32F0/],
      ['HSI48', /^STM32F0(71|72|78|91|98)/],
    ] as const) {
      const file = readdirSync(join(repoRoot, 'packs', 'st.stm32f0', 'devices')).find((name) => pattern.test(name));
      expect(file, source).toBeTruthy();
      const device = JSON.parse(readFileSync(join(repoRoot, 'packs', 'st.stm32f0', 'devices', file!), 'utf8')) as any;
      const project = structuredClone(base);
      project.device = {
        id: `st.stm32f0/${file!.replace(/\.json$/, '')}`,
        package: device.packages[0]!.name,
        pack: 'st.stm32f0@0.1.0',
      };
      project.pins = {};
      project.peripherals = {};
      project.clocks = {
        sources: { HSE: { enabled: true, freq: 8_000_000 } },
        targets: { SYSCLK: 48_000_000 },
        overrides: { source },
      };
      const resolved = await resolveProject(project, { packsRoot: join(repoRoot, 'packs') });
      expect(resolved.clock.sysclk, `${device.displayName} ${source}`).toBe(48_000_000);
      expect(resolved.clock.adcHz, `${device.displayName} ${source}`).toBeLessThanOrEqual(14_000_000);
      expect(resolved.clock.apb2Div, `${device.displayName} ${source}`).toBe(1);
    }
  });
});
