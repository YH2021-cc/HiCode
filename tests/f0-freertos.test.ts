import { describe, expect, it } from 'vitest';
import { loadProjectFile, resolveProject } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';

describe('STM32F0 FreeRTOS 生成', () => {
  it.each([false,true])('生成任务、队列、定时器、信号量与事件组 CMSIS=%s', async (cmsisV2) => {
    const project = await loadProjectFile('tests/fixtures/STM32F103C8Tx.mgproj');
    project.device = { id: 'st.stm32f0/STM32F072CBTx', package: 'LQFP48', pack: 'st.stm32f0@0.1.0' };
    project.clocks = { sources: { HSE: { enabled: true, freq: 8_000_000 } }, targets: { SYSCLK: 48_000_000 } };
    project.pins = { PA9: { signal: 'USART1_TX' }, PA10: { signal: 'USART1_RX' } };
    project.peripherals = { USART1: { mode: 'Asynchronous', params: { baudRate: 115200 } } };
    project.sdk = { adapter: 'st-spl-f0', path: 'packages/st.spl.f0', mode: 'copy' };
    project.toolchain = { id: 'cmake-gcc', compiler: 'gcc', generateUnderRoot: false, heapSize: '0x200', stackSize: '0x400' };
    project.middleware = {
      rtos: cmsisV2 ? 'cmsis-rtos-v2' : 'freertos',
      freertos: {
        enabled: true,
        cmsisV2,
        tasks: [{ 'Task Name': 'defaultTask', Priority: 'osPriorityNormal', 'Stack Size (Words)': '128', 'Entry Function': 'StartDefaultTask' }],
        queues: [{ 'Queue Name': 'queue0', 'Queue Size': '8', 'Item Size': 'uint8_t' }],
        timers: [{ 'Timer Name': 'timer0' }],
        binarySemaphores: [{ 'Semaphore Name': 'binary0' }],
        countingSemaphores: [{ 'Semaphore Name': 'counting0', 'Max Count': '8', 'Initial Count': '0' }],
        mutexes: [{ 'Mutex Name': 'mutex0' }],
        recursiveMutexes: [{ 'Mutex Name': 'recursive0' }],
        events: [{ 'Event flags Name': 'event0' }],
      },
    };
    const resolved = await resolveProject(project, { packsRoot: 'packs' });
    const files = renderProject(resolved);
    const source = files.find((file) => file.path === 'Core/Src/freertos.c')?.content ?? '';
    if (cmsisV2) {
      for (const api of ['osThreadNew','osMessageQueueNew','osTimerNew','osSemaphoreNew','osMutexNew','osEventFlagsNew']) expect(source).toContain(api);
      expect(files.some(f=>f.path.endsWith('stl_os_tick.c'))).toBe(true);
    } else {
      expect(source).toContain('xTaskCreate');
      expect(source).toContain('xQueueCreate');
      expect(source).toContain('xTimerCreate');
      expect(source).toContain('xSemaphoreCreateBinary');
      expect(source).toContain('xSemaphoreCreateCounting');
      expect(source).toContain('xSemaphoreCreateMutex');
      expect(source).toContain('xSemaphoreCreateRecursiveMutex');
      expect(source).toContain('xEventGroupCreate');
    }
    const main = files.find(file => file.path === 'Core/Src/main.c')?.content;
    expect(main).toContain('FREERTOS_Init();');
    expect(main).toContain(cmsisV2?'osKernelStart();':'vTaskStartScheduler();');
    const config = files.find((file) => file.path === 'Core/Inc/FreeRTOSConfig.h')?.content ?? '';
    expect(config).toContain('configENABLE_MPU                        0');
    expect(config).toContain('configTOTAL_HEAP_SIZE');
  });
});
