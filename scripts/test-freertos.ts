import { mkdir, rm, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { resolveProjectFile } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';

const execFileAsync = promisify(execFile);
const root = process.cwd();
const temp = path.join(root, '.tmp-freertos-codegen');
await rm(temp, { recursive: true, force: true });
await mkdir(path.join(temp, 'inc'), { recursive: true });
await mkdir(path.join(temp, 'src'), { recursive: true });

const project = await resolveProjectFile(path.join(root, 'workspace', 'STM32F103C8Tx', 'STM32F103C8Tx.mgproj'));
project.file.middleware = {
  ...(project.file.middleware ?? {}),
  freertos: {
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
    options: {},
    includeParams: {},
    userConstants: [],
    tasks: [
      { 'Task Name': 'defaultTask', Priority: 'osPriorityIdle', 'Stack Size (Words)': '128', 'Entry Function': 'StartDefaultTask', 'Code Generation': 'Default', Parameter: 'NULL', Allocation: 'Dynamic', 'Buffer Name': 'NULL', 'Control Block Name': 'NULL' },
      { 'Task Name': 'myTask02', Priority: 'osPriorityNormal', 'Stack Size (Words)': '128', 'Entry Function': 'StartTask02', 'Code Generation': 'Default', Parameter: 'NULL', Allocation: 'Static', 'Buffer Name': 'task02Buf', 'Control Block Name': 'task02Cb' },
    ],
    queues: [{ 'Queue Name': 'myQueue01', 'Queue Size': '16', 'Item Size': 'uint16_t', Allocation: 'Dynamic', 'Buffer Name': 'NULL', 'Control Block Name': 'NULL' }],
    timers: [{ 'Timer Name': 'myTimer01', Callback: 'Callback01', Type: 'osTimerPeriodic', 'Code Generation Option': 'Default', Parameter: 'NULL', Allocation: 'Dynamic', 'Control Block Name': 'NULL' }],
    binarySemaphores: [{ 'Semaphore Name': 'myBinarySem01', Allocation: 'Dynamic', 'Control Block Name': 'NULL', 'Initial State': 'Available' }],
    countingSemaphores: [{ 'Semaphore Name': 'myCountingSem01', 'Max Count': '2', Allocation: 'Dynamic', 'Control Block Name': 'NULL', 'Initial Count': '0' }],
    mutexes: [{ 'Mutex Name': 'myMutex01', Allocation: 'Dynamic', 'Control Block Name': 'NULL', State: 'Released' }],
    recursiveMutexes: [{ 'Mutex Name': 'myRecursiveMutex01', Allocation: 'Dynamic', 'Control Block Name': 'NULL', State: 'Released' }],
    events: [{ 'Event flags Name': 'myEvent01', Allocation: 'Dynamic', 'Control Block Name': 'NULL' }],
  },
};

const files = renderProject(project);
const source = files.find((file) => file.path === 'Core/Src/mg_freertos.c')?.content ?? '';
const header = files.find((file) => file.path === 'Core/Inc/mg_freertos.h')?.content ?? '';
const config = files.find((file) => file.path === 'Core/Inc/FreeRTOSConfig.h')?.content ?? '';
const main = files.find((file) => file.path === 'Core/Src/main.c')?.content ?? '';
const failures: string[] = [];
const expect = (condition: boolean, message: string) => { if (!condition) failures.push(message); };

expect(source.includes('osThreadNew(StartDefaultTask'), '默认任务未创建');
expect(source.includes('osThreadId_t defaultTaskHandle'), '默认任务句柄缺失');
expect(source.includes('.priority = osPriorityIdle'), '默认任务没有使用空闲优先级');
expect(source.includes('osThreadNew(StartTask02'), '普通任务未创建');
expect(source.includes('myTask02_stack') && source.includes('attr.stack_mem'), 'Static 任务没有静态栈');
expect(source.includes('osMessageQueueNew(16U, 2U'), '队列未按元素数量/大小创建');
expect(source.includes('osTimerNew(Callback01, osTimerPeriodic'), '定时器未创建');
expect(source.includes('osSemaphoreNew(1U, 1U'), '二值信号量未创建');
expect(source.includes('osSemaphoreNew(2U, 0U'), '计数信号量未创建');
expect(source.includes('osMutexNew(&attr)'), '互斥量未创建');
expect(source.includes('osMutexRecursive'), '递归互斥量属性缺失');
expect(source.includes('osEventFlagsNew(&attr)'), '事件组未创建');
expect(source.includes('void MG_FreeRTOS_Start(void)'), '调度器启动函数缺失');
expect(config.includes('USE_CMSIS_RTOS_V2') && config.includes('configUSE_CMSIS_RTOS_V2'), '生成的不是 CMSIS-RTOS v2 配置');
expect(main.includes('mg_freertos.h') && main.includes('MG_FreeRTOS_Init') && main.includes('MG_FreeRTOS_Start'), 'main 未接入 FreeRTOS 初始化');

await writeFile(path.join(temp, 'src', 'mg_freertos.c'), source, 'utf8');
await writeFile(path.join(temp, 'inc', 'mg_freertos.h'), header, 'utf8');
await writeFile(path.join(temp, 'inc', 'cmsis_os2.h'), `
#ifndef CMSIS_OS2_H
#define CMSIS_OS2_H
#include <stdint.h>
#include <stddef.h>
typedef void *osThreadId_t; typedef void *osMessageQueueId_t; typedef void *osTimerId_t;
typedef void *osSemaphoreId_t; typedef void *osMutexId_t; typedef void *osEventFlagsId_t;
typedef enum { osPriorityIdle=1, osPriorityLow=8, osPriorityNormal=24, osPriorityHigh=40, osPriorityRealtime=48 } osPriority_t;
typedef struct { const char *name; uint32_t attr_bits; void *cb_mem; uint32_t cb_size; void *stack_mem; uint32_t stack_size; osPriority_t priority; } osThreadAttr_t;
typedef struct { const char *name; uint32_t attr_bits; void *cb_mem; uint32_t cb_size; void *mq_mem; uint32_t mq_size; } osMessageQueueAttr_t;
typedef struct { const char *name; uint32_t attr_bits; void *cb_mem; uint32_t cb_size; } osTimerAttr_t;
typedef struct { const char *name; uint32_t attr_bits; void *cb_mem; uint32_t cb_size; } osSemaphoreAttr_t;
typedef struct { const char *name; uint32_t attr_bits; void *cb_mem; uint32_t cb_size; } osMutexAttr_t;
typedef struct { const char *name; uint32_t attr_bits; void *cb_mem; uint32_t cb_size; } osEventFlagsAttr_t;
#define osMutexRecursive 1U
#define osTimerOnce 0U
#define osTimerPeriodic 1U
osThreadId_t osThreadNew(void (*func)(void *), void *argument, const osThreadAttr_t *attr);
osMessageQueueId_t osMessageQueueNew(uint32_t count, uint32_t size, const osMessageQueueAttr_t *attr);
osTimerId_t osTimerNew(void (*func)(void *), uint32_t type, void *argument, const osTimerAttr_t *attr);
osSemaphoreId_t osSemaphoreNew(uint32_t max_count, uint32_t initial_count, const osSemaphoreAttr_t *attr);
osMutexId_t osMutexNew(const osMutexAttr_t *attr);
osEventFlagsId_t osEventFlagsNew(const osEventFlagsAttr_t *attr);
int osKernelInitialize(void); int osKernelStart(void); int osDelay(uint32_t ticks);
#endif
`, 'utf8');

try {
  await execFileAsync('gcc', ['-std=c11', '-Wall', '-Wextra', '-fsyntax-only', '-I', path.join(temp, 'inc'), path.join(temp, 'src', 'mg_freertos.c')]);
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  failures.push(`生成代码语法编译失败: ${message}`);
}

console.log(JSON.stringify({ checks: 14, failures }, null, 2));
await rm(temp, { recursive: true, force: true });
process.exit(failures.length === 0 ? 0 : 1);
