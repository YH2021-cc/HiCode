import { describe, expect, it } from 'vitest';
import { loadProjectFile, resolveProject } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';

describe('STM32F0 ADC 模拟看门狗', () => {
  it('生成阈值和单通道 AWD 配置', async () => {
    const project = await loadProjectFile('workspace/STM32F103C8Tx/STM32F103C8Tx.mgproj');
    project.device = { id: 'st.stm32f0/STM32F072CBTx', package: 'LQFP48', pack: 'st.stm32f0@0.1.0' };
    project.clocks = { sources: { HSE: { enabled: true, freq: 8_000_000 } }, targets: { SYSCLK: 48_000_000 } };
    project.pins = { PA1: { signal: 'ADC_IN1' } };
    project.peripherals = {
      ADC: {
        mode: 'Enabled',
        params: {
          dataAlign: 'right',
          channels: [{ channel: '1', samplingTime: '6' }],
          analogWatchdog: true,
          watchdogMode: 'single',
          watchdogChannel: '1',
          watchdogLow: 100,
          watchdogHigh: 4000,
        },
      },
    };
    project.sdk = { adapter: 'st-spl-f0', path: 'packages/st.spl.f0', mode: 'copy' };
    project.toolchain = { id: 'cmake-gcc', compiler: 'gcc', generateUnderRoot: false, heapSize: '0x200', stackSize: '0x400' };
    const resolved = await resolveProject(project, { packsRoot: 'packs' });
    const content = renderProject(resolved).find((file) => file.path === 'Core/Src/stl_adc_ADC.c')?.content ?? '';
    expect(content).toContain('ADC_AnalogWatchdogThresholdsConfig(ADC1, 4000, 100)');
    expect(content).toContain('ADC_AnalogWatchdogSingleChannelConfig(ADC1, ADC_AnalogWatchdog_Channel_1)');
    expect(content).toContain('ADC_AnalogWatchdogCmd(ADC1, ENABLE)');
  });
});
