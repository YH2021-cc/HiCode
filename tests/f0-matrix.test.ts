import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from '../src/core/paths.js';
import { loadProjectFile, resolveProject } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';
describe('STM32F0 全型号 USART1 生成矩阵', () => {
  it('111 个 F0 型号均可解析并生成 F0 UART 工程', async () => {
    const dir = join(repoRoot, 'packs', 'st.stm32f0', 'devices');
    const base = await loadProjectFile('workspace/STM32F103C8Tx/STM32F103C8Tx.mgproj');
    const failures: string[] = [];
    const files = readdirSync(dir).filter((name) => name.endsWith('.json'));
    for (const file of files) {
      const device = JSON.parse(readFileSync(join(dir, file), 'utf8')) as any;
      const pkg = device.packages[0];
      const tx = pkg.pins.find((pin: any) => pin.mux?.some((mux: any) => mux.signal === 'USART1_TX'))?.name;
      const rx = pkg.pins.find((pin: any) => pin.mux?.some((mux: any) => mux.signal === 'USART1_RX'))?.name;
      if (!tx || !rx) { failures.push(`${file}: no USART1 pins`); continue; }
      const project = structuredClone(base);
      project.device = { id: `st.stm32f0/${file.replace(/\.json$/, '')}`, package: pkg.name, pack: 'st.stm32f0@0.1.0' };
      project.clocks = { sources: { HSE: { enabled: true, freq: 8_000_000 } }, targets: { SYSCLK: 48_000_000 } };
      project.pins = { [tx]: { signal: 'USART1_TX' }, [rx]: { signal: 'USART1_RX' } };
      project.peripherals = { USART1: { mode: 'Asynchronous', params: { baudRate: 115200 } } };
      project.sdk = { adapter: 'st-spl-f0', path: 'packages/st.spl.f0', mode: 'copy' };
      project.toolchain = { id: 'cmake-gcc', compiler: 'gcc', generateUnderRoot: false, heapSize: '0x200', stackSize: '0x400' };
      try {
        const resolved = await resolveProject(project);
        const errors = resolved.diagnostics.filter((item) => item.severity === 'error');
        if (errors.length) { failures.push(`${file}: ${errors.map((item) => item.code).join(',')}`); continue; }
        const generated = renderProject(resolved);
        if (!generated.some((item) => item.path === 'Core/Src/stl_uart.c')) failures.push(`${file}: no uart`);
      } catch (error) { failures.push(`${file}: ${error instanceof Error ? error.message : String(error)}`); }
    }
    expect(files).toHaveLength(111);
    expect(failures).toEqual([]);
  }, 180_000);
});
