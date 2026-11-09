import { describe, expect, it } from 'vitest';
import { solvePins } from '../src/solver/pins.js';

describe('引脚求解', () => {
  it('为 USART1 分配合法引脚', () => {
    const result = solvePins({
      requirements: [
        { id: 'USART1.TX', signal: 'USART1_TX', candidates: ['PA9', 'PB6'] },
        { id: 'USART1.RX', signal: 'USART1_RX', candidates: ['PA10', 'PB7'] },
      ],
    });
    expect(result.assignment).toBeDefined();
    expect(result.assignment!.get('USART1_TX')).toBe('PA9');
    expect(result.assignment!.get('USART1_RX')).toBe('PA10');
  });

  it('尊重已锁定的引脚', () => {
    const result = solvePins({
      requirements: [
        { id: 'USART1.TX', signal: 'USART1_TX', candidates: ['PA9', 'PB6'] },
        { id: 'USART1.RX', signal: 'USART1_RX', candidates: ['PA10', 'PB7'] },
      ],
      fixed: new Map([['USART1_TX', 'PB6']]),
    });
    expect(result.assignment!.get('USART1_TX')).toBe('PB6');
    expect(result.assignment!.get('USART1_RX')).toBe('PA10');
  });

  it('候选被占满时返回冲突而不是静默失败', () => {
    const result = solvePins({
      requirements: [
        { id: 'A', signal: 'SIG_A', candidates: ['PA9'] },
        { id: 'B', signal: 'SIG_B', candidates: ['PA9'] },
      ],
    });
    expect(result.assignment).toBeUndefined();
    expect(result.conflict).toBeDefined();
    expect(result.conflict!.reason).toBeTruthy();
  });
});
