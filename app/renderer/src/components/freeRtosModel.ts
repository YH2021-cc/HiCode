import type { FreeRtosConfig } from '../../../shared/types';
export const TIPS: Record<string, string> = {
  'STATUS': 'FreeRTOS 总开关。关闭后不会生成 FreeRTOS 初始化配置。',
  'FREERTOS VERSION': '从本机 packages/middleware 中已安装的 FreeRTOS LTS 版本里选择。',
  'SYSTEM TIME BASE': 'FreeRTOS 系统节拍来源。选择 SysTick 时会自动关闭 SysTick 配置；选择 TIMx 时使用该定时器产生系统节拍。',
  'HEAP SCHEME': 'FreeRTOS 内存管理方案：heap_1 最简单，heap_4 支持合并空闲块，heap_5 支持多块不连续内存。',
  'CMSIS-RTOS': '选择 CMSIS-RTOS v2 时使用 osThreadNew/osDelay 等封装 API；关闭时使用 FreeRTOS 原生 API。',
  'FreeRTOS API': '当前使用的 API 风格，由 CMSIS-RTOS 开关决定。',
  'ENABLE_MPU': '启用 Cortex-M 内存保护单元。需芯片内核支持 MPU，F0/L0 不支持。',
  'ENABLE_FPU': '启用浮点单元。仅 Cortex-M4F/M7 等带 FPU 的芯片可用。',
  'USE_PREEMPTION': '1 表示抢占式调度，高优先级任务可打断低优先级任务。',
  'CPU_CLOCK_HZ': 'FreeRTOS 使用的 CPU 主频，通常等于 SystemCoreClock。',
  'TICK_RATE_HZ': '系统节拍频率，单位 Hz，决定任务时间片和延时精度；常用 1000Hz。',
  'MAX_PRIORITIES': '可用的任务优先级数量，单位 levels，数值越大优先级范围越宽。',
  'MINIMAL_STACK_SIZE': '空闲任务等系统任务的最小栈大小，单位 Words。',
  'MAX_TASK_NAME_LEN': '任务名字符串最大长度，单位 Chars，包含结尾 0。',
  'USE_SB_COMPLETED_CALLBACK': '启用 Stream Buffer / Message Buffer 发送完成回调。',
  'USE_MINI_LIST_ITEM': '使用精简链表项，减少每个任务/队列的 RAM 占用。',
  'IDLE_SHOULD_YIELD': '空闲任务与同优先级用户任务之间是否主动让出 CPU。',
  'USE_16_BIT_TICKS': '使用 16 位 tick 计数。32 位 MCU 通常关闭。',
  'Memory Allocation': '选择动态分配或静态分配对象；静态分配可减少堆使用。',
  'Memory scheme': '选择 heap_1 到 heap_5 的 FreeRTOS 堆实现，生成工程会使用对应 heap_x.c。',
  'TOTAL_HEAP_SIZE': 'FreeRTOS 堆总大小，单位 Bytes；任务、队列、信号量从该堆分配。',
  'USE_MUTEXES': '启用互斥量，用于任务间共享资源保护。',
  'USE_RECURSIVE_MUTEXES': '启用递归互斥量，同一任务可重复获取。',
  'USE_COUNTING_SEMAPHORES': '启用计数信号量，可表示多个资源实例。',
  'QUEUE_REGISTRY_SIZE': '队列注册表大小，单位 Entries，用于调试器查看队列；0 表示关闭。',
  'USE_APPLICATION_TASK_TAG': '为任务增加应用自定义标签指针。',
  'ENABLE_BACKWARD_COMPATIBILITY': '保留旧版 FreeRTOS API 兼容宏。',
  'USE_PORT_OPTIMISED_TASK_SELECTION': '使用硬件前导零指令选择下一个任务；受端口和优先级数量限制。',
  'USE_TICKLESS_IDLE': '低功耗 tickless 模式：空闲时停掉系统节拍以降低功耗。',
  'USE_TASK_NOTIFICATIONS': '启用任务通知，作为轻量级信号量/事件替代方案。',
  'RECORD_STACK_HIGH_ADDRESS': '记录任务栈的高地址边界，便于栈溢出和用量分析。',
  'USE_IDLE_HOOK': '启用空闲任务钩子函数 vApplicationIdleHook。',
  'USE_TICK_HOOK': '启用每个 tick 调用的钩子函数 vApplicationTickHook。',
  'USE_MALLOC_FAILED_HOOK': '堆分配失败时调用 vApplicationMallocFailedHook。',
  'USE_DAEMON_TASK_STARTUP_HOOK': '启用定时器服务任务启动钩子。',
  'CHECK_FOR_STACK_OVERFLOW': '栈溢出检测方式：Disabled 关闭，Option1 检查栈顶标记，Option2 额外检查栈末端。',
  'USE_TIMERS': '启用软件定时器，并创建定时器服务任务。',
  'TIMER_TASK_PRIORITY': '定时器服务任务的优先级，单位 level。',
  'TIMER_QUEUE_LENGTH': '定时器命令队列长度，单位 items，决定可排队的定时器命令数量。',
  'TIMER_TASK_STACK_DEPTH': '定时器服务任务栈大小，单位 Words。',
  'GENERATE_RUN_TIME_STATS': '启用运行时统计，需要额外的计时器中断或硬件计数器。',
  'USE_TRACE_FACILITY': '启用任务状态跟踪，供调试器或可视化工具读取。',
  'USE_STATS_FORMATTING_FUNCTIONS': '启用 vTaskList 等统计信息格式化函数。',
  'USE_CO_ROUTINES': '启用协程。该功能在新版 FreeRTOS 中已较少使用。',
  'MAX_CO_ROUTINE_PRIORITIES': '协程优先级数量，单位 levels。',
  'LIBRARY_LOWEST_INTERRUPT_PRIORITY': '可调用 FreeRTOS FromISR API 的最低中断优先级数值，单位 level，0 最高、15 最低。',
  'LIBRARY_MAX_SYSCALL_INTERRUPT_PRIORITY': '允许调用 FromISR API 的最高中断优先级阈值，单位 level。',
  'MESSAGE_BUFFER_LENGTH_TYPE': '消息缓冲区长度字段类型，可选 size_t、uint16_t 或 uint8_t。',
  'USE_POSIX_ERRNO': '启用 POSIX errno 支持，需要额外的线程局部存储。',
  'USE_OS2_THREAD_SUSPEND_RESUME': 'CMSIS-RTOS v2：允许挂起和恢复线程。',
  'USE_OS2_THREAD_ENUMERATE': 'CMSIS-RTOS v2：允许枚举线程。',
  'USE_OS2_EVENTFLAGS_FROM_ISR': 'CMSIS-RTOS v2：允许在中断中设置事件标志。',
  'USE_OS2_THREAD_FLAGS': 'CMSIS-RTOS v2：启用线程标志。',
  'USE_OS2_TIMER': 'CMSIS-RTOS v2：启用 osTimer。',
  'USE_OS2_MUTEX': 'CMSIS-RTOS v2：启用 osMutex。',
  'USE_NEWLIB_REENTRANT': '为 Newlib 的 errno、malloc 等提供每任务可重入的线程局部存储。',
  'Use FW pack heap file': '使用固件包提供的 heap 文件；关闭后由工程自行提供 heap 实现。',
  'Kernel settings': '内核调度、优先级、tick 和栈相关的核心配置。',
  'Memory management': 'FreeRTOS 堆、内存分配方式以及任务间同步对象。',
  'Features, hooks & timers': '可选功能、钩子函数、软件定时器和运行时统计。',
  'Interrupts & CMSIS-RTOS v2': '中断优先级配置以及 CMSIS-RTOS v2 封装层开关。',
};
export const INCLUDE_DEFAULTS: Record<string, boolean> = {
  vTaskPrioritySet: true, uxTaskPriorityGet: true, vTaskDelete: true, vTaskCleanUpResources: false, vTaskSuspend: true, xTaskDelayUntil: true, vTaskDelay: true, xTaskGetSchedulerState: true, xTaskResumeFromISR: true, xQueueGetMutexHolder: true, xSemaphoreGetMutexHolder: false, pcTaskGetTaskName: false, uxTaskGetStackHighWaterMark: true, xTaskGetCurrentTaskHandle: true, eTaskGetState: true, xEventGroupSetBitFromISR: false, xTimerPendFunctionCall: true, xTaskAbortDelay: false, xTaskGetHandle: false, uxTaskGetStackHighWaterMark2: false,
};
export const INCLUDE_TIPS: Record<string, string> = {
  vTaskPrioritySet: '允许运行时修改任务优先级（vTaskPrioritySet）。',
  uxTaskPriorityGet: '允许读取任务当前优先级（uxTaskPriorityGet）。',
  vTaskDelete: '允许删除任务（vTaskDelete）。删除后任务资源需要回收。',
  vTaskCleanUpResources: '允许删除任务时清理任务控制块和栈资源（vTaskCleanUpResources）。',
  vTaskSuspend: '允许挂起和恢复任务（vTaskSuspend / vTaskResume）。',
  xTaskDelayUntil: '允许绝对延时（xTaskDelayUntil），适合固定周期任务。',
  vTaskDelay: '允许相对延时（vTaskDelay），按 tick 延后执行。',
  xTaskGetSchedulerState: '允许查询调度器运行状态（xTaskGetSchedulerState）。',
  xTaskResumeFromISR: '允许在中断中恢复任务（xTaskResumeFromISR）。',
  xQueueGetMutexHolder: '允许查询互斥量当前持有者（xQueueGetMutexHolder）。',
  xSemaphoreGetMutexHolder: '允许查询信号量对应的互斥量持有者（xSemaphoreGetMutexHolder）。',
  pcTaskGetTaskName: '允许读取任务名称字符串（pcTaskGetTaskName）。',
  uxTaskGetStackHighWaterMark: '允许查询任务栈剩余高水位（uxTaskGetStackHighWaterMark）。',
  xTaskGetCurrentTaskHandle: '允许获取当前任务句柄（xTaskGetCurrentTaskHandle）。',
  eTaskGetState: '允许查询任务运行状态（eTaskGetState）。',
  xEventGroupSetBitFromISR: '允许在中断中设置事件组位（xEventGroupSetBitFromISR）。',
  xTimerPendFunctionCall: '允许向定时器服务任务投递函数调用（xTimerPendFunctionCall）。',
  xTaskAbortDelay: '允许中止任务当前延时（xTaskAbortDelay）。',
  xTaskGetHandle: '允许按任务名查找任务句柄（xTaskGetHandle）。',
  uxTaskGetStackHighWaterMark2: '允许以更小内存开销查询栈高水位（uxTaskGetStackHighWaterMark2）。',
};
export const TABLE_DEFS: Record<string, { key: keyof FreeRtosConfig; title: string; columns: string[] }> = {
  tasks: { key: 'tasks', title: 'Tasks', columns: ['Task Name', 'Priority', 'Stack Size (Words)', 'Entry Function', 'Code Generation', 'Parameter', 'Allocation', 'Buffer Name', 'Control Block Name'] },
  queues: { key: 'queues', title: 'Queues', columns: ['Queue Name', 'Queue Size', 'Item Size', 'Allocation', 'Buffer Name', 'Control Block Name'] },
  timers: { key: 'timers', title: 'Timers', columns: ['Timer Name', 'Callback', 'Type', 'Period', 'Code Generation Option', 'Parameter', 'Allocation', 'Control Block Name'] },
  binarySemaphores: { key: 'binarySemaphores', title: 'Binary Semaphores', columns: ['Semaphore Name', 'Allocation', 'Control Block Name', 'Initial State'] },
  countingSemaphores: { key: 'countingSemaphores', title: 'Counting Semaphores', columns: ['Semaphore Name', 'Max Count', 'Allocation', 'Control Block Name', 'Initial Count'] },
  mutexes: { key: 'mutexes', title: 'Mutexes', columns: ['Mutex Name', 'Allocation', 'Control Block Name', 'State'] },
  recursiveMutexes: { key: 'recursiveMutexes', title: 'Recursive Mutexes', columns: ['Mutex Name', 'Allocation', 'Control Block Name', 'State'] },
  events: { key: 'events', title: 'Events', columns: ['Event flags Name', 'Allocation', 'Control Block Name'] },
};
export const cmsisPriorityTips: Record<string, string> = {
    osPriorityIdle: '最低优先级，用于后台任务',
    osPriorityLow: '低优先级',
    'osPriorityLow1': '低优先级 + 1 级', 'osPriorityLow2': '低优先级 + 2 级', 'osPriorityLow3': '低优先级 + 3 级', 'osPriorityLow4': '低优先级 + 4 级', 'osPriorityLow5': '低优先级 + 5 级', 'osPriorityLow6': '低优先级 + 6 级', 'osPriorityLow7': '低优先级 + 7 级',
    osPriorityBelowNormal: '低于普通优先级',
    'osPriorityBelowNormal1': '低于普通优先级 + 1 级', 'osPriorityBelowNormal2': '低于普通优先级 + 2 级', 'osPriorityBelowNormal3': '低于普通优先级 + 3 级', 'osPriorityBelowNormal4': '低于普通优先级 + 4 级', 'osPriorityBelowNormal5': '低于普通优先级 + 5 级', 'osPriorityBelowNormal6': '低于普通优先级 + 6 级', 'osPriorityBelowNormal7': '低于普通优先级 + 7 级',
    osPriorityNormal: '普通优先级，默认值',
    'osPriorityNormal1': '普通优先级 + 1 级', 'osPriorityNormal2': '普通优先级 + 2 级', 'osPriorityNormal3': '普通优先级 + 3 级', 'osPriorityNormal4': '普通优先级 + 4 级', 'osPriorityNormal5': '普通优先级 + 5 级', 'osPriorityNormal6': '普通优先级 + 6 级', 'osPriorityNormal7': '普通优先级 + 7 级',
    osPriorityAboveNormal: '高于普通优先级',
    'osPriorityAboveNormal1': '高于普通优先级 + 1 级', 'osPriorityAboveNormal2': '高于普通优先级 + 2 级', 'osPriorityAboveNormal3': '高于普通优先级 + 3 级', 'osPriorityAboveNormal4': '高于普通优先级 + 4 级', 'osPriorityAboveNormal5': '高于普通优先级 + 5 级', 'osPriorityAboveNormal6': '高于普通优先级 + 6 级', 'osPriorityAboveNormal7': '高于普通优先级 + 7 级',
    osPriorityHigh: '高优先级',
    'osPriorityHigh1': '高优先级 + 1 级', 'osPriorityHigh2': '高优先级 + 2 级', 'osPriorityHigh3': '高优先级 + 3 级', 'osPriorityHigh4': '高优先级 + 4 级', 'osPriorityHigh5': '高优先级 + 5 级', 'osPriorityHigh6': '高优先级 + 6 级', 'osPriorityHigh7': '高优先级 + 7 级',
    osPriorityRealtime: '最高优先级，实时任务使用',
    'osPriorityRealtime1': '实时优先级 + 1 级', 'osPriorityRealtime2': '实时优先级 + 2 级', 'osPriorityRealtime3': '实时优先级 + 3 级', 'osPriorityRealtime4': '实时优先级 + 4 级', 'osPriorityRealtime5': '实时优先级 + 5 级', 'osPriorityRealtime6': '实时优先级 + 6 级', 'osPriorityRealtime7': '实时优先级 + 7 级',
  };
export function defaultRow(config:FreeRtosConfig,kind:string,index:number):Record<string,unknown> {
    const n = index + 1;
    const common = { Allocation: 'Dynamic' };
    if (kind === 'tasks') return { 'Task Name': `task${n}`, Priority: config.cmsisV2 ? 'osPriorityNormal' : '1', 'Stack Size (Words)': '128', 'Entry Function': `StartTask${n}`, 'Code Generation': 'Default', Parameter: 'NULL', 'Buffer Name': 'NULL', 'Control Block Name': 'NULL', ...common };
    if (kind === 'queues') return { 'Queue Name': `myQueue0${n}`, 'Queue Size': '16', 'Item Size': 'uint16_t', 'Buffer Name': 'NULL', 'Control Block Name': 'NULL', ...common };
    if (kind === 'timers') return { 'Timer Name': `myTimer0${n}`, Callback: `Callback0${n}`, Type: 'osTimerPeriodic', Period: '1000', 'Code Generation Option': 'Default', Parameter: 'NULL', 'Control Block Name': 'NULL', ...common };
    if (kind === 'binarySemaphores') return { 'Semaphore Name': `myBinarySem0${n}`, 'Control Block Name': 'NULL', 'Initial State': 'Available', ...common };
    if (kind === 'countingSemaphores') return { 'Semaphore Name': `myCountingSem0${n}`, 'Max Count': '2', 'Control Block Name': 'NULL', 'Initial Count': '0', ...common };
    if (kind === 'mutexes' || kind === 'recursiveMutexes') return { 'Mutex Name': `my${kind === 'mutexes' ? 'Mutex' : 'RecursiveMutex'}0${n}`, 'Control Block Name': 'NULL', State: 'Released', ...common };
    return { 'Event flags Name': `myEvent0${n}`, Allocation: 'Dynamic', 'Control Block Name': 'NULL' };
  }

export const queueItemBytes: Record<string, number> = { uint8_t: 1, uint16_t: 2, uint32_t: 4 };
export function heapUsage(config: FreeRtosConfig) {
  const taskHeapRows = (config.tasks as unknown as Array<Record<string, unknown>>).map((row) => {
    const name = String(row['Task Name'] ?? 'task');
    const stack = Number(row['Stack Size (Words)'] ?? 0) || 0;
    return { name, bytes: stack * 4 + 120 };
  });
  const taskHeapTotal = taskHeapRows.reduce((sum, row) => sum + row.bytes, 0);
  const queueHeapTotal = (config.queues as unknown as Array<Record<string, unknown>>).reduce((sum, row) => {
    const size = Number(row['Queue Size'] ?? 0) || 0;
    const item = queueItemBytes[String(row['Item Size'] ?? 'uint16_t')] ?? 2;
    return sum + size * item + 80;
  }, 0);
  const timerHeapTotal = (config.timers as unknown as Array<Record<string, unknown>>).length * 80;
  const mutexHeapTotal = ((config.mutexes as unknown as Array<Record<string, unknown>>).length + (config.recursiveMutexes as unknown as Array<Record<string, unknown>>).length) * 80;
  const eventHeapTotal = (config.events as unknown as Array<Record<string, unknown>>).length * 80;
  const heapUsed = taskHeapTotal + queueHeapTotal + timerHeapTotal + mutexHeapTotal + eventHeapTotal;
  const heapAvailable = Math.max(0, config.heapSize - heapUsed);
  return {taskHeapRows,taskHeapTotal,queueHeapTotal,timerHeapTotal,mutexHeapTotal,eventHeapTotal,heapUsed,heapAvailable};
}
