import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from '../src/core/paths.js';
import { loadProjectFile, resolveProject } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';

const dir = join(repoRoot, 'packs', 'st.stm32f0', 'devices');
const baseFile = join(repoRoot, 'workspace', 'STM32F103C8Tx', 'STM32F103C8Tx.mgproj');
const cases = [
  { name: 'USART1', mode: 'Asynchronous', signals: ['USART1_TX', 'USART1_RX'], file: 'Core/Src/stl_uart.c' },
  { name: 'SPI1', mode: 'Enabled', signals: ['SPI1_SCK', 'SPI1_MISO', 'SPI1_MOSI'], file: 'Core/Src/stl_spi_SPI1.c' },
  { name: 'I2C1', mode: 'Enabled', signals: ['I2C1_SCL', 'I2C1_SDA'], file: 'Core/Src/stl_i2c_I2C1.c' },
  { name: 'TIM3', mode: 'Enabled', signals: ['TIM3_CH1'], file: 'Core/Src/stl_tim_TIM3.c' },
  { name: 'ADC', mode: 'Enabled', signals: ['ADC_IN1'], file: 'Core/Src/stl_adc_ADC.c' },
  { name: 'DAC', mode: 'Enabled', signals: ['DAC_OUT1'], file: 'Core/Src/stl_dac.c' },
  { name: 'DAC1', mode: 'Enabled', signals: ['DAC1_OUT1'], file: 'Core/Src/stl_dac.c' },
  { name: 'CAN', mode: 'Enabled', signals: ['CAN_RX', 'CAN_TX'], file: 'Core/Src/stl_can_CAN.c' },
  { name: 'I2S1', mode: 'Enabled', signals: ['I2S1_WS', 'I2S1_CK', 'I2S1_SD'], file: 'Core/Src/stl_i2s_I2S1.c' },
  { name: 'I2S2', mode: 'Enabled', signals: ['I2S2_WS', 'I2S2_CK', 'I2S2_SD'], file: 'Core/Src/stl_i2s_I2S2.c' },
  { name: 'COMP1', mode: 'Enabled', signals: ['COMP1_OUT', 'COMP1_INP'], file: 'Core/Src/stl_comp_COMP1.c' },
  { name: 'COMP2', mode: 'Enabled', signals: ['COMP2_OUT', 'COMP2_INP'], file: 'Core/Src/stl_comp_COMP2.c' },
  { name: 'HDMI_CEC', mode: 'Enabled', signals: ['CEC'], file: 'Core/Src/stl_cec.c' },
  { name: 'TSC', mode: 'Enabled', signals: ['TSC_G1_IO1', 'TSC_G1_IO2', 'TSC_G1_IO3', 'TSC_G1_IO4'], file: 'Core/Src/stl_tsc.c' },
];

const API_BY_INSTANCE: Record<string, string> = {
  USART1: 'USART_Init',
  SPI1: 'SPI_Init',
  I2C1: 'I2C_Init',
  TIM3: 'TIM_TimeBaseInit',
  ADC: 'ADC_Init',
  DAC: 'DAC_Init',
  DAC1: 'DAC_Init',
  CAN: 'CAN_Init',
  I2S1: 'I2S_Init',
  I2S2: 'I2S_Init',
  COMP1: 'COMP_Init',
  COMP2: 'COMP_Init',
  HDMI_CEC: 'CEC_Init',
  TSC: 'TSC->CR',
};

describe('STM32F0 全型号外设矩阵', () => {
  it('每个型号按实际可用外设生成对应文件', async () => {
    const base = await loadProjectFile(baseFile);
    const failures: string[] = [];
    const devices = readdirSync(dir).filter((name) => name.endsWith('.json'));
    for (const file of devices) {
      const device = JSON.parse(readFileSync(join(dir, file), 'utf8')) as any;
      const pkg = device.packages[0];
      for (const test of cases) {
        const instances = device.peripherals?.map((item: any) => item.instance) ?? [];
        if (!instances.includes(test.name)) continue;
        const pins: Record<string, { signal: string }> = {};
        for (const signal of test.signals) {
          const pin = pkg.pins.find((candidate: any) => candidate.mux?.some((mux: any) => mux.signal === signal));
          if (pin) pins[pin.name] = { signal };
        }
        if (Object.keys(pins).length !== test.signals.length) {
          failures.push(`${file} ${test.name}: missing pin ${test.signals.join('/')}`);
          continue;
        }
        const project = structuredClone(base);
        project.device = { id: `st.stm32f0/${file.replace(/\.json$/, '')}`, package: pkg.name, pack: 'st.stm32f0@0.1.0' };
        project.clocks = { sources: { HSE: { enabled: true, freq: 8_000_000 } }, targets: { SYSCLK: 48_000_000 } };
        project.pins = pins;
        project.peripherals = { [test.name]: { mode: test.mode, params: {} } };
        project.sdk = { adapter: 'st-spl-f0', path: '../../packages/st.spl.f0', mode: 'copy' };
        project.toolchain = { id: 'cmake-gcc', compiler: 'gcc', generateUnderRoot: false, heapSize: '0x200', stackSize: '0x400' };
        try {
          const resolved = await resolveProject(project);
          const errors = resolved.diagnostics.filter((item) => item.severity === 'error');
          if (errors.length) { failures.push(`${file} ${test.name}: ${errors.map((item) => item.code).join(',')}`); continue; }
          const generated = renderProject(resolved);
          const generatedFile = generated.find((item) => item.path === test.file);
          if (!generatedFile) failures.push(`${file} ${test.name}: missing ${test.file}`);
          const api = API_BY_INSTANCE[test.name];
          if (generatedFile && api && !generatedFile.content.includes(api)) {
            failures.push(`${file} ${test.name}: missing SPL API ${api}`);
          }
        } catch (error) {
          failures.push(`${file} ${test.name}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    }
    expect(failures).toEqual([]);
  }, 180_000);
});
