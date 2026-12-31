import { describe, expect, it } from 'vitest';
import { loadProjectFile, resolveProject } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';

async function projectForF0() {
  const project = await loadProjectFile('workspace/STM32F103C8Tx/STM32F103C8Tx.mgproj');
  project.device = { id: 'st.stm32f0/STM32F072CBTx', package: 'LQFP48', pack: 'st.stm32f0@0.1.0' };
  project.clocks = { sources: { HSE: { enabled: true, freq: 8_000_000 } }, targets: { SYSCLK: 48_000_000 } };
  project.pins = { PA9: { signal: 'USART1_TX' }, PA10: { signal: 'USART1_RX' } };
  project.peripherals = { USART1: { mode: 'Asynchronous', params: { baudRate: 115200 } } };
  project.sdk = { adapter: 'st-spl-f0', path: 'packages/st.spl.f0', mode: 'copy' };
  project.toolchain = { id: 'cmake-gcc', compiler: 'gcc', generateUnderRoot: false, heapSize: '0x200', stackSize: '0x400' };
  project.middleware = { rtos: 'cmsis-rtos-v2', freertos: { enabled: true, cmsisV2: true, tickSource: 'TIM2', tickRate: 1000 } };
  return project;
}

describe('FreeRTOS 系统时基', () => {
  it('F0 使用 TIM2 时生成自定义 tick，且延时函数为空实现', async () => {
    const project = await projectForF0();
    project.codegen = { outputDir: 'out', generateProject: true, structure: 'current' };
    project.sys = { vectorTable: 'flash', vectorOffset: '0x0', systick: { enabled: true, delay: true } };
    const resolved = await resolveProject(project, { packsRoot: 'packs' });
    const files = renderProject(resolved);
    const source = files.find((file) => file.path === 'Core/Src/freertos.c')?.content ?? '';
    const config = files.find((file) => file.path === 'Core/Inc/FreeRTOSConfig.h')?.content ?? '';
    const delay = files.find((file) => file.path === 'BSP/bsp_delay.c')?.content ?? '';
    expect(source).toContain('void vPortSetupTimerInterrupt(void)');
    expect(source).toContain('TIM2_IRQHandler');
    expect(source).toContain('xPortSysTickHandler()');
    expect(config).not.toContain('#define xPortSysTickHandler');
    expect(config).toMatch(/#define configSUPPORT_STATIC_ALLOCATION\s+0/);
    expect(delay).toContain('FreeRTOS owns the system time base');
    expect(delay).toContain('(void)us;');
  });

  it('F1 CMSIS v2 由 cmsis_os2.c 接管 SysTick，且 stl_delay 为空实现', async () => {
    const project = await loadProjectFile('workspace/STM32F103C8Tx/STM32F103C8Tx.mgproj');
    project.middleware = { rtos: 'cmsis-rtos-v2', freertos: { enabled: true, cmsisV2: true, tickSource: 'systick', tickRate: 1000 } };
    project.sys = { vectorTable: 'flash', vectorOffset: '0x0', systick: { enabled: true, delay: true } };
    project.codegen = { outputDir: 'out', generateProject: true, structure: 'legacy' };
    const resolved = await resolveProject(project, { packsRoot: 'packs' });
    const files = renderProject(resolved);
    const config = files.find((file) => file.path === 'Core/Inc/FreeRTOSConfig.h')?.content ?? '';
    const source = files.find((file) => file.path === 'Core/Src/stl_delay.c')?.content ?? '';
    // CMSIS-RTOS v2 supplies SysTick_Handler and calls the unaliased port handler.
    expect(config).toMatch(/#define INCLUDE_xTaskAbortDelay\s+1/);
    expect(config).toMatch(/#define configKERNEL_PROVIDED_STATIC_MEMORY\s+1/);
    expect(config).not.toContain('#define xPortSysTickHandler');
    expect(files.find(f => f.path.endsWith('/stl_os_tick.c'))?.content).toContain('SysTick->LOAD - SysTick->VAL');
    resolved.file.middleware!.freertos!.tickSource = 'TIM2';
    resolved.clock.apb1Div = 4;
    resolved.clock.pclk1 = 18000000;
    const timer = renderProject(resolved).find(f => f.path.endsWith('/stl_os_tick.c'))!.content;
    expect(timer).toContain('TIM2->CNT * 2U');
    expect(timer).toContain('(TIM2->ARR + 1U) * 2U');
    project.middleware.freertos!.tickSource = 'systick';
    project.middleware.freertos!.cmsisV2 = false;
    const native = renderProject(await resolveProject(project, { packsRoot: 'packs' }));
    expect(native.find(f => f.path.endsWith('/FreeRTOSConfig.h'))?.content)
      .toContain('#define xPortSysTickHandler SysTick_Handler');
    expect(config).toContain('#define vPortSVCHandler SVC_Handler');
    expect(config).toContain('#define xPortPendSVHandler PendSV_Handler');
    expect(source).toContain('FreeRTOS owns the system time base');
    expect(source).toContain('(void)ms;');
  });
});

it('uses project LVGL memory settings with a vendor template and honors explicit options', async () => {
  const project = await loadProjectFile('workspace/STM32F103C8Tx/STM32F103C8Tx.mgproj');
  const lvglTemplate = '#ifndef LV_CONF_H\n#define LV_CONF_H\n#define LV_MEM_SIZE (48U * 1024U)\n#define LV_COLOR_DEPTH 32\n#endif /*LV_CONF_H*/';
  for (const explicit of [false, true]) {
    project.middleware = { lvgl: { enabled: true, memKB: 16, colorDepth: 16,
      options: explicit ? { LV_MEM_SIZE: 8192 } : {} } };
    const files = renderProject(await resolveProject(project), { lvglTemplate });
    const config = files.find(f => f.path.endsWith('/lv_conf.h'))?.content;
    expect(config).toContain('#define LV_COLOR_DEPTH 16');
    expect(config).toContain('#define LV_MEM_SIZE ' + (explicit ? 8192 : 16384));
  }
});

it('reserves the timer and its update vector when FreeRTOS uses an advanced timer', async () => {
  const project = await projectForF0();
  const fr = project.middleware!.freertos!;
  fr.tickSource = 'TIM1';
  fr.heapSize = 9216;
  const resolved = await resolveProject(project, { packsRoot: 'packs' });
  const files = renderProject(resolved);
  const source = files.find(f => f.path.endsWith('/freertos.c'))!.content;
  expect(source).toContain('TIM1_BRK_UP_TRG_COM_IRQHandler');
  expect(source).toContain('configLIBRARY_LOWEST_INTERRUPT_PRIORITY');
  expect(files.find(f => f.path.endsWith('/FreeRTOSConfig.h'))!.content).toMatch(/configTOTAL_HEAP_SIZE\s+9216U/);
  resolved.file.peripherals!.TIM1 = { mode: 'Enabled' };
  expect(() => renderProject(resolved)).toThrow(/时基冲突/);
});

it('uses HCLK for kernel ticks and rejects SysTick reload overflow', async () => {
  const project = await loadProjectFile('workspace/STM32F103C8Tx/STM32F103C8Tx.mgproj');
  project.middleware = { freertos: { enabled: true, tickSource: 'systick', tickRate: 1000, cmsisV2: false } };
  const resolved = await resolveProject(project, { packsRoot: 'packs' });
  resolved.clock.hclk = 140625.5;
  resolved.clock.pclk1 = 8789.0625;
  const fractional = renderProject(resolved);
  expect(fractional.find(f => f.path.endsWith('/FreeRTOSConfig.h'))!.content).toMatch(/configCPU_CLOCK_HZ\s+140626U/);
  expect(fractional.find(f => f.path.endsWith('/stl_config.h'))!.content).toMatch(/STL_PCLK1_HZ\s+8789UL/);
  resolved.clock.hclk = 36000000;
  expect(renderProject(resolved).find(f => f.path.endsWith('/FreeRTOSConfig.h'))!.content).toMatch(/configCPU_CLOCK_HZ\s+36000000U/);
  resolved.file.middleware!.freertos!.tickRate = 1;
  expect(() => renderProject(resolved)).toThrow(/24 位/);
  resolved.clock.hclk = 100000;
  resolved.file.middleware!.freertos!.tickRate = 100000;
  expect(() => renderProject(resolved)).toThrow(/两个 HCLK/);
});

it('reports internal memory pools above RAM without charging external LVGL allocations', async () => {
  const project = await projectForF0();
  project.middleware!.freertos!.heapSize = 4096;
  project.middleware!.lvgl = { enabled: true, options: { LV_MEM_SIZE: 16384 } };
  const warning = async () => (await resolveProject(project, { packsRoot: 'packs' })).diagnostics
    .some(d => d.code === 'MIDDLEWARE_RAM_BUDGET');
  expect(await warning()).toBe(true);
  project.middleware!.lvgl.options!.LV_MEM_CUSTOM = true;
  expect(await warning()).toBe(false);
});
