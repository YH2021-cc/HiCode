import { expect, it } from 'vitest';
import { loadProjectFile, resolveProject } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';

async function fixture(id = 'STM32F103ZETx', pkg = 'LQFP144') {
  const project = await loadProjectFile('workspace/STM32F103C8Tx/STM32F103C8Tx.mgproj');
  const family = id.slice(5, 7).toLowerCase();
  project.device = { id: `st.stm32${family}/${id}`, package: pkg, pack: 'st.stm32' + family };
  project.sdk = { adapter: 'st-spl-' + family, path: 'packages/st.spl.' + family, mode: 'copy' };
  project.pins = {};
  project.peripherals = {};
  return project;
}

it('releases JTAG before SPI3 even without GPIO outputs and preserves SWD', async () => {
  const p = await fixture();
  p.pins = { PB3: { signal: 'SPI3_SCK' }, PB4: { signal: 'SPI3_MISO' }, PB5: { signal: 'SPI3_MOSI' } };
  p.peripherals = { SPI3: { mode: 'Enabled' } };
  const files = renderProject(await resolveProject(p));
  const system = files.find(f => f.path.endsWith('/stl_system_config.c'))!.content;
  expect(system).toMatch(/STL_Clock_Init[\s\S]*RCC_APB2Periph_AFIO[\s\S]*GPIO_PinRemapConfig\(GPIO_Remap_SWJ_JTAGDisable, ENABLE\)/);
  expect(system).not.toContain('GPIO_Remap_SWJ_Disable');
  expect(files.find(f => f.path.endsWith('/main.c'))!.content).toMatch(/STL_Clock_Init\(\);[\s\S]*STL_SPI3_Init\(\);/);
});

it.each([['STM32F103ZETx','LQFP144'], ['STM32F072CBTx','LQFP48'], ['STM32F407VGTx','LQFP100']])(
  'preloads both levels before GPIO output mode on %s', async (id, pkg) => {
    const p = await fixture(id, pkg);
    p.pins = { PB12: { signal: 'GPIO_Output', init: 'high' }, PB13: { signal: 'GPIO_Output', init: 'low' } };
    const source = renderProject(await resolveProject(p)).find(f => f.path.endsWith('/stl_gpio.c'))!.content;
    const init = source.split('GPIO_Init(GPIOB,');
    expect(init[0]).toMatch(/GPIO_(WriteBit\(GPIOB, GPIO_Pin_12, Bit_SET|SetBits\(GPIOB, GPIO_Pin_12)\)/);
    expect(init[1]).toMatch(/GPIO_(WriteBit\(GPIOB, GPIO_Pin_13, Bit_RESET|ResetBits\(GPIOB, GPIO_Pin_13)\)/);
    expect(init).toHaveLength(3);
  });

it('warns only for affected PB7 outputs with an enabled FSMC bank', async () => {
  const p = await fixture();
  const warnings = async () => (await resolveProject(p)).diagnostics.filter(d => d.code === 'FSMC_NADV_PB7');
  p.pins = { PB6: { signal: 'I2C1_SCL' }, PB7: { signal: 'I2C1_SDA' } };
  p.peripherals = { I2C1: { mode: 'Enabled' } };
  expect(await warnings()).toHaveLength(0);
  p.peripherals.FSMC_NOR4 = { mode: 'Enabled' };
  expect(await warnings()).toMatchObject([{ severity: 'warning', message: expect.stringContaining('I2C1_SDA') }]);
  p.pins = { PB8: { signal: 'I2C1_SCL' }, PB9: { signal: 'I2C1_SDA' } };
  expect(await warnings()).toHaveLength(0);
  p.pins = { PB7: { signal: 'TIM4_CH2' } };
  p.peripherals = { FSMC_NOR4: { mode: 'Enabled' }, TIM4: { mode: 'Enabled', params: { ch2Mode: 'input' } } };
  expect(await warnings()).toHaveLength(0);
  p.peripherals.TIM4 = { mode: 'Enabled', params: { ch2Mode: 'pwm1' } };
  expect(await warnings()).toHaveLength(1);
  p.device.id = 'st.stm32f1/STM32F103ZGTx';
  expect(await warnings()).toHaveLength(0);
});
