import { limits } from './routes.js';
import type { PeripheralConfig } from './types.js';

export const IWDG_DIVISORS = [4, 8, 16, 32, 64, 128, 256];
export const WWDG_DIVISORS = [1, 2, 4, 8];

function integer(raw: unknown, fallback: number, low: number, high: number) {
  const value = Number(raw ?? fallback);
  return Number.isFinite(value) ? Math.min(high, Math.max(low, Math.trunc(value))) : fallback;
}

// Older projects may store the early wakeup only in params or only in irqs.
// A deliberately disabled EWI must override a stale enabled interrupt entry.
export function watchdogIrq(cfg: PeripheralConfig, device: string, group = 4) {
  const previous = cfg.irqs?.find(q => q.irq === 'WWDG_IRQn') ?? cfg.nvic;
  const p = cfg.params ?? {};
  const max = limits(device, group);
  return {
    name: 'Window watchdog interrupt', irq: 'WWDG_IRQn',
    enabled: cfg.mode === 'Enabled' && Boolean(p.ewi ?? previous?.enabled),
    preempt: integer(p.ewiPreempt, previous?.preempt ?? 0, 0, max.preempt),
    sub: integer(p.ewiSub, previous?.sub ?? 0, 0, max.sub),
  };
}

export function watchdogSettings(instance: string, p: Record<string, unknown> = {}) {
  const independent = instance === 'IWDG';
  const divisors = independent ? IWDG_DIVISORS : WWDG_DIVISORS;
  const div = Number(p.prescaler);
  return {
    prescaler: divisors.includes(div) ? div : independent ? 4 : 1,
    reload: integer(p.reload, 4095, 0, 4095),
    counter: integer(p.counter, 127, 64, 127),
    window: independent ? integer(p.window, 4095, 0, 4095) : integer(p.window, 80, 64, 127),
  };
}

export function watchdogTiming(instance: string, family: string, pclk1: number, raw: Record<string, unknown>) {
  const p = watchdogSettings(instance, raw);
  const independent = instance === 'IWDG';
  const clock = independent ? (family === 'STM32F4' ? 32000 : 40000) : pclk1;
  const tick = 1000 * p.prescaler * (independent ? 1 : 4096) / clock;
  const ticks = independent ? p.reload + 1 : p.counter - 63;
  const start = independent ? p.reload : p.counter;
  const window = independent && family !== 'STM32F0' ? 4095 : p.window;
  const wait = Math.max(0, start - window);
  return { clock, tick, ticks, window, timeout: ticks * tick, open: wait * tick, fraction: wait / ticks };
}
