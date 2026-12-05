import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { repoRoot } from '../src/core/paths.js';
import { loadProjectFile, resolveProject } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';

describe('STM32F4 非空外设组合矩阵', () => {
  it('每个型号同时生成 USART1 与自身支持的专用外设', async () => {
    const base = await loadProjectFile('workspace/STM32F407ZGTx/stm32f407zgtx.mgproj');
    const dir = join(repoRoot, 'packs', 'st.stm32f4', 'devices');
    const specials = ['DCMI', 'DMA2D', 'SAI1', 'LTDC'] as const;
    const expected: Record<string, string> = {
      DCMI: 'Core/Src/stl_dcmi.c',
      DMA2D: 'Core/Src/stl_dma2d.c',
      SAI1: 'Core/Src/stl_sai.c',
      LTDC: 'Core/Src/stl_ltdc.c',
    };
    for (const file of readdirSync(dir).filter((name) => name.endsWith('.json'))) {
      const device = JSON.parse(readFileSync(join(dir, file), 'utf8')) as {
        displayName: string;
        packages: { name: string; pins: { name: string; mux?: { signal: string }[] }[] }[];
        core?: { maxClockHz?: number };
        peripherals: { instance: string }[];
      };
      const pkg = device.packages[0]!;
      const tx = pkg.pins.find((pin) => pin.mux?.some((mux) => mux.signal === 'USART1_TX'))?.name;
      const rx = pkg.pins.find((pin) => pin.mux?.some((mux) => mux.signal === 'USART1_RX'))?.name;
      expect(tx, device.displayName).toBeTruthy();
      expect(rx, device.displayName).toBeTruthy();
      const enabled = specials.filter((name) =>
        device.peripherals.some((item) => item.instance === name),
      );
      const project = structuredClone(base);
      project.device = {
        id: `st.stm32f4/${file.replace(/\.json$/, '')}`,
        package: pkg.name,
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
      project.pins = {
        [tx!]: { signal: 'USART1_TX' },
        [rx!]: { signal: 'USART1_RX' },
      };
      project.peripherals = {
        USART1: { mode: 'Asynchronous', params: { baudRate: 115200 } },
        ...Object.fromEntries(enabled.map((name) => [name, { mode: 'Enabled', params: {} }])),
      };
      const resolved = await resolveProject(project);
      expect(
        resolved.diagnostics.filter((item) => item.severity === 'error'),
        device.displayName,
      ).toEqual([]);
      const files = renderProject(resolved);
      expect(files.some((item) => item.path === 'Core/Src/stl_uart.c'), device.displayName).toBe(true);
      for (const name of enabled) {
        expect(files.some((item) => item.path === expected[name]), `${device.displayName} ${name}`).toBe(true);
      }
    }
  }, 180_000);
});
