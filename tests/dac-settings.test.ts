import { describe, expect, it } from 'vitest';
import { dacParams, dacTimers } from '../src/core/dac.js';

describe('DAC trigger and waveform settings', () => {
  it('distinguishes F1 timers sharing a selector', () => {
    const timers = ['TIM3', 'TIM5', 'TIM8', 'TIM15'];
    expect(dacTimers('STM32F103ZETx', timers)).toEqual([5, 8]);
    expect(dacTimers('STM32F107VCTx', timers)).toEqual([3, 5]);
    expect(dacTimers('STM32F100RBTx', ['TIM3', 'TIM15'])).toEqual([3, 15]);
  });

  it('rejects invalid active triggers without affecting a disabled channel', () => {
    const input = { out1Trigger: 't3trgo' };
    expect(() => dacParams('STM32F407ZGTx', ['TIM3'], input)).toThrow(/触发源/);
    expect(dacParams('STM32F407ZGTx', ['TIM3'], { ...input, out1: false }).out1).toBe(false);
  });

  it('keeps both waveforms independent and defaults to channel 1', () => {
    const p = dacParams('STM32F072CBTx', ['TIM15'], {
      out1Wave: 'noise', out1Amplitude: '511', out2: true, out2Trigger: 't15trgo',
      out2Wave: 'triangle', out2Amplitude: '127',
    });
    expect(p.out1).toBe(true);
    expect(p.out1Mask).toBe('DAC_LFSRUnmask_Bits8_0');
    expect(p.out2Trigger).toBe('DAC_Trigger_T15_TRGO');
    expect(p.out2Mask).toBe('DAC_TriangleAmplitude_127');
  });
});
