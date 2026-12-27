import { describe, expect, it } from 'vitest';
import { watchdogIrq, watchdogSettings, watchdogTiming } from '../src/core/watchdog.js';

describe('watchdog settings', () => {
  it('handles legacy string prescalers and a zero reload', () => {
    const p = watchdogSettings('IWDG', { prescaler: '16', reload: 0 });
    expect(p.reload).toBe(0);
    expect(p.prescaler).toBe(16);
    expect(watchdogSettings('WWDG', { prescaler: 16 }).prescaler).toBe(1);
  });

  it('only applies the IWDG window on F0 and uses the family LSI', () => {
    const p = { window: 1023, reload: 2047, prescaler: '32' };
    expect(watchdogTiming('IWDG','STM32F0',48e6,p).fraction).toBe(0.5);
    expect(watchdogTiming('IWDG','STM32F1',36e6,p).open).toBe(0);
    expect(watchdogTiming('IWDG','STM32F4',42e6,p).timeout).toBe(2048);
  });

  it('uses PCLK1 without the timer multiplier and includes the last counter tick', () => {
    const t = watchdogTiming('WWDG','STM32F1',36e6,{ counter: 127, window: 80 });
    expect(t.timeout).toBeCloseTo(7.281778);
    expect(t.open).toBeCloseTo(5.347556);
    expect(watchdogTiming('WWDG','STM32F0',48e6,{ counter:64, window:80 }).open).toBe(0);
  });

  it('reads legacy NVIC entries and respects explicit EWI changes and priority grouping', () => {
    const cfg = { mode:'Enabled', irqs:[{ irq:'WWDG_IRQn', enabled:true, name:'WWDG', preempt:9, sub:5 }] };
    expect(watchdogIrq(cfg,'STM32F072CBTx')).toMatchObject({ enabled:true,preempt:3,sub:0 });
    expect(watchdogIrq(cfg,'STM32F407ZGTx',2)).toMatchObject({ enabled:true,preempt:3,sub:3 });
    expect(watchdogIrq({ ...cfg, params:{ewi:false} },'STM32F103C8Tx').enabled).toBe(false);
  });
});
