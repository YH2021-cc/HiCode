export const DAC_LEVELS = [1, 3, 7, 15, 31, 63, 127, 255, 511, 1023, 2047, 4095];

export function dacAmplitude(value: unknown, wave: unknown): string {
  if (wave !== 'noise' && wave !== 'triangle') return 'DAC_LFSRUnmask_Bit0';
  const index = DAC_LEVELS.indexOf(Number(value ?? 4095));
  if (index < 0) throw new Error('DAC 波形幅度无效');
  if (wave === 'triangle') return 'DAC_TriangleAmplitude_' + DAC_LEVELS[index];
  return index === 0 ? 'DAC_LFSRUnmask_Bit0' : 'DAC_LFSRUnmask_Bits' + index + '_0';
}

function dacTrigger(value: unknown, timers: number[]): string {
  const key = String(value ?? 'none').toLowerCase();
  const map: Record<string, string> = {
    t2trgo: 'DAC_Trigger_T2_TRGO',
    t3trgo: 'DAC_Trigger_T3_TRGO',
    t4trgo: 'DAC_Trigger_T4_TRGO',
    t5trgo: 'DAC_Trigger_T5_TRGO',
    t8trgo: 'DAC_Trigger_T8_TRGO',
    t6trgo: 'DAC_Trigger_T6_TRGO',
    t7trgo: 'DAC_Trigger_T7_TRGO',
    t15trgo: 'DAC_Trigger_T15_TRGO',
    exti9: 'DAC_Trigger_Ext_IT9',
    software: 'DAC_Trigger_Software',
    none: 'DAC_Trigger_None',
  };
  const timer = /^t(\d+)trgo$/.exec(key);
  if (!Object.hasOwn(map, key) || (timer && !timers.includes(Number(timer[1]))))
    throw new Error('当前芯片不支持所选 DAC 触发源，请重新选择。');
  return map[key]!;
}

export function dacParams(device: string, available: string[], raw: Record<string, unknown> = {}) {
  const timers = dacTimers(device, available);
  return {
    ...raw,
    out1: raw.out1 !== false,
    out2: Boolean(raw.out2),
    out1Trigger: dacTrigger(raw.out1 === false ? 'none' : raw.out1Trigger ?? raw.trigger, timers),
    out2Trigger: dacTrigger(raw.out2 ? raw.out2Trigger ?? raw.trigger : 'none', timers),
    out1Mask: dacAmplitude(raw.out1Amplitude, raw.out1Wave),
    out2Mask: dacAmplitude(raw.out2Amplitude, raw.out2Wave),
  };
}

// T3/T8 and T5/T15 share selector values on F1.
export function dacTimers(device: string, available: string[]) {
  const timers = device.includes('STM32F0') ? [2,3,6,7,15]
    : /STM32F10[057]/.test(device) ? [2,3,4,available.includes('TIM5') ? 5 : 15,6,7]
    : [2,4,5,6,7,8];
  return timers.filter(n => available.includes('TIM' + n));
}
