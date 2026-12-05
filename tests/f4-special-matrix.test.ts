import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { repoRoot } from '../src/core/paths.js';
import { loadProjectFile, resolveProject } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';

describe('STM32F4 专用外设逐型号矩阵', () => {
  it('每个型号的 DCMI/DMA2D/SAI1/LTDC 都能生成对应文件', async () => {
    const base = await loadProjectFile('workspace/STM32F407ZGTx/stm32f407zgtx.mgproj');
    const dir = join(repoRoot, 'packs', 'st.stm32f4', 'devices');
    const expected: Record<string, string> = {
      DCMI: 'Core/Src/stl_dcmi.c',
      DMA2D: 'Core/Src/stl_dma2d.c',
      SAI1: 'Core/Src/stl_sai.c',
      LTDC: 'Core/Src/stl_ltdc.c',
    };
    for (const file of readdirSync(dir).filter((name) => name.endsWith('.json'))) {
      const device = JSON.parse(readFileSync(join(dir, file), 'utf8')) as {
        displayName: string;
        packages: { name: string }[];
        core?: { maxClockHz?: number };
        peripherals: { instance: string }[];
      };
      for (const [instance, expectedPath] of Object.entries(expected)) {
        if (!device.peripherals.some((item) => item.instance === instance)) continue;
        const project = structuredClone(base);
        project.device = {
          id: `st.stm32f4/${file.replace(/\.json$/, '')}`,
          package: device.packages[0]!.name,
          pack: 'st.stm32f4@0.2.0',
        };
        project.toolchain = {
          id: 'cmake-gcc',
          compiler: 'gcc',
          generateUnderRoot: false,
          heapSize: '0x200',
          stackSize: '0x400',
        };
        project.clocks = {
          sources: { HSE: { enabled: true, freq: 8_000_000 } },
          targets: { SYSCLK: device.core?.maxClockHz ?? 168_000_000 },
        };
        project.pins = {};
        project.peripherals = { [instance]: { mode: 'Enabled', params: {} } };
        const resolved = await resolveProject(project);
        expect(
          resolved.diagnostics.filter((item) => item.severity === 'error'),
          `${device.displayName} ${instance}`,
        ).toEqual([]);
        const files = renderProject(resolved);
        expect(
          files.some((item) => item.path === expectedPath),
          `${device.displayName} ${instance}`,
        ).toBe(true);
      }
    }
  }, 180_000);
});
