import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { loadPack } from '../src/core/pack.js';
import { resolveProject } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';
import type { ProjectFile } from '../src/core/types.js';

const execFileAsync = promisify(execFile);
const root = process.cwd();
const temp = path.join(root, '.tmp-f4-freertos-audit');
const pack = await loadPack(path.join(root, 'packs/st.stm32f4'));
const baseProject = JSON.parse(
  await readFile(path.join(root, 'workspace', 'STM32F407ZGT6', 'STM32F407ZGT6.mgproj'), 'utf8'),
) as ProjectFile;

const tasks = [
  { 'Task Name': 'defaultTask', Priority: 'osPriorityIdle', 'Stack Size (Words)': '128', 'Entry Function': 'StartDefaultTask', 'Code Generation': 'Default', Parameter: 'NULL', Allocation: 'Dynamic', 'Buffer Name': 'NULL', 'Control Block Name': 'NULL' },
  { 'Task Name': 'taskStatic', Priority: 'osPriorityNormal', 'Stack Size (Words)': '256', 'Entry Function': 'StartTaskStatic', 'Code Generation': 'Weak', Parameter: 'NULL', Allocation: 'Static', 'Buffer Name': 'taskStaticBuf', 'Control Block Name': 'taskStaticCb' },
  { 'Task Name': 'taskExternal', Priority: 'osPriorityHigh', 'Stack Size (Words)': '512', 'Entry Function': 'StartTaskExternal', 'Code Generation': 'External', Parameter: 'NULL', Allocation: 'Dynamic', 'Buffer Name': 'NULL', 'Control Block Name': 'NULL' },
];
const freertos = {
  enabled: true,
  cmsisV2: true,
  version: '202604.01 LTS',
  heapSize: 15360,
  tickRate: 1000,
  maxPriorities: 56,
  cmsisStackSize: 1024,
  useTimers: true,
  useMutexes: true,
  useRecursiveMutexes: true,
  useCountingSemaphores: true,
  useTraceFacility: false,
  checkStackOverflow: false,
  useIdleHook: false,
  useTickHook: false,
  useMallocFailedHook: false,
  maxTaskNameLen: 16,
  minimalStackSize: 128,
  queueRegistrySize: 8,
  options: { usePreemption: 'Enabled', useTicklessIdle: 'Built in functionality enabled' },
  includeParams: { vTaskDelay: true, vTaskDelete: true },
  userConstants: [{ name: 'MY_CONSTANT', value: '42' }],
  tasks,
  queues: [
    { 'Queue Name': 'queueDynamic', 'Queue Size': '16', 'Item Size': 'uint16_t', Allocation: 'Dynamic', 'Buffer Name': 'NULL', 'Control Block Name': 'NULL' },
    { 'Queue Name': 'queueStatic', 'Queue Size': '8', 'Item Size': 'uint32_t', Allocation: 'Static', 'Buffer Name': 'queueStaticBuf', 'Control Block Name': 'queueStaticCb' },
  ],
  timers: [
    { 'Timer Name': 'timerPeriodic', Callback: 'TimerPeriodicCallback', Type: 'osTimerPeriodic', 'Code Generation Option': 'Default', Parameter: 'NULL', Allocation: 'Dynamic', 'Control Block Name': 'NULL' },
    { 'Timer Name': 'timerOnce', Callback: 'TimerOnceCallback', Type: 'osTimerOnce', 'Code Generation Option': 'Weak', Parameter: 'NULL', Allocation: 'Static', 'Control Block Name': 'timerOnceCb' },
    { 'Timer Name': 'timerExternal', Callback: 'TimerExternalCallback', Type: 'osTimerPeriodic', 'Code Generation Option': 'External', Parameter: 'NULL', Allocation: 'Dynamic', 'Control Block Name': 'NULL' },
  ],
  binarySemaphores: [
    { 'Semaphore Name': 'binaryAvailable', Allocation: 'Dynamic', 'Control Block Name': 'NULL', 'Initial State': 'Available' },
    { 'Semaphore Name': 'binaryDepleted', Allocation: 'Static', 'Control Block Name': 'binaryDepletedCb', 'Initial State': 'Depleted' },
  ],
  countingSemaphores: [
    { 'Semaphore Name': 'countingSem', 'Max Count': '5', Allocation: 'Dynamic', 'Control Block Name': 'NULL', 'Initial Count': '2' },
  ],
  mutexes: [{ 'Mutex Name': 'mutexDynamic', Allocation: 'Dynamic', 'Control Block Name': 'NULL', State: 'Released' }],
  recursiveMutexes: [{ 'Mutex Name': 'recursiveMutexStatic', Allocation: 'Static', 'Control Block Name': 'recursiveMutexCb', State: 'Released' }],
  events: [
    { 'Event flags Name': 'eventDynamic', Allocation: 'Dynamic', 'Control Block Name': 'NULL' },
    { 'Event flags Name': 'eventStatic', Allocation: 'Static', 'Control Block Name': 'eventStaticCb' },
  ],
};

const failures: { device: string; reason: string }[] = [];
let compiled = 0;
await rm(temp, { recursive: true, force: true });
await mkdir(temp, { recursive: true });
try {
  for (const device of [...pack.devices.values()].sort((a, b) => a.id.localeCompare(b.id))) {
    const project: ProjectFile = {
      ...baseProject,
      device: { id: device.id, package: device.packages[0]!.name, pack: `st.stm32f4@${pack.manifest.version}` },
      clocks: { sources: { HSE: { enabled: true, freq: 8_000_000 } }, targets: { SYSCLK: Math.min(72_000_000, device.core.maxClockHz) } },
      pins: {},
      peripherals: {},
      middleware: { freertos },
    };
    try {
      const resolved = await resolveProject(project, { packsRoot: path.join(root, 'packs') });
      const files = renderProject(resolved);
      const source = files.find((file) => file.path === 'Core/Src/mg_freertos.c')?.content ?? '';
      const header = files.find((file) => file.path === 'Core/Inc/mg_freertos.h')?.content ?? '';
      const config = files.find((file) => file.path === 'Core/Inc/FreeRTOSConfig.h')?.content ?? '';
      const main = files.find((file) => file.path === 'Core/Src/main.c')?.content ?? '';
      const checks: [boolean, string][] = [
        [source.includes('osKernelInitialize();'), '缺少 osKernelInitialize'],
        [source.includes('osKernelStart();'), '缺少 osKernelStart'],
        [source.includes('osThreadNew(StartDefaultTask'), '缺少默认任务创建'],
        [source.includes('osThreadNew(StartTaskStatic'), '缺少静态任务创建'],
        [source.includes('taskStatic_stack') && source.includes('attr.stack_mem'), '静态任务未生成静态栈'],
        [source.includes('osThreadNew(StartTaskExternal'), '缺少 External 任务创建'],
        [source.includes('osMessageQueueNew(16U, 2U'), '动态队列参数错误'],
        [source.includes('osMessageQueueNew(8U, 4U'), '静态队列参数错误'],
        [source.includes('osTimerNew(TimerPeriodicCallback, osTimerPeriodic'), '周期定时器未创建'],
        [source.includes('osTimerNew(TimerOnceCallback, osTimerOnce'), '单次定时器未创建'],
        [source.includes('osTimerNew(TimerExternalCallback'), 'External 定时器未创建'],
        [source.includes('osSemaphoreNew(1U, 1U'), 'Available 二值信号量错误'],
        [source.includes('osSemaphoreNew(1U, 0U'), 'Depleted 二值信号量错误'],
        [source.includes('osSemaphoreNew(5U, 2U'), '计数信号量参数错误'],
        [source.includes('osMutexNew(&attr)'), '互斥量未创建'],
        [source.includes('osMutexRecursive'), '递归互斥量属性缺失'],
        [source.includes('osEventFlagsNew(&attr)'), '事件组未创建'],
        [source.includes('queueStatic_buffer'), '静态队列未生成缓冲区'],
        [source.includes('timerOnce_cb'), '静态定时器未生成控制块'],
        [source.includes('binaryDepleted_cb'), '静态二值信号量未生成控制块'],
        [source.includes('recursiveMutexStatic_cb'), '静态递归互斥量未生成控制块'],
        [source.includes('eventStatic_cb'), '静态事件组未生成控制块'],
        [source.includes('.priority = osPriorityIdle'), '默认任务优先级不是 Idle'],
        [config.includes('configUSE_TICKLESS_IDLE'), 'Tickless 配置未生成'],
        [source.includes('MG_WEAK void StartDefaultTask'), '默认任务 weak 回调缺失'],
        [source.includes('MG_WEAK void TimerPeriodicCallback'), '定时器 weak 回调缺失'],
        [config.includes('MY_CONSTANT 42'), '用户常量未生成'],
        [config.includes('INCLUDE_vTaskDelay'), 'Include 参数未生成'],
        [config.includes('configUSE_PREEMPTION'), 'FreeRTOSConfig 缺少抢占配置'],
        [config.includes('configUSE_CMSIS_RTOS_V2'), 'FreeRTOSConfig 不是 CMSIS v2'],
        [main.includes('MG_FreeRTOS_Init') && main.includes('MG_FreeRTOS_Start'), 'main 未调用 FreeRTOS'],
      ];
      const failed = checks.find(([ok]) => !ok);
      if (failed) {
        failures.push({ device: device.id, reason: failed[1] });
        continue;
      }
      await writeFile(path.join(temp, 'cmsis_os2.h'), `#ifndef CMSIS_OS2_H\n#define CMSIS_OS2_H\n#include <stdint.h>\n#include <stddef.h>\ntypedef void *osThreadId_t; typedef void *osMessageQueueId_t; typedef void *osTimerId_t; typedef void *osSemaphoreId_t; typedef void *osMutexId_t; typedef void *osEventFlagsId_t;\ntypedef enum { osPriorityIdle=1, osPriorityLow=8, osPriorityNormal=24, osPriorityHigh=40, osPriorityRealtime=48 } osPriority_t;\ntypedef struct { const char *name; uint32_t attr_bits; void *cb_mem; uint32_t cb_size; void *stack_mem; uint32_t stack_size; osPriority_t priority; } osThreadAttr_t;\ntypedef struct { const char *name; uint32_t attr_bits; void *cb_mem; uint32_t cb_size; void *mq_mem; uint32_t mq_size; } osMessageQueueAttr_t;\ntypedef struct { const char *name; uint32_t attr_bits; void *cb_mem; uint32_t cb_size; } osTimerAttr_t;\ntypedef struct { const char *name; uint32_t attr_bits; void *cb_mem; uint32_t cb_size; } osSemaphoreAttr_t;\ntypedef struct { const char *name; uint32_t attr_bits; void *cb_mem; uint32_t cb_size; } osMutexAttr_t;\ntypedef struct { const char *name; uint32_t attr_bits; void *cb_mem; uint32_t cb_size; } osEventFlagsAttr_t;\n#define osMutexRecursive 1U\n#define osTimerOnce 0U\n#define osTimerPeriodic 1U\nosThreadId_t osThreadNew(void (*)(void*), void*, const osThreadAttr_t*); osMessageQueueId_t osMessageQueueNew(uint32_t,uint32_t,const osMessageQueueAttr_t*); osTimerId_t osTimerNew(void(*)(void*),uint32_t,void*,const osTimerAttr_t*); osSemaphoreId_t osSemaphoreNew(uint32_t,uint32_t,const osSemaphoreAttr_t*); osMutexId_t osMutexNew(const osMutexAttr_t*); osEventFlagsId_t osEventFlagsNew(const osEventFlagsAttr_t*); int osKernelInitialize(void); int osKernelStart(void); int osDelay(uint32_t);\n#endif\n`, 'utf8');
      await writeFile(path.join(temp, 'mg_freertos.c'), source, 'utf8');
      await writeFile(path.join(temp, 'mg_freertos.h'), header, 'utf8');
      await execFileAsync('gcc', ['-std=c11', '-fsyntax-only', '-I', temp, path.join(temp, 'mg_freertos.c')]);
      compiled += 1;
    } catch (error) {
      failures.push({ device: device.id, reason: error instanceof Error ? error.message : String(error) });
    }
  }
} finally {
  await rm(temp, { recursive: true, force: true });
}
console.log(JSON.stringify({ devices: pack.devices.size, compiled, failures }, null, 2));
process.exit(failures.length === 0 ? 0 : 1);

