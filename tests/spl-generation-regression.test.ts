import { expect, it } from 'vitest';
import { loadPack } from '../src/core/pack.js';
import { resolveProject } from '../src/core/resolve.js';
import type { ProjectFile } from '../src/core/types.js';
import { renderProject } from '../src/codegen/generate.js';

async function generate(chip: string, peripherals: ProjectFile['peripherals'], keil = false) {
  const family = chip[6];
  const pack = 'st.stm32f' + family;
  const id = pack + '/' + chip;
  const device = (await loadPack('packs/' + pack)).devices.get(id)!;
  const resolved = await resolveProject({
    schema: 'mgcode.project/v1', name: 'test',
    device: { id, pack, package: device.packages[0]!.name },
    sdk: { adapter: 'st-spl-f' + family, mode: 'copy', path: 'packages/st.spl.f' + family },
    toolchain: keil ? { id: 'mdk', compiler: 'armcc' } : { id: 'cmake-gcc', compiler: 'gcc' },
    clocks: { sources: { HSE: { enabled: true, freq: 8000000 } }, targets: { SYSCLK: Math.min(device.core.maxClockHz, 168e6) } },
    pins: {}, peripherals,
    codegen: { outputDir: 'out', generateProject: true, structure: 'current' },
  });
  const files = renderProject(resolved);
  return (name: string) => files.find(f => f.path.endsWith(name))!.content;
}

it.each(['STM32F030C6Tx', 'STM32F103ZETx', 'STM32F407IEHx'])('uses actual memory in all target regions on %s', async chip => {
  const pack = 'st.stm32f' + chip[6];
  const { memory } = (await loadPack('packs/' + pack)).devices.get(pack + '/' + chip)!;
  const xml = (await generate(chip, {}, true))('Project.uvprojx');
  for (const [tag, bytes] of Object.entries({ IRAM: memory.ram, IROM: memory.flash, OCR_RVCT4: memory.flash, OCR_RVCT9: memory.ram })) {
    const region = xml.split('<' + tag + '>')[1]?.split('</' + tag + '>')[0];
    expect(Number(region?.match(/<Size>([^<]+)/)?.[1])).toBe(bytes);
  }
});

it('uses F0 APB2 serial gates, local drivers and an ELF suffix', async () => {
  const source = await generate('STM32F091RBTx', Object.fromEntries(
    ['USART6', 'USART7', 'USART8'].map(n => [n, { mode: 'Asynchronous', params: {} }]),
  ));
  for (const n of [6, 7, 8]) expect(source('stl_uart.c')).toContain('RCC_APB2Periph_USART' + n);
  expect(source('CMakeLists.txt')).toContain('/Drivers/STM32F0xx_StdPeriph_Driver');
  expect(source('CMakeLists.txt')).toContain('set(CMAKE_EXECUTABLE_SUFFIX ".elf")');
});

it('links F1 USB callbacks and uses a 16-bit backup marker', async () => {
  const config = { USB: { mode: 'Enabled', params: { usbRole: 'device' } }, RTC: { mode: 'Enabled', params: { clockSource: 'lsi' } } };
  const source = await generate('STM32F103C8Tx', config);
  expect(source('main.c')).toContain('STL_USB_Init();');
  expect(source('usb_endp.c')).toContain('void EP1_IN_Callback');
  expect(source('stl_rtc.h')).toContain('0xCCDDU');
  const xml = (await generate('STM32F103C8Tx', config, true))('Project.uvprojx');
  for (const file of ['usb_endp.c', 'stm32f10x_exti.c', 'usb_core.c']) {
    expect(xml).toContain(file);
    expect(source('CMakeLists.txt')).toContain(file);
  }
});

it.each([['STM32F407IEHx', 'FSMC'], ['STM32F427AGHx', 'FMC']])('selects the correct external memory driver on %s', async (chip, controller) => {
  const source = await generate(chip, { FSMC_NOR1: { mode: 'Enabled', params: { dataWidth: '16' } } });
  expect(source('stl_fsmc.c')).toContain(controller + '_NORSRAMInit(&init)');
  expect(source('CMakeLists.txt')).toContain('stm32f4xx_' + controller.toLowerCase() + '.c');
});

it.each(['ETH', 'DCMI', 'USB_OTG_FS', 'USB_OTG_HS'])('calls %s initialization exactly once', async instance => {
  const source = await generate('STM32F407IEHx', { [instance]: { mode: 'Enabled', params: { usbRole: 'device' } } });
  const name = instance.startsWith('USB_') ? 'USB' : instance;
  expect(source('main.c')).toContain('#include "stl_' + name.toLowerCase() + '.h"');
  expect(source('main.c').split('STL_' + name + '_Init();')).toHaveLength(2);
});
