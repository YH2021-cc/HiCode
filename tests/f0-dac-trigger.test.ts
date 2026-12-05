import { describe, expect, it } from 'vitest';
import { loadProjectFile, resolveProject } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';

describe('STM32F0 DAC 触发源', () => {
  it('T15_TRGO 映射到 DAC_Trigger_T15_TRGO', async () => {
    const project = await loadProjectFile('workspace/STM32F103C8Tx/STM32F103C8Tx.mgproj');
    project.device = { id: 'st.stm32f0/STM32F072CBTx', package: 'LQFP48', pack: 'st.stm32f0@0.1.0' };
    project.clocks = { sources: { HSE: { enabled: true, freq: 8_000_000 } }, targets: { SYSCLK: 48_000_000 } };
    project.pins = { PA4: { signal: 'DAC_OUT1' } };
    project.peripherals = {
      DAC: { mode: 'Enabled', params: { out1: true, out1Trigger: 't15trgo', out1Wave: 'none' } },
    };
    project.sdk = { adapter: 'st-spl-f0', path: 'packages/st.spl.f0', mode: 'copy' };
    project.toolchain = { id: 'cmake-gcc', compiler: 'gcc', generateUnderRoot: false, heapSize: '0x200', stackSize: '0x400' };
    const resolved = await resolveProject(project, { packsRoot: 'packs' });
    const generated = renderProject(resolved);
    expect(generated.find((file) => file.path === 'Core/Src/stl_dac.c')?.content).toContain('DAC_Trigger_T15_TRGO');
  });
});
