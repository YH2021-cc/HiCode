import { describe, expect, it } from 'vitest';
import { loadProjectFile, resolveProject } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';

describe('STM32F0 DMA remap', () => {
  it('生成 DMA_RemapConfig 并保留通道', async () => {
    const project = await loadProjectFile('workspace/STM32F103C8Tx/STM32F103C8Tx.mgproj');
    project.device = { id: 'st.stm32f0/STM32F072CBTx', package: 'LQFP48', pack: 'st.stm32f0@0.1.0' };
    project.clocks = { sources: { HSE: { enabled: true, freq: 8_000_000 } }, targets: { SYSCLK: 48_000_000 } };
    project.pins = {
      PA4: { signal: 'SPI1_NSS' },
      PA5: { signal: 'SPI1_SCK' },
      PA6: { signal: 'SPI1_MISO' },
      PA7: { signal: 'SPI1_MOSI' },
    };
    project.peripherals = {
      SPI1: {
        mode: 'Enabled',
        params: { direction: 'tx', mode: 'master', dataSize: '8' },
        dma: [{
          request: 'SPI1_TX', stream: 'DMA1 Channel3', channel: 3, direction: 'm2p',
          priority: 'low', bufferSize: 16, remap: 'DMA1_CH3_SPI1_TX',
        }],
      },
    };
    project.sdk = { adapter: 'st-spl-f0', path: 'packages/st.spl.f0', mode: 'copy' };
    project.toolchain = { id: 'cmake-gcc', compiler: 'gcc', generateUnderRoot: false, heapSize: '0x200', stackSize: '0x400' };
    const resolved = await resolveProject(project, { packsRoot: 'packs' });
    const generated = renderProject(resolved);
    const dma = generated.find((file) => file.path === 'Core/Src/stl_spi_SPI1.c')?.content ?? '';
    expect(dma).toContain('DMA_RemapConfig(DMA1, DMA1_CH3_SPI1_TX)');
    expect(dma).toContain('DMA_Init(DMA1_Channel3');
    expect(generated.some((file) => file.path === 'Core/Src/stl_dma.c')).toBe(false);
  });
});
