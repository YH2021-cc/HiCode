import { describe, expect, it } from 'vitest';
import { calcBaudError } from '../src/core/resolve.js';

describe('USART 波特率误差', () => {
  it('16 倍过采样误差在合理范围', () => {
    const error = calcBaudError(42_000_000, 115_200, 16);
    expect(error).toBeGreaterThanOrEqual(0);
    expect(error).toBeLessThan(0.03);
  });

  it('8 倍过采样使用 8 分频计算', () => {
    const error8 = calcBaudError(42_000_000, 115_200, 8);
    expect(error8).toBeGreaterThanOrEqual(0);
    expect(error8).toBeLessThan(0.1);
  });

  it('非法波特率返回 100% 误差', () => {
    expect(calcBaudError(42_000_000, 0, 16)).toBe(1);
  });
});
