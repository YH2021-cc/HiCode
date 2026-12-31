import { checkSharedDmaRemap, planDma, routing } from '../src/core/routes.js';
import type { ProjectFile } from '../src/core/types.js';
import db from '../src/core/cube-routes.json';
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

it('keeps paired F07x DMA routes on the same SYSCFG selection', () => {
  for (const id of Object.keys(db.devices).filter(id => /^STM32F07[128]/.test(id))) {
    const project = { device: { id } } as ProjectFile;
    for (const bus of ['I2C1', 'USART2', 'USART3', 'SPI2']) {
      const routes = routing(id)!.routes;
      const rows = ['RX', 'TX'].map(tail => {
        const request = bus + '_' + tail;
        return Object.keys(routes[request]!).map(stream => ({
          request, stream, priority: 'high', direction: tail === 'TX' ? 'm2p' : 'p2m',
        }));
      });
      for (const rx of rows[0]!) for (const tx of rows[1]!) {
        const remapped = (s: string) => s.endsWith('6') || s.endsWith('7');
        if (remapped(rx.stream) !== remapped(tx.stream)) {
          expect(() => planDma(project, bus, [rx, tx])).toThrow(/重映射冲突/);
          expect(() => checkSharedDmaRemap('STM32F091CBTx', [rx, tx])).not.toThrow();
        } else {
          expect(planDma(project, bus, [rx, tx])).toHaveLength(2);
        }
      }
    }
  }
});

it('rejects unavailable timers and incompatible DMA routes in imported projects', async () => {
  const project = await loadProjectFile('workspace/STM32F103C8Tx/STM32F103C8Tx.mgproj');
  project.device = { id: 'st.stm32f0/STM32F072CBTx', package: 'LQFP48', pack: 'st.stm32f0@0.1.0' };
  project.clocks = { sources: { HSE: { enabled: true, freq: 8_000_000 } }, targets: { SYSCLK: 48_000_000 } };
  project.pins = {};
  project.peripherals = {};
  const resolved = await resolveProject(project, { packsRoot: 'packs' });
  resolved.file.peripherals = { TIM8: { mode: 'Enabled' } };
  expect(() => renderProject(resolved)).toThrow(/不支持 TIM8/);
  resolved.file.peripherals = { I2C1: { mode: 'Enabled', dma: [
    { request: 'I2C1_RX', stream: 'DMA1 Channel3', direction: 'p2m', priority: 'low' },
    { request: 'I2C1_TX', stream: 'DMA1 Channel6', direction: 'm2p', priority: 'low' },
  ] } };
  expect(() => renderProject(resolved)).toThrow(/重映射冲突/);
});
