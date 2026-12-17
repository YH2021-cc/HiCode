import { it, expect } from 'vitest';
import { readdirSync } from 'node:fs';
import { routing, planDma, vectorNames, limits } from '../src/core/routes.js';
import { loadProjectFile, resolveProject } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';

it('covers every supported device with matching interrupt vectors and DMA slots', () => {
  let count = 0;
  for (const family of ['f0', 'f1', 'f4']) {
    for (const file of readdirSync('packs/st.stm32' + family + '/devices').filter((f) => f.endsWith('.json'))) {
      const id = file.slice(0, -5),
        profile = routing(id)!;
      expect(profile, id).toBeDefined();
      expect(profile.vectors.USART1_IRQn, id).toBeDefined();
      expect(profile.routes.USART1_RX, id).toBeDefined();
      for (const [slot, irq] of Object.entries(profile.slots)) {
        if (!profile.vectors[irq] || !slot.includes(family === 'f4' ? 'Stream' : 'Channel'))
          throw Error(id + ' ' + slot + ' ' + irq);
      }
      for (const [name, options] of Object.entries(profile.routes)) {
        for (const [slot, channel] of Object.entries(options)) {
          if (
            !profile.slots[slot] ||
            !Number.isInteger(channel) ||
            channel < 0 ||
            channel > (family === 'f4' ? 15 : 7)
          )
            throw Error(id + ' ' + name + ' ' + slot);
        }
      }
      count++;
    }
  }
  expect(count).toBeGreaterThanOrEqual(340);
});

it('maps combined and separate vectors by exact chip', () => {
  expect(routing('STM32F072CBTx')?.slots['DMA1 Channel3']).toBe('DMA1_Channel2_3_IRQn');
  expect(routing('STM32F091RCTx')?.slots['DMA2 Channel2']).toBe('DMA1_Ch2_3_DMA2_Ch1_2_IRQn');
  expect(routing('STM32F103ZETx')?.slots['DMA2 Channel4']).toBe('DMA2_Channel4_5_IRQn');
  expect(routing('STM32F107VCTx')?.slots['DMA2 Channel4']).toBe('DMA2_Channel4_IRQn');
  expect(routing('STM32F102C4Tx')?.vectors.USB_LP_CAN1_RX0_IRQn).toBeDefined();
  expect(routing('STM32F103C8Tx')?.vectors.RTCAlarm_IRQn).toBeDefined();
  expect(routing('STM32F103C8Tx')?.slots['DMA2 Channel1']).toBeUndefined();
  expect(routing('STM32F407VGT6')?.routes.USART1_RX?.['DMA2 Stream2']).toBe(4);
  expect(vectorNames('STM32F072CBTx', 'USART3', []).map((x) => x.irq)).toContain('USART3_4_IRQn');
  expect(limits('STM32F072CBTx', 4)).toEqual({ preempt: 3, sub: 0 });
  expect(limits('STM32F407VETx', 2)).toEqual({ preempt: 3, sub: 3 });
});

it('rejects collisions before saving and uses channel numbers from the selected stream', async () => {
  const p = await loadProjectFile('workspace/STM32F407ZGTx/stm32f407zgtx.mgproj');
  const row = { request: 'USART1_RX', stream: 'DMA2 Stream2', direction: 'p2m', priority: 'low' };
  p.peripherals = {};
  expect(planDma(p, 'USART1', [row])[0]?.channel).toBe(4);
  p.peripherals.USART6 = { mode: 'Asynchronous', dma: [{ ...row, request: 'USART6_RX' }] };
  expect(() => planDma(p, 'USART1', [row])).toThrow(/冲突/);
  expect(() => planDma(p, 'USART1', [{ ...row, stream: 'DMA1 Stream0' }])).toThrow(/不支持/);
});

it('renders advanced timer vectors separately and supports an application-owned handler', async () => {
  const p = await loadProjectFile('workspace/STM32F103C8Tx/STM32F103C8Tx.mgproj');
  p.peripherals = {
    TIM1: {
      mode: 'Enabled',
      irqs: ['TIM1_CC_IRQn', 'TIM1_BRK_IRQn'].map((irq) => ({
        name: irq,
        irq,
        enabled: true,
        preempt: 0,
        sub: 0,
      })),
    },
  };
  p.nvic = { handlers: { TIM1_CC_IRQn: false }, order: ['TIM1_CC_IRQn'], initEnabled: { TIM1_BRK_IRQn: false } };
  p.dmaMemory = [{ request: 'MEMTOMEM', stream: 'DMA1 Channel7', direction: 'm2m', priority: 'low' }];
  const files = renderProject(await resolveProject(p))
    .map((f) => f.content)
    .join('\n');
  expect(files).toMatch(/#if 0 .*application.*\nvoid TIM1_CC_IRQHandler/);
  expect(files).toContain('void TIM1_BRK_IRQHandler');
  expect(files).toContain('NVIC_EnableIRQ(TIM1_CC_IRQn);');
  expect(files).not.toContain('nvic.NVIC_IRQChannel = TIM1_BRK_IRQn;');
  expect(files).toContain('STL_DMA1_Channel7_Copy');
});

it('emits F0 DMA2 setup and the shared forced vector', async () => {
  const p = await loadProjectFile('workspace/STM32F103C8Tx/STM32F103C8Tx.mgproj');
  p.device = { id: 'st.stm32f0/STM32F091RCTx', package: 'LQFP64', pack: 'st.stm32f0@0.1.0' };
  p.sdk = { adapter: 'st-spl-f0', path: 'packages/st.spl.f0', mode: 'copy' };
  p.clocks = { sources: { HSE: { enabled: true, freq: 8000000 } }, targets: { SYSCLK: 48000000 } };
  p.pins = { PA9: { signal: 'USART1_TX' }, PA10: { signal: 'USART1_RX' } };
  p.peripherals = {
    USART1: {
      mode: 'Asynchronous',
      dma: [{ request: 'USART1_RX', stream: 'DMA2 Channel2', priority: 'low', direction: 'p2m' }],
    },
  };
  p.nvic = { forceDma: true };
  const files = renderProject(await resolveProject(p))
    .map((f) => f.content)
    .join('\n');
  expect(files).toContain('DMA_Init(DMA2_Channel2');
  expect(files).toContain('DMA1_Ch2_3_DMA2_Ch1_2_IRQn');
});
