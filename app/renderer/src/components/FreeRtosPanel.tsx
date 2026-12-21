import { exitMotion } from '../transitions';
import BooleanField from './BooleanField';
import { useEffect, useRef, useState } from 'react';
import type { FreeRtosConfig } from '../../../shared/types';
import { MIDDLEWARE_CATALOG } from '../middleware';
import Dropdown from './Dropdown';
import HelpTip from './HelpTip';

interface Props {
  config: FreeRtosConfig;
  family?: string;
  timers?: string[];
  onSysTickDisable?: () => void;
  onChange: (patch: Partial<FreeRtosConfig>) => void;
}

const TIPS: Record<string, string> = {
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

const OPTION_TIPS: Record<string, Record<string, string>> = {
  'ENABLE_MPU': { Enabled: '启用 MPU，任务可拥有独立的内存访问权限', Disabled: '不启用内存保护单元' },
  'ENABLE_FPU': { Enabled: '启用硬件浮点单元，浮点任务可使用 FPU', Disabled: '不使用 FPU，浮点运算由软件完成' },
  'USE_PREEMPTION': { Enabled: '抢占式调度：高优先级任务立即打断低优先级任务', Disabled: '协作式调度：任务主动让出 CPU 后才切换' },
  'USE_SB_COMPLETED_CALLBACK': { Enabled: 'Stream/Message Buffer 发送完成时调用回调', Disabled: '不生成发送完成回调' },
  'USE_MINI_LIST_ITEM': { Enabled: '使用精简链表项，减少 RAM 占用', Disabled: '使用完整链表项' },
  'IDLE_SHOULD_YIELD': { Enabled: '空闲任务与同优先级任务共享 CPU 时主动让出', Disabled: '空闲任务不主动让出 CPU' },
  'USE_16_BIT_TICKS': { Enabled: '使用 16 位 tick 计数，适合极小 RAM 的 MCU', Disabled: '使用 32 位 tick 计数，推荐用于 32 位 MCU' },
  'Memory Allocation': { Dynamic: '任务、队列等对象从 FreeRTOS 堆动态分配', Static: '使用静态分配，不依赖 FreeRTOS 堆' },
  'Memory scheme': { heap_1: '只分配不释放，最简单、无碎片', heap_2: '可释放但不合并空闲块，已不推荐', heap_3: '带线程安全包装的 heap_2', heap_4: '可释放并合并相邻空闲块，最常用', heap_5: '支持多个不连续内存区域' },
  'USE_MUTEXES': { Enabled: '启用互斥量，支持优先级继承', Disabled: '不生成互斥量 API' },
  'USE_RECURSIVE_MUTEXES': { Enabled: '启用递归互斥量，同一任务可重复获取', Disabled: '不启用递归互斥量' },
  'USE_COUNTING_SEMAPHORES': { Enabled: '启用计数信号量，可表示多个资源', Disabled: '不启用计数信号量' },
  'USE_APPLICATION_TASK_TAG': { Enabled: '为任务增加应用标签指针', Disabled: '不增加任务标签' },
  'ENABLE_BACKWARD_COMPATIBILITY': { Enabled: '保留旧版 FreeRTOS 兼容宏', Disabled: '只使用当前版本 API' },
  'USE_PORT_OPTIMISED_TASK_SELECTION': { Enabled: '使用端口硬件指令选择下一任务，要求 Max Priorities ≤ 32', Disabled: '使用通用任务选择算法' },
  'USE_TICKLESS_IDLE': { Disabled: '保持系统 tick 持续运行', 'Built in functionality enabled': '使用 FreeRTOS 内置的 tickless 低功耗实现', 'User defined functionality enabled': '使用用户实现的 tickless 低功耗回调' },
  'USE_TASK_NOTIFICATIONS': { Enabled: '启用任务通知，可替代轻量信号量', Disabled: '不生成任务通知 API' },
  'RECORD_STACK_HIGH_ADDRESS': { Enabled: '记录任务栈高地址，便于栈溢出分析', Disabled: '不记录栈高地址' },
  'USE_DAEMON_TASK_STARTUP_HOOK': { Enabled: '定时器服务任务启动时调用钩子', Disabled: '不生成该钩子' },
  'CHECK_FOR_STACK_OVERFLOW': { Disabled: '不检查任务栈溢出', Option1: '检查栈顶标记，速度快', Option2: '检查栈顶和栈末端，检测更可靠' },
  'USE_TIMERS': { Enabled: '启用软件定时器并创建定时器服务任务', Disabled: '不生成软件定时器' },
  'GENERATE_RUN_TIME_STATS': { Enabled: '启用运行时统计，需要额外计时源', Disabled: '不统计任务运行时间' },
  'USE_TRACE_FACILITY': { Enabled: '启用任务状态跟踪，供调试器读取', Disabled: '不启用任务跟踪' },
  'USE_STATS_FORMATTING_FUNCTIONS': { Enabled: '生成 vTaskList 等统计格式化函数', Disabled: '不生成统计格式化函数' },
  'USE_CO_ROUTINES': { Enabled: '启用旧版协程功能', Disabled: '不启用协程' },
  'MESSAGE_BUFFER_LENGTH_TYPE': { size_t: '使用 size_t 表示消息长度，兼容性最好', uint16_t: '使用 16 位长度字段，减少内存', uint8_t: '使用 8 位长度字段，适合很短的消息' },
  'USE_POSIX_ERRNO': { Enabled: '启用 POSIX errno 支持', Disabled: '不启用 POSIX errno' },
  'USE_OS2_THREAD_SUSPEND_RESUME': { Enabled: '允许 osThreadSuspend / osThreadResume', Disabled: '裁剪挂起/恢复 API' },
  'USE_OS2_THREAD_ENUMERATE': { Enabled: '允许枚举 CMSIS-RTOS v2 线程', Disabled: '裁剪线程枚举 API' },
  'USE_OS2_EVENTFLAGS_FROM_ISR': { Enabled: '允许在中断中设置事件标志', Disabled: '裁剪中断事件标志 API' },
  'USE_OS2_THREAD_FLAGS': { Enabled: '启用 CMSIS-RTOS v2 线程标志', Disabled: '裁剪线程标志 API' },
  'USE_OS2_TIMER': { Enabled: '启用 CMSIS-RTOS v2 软件定时器', Disabled: '裁剪 osTimer API' },
  'USE_OS2_MUTEX': { Enabled: '启用 CMSIS-RTOS v2 互斥量', Disabled: '裁剪 osMutex API' },
  'USE_NEWLIB_REENTRANT': { Disabled: '不启用 Newlib 可重入支持，节省 RAM', Enabled: '为 Newlib 提供每个任务的 reent 结构' },
  'Use FW pack heap file': { Enabled: '使用固件包自带的 heap 文件', Disabled: '不使用固件包 heap，由用户提供' },
  'CMSIS-RTOS': { v2: '使用 CMSIS-RTOS v2 封装层（osThreadNew 等 API）', Disabled: '直接使用 FreeRTOS 原生 API' },
  'HEAP SCHEME': { heap_1: '只分配不释放', heap_2: '可释放但不合并', heap_3: '线程安全包装', heap_4: '合并空闲块，最常用', heap_5: '支持不连续内存' },
};

const INCLUDE_DEFAULTS: Record<string, boolean> = {
  vTaskPrioritySet: true, uxTaskPriorityGet: true, vTaskDelete: true, vTaskCleanUpResources: false, vTaskSuspend: true, xTaskDelayUntil: true, vTaskDelay: true, xTaskGetSchedulerState: true, xTaskResumeFromISR: true, xQueueGetMutexHolder: true, xSemaphoreGetMutexHolder: false, pcTaskGetTaskName: false, uxTaskGetStackHighWaterMark: true, xTaskGetCurrentTaskHandle: true, eTaskGetState: true, xEventGroupSetBitFromISR: false, xTimerPendFunctionCall: true, xTaskAbortDelay: false, xTaskGetHandle: false, uxTaskGetStackHighWaterMark2: false,
};

const INCLUDE_ORDER = Object.keys(INCLUDE_DEFAULTS);

const INCLUDE_TIPS: Record<string, string> = {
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

const EDIT_TIPS: Record<string, string> = {
  'Task Name': '任务名称，用于调试器显示和 xTaskGetHandle 查找。',
  'Priority': '任务优先级。CMSIS-RTOS v2 使用 osPriority 名称，原生 FreeRTOS 使用数值。',
  'Stack Size (Words)': '任务栈大小，单位为 Word（Cortex-M 通常 4 字节）。',
  'Entry Function': '任务入口函数名，需符合 void func(void *argument) 原型。',
  'Code Generation Option': 'Default 生成默认实现，Weak 生成可覆盖的弱函数，External 由用户提供。',
  'Parameter': '传给任务入口函数的参数指针，无参数时填 NULL。',
  'Allocation': 'Dynamic 从 FreeRTOS 堆分配；Static 使用用户提供的缓冲区。',
  'Buffer Name': 'Static 分配时任务栈的静态缓冲区名称。',
  'Control Block Name': 'Static 分配时任务控制块的静态变量名称。',
};

const QUEUE_TIPS: Record<string, string> = {
  'Queue Name': '队列变量名，生成到 FreeRTOS 初始化代码中。',
  'Queue Size': '队列能容纳的元素数量。',
  'Item Size': '每个队列元素的数据类型大小。',
  'Allocation': 'Dynamic 从 FreeRTOS 堆分配；Static 使用用户提供的静态缓冲区。',
  'Buffer Name': 'Static 分配时队列存储区的静态变量名。',
  'Buffer size': 'Static 分配时按 Queue Size × Item Size 计算；Dynamic 不适用。',
  'Control Block Name': 'Static 分配时队列控制块的静态变量名。',
};

const MUTEX_TIPS: Record<string, string> = {
  'Mutex Name': '互斥量变量名，生成到 FreeRTOS 初始化代码中。',
  'Allocation': 'Dynamic 从 FreeRTOS 堆分配；Static 使用用户提供的静态控制块。',
  'Control Block Name': 'Static 分配时互斥量控制块的静态变量名。',
  'State': '创建后的初始状态：Released 可立即获取；Taken 表示已被占用。',
};

const EVENT_TIPS: Record<string, string> = {
  'Event flags Name': '事件组变量名，生成到 FreeRTOS 初始化代码中。',
  'Allocation': 'Dynamic 从 FreeRTOS 堆分配；Static 使用用户提供的静态控制块。',
  'Control Block Name': 'Static 分配时事件组控制块的静态变量名。',
};

const TIMER_TIPS: Record<string, string> = {
  'Timer Name': '软件定时器变量名。',
  'Callback': '定时器到期时调用的回调函数名。',
  'Type': 'osTimerOnce 单次触发；osTimerPeriodic 周期触发。',
  'Code Generation Option': 'Default 生成默认回调，Weak 生成可覆盖弱函数，External 由用户提供。',
  'Parameter': '传给定时器回调的参数指针。',
  'Allocation': 'Dynamic 从 FreeRTOS 堆分配；Static 使用用户静态控制块。',
  'Control Block Name': 'Static 分配时定时器控制块的静态变量名。',
};

const SEMAPHORE_TIPS: Record<string, string> = {
  'Semaphore Name': '信号量变量名。',
  'Initial State': 'Available 表示初始可用；Depleted 表示初始不可用。',
  'Max Count': '计数信号量的最大计数值。',
  'Initial Count': '计数信号量的初始计数值。',
  'Allocation': 'Dynamic 从 FreeRTOS 堆分配；Static 使用用户静态控制块。',
  'Control Block Name': 'Static 分配时信号量控制块的静态变量名。',
};

const TOP_TABS = ['Tasks and Queues', 'Timers and Semaphores', 'Mutexes', 'Events', 'FreeRTOS Heap Usage'] as const;
const SUB_TABS = ['Config parameters', 'Include parameters', 'Advanced settings', 'User Constants'] as const;
type TopTab = (typeof TOP_TABS)[number];
type SubTab = (typeof SUB_TABS)[number];

const INCLUDE_LABELS: Record<string, string> = {
  vTaskPrioritySet: 'vTaskPrioritySet',
  uxTaskPriorityGet: 'uxTaskPriorityGet',
  vTaskDelete: 'vTaskDelete',
  vTaskCleanUpResources: 'vTaskCleanUpResources',
  vTaskSuspend: 'vTaskSuspend',
  xTaskDelayUntil: 'xTaskDelayUntil',
  vTaskDelay: 'vTaskDelay',
  xTaskGetSchedulerState: 'xTaskGetSchedulerState',
  xTaskResumeFromISR: 'xTaskResumeFromISR',
  xQueueGetMutexHolder: 'xQueueGetMutexHolder',
  xSemaphoreGetMutexHolder: 'xSemaphoreGetMutexHolder',
  pcTaskGetTaskName: 'pcTaskGetTaskName',
  uxTaskGetStackHighWaterMark: 'uxTaskGetStackHighWaterMark',
  xTaskGetCurrentTaskHandle: 'xTaskGetCurrentTaskHandle',
  eTaskGetState: 'eTaskGetState',
  xEventGroupSetBitFromISR: 'xEventGroupSetBitFromISR',
  xTimerPendFunctionCall: 'xTimerPendFunctionCall',
  xTaskAbortDelay: 'xTaskAbortDelay',
  xTaskGetHandle: 'xTaskGetHandle',
  uxTaskGetStackHighWaterMark2: 'uxTaskGetStackHighWaterMark2',
};

const TABLE_DEFS: Record<string, { key: keyof FreeRtosConfig; title: string; columns: string[] }> = {
  tasks: { key: 'tasks', title: 'Tasks', columns: ['Task Name', 'Priority', 'Stack Size (Words)', 'Entry Function', 'Code Generation', 'Parameter', 'Allocation', 'Buffer Name', 'Control Block Name'] },
  queues: { key: 'queues', title: 'Queues', columns: ['Queue Name', 'Queue Size', 'Item Size', 'Allocation', 'Buffer Name', 'Control Block Name'] },
  timers: { key: 'timers', title: 'Timers', columns: ['Timer Name', 'Callback', 'Type', 'Period', 'Code Generation Option', 'Parameter', 'Allocation', 'Control Block Name'] },
  binarySemaphores: { key: 'binarySemaphores', title: 'Binary Semaphores', columns: ['Semaphore Name', 'Allocation', 'Control Block Name', 'Initial State'] },
  countingSemaphores: { key: 'countingSemaphores', title: 'Counting Semaphores', columns: ['Semaphore Name', 'Max Count', 'Allocation', 'Control Block Name', 'Initial Count'] },
  mutexes: { key: 'mutexes', title: 'Mutexes', columns: ['Mutex Name', 'Allocation', 'Control Block Name', 'State'] },
  recursiveMutexes: { key: 'recursiveMutexes', title: 'Recursive Mutexes', columns: ['Mutex Name', 'Allocation', 'Control Block Name', 'State'] },
  events: { key: 'events', title: 'Events', columns: ['Event flags Name', 'Allocation', 'Control Block Name'] },
};

interface NumberFieldProps {
  value: number;
  min: number;
  max: number;
  label: string;
  unit: string;
  onCommit: (value: number) => void;
  onError: (message: string) => void;
}

function NumberField({ value, min, max, label, unit, onCommit, onError }: NumberFieldProps) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const parsed = Number(draft);
    if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < min || parsed > max) {
      setDraft(String(value));
      onError(`${label} 必须为 ${min} ~ ${max} 的整数（单位：${unit}）`);
      return;
    }
    if (parsed !== value) onCommit(parsed);
  };
  return (
    <div className="frtos2-number">
      <input
        className="frtos2-input"
        type="number"
        min={min}
        max={max}
        step={1}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
      />
    </div>
  );
}

export default function FreeRtosPanel({ config, family = '', timers = [], onSysTickDisable, onChange }: Props) {
  const [top, setTop] = useState<TopTab | null>(null);
  const [installed, setInstalled] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<string | null>(null);
  const [selectedRow, setSelectedRow] = useState<Record<string, number | null>>({});
  const [editingTask, setEditingTask] = useState<number | null>(null);
  const [taskDraft, setTaskDraft] = useState<Record<string, string>>({});
  const [editingQueue, setEditingQueue] = useState<number | null>(null);
  const [queueDraft, setQueueDraft] = useState<Record<string, string>>({});
  const [editingMutex, setEditingMutex] = useState<{ kind: 'mutexes' | 'recursiveMutexes'; index: number } | null>(null);
  const [mutexDraft, setMutexDraft] = useState<Record<string, string>>({});
  const [editingEvent, setEditingEvent] = useState<number | null>(null);
  const [eventDraft, setEventDraft] = useState<Record<string, string>>({});
  const [editingTimer, setEditingTimer] = useState<number | null>(null);
  const [timerDraft, setTimerDraft] = useState<Record<string, string>>({});
  const [editingBinary, setEditingBinary] = useState<number | null>(null);
  const [binaryDraft, setBinaryDraft] = useState<Record<string, string>>({});
  const [editingCounting, setEditingCounting] = useState<number | null>(null);
  const [countingDraft, setCountingDraft] = useState<Record<string, string>>({});
  const [sub, setSub] = useState<SubTab>('Config parameters');
  const [mode, setMode] = useState<'top' | 'sub'>('sub');
  useEffect(() => {
    window.mgcode.getInstalledMiddleware().then(setInstalled).catch(() => undefined);
  }, []);
  const installedVersions = [...new Set(MIDDLEWARE_CATALOG.filter((item) => item.category === 'FreeRTOS' && installed[item.id]).map((item) => item.version))];
  const versions = installedVersions.length > 0 ? installedVersions : [config.version];
  const tickSource = config.tickSource ?? 'systick';
  useEffect(() => {
    if (config.enabled && tickSource === 'systick') onSysTickDisable?.();
    // The callback intentionally only runs when the FreeRTOS time-base changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config.enabled, tickSource]);
  const tickOptions = [
    { value: 'systick', label: 'SysTick', description: '使用 Cortex-M 内核 SysTick' },
    ...timers.map((timer) => ({ value: timer, label: timer, description: `使用 ${timer} 产生 FreeRTOS 节拍` })),
  ];
  const supportsMpu = !/STM32F0|STM32L0/i.test(family);
  const supportsFpu = /STM32F4|STM32F7|STM32L4|STM32G4/i.test(family);

  const defaultRow = (kind: string, index: number): Record<string, unknown> => {
    const n = index + 1;
    const common = { Allocation: 'Dynamic' };
    if (kind === 'tasks') return { 'Task Name': `task${n}`, Priority: config.cmsisV2 ? 'osPriorityNormal' : '1', 'Stack Size (Words)': '128', 'Entry Function': `StartTask${n}`, 'Code Generation': 'Default', Parameter: 'NULL', 'Buffer Name': 'NULL', 'Control Block Name': 'NULL', ...common };
    if (kind === 'queues') return { 'Queue Name': `myQueue0${n}`, 'Queue Size': '16', 'Item Size': 'uint16_t', 'Buffer Name': 'NULL', 'Control Block Name': 'NULL', ...common };
    if (kind === 'timers') return { 'Timer Name': `myTimer0${n}`, Callback: `Callback0${n}`, Type: 'osTimerPeriodic', Period: '1000', 'Code Generation Option': 'Default', Parameter: 'NULL', 'Control Block Name': 'NULL', ...common };
    if (kind === 'binarySemaphores') return { 'Semaphore Name': `myBinarySem0${n}`, 'Control Block Name': 'NULL', 'Initial State': 'Available', ...common };
    if (kind === 'countingSemaphores') return { 'Semaphore Name': `myCountingSem0${n}`, 'Max Count': '2', 'Control Block Name': 'NULL', 'Initial Count': '0', ...common };
    if (kind === 'mutexes' || kind === 'recursiveMutexes') return { 'Mutex Name': `my${kind === 'mutexes' ? 'Mutex' : 'RecursiveMutex'}0${n}`, 'Control Block Name': 'NULL', State: 'Released', ...common };
    return { 'Event flags Name': `myEvent0${n}`, Allocation: 'Dynamic', 'Control Block Name': 'NULL' };
  };
  const ensured = useRef(false);
  useEffect(() => {
    if (ensured.current) return;
    ensured.current = true;
    const rows = config.tasks as unknown as Array<Record<string, unknown>>;
    if (!rows.some((row) => String(row['Task Name'] ?? '').toLowerCase() === 'defaulttask')) {
      const defaultTask = { 'Task Name': 'defaultTask', Priority: config.cmsisV2 ? 'osPriorityNormal' : '1', 'Stack Size (Words)': '128', 'Entry Function': 'StartDefaultTask', 'Code Generation': 'Default', Parameter: 'NULL', Allocation: 'Dynamic', 'Buffer Name': 'NULL', 'Control Block Name': 'NULL' };
      onChange({ tasks: [defaultTask, ...rows] } as unknown as Partial<FreeRtosConfig>);
    }
  }, []);

  useEffect(() => {
    const validCmsis = /^osPriority(Idle|Low|BelowNormal|Normal|AboveNormal|High|Realtime)[1-7]?$/;
    let changed = false;
    const rows = (config.tasks as unknown as Array<Record<string, unknown>>).map((row) => {
      const priority = String(row.Priority ?? '');
      if (config.cmsisV2) {
        if (validCmsis.test(priority) && priority !== 'osPriorityIdle') return row;
        changed = true;
        return { ...row, Priority: 'osPriorityNormal' };
      }
      const numeric = Number(priority);
      if (Number.isInteger(numeric) && numeric >= 0 && numeric < Math.max(1, config.maxPriorities)) return row;
      changed = true;
      return { ...row, Priority: '1' };
    });
    if (changed) onChange({ tasks: rows } as unknown as Partial<FreeRtosConfig>);
  }, [config.cmsisV2, config.maxPriorities, config.tasks]);

  const addRow = (kind: string) => {
    const def = TABLE_DEFS[kind]!;
    const rows = (config[def.key] as unknown as Array<Record<string, unknown>>) ?? [];
    onChange({ [def.key]: [...rows, defaultRow(kind, rows.length)] } as unknown as Partial<FreeRtosConfig>);
    setSelectedRow((current) => ({ ...current, [kind]: rows.length }));
  };
  const removeRow = (kind: string, index: number) => {
    const def = TABLE_DEFS[kind]!;
    const rows = (config[def.key] as unknown as Array<Record<string, unknown>>) ?? [];
    onChange({ [def.key]: rows.filter((_, i) => i !== index) } as unknown as Partial<FreeRtosConfig>);
    setSelectedRow((current) => ({ ...current, [kind]: null }));
  };
  const updateCell = (kind: string, index: number, column: string, value: string) => {
    const def = TABLE_DEFS[kind]!;
    const rows = (config[def.key] as unknown as Array<Record<string, unknown>>) ?? [];
    onChange({ [def.key]: rows.map((row, i) => i === index ? { ...row, [column]: value } : row) } as unknown as Partial<FreeRtosConfig>);
  };
  const updateTask = (index: number, column: string, value: string) => {
    const rows = (config.tasks as unknown as Array<Record<string, unknown>>).map((row, i) => i === index ? { ...row, [column]: value } : row);
    onChange({ tasks: rows } as unknown as Partial<FreeRtosConfig>);
  };

  const optValue = (key: string, fallback: string) => String(config.options?.[key] ?? fallback);
  const numericHints: Record<string, string> = {
    TIMER_TASK_PRIORITY: '定时器服务任务优先级，数值越大优先级越高',
    TIMER_QUEUE_LENGTH: '可排队的定时器命令数量',
    TIMER_TASK_STACK_DEPTH: '定时器服务任务栈大小，单位为 Word',
    MAX_CO_ROUTINE_PRIORITIES: '协程可用的优先级级数',
    LIBRARY_LOWEST_INTERRUPT_PRIORITY: '可调用 FromISR API 的最低中断优先级，0 最高、15 最低',
    LIBRARY_MAX_SYSCALL_INTERRUPT_PRIORITY: '允许调用 FromISR API 的最高中断优先级阈值',
  };
  const optionDesc = (label: string, value: string) => OPTION_TIPS[label]?.[value] ?? (numericHints[label] ? `${value}：${numericHints[label]}` : (value === 'Enabled' ? '启用该功能' : value === 'Disabled' ? '关闭该功能' : undefined));
  const setOpt = (key: string, value: string) => onChange({ options: { ...config.options, [key]: value } });
  const selectRow = (label: string, key: string, fallback: string, choices: string[], disabled = false) => (
    <label className="frtos-row" key={key}>
      <span>{label}</span>
      <Dropdown disabled={disabled} value={optValue(key, fallback)} options={[...new Set([optValue(key, fallback), ...choices])].map((value) => ({ value, label: value }))} onChange={(value) => setOpt(key, value)} />
    </label>
  );
  const boolRow = (label: string, value: boolean, set: (value: boolean) => void) => (
    <label className="frtos-row" key={label}>
      <span>{label}</span>
      <Dropdown value={value ? 'Enabled' : 'Disabled'} options={[{ value: 'Enabled', label: 'Enabled', description: optionDesc(label, 'Enabled') }, { value: 'Disabled', label: 'Disabled', description: optionDesc(label, 'Disabled') }]} onChange={(next) => set(next === 'Enabled')} />
    </label>
  );
  const optionRow = (label: string, key: string, fallback: string, choices: string[]) => selectRow(label, key, fallback, choices);
  const kvRow = (label: string, value: string) => (
    <div className="frtos-kv" key={label}><span>{label}</span><b>{value}</b></div>
  );
  const priorityChoices = Array.from({ length: 16 }, (_, i) => String(i));
  const tipLabel = (label: string) => TIPS[label] ? <HelpTip label={label} tip={TIPS[label]!} /> : <span>{label}</span>;
  const cardSelect = (label: string, key: string, fallback: string, choices: string[], disabled = false, unit = '') => {
    const current = optValue(key, fallback);
    const decorate = (value: string) => value;
    const undecorate = (value: string) => value;
    const unitSuffix = unit ? `（单位：${unit}）` : '';
    return (
      <div className="frtos2-row" key={label}>
        {tipLabel(label)}
        <div className="frtos2-control">
          <Dropdown
            disabled={disabled}
            value={decorate(current)}
            options={[...new Set([current, ...choices])].map((value) => ({ value: decorate(value), label: decorate(value), description: `${optionDesc(label, value) ?? ''}${unitSuffix}` }))}
            onChange={(value) => setOpt(key, undecorate(value))}
          />
        </div>
      </div>
    );
  };
  const numberRow = (label: string, value: number, set: (value: number) => void, unit: string, min: number, max: number) => (
    <div className="frtos2-row" key={label}>
      {tipLabel(label)}
      <NumberField label={label} unit={unit} value={value} min={min} max={max} onCommit={set} onError={setError} />
    </div>
  );
  const cardText = (label: string, value: string) => (
    <div className="frtos2-row" key={label}>
      {tipLabel(label)}
      <div className="frtos2-control"><Dropdown disabled value={value} options={[{ value, label: value, description: '由当前芯片或编译配置固定' }]} onChange={() => undefined} /></div>
    </div>
  );
  const cardBool = (label: string, value: boolean, set: (value: boolean) => void) => (
    <div className="frtos2-row" key={label}>
      {tipLabel(label)}
      <Dropdown value={value ? 'Enabled' : 'Disabled'} options={[{ value: 'Enabled', label: 'Enabled' }, { value: 'Disabled', label: 'Disabled' }]} onChange={(next) => set(next === 'Enabled')} />
    </div>
  );
  const openTaskEditor = (index: number) => {
    const row = (config.tasks as unknown as Array<Record<string, unknown>>)[index] ?? {};
    if (protectedTask(index, row)) return;
    setTaskDraft(Object.fromEntries(Object.entries(row).map(([key, value]) => [key, String(value ?? '')])));
    setEditingTask(index);
  };
  const addTask = () => {
    const rows = config.tasks as unknown as Array<Record<string, unknown>>;
    const row = defaultRow('tasks', rows.length);
    onChange({ tasks: [...rows, row] } as unknown as Partial<FreeRtosConfig>);
    setTaskDraft(Object.fromEntries(Object.entries(row).map(([key, value]) => [key, String(value ?? '')])));
    setEditingTask(rows.length);
  };
  const cmsisPriorityTips: Record<string, string> = {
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
  const openQueueEditor = (index: number) => {
    const row = (config.queues as unknown as Array<Record<string, unknown>>)[index] ?? {};
    setQueueDraft(Object.fromEntries(Object.entries(row).map(([key, value]) => [key, String(value ?? '')])));
    setEditingQueue(index);
  };
  const addQueue = () => {
    const rows = config.queues as unknown as Array<Record<string, unknown>>;
    const row = defaultRow('queues', rows.length);
    onChange({ queues: [...rows, row] } as unknown as Partial<FreeRtosConfig>);
    setQueueDraft(Object.fromEntries(Object.entries(row).map(([key, value]) => [key, String(value ?? '')])));
    setEditingQueue(rows.length);
  };
  const setQueueField = (key: string, value: string) => setQueueDraft((current) => ({ ...current, [key]: value }));
  const saveQueue = () => {
    if (editingQueue === null) return;
    const rows = config.queues as unknown as Array<Record<string, unknown>>;
    onChange({ queues: rows.map((row, i) => i === editingQueue ? queueDraft : row) } as unknown as Partial<FreeRtosConfig>);
    setEditingQueue(null);
  };
  const queueItemBytes: Record<string, number> = { uint8_t: 1, uint16_t: 2, uint32_t: 4 };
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
  const openMutexEditor = (kind: 'mutexes' | 'recursiveMutexes', index: number) => {
    const row = (config[kind] as unknown as Array<Record<string, unknown>>)[index] ?? {};
    setMutexDraft(Object.fromEntries(Object.entries(row).map(([key, value]) => [key, String(value ?? '')])));
    setEditingMutex({ kind, index });
  };
  const addMutex = (kind: 'mutexes' | 'recursiveMutexes') => {
    const rows = config[kind] as unknown as Array<Record<string, unknown>>;
    const row = defaultRow(kind, rows.length);
    onChange({ [kind]: [...rows, row] } as unknown as Partial<FreeRtosConfig>);
    setMutexDraft(Object.fromEntries(Object.entries(row).map(([key, value]) => [key, String(value ?? '')])));
    setEditingMutex({ kind, index: rows.length });
  };
  const setMutexField = (key: string, value: string) => setMutexDraft((current) => ({ ...current, [key]: value }));
  const saveMutex = () => {
    if (!editingMutex) return;
    const rows = config[editingMutex.kind] as unknown as Array<Record<string, unknown>>;
    onChange({ [editingMutex.kind]: rows.map((row, i) => i === editingMutex.index ? mutexDraft : row) } as unknown as Partial<FreeRtosConfig>);
    setEditingMutex(null);
  };
  const openEventEditor = (index: number) => {
    const row = (config.events as unknown as Array<Record<string, unknown>>)[index] ?? {};
    setEventDraft(Object.fromEntries(Object.entries(row).map(([key, value]) => [key, String(value ?? '')])));
    setEditingEvent(index);
  };
  const addEvent = () => {
    const rows = config.events as unknown as Array<Record<string, unknown>>;
    const row = defaultRow('events', rows.length);
    onChange({ events: [...rows, row] } as unknown as Partial<FreeRtosConfig>);
    setEventDraft(Object.fromEntries(Object.entries(row).map(([key, value]) => [key, String(value ?? '')])));
    setEditingEvent(rows.length);
  };
  const setEventField = (key: string, value: string) => setEventDraft((current) => ({ ...current, [key]: value }));
  const saveEvent = () => {
    if (editingEvent === null) return;
    const rows = config.events as unknown as Array<Record<string, unknown>>;
    onChange({ events: rows.map((row, i) => i === editingEvent ? eventDraft : row) } as unknown as Partial<FreeRtosConfig>);
    setEditingEvent(null);
  };
  const openTimerEditor = (index: number) => { const row = (config.timers as unknown as Array<Record<string, unknown>>)[index] ?? {}; setTimerDraft(Object.fromEntries(Object.entries(row).map(([k, v]) => [k, String(v ?? '')]))); setEditingTimer(index); };
  const addTimer = () => { const rows = config.timers as unknown as Array<Record<string, unknown>>; const row = defaultRow('timers', rows.length); onChange({ timers: [...rows, row] } as unknown as Partial<FreeRtosConfig>); setTimerDraft(Object.fromEntries(Object.entries(row).map(([k, v]) => [k, String(v ?? '')]))); setEditingTimer(rows.length); };
  const saveTimer = () => { if (editingTimer === null) return; const rows = config.timers as unknown as Array<Record<string, unknown>>; onChange({ timers: rows.map((r, i) => i === editingTimer ? timerDraft : r) } as unknown as Partial<FreeRtosConfig>); setEditingTimer(null); };
  const openBinary = (index: number) => { const row = (config.binarySemaphores as unknown as Array<Record<string, unknown>>)[index] ?? {}; setBinaryDraft(Object.fromEntries(Object.entries(row).map(([k, v]) => [k, String(v ?? '')]))); setEditingBinary(index); };
  const addBinary = () => { const rows = config.binarySemaphores as unknown as Array<Record<string, unknown>>; const row = defaultRow('binarySemaphores', rows.length); onChange({ binarySemaphores: [...rows, row] } as unknown as Partial<FreeRtosConfig>); setBinaryDraft(Object.fromEntries(Object.entries(row).map(([k, v]) => [k, String(v ?? '')]))); setEditingBinary(rows.length); };
  const saveBinary = () => { if (editingBinary === null) return; const rows = config.binarySemaphores as unknown as Array<Record<string, unknown>>; onChange({ binarySemaphores: rows.map((r, i) => i === editingBinary ? binaryDraft : r) } as unknown as Partial<FreeRtosConfig>); setEditingBinary(null); };
  const openCounting = (index: number) => { const row = (config.countingSemaphores as unknown as Array<Record<string, unknown>>)[index] ?? {}; setCountingDraft(Object.fromEntries(Object.entries(row).map(([k, v]) => [k, String(v ?? '')]))); setEditingCounting(index); };
  const addCounting = () => { const rows = config.countingSemaphores as unknown as Array<Record<string, unknown>>; const row = defaultRow('countingSemaphores', rows.length); onChange({ countingSemaphores: [...rows, row] } as unknown as Partial<FreeRtosConfig>); setCountingDraft(Object.fromEntries(Object.entries(row).map(([k, v]) => [k, String(v ?? '')]))); setEditingCounting(rows.length); };
  const saveCounting = () => { if (editingCounting === null) return; const rows = config.countingSemaphores as unknown as Array<Record<string, unknown>>; onChange({ countingSemaphores: rows.map((r, i) => i === editingCounting ? countingDraft : r) } as unknown as Partial<FreeRtosConfig>); setEditingCounting(null); };
  const priorityOptions = config.cmsisV2
    ? Object.keys(cmsisPriorityTips).filter((value) => value !== 'osPriorityIdle')
    : Array.from({ length: Math.max(1, config.maxPriorities) }, (_, i) => String(i));
  const priorityDescriptions = config.cmsisV2
    ? cmsisPriorityTips
    : Object.fromEntries(Array.from({ length: Math.max(1, config.maxPriorities) }, (_, i) => [String(i), `FreeRTOS 原生优先级 ${i}，数值越大优先级越高`]));
  const setDraft = (key: string, value: string) => setTaskDraft((current) => ({ ...current, [key]: value }));
  const saveTask = () => {
    if (editingTask === null) return;
    const rows = config.tasks as unknown as Array<Record<string, unknown>>;
    onChange({ tasks: rows.map((row, i) => i === editingTask ? taskDraft : row) } as unknown as Partial<FreeRtosConfig>);
    setEditingTask(null);
  };
  const protectedTask = (index: number, row?: Record<string, unknown>) => {
    const value = row ?? ((config.tasks as unknown as Array<Record<string, unknown>>)[index] ?? {});
    const name = String(value['Task Name'] ?? '').toLowerCase();
    return name === 'defaulttask' || name === 'idle' || name === 'idletask';
  };
  const table = (kind: string) => {
    const def = TABLE_DEFS[kind]!;
    const rows = (config[def.key] as unknown as Array<Record<string, unknown>>) ?? [];
    return (
      <div className="frtos-table-block" key={kind}>
        <div className="frtos-table-title">{def.title}</div>
        <div className="frtos-table-wrap">
          <table className="frtos-table">
            <thead><tr>{def.columns.map((column) => <th key={column}>{column}</th>)}<th /></tr></thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={index} className={selectedRow[kind] === index ? 'selected' : ''} onClick={() => setSelectedRow((current) => ({ ...current, [kind]: index }))} onDoubleClick={() => { if (kind === 'tasks') openTaskEditor(index); else if (kind === 'queues') openQueueEditor(index); else if (kind === 'mutexes' || kind === 'recursiveMutexes') openMutexEditor(kind, index); else if (kind === 'events') openEventEditor(index); else if (kind === 'timers') openTimerEditor(index); else if (kind === 'binarySemaphores') openBinary(index); else if (kind === 'countingSemaphores') openCounting(index); }}>
                  {def.columns.map((column) => (
                    <td key={column}>
                      {kind === 'tasks' || kind === 'queues' || kind === 'mutexes' || kind === 'recursiveMutexes' || kind === 'events' || kind === 'timers' || kind === 'binarySemaphores' || kind === 'countingSemaphores'
                        ? <span>{String(row[column] ?? '')}</span>
                        : <input value={String(row[column] ?? '')} onChange={(e) => updateCell(kind, index, column, e.target.value)} />}
                    </td>
                  ))}
                  <td>{kind !== 'tasks' || !protectedTask(index, row) ? <button className="frtos-del" onClick={(e) => { e.stopPropagation(); removeRow(kind, index); }}>×</button> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="frtos-table-actions">
          <button className="btn" onClick={() => { if (kind === 'tasks') addTask(); else if (kind === 'queues') addQueue(); else if (kind === 'mutexes' || kind === 'recursiveMutexes') addMutex(kind); else if (kind === 'events') addEvent(); else if (kind === 'timers') addTimer(); else if (kind === 'binarySemaphores') addBinary(); else if (kind === 'countingSemaphores') addCounting(); else addRow(kind); }}>Add</button>
          <button className="btn" disabled={selectedRow[kind] === undefined || selectedRow[kind] === null || (kind === 'tasks' && protectedTask(selectedRow[kind]!))} onClick={() => { const index = selectedRow[kind]; if (index !== undefined && index !== null) removeRow(kind, index); }}>Delete</button>
        </div>
      </div>
    );
  };

  return (
    <div className="middleware-config frtos-config">
      <div className="cfg-head">
        <strong>FreeRTOS</strong>
        <span className="badge middleware">middleware</span>
      </div>

      <div className="frtos-tabs">
        {SUB_TABS.map((tab) => <button key={tab} className={mode === 'sub' && sub === tab ? 'on' : ''} onClick={() => { setSub(tab); setMode('sub'); }}>{tab.replace('Config parameters', 'Parameters').replace('Include parameters', 'Include').replace('Advanced settings', 'Advanced')}</button>)}
        {TOP_TABS.map((tab) => <button key={tab} className={mode === 'top' && top === tab ? 'on' : ''} onClick={() => { setTop(tab); setMode('top'); }}>{tab.replace('FreeRTOS Heap Usage', 'Heap Usage').replace(' and ', ' & ')}</button>)}
      </div>

      <div className="frtos-pane">
        {mode === 'top' && top === 'Tasks and Queues' && (
          <>
            {table('tasks')}
            {table('queues')}
          </>
        )}

        {mode === 'top' && top === 'Timers and Semaphores' && <>{table('timers')}{table('binarySemaphores')}{table('countingSemaphores')}</>}
        {mode === 'top' && top === 'Mutexes' && <>{table('mutexes')}{table('recursiveMutexes')}</>}
        {mode === 'top' && top === 'Events' && table('events')}

        {mode === 'top' && top === 'FreeRTOS Heap Usage' && (
          <div className="frtos-heap frtos-heap-list">
            <div className="frtos-table-title">Summary</div>
            <div className="frtos-kv"><HelpTip label="HEAP STILL AVAILABLE" tip="当前 FreeRTOS 堆中尚未被任务、队列等对象占用的字节数。" /><b>{heapAvailable} Bytes</b></div>
            <div className="frtos-kv"><HelpTip label="TOTAL HEAP USED" tip="任务、队列、定时器、信号量、互斥量和事件组占用的估算总字节数。" /><b>{heapUsed} Bytes</b></div>
            <div className="frtos-kv frtos-indent"><HelpTip label="Total amount for tasks" tip="所有用户任务的控制块和栈占用估算。" /><b>{taskHeapTotal} Bytes</b></div>
            <div className="frtos-kv frtos-indent"><HelpTip label="Total amount for queues" tip="队列存储区和控制块的占用估算。" /><b>{queueHeapTotal} Bytes</b></div>
            <div className="frtos-kv frtos-indent"><HelpTip label="Total amount for timers" tip="软件定时器控制块的占用估算。" /><b>{timerHeapTotal} Bytes</b></div>
            <div className="frtos-kv frtos-indent"><HelpTip label="Total amount for mutexes and semaphores" tip="互斥量、递归互斥量、二值/计数信号量的控制块占用估算。" /><b>{mutexHeapTotal} Bytes</b></div>
            <div className="frtos-kv frtos-indent"><HelpTip label="Total amount for events" tip="事件组控制块的占用估算。" /><b>{eventHeapTotal} Bytes</b></div>
            <div className="frtos-heap-section"><HelpTip label="FreeRTOS tasks" tip="每个任务占用 = Stack Size × 4 字节 + 约 120 字节 TCB。" /></div>
            <div className="frtos-kv frtos-indent"><HelpTip label="Idle task (FreeRTOS internal)" tip="FreeRTOS 内核空闲任务，栈由 configMINIMAL_STACK_SIZE 决定。" /><b>0 Bytes</b></div>
            <div className="frtos-kv frtos-indent"><HelpTip label="Timer service task (FreeRTOS internal)" tip="启用软件定时器时由 FreeRTOS 创建，栈由 TIMER_TASK_STACK_DEPTH 决定。" /><b>0 Bytes</b></div>
            {taskHeapRows.map((row) => <div className="frtos-kv frtos-indent" key={row.name}><HelpTip label={row.name} tip="任务栈按 Stack Size × 4 字节估算，另加约 120 字节 TCB。" /><b>{row.bytes} Bytes</b></div>)}
            <p className="hint">堆使用为静态估算，实际占用以编译后的 FreeRTOS 堆统计为准。</p>
          </div>
        )}
        {mode === 'sub' && sub === 'Config parameters' && (
          <div className="frtos2">
            <div className="frtos2-top">
              <div className="frtos2-summary">
                <span className="frtos2-label"><HelpTip label="STATUS" tip={TIPS.STATUS!} /></span>
                <label className="frtos2-switch"><input type="checkbox" checked={config.enabled} onChange={(e) => { const enabled = e.target.checked; onChange({ enabled }); if (enabled && tickSource === 'systick') onSysTickDisable?.(); }} /><span />{config.enabled ? 'Enabled' : 'Disabled'}</label>
                <small>FreeRTOS {config.cmsisV2 ? '+ CMSIS-RTOS v2' : 'native'}</small>
              </div>
              <div className="frtos2-summary">
                <span className="frtos2-label"><HelpTip label="FREERTOS VERSION" tip={TIPS['FREERTOS VERSION']!} /></span>
                <Dropdown value={config.version} options={versions.map((value) => ({ value, label: value, description: '已安装的 FreeRTOS LTS 版本' }))} onChange={(value) => onChange({ version: value })} />
              </div>
              <div className="frtos2-summary">
                <span className="frtos2-label"><HelpTip label="SYSTEM TIME BASE" tip={TIPS['SYSTEM TIME BASE']!} /></span>
                <Dropdown
                  value={tickSource}
                  options={tickOptions}
                  onChange={(value) => {
                    onChange({ tickSource: value });
                    if (value === 'systick' && config.enabled) onSysTickDisable?.();
                  }}
                />
              </div>
              <div className="frtos2-summary">
                <span className="frtos2-label"><HelpTip label="HEAP SCHEME" tip={TIPS['HEAP SCHEME']!} /></span>
                <Dropdown value={optValue('heapScheme', 'heap_4')} options={['heap_1','heap_2','heap_3','heap_4','heap_5'].map((value) => ({ value, label: value, description: optionDesc('HEAP SCHEME', value) }))} onChange={(value) => setOpt('heapScheme', value)} />
              </div>
              <div className="frtos2-summary">
                <span className="frtos2-label"><HelpTip label="CMSIS-RTOS" tip={TIPS['CMSIS-RTOS']!} /></span>
                <Dropdown
                  value={config.cmsisV2 ? 'v2' : 'native'}
                  options={[
                    { value: 'v2', label: 'CMSIS-RTOS v2', description: 'osThreadNew / osDelay / osSemaphore 等 CMSIS 封装 API' },
                    { value: 'native', label: 'FreeRTOS native', description: 'xTaskCreate / vTaskDelay / xSemaphore 等 FreeRTOS 原生 API' },
                  ]}
                  onChange={(value) => onChange({ cmsisV2: value === 'v2' })}
                />
              </div>
            </div>

            <div className="frtos2-grid">
              <section className="frtos2-card">
                <h3><span className="frtos2-dot" /><HelpTip label="Kernel settings" tip={TIPS['Kernel settings']!} /></h3>
                <div className="frtos2-rows">
                  {cardText('FreeRTOS API', config.cmsisV2 ? 'CMSIS v2' : 'FreeRTOS native')}
                  {supportsMpu ? cardSelect('ENABLE_MPU', 'enableMpu', 'Disabled', ['Enabled','Disabled']) : cardText('ENABLE_MPU', 'Disabled')}
                  {supportsFpu ? cardSelect('ENABLE_FPU', 'enableFpu', 'Disabled', ['Enabled','Disabled']) : cardText('ENABLE_FPU', 'Disabled')}
                  {cardSelect('USE_PREEMPTION', 'usePreemption', 'Enabled', ['Enabled','Disabled'])}
                  {cardText('CPU_CLOCK_HZ', 'SystemCoreClock')}
                  {numberRow('TICK_RATE_HZ', config.tickRate, (value) => onChange({ tickRate: value }), 'Hz', 1, 1000000)}
                  {numberRow('MAX_PRIORITIES', config.maxPriorities, (value) => onChange({ maxPriorities: value }), 'levels', 1, 56)}
                  {numberRow('MINIMAL_STACK_SIZE', config.minimalStackSize, (value) => onChange({ minimalStackSize: value }), 'Words', 16, 65535)}
                  {numberRow('MAX_TASK_NAME_LEN', config.maxTaskNameLen, (value) => onChange({ maxTaskNameLen: value }), 'Chars', 1, 255)}
                  {cardSelect('USE_SB_COMPLETED_CALLBACK', 'useSbCompletedCallback', 'Disabled', ['Enabled','Disabled'])}
                  {cardSelect('USE_MINI_LIST_ITEM', 'useMiniListItem', 'Enabled', ['Enabled','Disabled'])}
                  {cardSelect('IDLE_SHOULD_YIELD', 'idleShouldYield', 'Enabled', ['Enabled','Disabled'])}
                  {cardSelect('USE_16_BIT_TICKS', 'use16BitTicks', 'Disabled', ['Enabled','Disabled'])}
                </div>
              </section>

              <section className="frtos2-card">
                <h3><span className="frtos2-dot" /><HelpTip label="Memory management" tip={TIPS['Memory management']!} /></h3>
                <div className="frtos2-rows">
                  {cardSelect('Memory Allocation', 'memoryAllocation', 'Dynamic', ['Dynamic','Static'])}
                  {cardSelect('Memory scheme', 'heapScheme', 'heap_4', ['heap_1','heap_2','heap_3','heap_4','heap_5'])}
                  {numberRow('TOTAL_HEAP_SIZE', config.heapSize, (value) => onChange({ heapSize: value }), 'Bytes', 64, 4194304)}
                  {cardBool('USE_MUTEXES', config.useMutexes, (value) => onChange({ useMutexes: value }))}
                  {cardBool('USE_RECURSIVE_MUTEXES', config.useRecursiveMutexes, (value) => onChange({ useRecursiveMutexes: value }))}
                  {cardBool('USE_COUNTING_SEMAPHORES', config.useCountingSemaphores, (value) => onChange({ useCountingSemaphores: value }))}
                  {numberRow('QUEUE_REGISTRY_SIZE', config.queueRegistrySize, (value) => onChange({ queueRegistrySize: value }), 'Entries', 0, 255)}
                  {cardSelect('USE_APPLICATION_TASK_TAG', 'useApplicationTaskTag', 'Disabled', ['Enabled','Disabled'])}
                  {cardSelect('ENABLE_BACKWARD_COMPATIBILITY', 'enableBackwardCompatibility', 'Enabled', ['Enabled','Disabled'])}
                  {cardSelect('USE_PORT_OPTIMISED_TASK_SELECTION', 'usePortOptimisedTaskSelection', 'Disabled', ['Enabled','Disabled'])}
                  {cardSelect('USE_TICKLESS_IDLE', 'useTicklessIdle', 'Disabled', ['Disabled','Built in functionality enabled','User defined functionality enabled'])}
                  {cardSelect('USE_TASK_NOTIFICATIONS', 'useTaskNotifications', 'Enabled', ['Enabled','Disabled'])}
                  {cardSelect('RECORD_STACK_HIGH_ADDRESS', 'recordStackHighAddress', 'Disabled', ['Enabled','Disabled'])}
                </div>
              </section>

              <section className="frtos2-card">
                <h3><span className="frtos2-dot" /><HelpTip label="Features, hooks & timers" tip={TIPS['Features, hooks & timers']!} /></h3>
                <div className="frtos2-rows">
                  {cardBool('USE_IDLE_HOOK', config.useIdleHook, (value) => onChange({ useIdleHook: value }))}
                  {cardBool('USE_TICK_HOOK', config.useTickHook, (value) => onChange({ useTickHook: value }))}
                  {cardBool('USE_MALLOC_FAILED_HOOK', config.useMallocFailedHook, (value) => onChange({ useMallocFailedHook: value }))}
                  {cardSelect('USE_DAEMON_TASK_STARTUP_HOOK', 'useDaemonTaskStartupHook', 'Disabled', ['Enabled','Disabled'])}
                  {cardSelect('CHECK_FOR_STACK_OVERFLOW', 'checkStackOverflowMode', 'Disabled', ['Disabled','Option1','Option2'])}
                  {cardBool('USE_TIMERS', config.useTimers, (value) => onChange({ useTimers: value }))}
                  {cardSelect('TIMER_TASK_PRIORITY', 'timerTaskPriority', '2', ['1','2','3','4','5','6','7'], false, 'level')}
                  {cardSelect('TIMER_QUEUE_LENGTH', 'timerQueueLength', '10', ['5','10','20','32'], false, 'items')}
                  {cardSelect('TIMER_TASK_STACK_DEPTH', 'timerTaskStackDepth', String(config.minimalStackSize), ['128','256','512','1024'], false, 'Words')}
                  {cardSelect('GENERATE_RUN_TIME_STATS', 'generateRunTimeStats', 'Disabled', ['Enabled','Disabled'])}
                  {cardBool('USE_TRACE_FACILITY', config.useTraceFacility, (value) => onChange({ useTraceFacility: value }))}
                  {cardSelect('USE_STATS_FORMATTING_FUNCTIONS', 'useStatsFormattingFunctions', 'Disabled', ['Enabled','Disabled'])}
                  {cardSelect('USE_CO_ROUTINES', 'useCoRoutines', 'Disabled', ['Enabled','Disabled'])}
                  {cardSelect('MAX_CO_ROUTINE_PRIORITIES', 'maxCoRoutinePriorities', '2', ['1','2','3','4','5'], false, 'levels')}
                </div>
              </section>

              <section className="frtos2-card">
                <h3><span className="frtos2-dot" /><HelpTip label="Interrupts & CMSIS-RTOS v2" tip={TIPS['Interrupts & CMSIS-RTOS v2']!} /></h3>
                <div className="frtos2-rows">
                  {cardSelect('LIBRARY_LOWEST_INTERRUPT_PRIORITY', 'libraryLowestInterruptPriority', '15', priorityChoices, false, 'level')}
                  {cardSelect('LIBRARY_MAX_SYSCALL_INTERRUPT_PRIORITY', 'libraryMaxSyscallInterruptPriority', '5', priorityChoices, false, 'level')}
                  {cardSelect('MESSAGE_BUFFER_LENGTH_TYPE', 'messageBufferLengthType', 'size_t', ['size_t','uint16_t','uint8_t'])}
                  {cardSelect('USE_POSIX_ERRNO', 'usePosixErrno', 'Disabled', ['Enabled','Disabled'])}
                  {config.cmsisV2 && cardSelect('USE_OS2_THREAD_SUSPEND_RESUME', 'useOs2ThreadSuspendResume', 'Enabled', ['Enabled','Disabled'])}
                  {config.cmsisV2 && cardSelect('USE_OS2_THREAD_ENUMERATE', 'useOs2ThreadEnumerate', 'Enabled', ['Enabled','Disabled'])}
                  {config.cmsisV2 && cardSelect('USE_OS2_EVENTFLAGS_FROM_ISR', 'useOs2EventFlagsFromIsr', 'Enabled', ['Enabled','Disabled'])}
                  {config.cmsisV2 && cardSelect('USE_OS2_THREAD_FLAGS', 'useOs2ThreadFlags', 'Enabled', ['Enabled','Disabled'])}
                  {config.cmsisV2 && cardSelect('USE_OS2_TIMER', 'useOs2Timer', 'Enabled', ['Enabled','Disabled'])}
                  {config.cmsisV2 && cardSelect('USE_OS2_MUTEX', 'useOs2Mutex', 'Enabled', ['Enabled','Disabled'])}
                </div>
              </section>
            </div>
          </div>
        )}


        {mode === 'sub' && sub === 'Include parameters' && (
          <div className="frtos-params">
            <div className="frtos-group-title">Include definitions</div>
            {INCLUDE_ORDER.map((key) => {
              const value = config.includeParams[key] ?? INCLUDE_DEFAULTS[key] ?? false;
              return (
                <label className="frtos-kv clickable" key={key}>
                  <HelpTip label={INCLUDE_LABELS[key] ?? key} tip={INCLUDE_TIPS[key] ?? key} />
                  <BooleanField checked={value} onChange={(nextChecked) => onChange({ includeParams: { ...config.includeParams, [key]: nextChecked } })} />
                </label>
              );
            })}
          </div>
        )}

        {mode === 'sub' && sub === 'Advanced settings' && (
          <div className="frtos2">
            <div className="frtos2-grid">
              <section className="frtos2-card">
                <h3><span className="frtos2-dot" /><HelpTip label="Newlib settings" tip="Newlib 是 ARM GCC 使用的 C 库。可重入设置用于多任务环境下的 errno、malloc 等。" /></h3>
                <div className="frtos2-rows">
                  {cardSelect('USE_NEWLIB_REENTRANT', 'useNewlibReentrant', 'Disabled', ['Enabled', 'Disabled'])}
                </div>
              </section>
              <section className="frtos2-card">
                <h3><span className="frtos2-dot" /><HelpTip label="Project settings" tip="与 FreeRTOS 工程文件、堆实现来源相关的项目级设置。" /></h3>
                <div className="frtos2-rows">
                  {cardSelect('Use FW pack heap file', 'useFwPackHeap', 'Enabled', ['Enabled', 'Disabled'])}
                </div>
              </section>
            </div>
          </div>
        )}

        {mode === 'sub' && sub === 'User Constants' && (
          <div className="frtos-params">
            <div className="frtos-group-title">User Constants</div>
            <p className="hint">用户自定义 FreeRTOSConfig.h 常量。</p>
            <button className="btn" onClick={() => onChange({ userConstants: [...config.userConstants, { name: '', value: '' }] })}>Add</button>
            {config.userConstants.map((item, index) => (
              <div className="frtos-row" key={index}>
                <input value={item.name} placeholder="NAME" onChange={(e) => onChange({ userConstants: config.userConstants.map((entry, i) => i === index ? { ...entry, name: e.target.value } : entry) })} />
                <input value={item.value} placeholder="VALUE" onChange={(e) => onChange({ userConstants: config.userConstants.map((entry, i) => i === index ? { ...entry, value: e.target.value } : entry) })} />
              </div>
            ))}
          </div>
        )}
      </div>
      {editingTask !== null && (
        <div ref={exitMotion} className="frtos-edit-backdrop">
          <div className="frtos-edit-dialog">
            <header className="frtos-edit-head">
              <strong>Edit Task</strong>
              <button className="icon-btn" onClick={() => setEditingTask(null)}>×</button>
            </header>
            <div className="frtos-edit-body">
              <label className="frtos-edit-row"><HelpTip label="Task Name" tip={EDIT_TIPS['Task Name']!} /><input value={taskDraft['Task Name'] ?? ''} onChange={(e) => setDraft('Task Name', e.target.value)} /></label>
              <label className="frtos-edit-row"><HelpTip label="Priority" tip={EDIT_TIPS['Priority']!} />
                <Dropdown value={priorityOptions.includes(taskDraft.Priority ?? '') ? (taskDraft.Priority ?? '') : (config.cmsisV2 ? 'osPriorityNormal' : '1')} options={priorityOptions.map((value) => ({ value, label: value, description: priorityDescriptions[value] }))} onChange={(value) => setDraft('Priority', value)} />
              </label>
              <label className="frtos-edit-row"><HelpTip label="Stack Size (Words)" tip={EDIT_TIPS['Stack Size (Words)']!} /><input type="number" value={taskDraft['Stack Size (Words)'] ?? ''} onChange={(e) => setDraft('Stack Size (Words)', e.target.value)} /></label>
              <label className="frtos-edit-row"><HelpTip label="Entry Function" tip={EDIT_TIPS['Entry Function']!} /><input value={taskDraft['Entry Function'] ?? ''} onChange={(e) => setDraft('Entry Function', e.target.value)} /></label>
              <label className="frtos-edit-row"><HelpTip label="Code Generation Option" tip={EDIT_TIPS['Code Generation Option']!} />
                <Dropdown value={taskDraft['Code Generation'] ?? 'Default'} options={[
                  { value: 'Default', label: 'Default', description: '生成默认任务函数，用户代码放在 USER CODE 区' },
                  { value: 'Weak', label: 'Weak', description: '生成 __weak 函数，用户可在其它文件覆盖' },
                  { value: 'External', label: 'External', description: '不生成函数实现，由用户工程提供' },
                ]} onChange={(value) => setDraft('Code Generation', value)} />
              </label>
              <label className="frtos-edit-row"><HelpTip label="Parameter" tip={EDIT_TIPS['Parameter']!} /><input value={taskDraft.Parameter ?? ''} onChange={(e) => setDraft('Parameter', e.target.value)} /></label>
              <label className="frtos-edit-row"><HelpTip label="Allocation" tip={EDIT_TIPS['Allocation']!} />
                <Dropdown value={taskDraft.Allocation ?? 'Dynamic'} options={[
                  { value: 'Dynamic', label: 'Dynamic', description: '从 FreeRTOS 堆动态分配任务控制块和栈' },
                  { value: 'Static', label: 'Static', description: '使用用户提供的静态缓冲区，不占 FreeRTOS 堆' },
                ]} onChange={(value) => setDraft('Allocation', value)} />
              </label>
              <label className="frtos-edit-row"><HelpTip label="Buffer Name" tip={EDIT_TIPS['Buffer Name']!} /><input value={taskDraft['Buffer Name'] ?? 'NULL'} disabled={(taskDraft.Allocation ?? 'Dynamic') === 'Dynamic'} onChange={(e) => setDraft('Buffer Name', e.target.value)} /></label>
              <label className="frtos-edit-row"><HelpTip label="Control Block Name" tip={EDIT_TIPS['Control Block Name']!} /><input value={taskDraft['Control Block Name'] ?? 'NULL'} disabled={(taskDraft.Allocation ?? 'Dynamic') === 'Dynamic'} onChange={(e) => setDraft('Control Block Name', e.target.value)} /></label>
            </div>
            <footer className="frtos-edit-actions">
              <button className="btn primary" onClick={saveTask}>OK</button>
              <button className="btn" onClick={() => setEditingTask(null)}>Cancel</button>
            </footer>
          </div>
        </div>
      )}
      {editingQueue !== null && (
        <div ref={exitMotion} className="frtos-edit-backdrop">
          <div className="frtos-edit-dialog">
            <header className="frtos-edit-head"><strong>Edit Queue</strong><button className="icon-btn" onClick={() => setEditingQueue(null)}>×</button></header>
            <div className="frtos-edit-body">
              <label className="frtos-edit-row"><HelpTip label="Queue Name" tip={QUEUE_TIPS['Queue Name']!} /><input value={queueDraft['Queue Name'] ?? ''} onChange={(e) => setQueueField('Queue Name', e.target.value)} /></label>
              <label className="frtos-edit-row"><HelpTip label="Queue Size" tip={QUEUE_TIPS['Queue Size']!} /><input type="number" min={1} value={queueDraft['Queue Size'] ?? '16'} onChange={(e) => setQueueField('Queue Size', e.target.value)} /></label>
              <label className="frtos-edit-row"><HelpTip label="Item Size" tip={QUEUE_TIPS['Item Size']!} />
                <Dropdown value={queueDraft['Item Size'] ?? 'uint16_t'} options={[
                  { value: 'uint8_t', label: 'uint8_t', description: '每个元素 1 字节' },
                  { value: 'uint16_t', label: 'uint16_t', description: '每个元素 2 字节' },
                  { value: 'uint32_t', label: 'uint32_t', description: '每个元素 4 字节' },
                ]} onChange={(value) => setQueueField('Item Size', value)} />
              </label>
              <label className="frtos-edit-row"><HelpTip label="Allocation" tip={QUEUE_TIPS['Allocation']!} />
                <Dropdown value={queueDraft.Allocation ?? 'Dynamic'} options={[
                  { value: 'Dynamic', label: 'Dynamic', description: '从 FreeRTOS 堆动态分配队列存储和控制块' },
                  { value: 'Static', label: 'Static', description: '使用用户提供的静态存储区' },
                ]} onChange={(value) => setQueueField('Allocation', value)} />
              </label>
              <label className="frtos-edit-row"><HelpTip label="Buffer Name" tip={QUEUE_TIPS['Buffer Name']!} /><input value={queueDraft['Buffer Name'] ?? 'NULL'} disabled={(queueDraft.Allocation ?? 'Dynamic') === 'Dynamic'} onChange={(e) => setQueueField('Buffer Name', e.target.value)} /></label>
              <label className="frtos-edit-row"><HelpTip label="Buffer size" tip={QUEUE_TIPS['Buffer size']!} /><input value={(queueDraft.Allocation ?? 'Dynamic') === 'Dynamic' ? 'n/a' : String((Number(queueDraft['Queue Size']) || 0) * (queueItemBytes[queueDraft['Item Size'] ?? 'uint16_t'] ?? 2))} disabled /></label>
              <label className="frtos-edit-row"><HelpTip label="Control Block Name" tip={QUEUE_TIPS['Control Block Name']!} /><input value={queueDraft['Control Block Name'] ?? 'NULL'} disabled={(queueDraft.Allocation ?? 'Dynamic') === 'Dynamic'} onChange={(e) => setQueueField('Control Block Name', e.target.value)} /></label>
            </div>
            <footer className="frtos-edit-actions"><button className="btn primary" onClick={saveQueue}>OK</button><button className="btn" onClick={() => setEditingQueue(null)}>Cancel</button></footer>
          </div>
        </div>
      )}
      {editingMutex && (
        <div ref={exitMotion} className="frtos-edit-backdrop">
          <div className="frtos-edit-dialog">
            <header className="frtos-edit-head"><strong>New {editingMutex.kind === 'mutexes' ? 'Mutex' : 'Recursive Mutex'}</strong><button className="icon-btn" onClick={() => setEditingMutex(null)}>×</button></header>
            <div className="frtos-edit-body">
              <label className="frtos-edit-row"><HelpTip label="Mutex Name" tip={MUTEX_TIPS['Mutex Name']!} /><input value={mutexDraft['Mutex Name'] ?? ''} onChange={(e) => setMutexField('Mutex Name', e.target.value)} /></label>
              <label className="frtos-edit-row"><HelpTip label="Allocation" tip={MUTEX_TIPS['Allocation']!} />
                <Dropdown value={mutexDraft.Allocation ?? 'Dynamic'} options={[
                  { value: 'Dynamic', label: 'Dynamic', description: '从 FreeRTOS 堆动态分配控制块' },
                  { value: 'Static', label: 'Static', description: '使用用户提供的静态控制块' },
                ]} onChange={(value) => setMutexField('Allocation', value)} />
              </label>
              <label className="frtos-edit-row"><HelpTip label="Control Block Name" tip={MUTEX_TIPS['Control Block Name']!} /><input value={mutexDraft['Control Block Name'] ?? 'NULL'} disabled={(mutexDraft.Allocation ?? 'Dynamic') === 'Dynamic'} onChange={(e) => setMutexField('Control Block Name', e.target.value)} /></label>
              <label className="frtos-edit-row"><HelpTip label="State" tip={MUTEX_TIPS['State']!} />
                <Dropdown value={mutexDraft.State ?? 'Released'} options={[{ value: 'Released', label: 'Released' }, { value: 'Taken', label: 'Taken' }]} onChange={(value) => setMutexField('State', value)} />
              </label>
            </div>
            <footer className="frtos-edit-actions"><button className="btn primary" onClick={saveMutex}>OK</button><button className="btn" onClick={() => setEditingMutex(null)}>Cancel</button></footer>
          </div>
        </div>
      )}
      {editingEvent !== null && (
        <div ref={exitMotion} className="frtos-edit-backdrop">
          <div className="frtos-edit-dialog">
            <header className="frtos-edit-head"><strong>New Event</strong><button className="icon-btn" onClick={() => setEditingEvent(null)}>×</button></header>
            <div className="frtos-edit-body">
              <label className="frtos-edit-row"><HelpTip label="Event flags Name" tip={EVENT_TIPS['Event flags Name']!} /><input value={eventDraft['Event flags Name'] ?? ''} onChange={(e) => setEventField('Event flags Name', e.target.value)} /></label>
              <label className="frtos-edit-row"><HelpTip label="Allocation" tip={EVENT_TIPS.Allocation!} />
                <Dropdown value={eventDraft.Allocation ?? 'Dynamic'} options={[
                  { value: 'Dynamic', label: 'Dynamic', description: '从 FreeRTOS 堆动态分配事件组控制块' },
                  { value: 'Static', label: 'Static', description: '使用用户提供的静态控制块' },
                ]} onChange={(value) => setEventField('Allocation', value)} />
              </label>
              <label className="frtos-edit-row"><HelpTip label="Control Block Name" tip={EVENT_TIPS['Control Block Name']!} /><input value={eventDraft['Control Block Name'] ?? 'NULL'} disabled={(eventDraft.Allocation ?? 'Dynamic') === 'Dynamic'} onChange={(e) => setEventField('Control Block Name', e.target.value)} /></label>
            </div>
            <footer className="frtos-edit-actions"><button className="btn primary" onClick={saveEvent}>OK</button><button className="btn" onClick={() => setEditingEvent(null)}>Cancel</button></footer>
          </div>
        </div>
      )}
      {editingTimer !== null && (
        <div ref={exitMotion} className="frtos-edit-backdrop"><div className="frtos-edit-dialog">
          <header className="frtos-edit-head"><strong>New Timer</strong><button className="icon-btn" onClick={() => setEditingTimer(null)}>×</button></header>
          <div className="frtos-edit-body">
            <label className="frtos-edit-row"><HelpTip label="Timer Name" tip={TIMER_TIPS['Timer Name']!} /><input value={timerDraft['Timer Name'] ?? ''} onChange={(e) => setTimerDraft({ ...timerDraft, 'Timer Name': e.target.value })} /></label>
            <label className="frtos-edit-row"><HelpTip label="Callback" tip={TIMER_TIPS.Callback!} /><input value={timerDraft.Callback ?? ''} onChange={(e) => setTimerDraft({ ...timerDraft, Callback: e.target.value })} /></label>
            <label className="frtos-edit-row"><HelpTip label="Type" tip={TIMER_TIPS.Type!} />
              <Dropdown value={timerDraft.Type ?? 'osTimerPeriodic'} options={[
                { value: 'osTimerOnce', label: 'osTimerOnce', description: '到期后只触发一次' },
                { value: 'osTimerPeriodic', label: 'osTimerPeriodic', description: '按周期重复触发' },
              ]} onChange={(value) => setTimerDraft({ ...timerDraft, Type: value })} />
            </label>
            <label className="frtos-edit-row"><HelpTip label="Period" tip="原生 FreeRTOS 定时器周期，单位毫秒" /><input value={timerDraft.Period ?? '1000'} onChange={(e) => setTimerDraft({ ...timerDraft, Period: e.target.value })} /></label>
            <label className="frtos-edit-row"><HelpTip label="Code Generation Option" tip={TIMER_TIPS['Code Generation Option']!} />
              <Dropdown value={timerDraft['Code Generation Option'] ?? 'Default'} options={[
                { value: 'Default', label: 'Default', description: '生成默认回调实现' },
                { value: 'Weak', label: 'Weak', description: '生成 __weak 回调，可由用户覆盖' },
                { value: 'External', label: 'External', description: '不生成回调，由用户提供' },
              ]} onChange={(value) => setTimerDraft({ ...timerDraft, 'Code Generation Option': value })} />
            </label>
            <label className="frtos-edit-row"><HelpTip label="Parameter" tip={TIMER_TIPS.Parameter!} /><input value={timerDraft.Parameter ?? 'NULL'} onChange={(e) => setTimerDraft({ ...timerDraft, Parameter: e.target.value })} /></label>
            <label className="frtos-edit-row"><HelpTip label="Allocation" tip={TIMER_TIPS.Allocation!} />
              <Dropdown value={timerDraft.Allocation ?? 'Dynamic'} options={[{ value: 'Dynamic', label: 'Dynamic', description: '从 FreeRTOS 堆动态分配' }, { value: 'Static', label: 'Static', description: '使用用户静态控制块' }]} onChange={(value) => setTimerDraft({ ...timerDraft, Allocation: value })} />
            </label>
            <label className="frtos-edit-row"><HelpTip label="Control Block Name" tip={TIMER_TIPS['Control Block Name']!} /><input value={timerDraft['Control Block Name'] ?? 'NULL'} disabled={(timerDraft.Allocation ?? 'Dynamic') === 'Dynamic'} onChange={(e) => setTimerDraft({ ...timerDraft, 'Control Block Name': e.target.value })} /></label>
          </div>
          <footer className="frtos-edit-actions"><button className="btn primary" onClick={saveTimer}>OK</button><button className="btn" onClick={() => setEditingTimer(null)}>Cancel</button></footer>
        </div></div>
      )}
      {editingBinary !== null && (
        <div ref={exitMotion} className="frtos-edit-backdrop"><div className="frtos-edit-dialog">
          <header className="frtos-edit-head"><strong>New Binary Semaphore</strong><button className="icon-btn" onClick={() => setEditingBinary(null)}>×</button></header>
          <div className="frtos-edit-body">
            <label className="frtos-edit-row"><HelpTip label="Semaphore Name" tip={SEMAPHORE_TIPS['Semaphore Name']!} /><input value={binaryDraft['Semaphore Name'] ?? ''} onChange={(e) => setBinaryDraft({ ...binaryDraft, 'Semaphore Name': e.target.value })} /></label>
            <label className="frtos-edit-row"><HelpTip label="Initial State" tip={SEMAPHORE_TIPS['Initial State']!} />
              <Dropdown value={binaryDraft['Initial State'] ?? 'Available'} options={[{ value: 'Available', label: 'Available', description: '初始可用，任务可立即获取' }, { value: 'Depleted', label: 'Depleted', description: '初始不可用，需要先释放' }]} onChange={(value) => setBinaryDraft({ ...binaryDraft, 'Initial State': value })} />
            </label>
            <label className="frtos-edit-row"><HelpTip label="Allocation" tip={SEMAPHORE_TIPS.Allocation!} />
              <Dropdown value={binaryDraft.Allocation ?? 'Dynamic'} options={[{ value: 'Dynamic', label: 'Dynamic', description: '从 FreeRTOS 堆动态分配' }, { value: 'Static', label: 'Static', description: '使用用户静态控制块' }]} onChange={(value) => setBinaryDraft({ ...binaryDraft, Allocation: value })} />
            </label>
            <label className="frtos-edit-row"><HelpTip label="Control Block Name" tip={SEMAPHORE_TIPS['Control Block Name']!} /><input value={binaryDraft['Control Block Name'] ?? 'NULL'} disabled={(binaryDraft.Allocation ?? 'Dynamic') === 'Dynamic'} onChange={(e) => setBinaryDraft({ ...binaryDraft, 'Control Block Name': e.target.value })} /></label>
          </div>
          <footer className="frtos-edit-actions"><button className="btn primary" onClick={saveBinary}>OK</button><button className="btn" onClick={() => setEditingBinary(null)}>Cancel</button></footer>
        </div></div>
      )}
      {editingCounting !== null && (
        <div ref={exitMotion} className="frtos-edit-backdrop"><div className="frtos-edit-dialog">
          <header className="frtos-edit-head"><strong>New Counting Semaphore</strong><button className="icon-btn" onClick={() => setEditingCounting(null)}>×</button></header>
          <div className="frtos-edit-body">
            <label className="frtos-edit-row"><HelpTip label="Semaphore Name" tip={SEMAPHORE_TIPS['Semaphore Name']!} /><input value={countingDraft['Semaphore Name'] ?? ''} onChange={(e) => setCountingDraft({ ...countingDraft, 'Semaphore Name': e.target.value })} /></label>
            <label className="frtos-edit-row"><HelpTip label="Max Count" tip={SEMAPHORE_TIPS['Max Count']!} /><input type="number" min={1} value={countingDraft['Max Count'] ?? '2'} onChange={(e) => setCountingDraft({ ...countingDraft, 'Max Count': e.target.value })} /></label>
            <label className="frtos-edit-row"><HelpTip label="Initial Count" tip={SEMAPHORE_TIPS['Initial Count']!} /><input type="number" min={0} value={countingDraft['Initial Count'] ?? '0'} onChange={(e) => setCountingDraft({ ...countingDraft, 'Initial Count': e.target.value })} /></label>
            <label className="frtos-edit-row"><HelpTip label="Allocation" tip={SEMAPHORE_TIPS.Allocation!} />
              <Dropdown value={countingDraft.Allocation ?? 'Dynamic'} options={[{ value: 'Dynamic', label: 'Dynamic', description: '从 FreeRTOS 堆动态分配' }, { value: 'Static', label: 'Static', description: '使用用户静态控制块' }]} onChange={(value) => setCountingDraft({ ...countingDraft, Allocation: value })} />
            </label>
            <label className="frtos-edit-row"><HelpTip label="Control Block Name" tip={SEMAPHORE_TIPS['Control Block Name']!} /><input value={countingDraft['Control Block Name'] ?? 'NULL'} disabled={(countingDraft.Allocation ?? 'Dynamic') === 'Dynamic'} onChange={(e) => setCountingDraft({ ...countingDraft, 'Control Block Name': e.target.value })} /></label>
          </div>
          <footer className="frtos-edit-actions"><button className="btn primary" onClick={saveCounting}>OK</button><button className="btn" onClick={() => setEditingCounting(null)}>Cancel</button></footer>
        </div></div>
      )}
      {error && (
        <div ref={exitMotion} className="frtos-error-backdrop">
          <div className="frtos-error-dialog">
            <h4>参数错误</h4>
            <p>{error}</p>
            <button className="btn primary" onClick={() => setError(null)}>知道了</button>
          </div>
        </div>
      )}
    </div>
  );
}
