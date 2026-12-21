// Emit only hooks requested by the kernel. The CMSIS adapter supplies weak defaults.
export function rtosHooks() {
  return `
#if configUSE_IDLE_HOOK
/* FreeRTOS idle-task hook, provided by HiCode. Never block the idle task. */
void vApplicationIdleHook(void)
{
    /* USER CODE BEGIN RTOS_IDLE */
    /* USER CODE END RTOS_IDLE */
}
#endif

#if configUSE_TICK_HOOK
/* FreeRTOS tick interrupt hook, provided by HiCode. Use only ISR-safe APIs. */
void vApplicationTickHook(void)
{
    /* USER CODE BEGIN RTOS_TICK */
    /* USER CODE END RTOS_TICK */
}
#endif

#if configUSE_MALLOC_FAILED_HOOK
/* FreeRTOS heap allocation failed. HiCode stops here for inspection. Do not allocate memory. */
void vApplicationMallocFailedHook(void)
{
    /* USER CODE BEGIN RTOS_MALLOC_FAILED */
    /* USER CODE END RTOS_MALLOC_FAILED */
    taskDISABLE_INTERRUPTS();
    for (;;) { }
}
#endif

#if configCHECK_FOR_STACK_OVERFLOW > 0
/* FreeRTOS detected a task stack overflow. HiCode stops here. The task and name may be corrupt. */
void vApplicationStackOverflowHook(TaskHandle_t task, char *name)
{
    (void)task;
    (void)name;
    /* USER CODE BEGIN RTOS_STACK_OVERFLOW */
    /* USER CODE END RTOS_STACK_OVERFLOW */
    taskDISABLE_INTERRUPTS();
    for (;;) { }
}
#endif
`;
}

export function timerCallbackName(value: unknown, index: number) {
  const id = String(value ?? '').trim().replace(/[^A-Za-z0-9_]/g, '_');
  return /^[A-Za-z_]/.test(id) && id !== 'NULL' ? id : `Callback${index + 1}`;
}

export function timerTicks(period: number) {
  const ms = Math.max(1, Math.trunc(period));
  const ticks = `pdMS_TO_TICKS(${ms}U)`;
  return `(${ticks} ? ${ticks} : 1U)`;
}
