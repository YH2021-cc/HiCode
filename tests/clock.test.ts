import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { repoRoot } from '../src/core/paths.js';
import { readValidated } from '../src/core/json.js';
import { solveClock } from '../src/solver/clock.js';
import type { ClockSpec } from '../src/core/types.js';

const clockFile = join(repoRoot, 'packs', 'st.stm32f4', 'clock', 'f407.json');

async function solve(hseHz: number, targetHz: number) {
  const spec = await readValidated<ClockSpec>('clock', clockFile);
  return solveClock(spec, { hseHz, targetHz });
}

describe('STM32F4 时钟求解', () => {
  it('HSE 8MHz -> 168MHz，得到 ST 标准 PLL 配置', async () => {
    const { solution, diagnostics } = await solve(8_000_000, 168_000_000);
    expect(diagnostics.filter((d) => d.severity === 'error')).toHaveLength(0);
    expect(solution).toBeDefined();
    expect(solution!.sysclk).toBe(168_000_000);
    expect(solution!.pll).toEqual({ m: 8, n: 336, p: 2, q: 7 });
    expect(solution!.pclk1).toBe(42_000_000);
    expect(solution!.pclk2).toBe(84_000_000);
    expect(solution!.usbHz).toBe(48_000_000);
    expect(solution!.flashLatency).toBe(5);
  });

  it('HSE 25MHz -> 168MHz，M 随输入频率调整', async () => {
    const { solution } = await solve(25_000_000, 168_000_000);
    expect(solution).toBeDefined();
    expect(solution!.sysclk).toBe(168_000_000);
    expect(solution!.pll.m).toBe(25);
    expect(solution!.usbHz).toBe(48_000_000);
  });

  it('不可达目标返回可解释错误', async () => {
    const { solution, diagnostics } = await solve(8_000_000, 200_000_000);
    expect(solution).toBeUndefined();
    expect(diagnostics.some((d) => d.code === 'CLOCK_UNSOLVABLE')).toBe(true);
  });
});
