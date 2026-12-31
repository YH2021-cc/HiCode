import { includeMdkLvgl } from '../src/codegen/mdk-user.js';
import { expect, it } from 'vitest';
import { loadPack } from '../src/core/pack.js';
import { resolveProject } from '../src/core/resolve.js';
import type { ProjectFile } from '../src/core/types.js';
import { renderProject } from '../src/codegen/generate.js';

async function generate(chip: string, peripherals: ProjectFile['peripherals'], keil = false, middleware?: ProjectFile['middleware']) {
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
    pins: {}, peripherals, middleware,
    codegen: { outputDir: 'out', generateProject: true, structure: 'current' },
  });
  const files = renderProject(resolved);
  for (const file of files) {
    expect(file.path + '\n' + file.content, file.path).not.toMatch(/\b(?:__HAL_|HAL_|USE_HAL_DRIVER|STM32\w+_HAL[._])|\b\w+_HandleTypeDef\b/i);
  }
  return (name: string) => files.find(f => f.path.endsWith(name))!.content;
}

it.each(['STM32F030C6Tx', 'STM32F103ZETx', 'STM32F407IEHx'])('uses actual memory in all target regions on %s', async chip => {
  const pack = 'st.stm32f' + chip[6];
  const { memory } = (await loadPack('packs/' + pack)).devices.get(pack + '/' + chip)!;
  const xml = (await generate(chip, {}, true))('Project.uvprojx');
  const core = chip[6] === '1' ? '3' : chip[6];
  expect(xml).toContain('<AdsCpuType>"Cortex-M' + core + '"</AdsCpuType>');
  expect(xml.includes('FPU2')).toBe(core === '4');
  expect(xml).toContain('<RvdsVP>' + (core === '4' ? 2 : 0) + '</RvdsVP>');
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

it.each(['STM32F072CBTx', 'STM32F103ZETx', 'STM32F407ZGTx'])('generates documented native hooks and a valid one-shot timer on %s', async chip => {
  const middleware: ProjectFile['middleware'] = {
    rtos: 'freertos',
    freertos: {
      enabled: true, cmsisV2: false, useTimers: false, useTickHook: true, useIdleHook: true,
      useMallocFailedHook: true, checkStackOverflow: true, options: { heapScheme: 'heap_2' },
      timers: [{ 'Timer Name': 'sample', Type: 'osTimerOnce', Callback: 'OnSample', Period: 25 }],
    },
  };
  const get = await generate(chip, {}, false, middleware);
  const source = get('freertos.c');
  expect(source).toMatch(/xTimerCreate\("sample", .*pdMS_TO_TICKS\(25U\).*pdFALSE.*OnSample\)/);
  expect(source).toContain('timer service task');
  for (const hook of ['Tick', 'Idle', 'MallocFailed', 'StackOverflow']) expect(source).toContain('void vApplication'+hook+'Hook(');
  expect(get('FreeRTOSConfig.h')).toMatch(/configUSE_TIMERS\s+1/);
  expect(get('CMakeLists.txt')).toContain('heap_2.c');
  expect((await generate(chip, {}, true, middleware))('Project.uvprojx')).toContain('heap_2.c');
});

it('uses the CMSIS clock and a wide intermediate for the LVGL DMA2D benchmark', async () => {
  const { lvglSplSource } = await import('../app/electron/lvgl-copy.js');
  const original = 'uint32_t us = (DWT->CYCCNT * 1000000) / HAL_RCC_GetHCLKFreq();';
  const text = lvglSplSource('src/draw/stm32_dma2d/lv_gpu_stm32_dma2d.c', original);
  expect(text).toContain('(uint64_t)DWT->CYCCNT');
  expect(text).toContain('SystemCoreClock');
  expect(text).not.toContain('HAL_RCC');
});

it('selects the F4 SPL device header for LVGL 8 DMA2D and rejects unsupported parts', async () => {
  const { renderLvglConf } = await import('../app/shared/lvgl.js');
  const options = { LV_USE_GPU_STM32_DMA2D: true };
  expect(renderLvglConf('#ifndef LV_CONF_H\n#define LV_GPU_DMA2D_CMSIS_INCLUDE\n#endif /*LV_CONF_H*/', options))
    .toContain('#define LV_GPU_DMA2D_CMSIS_INCLUDE "stm32f4xx.h"');
  await expect(generate('STM32F103ZETx', {}, false, { lvgl: { enabled: true, options } }))
    .rejects.toThrow('不支持 DMA2D');
});

it.each(['STM32F072CBTx', 'STM32F103ZETx', 'STM32F407ZGTx'])('lists LVGL sources and resolves lv_conf.h in Keil on %s', async chip => {
  const raw = (await generate(chip, {}, true, { lvgl: { enabled: true } }))('Project.uvprojx');
  const xml = includeMdkLvgl(raw, ['lvgl.h', 'src/core/lv_obj.c', 'examples/main.c']);
  expect(xml).toContain('..\\Middlewares\\LVGL\\src\\core\\lv_obj.c');
  expect(xml).not.toContain('examples\\main.c');
  expect(xml).toMatch(/<Define>[^<]*LV_CONF_INCLUDE_SIMPLE<\/Define>/);
  expect(xml).toMatch(/<IncludePath>[^<]*\.\.\\Middlewares\\LVGL[;<]/);
  expect(() => includeMdkLvgl(raw, [])).toThrow(/LVGL/);
});
