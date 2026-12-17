import { expect, it } from 'vitest';
import { loadProjectFile, resolveProject } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';

async function sample(chip: string, pkg: string, mhz: number) {
  const p = await loadProjectFile('workspace/STM32F103C8Tx/STM32F103C8Tx.mgproj');
  const family = 'f' + chip[6];
  const pack = 'st.stm32' + family;
  p.device = { id: pack + '/' + chip, package: pkg, pack };
  p.sdk = { adapter: 'st-spl-' + family, path: 'packages/st.spl.' + family, mode: 'copy' };
  p.clocks = { sources: { HSE: { enabled: true, freq: 8000000 } }, targets: { SYSCLK: mhz * 1e6 } };
  p.peripherals = {};
  p.pins = {};
  return p;
}

it('uses F0 SPI widths, watchdog window, CRC and RTC configuration', async () => {
  const p = await sample('STM32F072CBTx', 'LQFP48', 48);
  p.peripherals = {
    USART1: { mode: 'Multiprocessor Communication', params: { address: 2, wakeUp: 'address' } },
    SPI1: { mode: 'Enabled', params: { dataSize: '12' } },
    CRC: { mode: 'Enabled', params: { initial: 42, reverseIn: '8bits' } },
    IWDG: { mode: 'Enabled', params: { window: 1234 } },
    RTC: { mode: 'Enabled', params: { clockSource: 'lsi', output: 'alarmA', calibrationValue: 18, calibrationSign: 'negative' } },
    IRTIM: { mode: 'Enabled', params: { envelope: 'TIM16' } },
  };
  const resolved = await resolveProject(p);
  expect(resolved.diagnostics.filter(d => d.severity === 'error')).toEqual([]);
  const src = renderProject(resolved).filter(f => f.path.endsWith('.c')).map(f => f.content).join('\n');
  for (const token of ['USART_MuteModeWakeUpConfig(USART1, USART_WakeUp_AddressMark)', 'SPI_DataSize_12b', 'CRC_SetInitRegister(42U)', 'IWDG_SetWindowValue(1234U)',
    'RTC_Output_AlarmA', 'RTC_SmoothCalibPlusPulses_Reset, 18U', 'STL_IRTIM_Init();']) expect(src).toContain(token);
});

it('rejects unsupported timer and single ADC modes and exposes F100 CEC', async () => {
  const p = await sample('STM32F100RBTx', 'LQFP64', 24);
  p.peripherals = { TIM15: { mode: 'Enabled', params: { counterMode: 'down' } },
    ADC1: { mode: 'Enabled', params: { commonMode: 'reginjec' } } };
  const bad = await resolveProject(p);
  expect(bad.diagnostics.filter(d => d.code === 'PERIPHERAL_PARAMETER_UNSUPPORTED')).toHaveLength(2);
  p.peripherals = { HDMI_CEC: { mode: 'Enabled', params: { address: 3 } },
    RTC: { mode: 'Enabled', params: { clockSource: 'lsi', calibrationValue: 9, output: 'second' } } };
  p.pins = { PB8: { signal: 'CEC' } };
  const files = renderProject(await resolveProject(p));
  expect(files.find(f => f.path.endsWith('/stl_cec.c'))?.content).toContain('CEC_OwnAddressConfig(3U)');
  expect(files.find(f => f.path.endsWith('/stl_rtc.c'))?.content).toContain('BKP_RTCOutputSource_Second');
});

it('emits UART7, I2S and accelerator initialization on F4', async () => {
  const p = await sample('STM32F439ZITx', 'LQFP144', 180);
  p.peripherals = {
    UART7: { mode: 'Asynchronous', params: { baudRate: 57600 } },
    I2S2: { mode: 'Enabled', params: { audioFreq: 44100 } },
    RNG: { mode: 'Enabled' }, HASH: { mode: 'Enabled' }, CRYP: { mode: 'Enabled' },
    LTDC: { mode: 'Enabled' }, DMA2D: { mode: 'Enabled' }, SAI1: { mode: 'Enabled' },
  };
  const files = renderProject(await resolveProject(p));
  const src = files.find(f => f.path.endsWith('/main.c'))?.content;
  for (const id of ['RNG', 'HASH', 'CRYP', 'SAI1', 'LTDC', 'DMA2D', 'UART7'])
    expect(src).toContain('STL_' + id + '_Init();');
  expect(files.find(f => f.path.endsWith('/stl_spi.c'))?.content).toContain('I2S_AudioFreq = 44100U');
  expect(files.find(f => f.path.endsWith('/stl_uart.c'))?.content).toContain('57600U');
});
