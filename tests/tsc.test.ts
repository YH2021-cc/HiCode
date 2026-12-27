import { describe, expect, it } from 'vitest';
import { planActivation } from '../app/shared/activation.js';
import type { GuiState } from '../app/shared/types.js';
import { checkTscGroups, tscGroups, tscTiming } from '../src/core/tsc.js';
import type { ProjectFile } from '../src/core/types.js';

function fixture() {
  const project: ProjectFile = {
    schema: 'mgcode.project/v1',
    name: 'TSC',
    device: { id: 'st.stm32f0/STM32F072CBTx', package: 'LQFP48', pack: 'st.stm32f0@0.1.0' },
    sdk: { adapter: 'st-spl-f0' },
    toolchain: { id: 'cmake-gcc' },
    pins: { PA0: { signal: 'TSC_G1_IO1' }, PA1: { signal: 'TSC_G1_IO2' } },
    peripherals: { TSC: { mode: 'Enabled' } },
  };
  const pins = Array.from({ length: 8 }, (_, i) => ({
    name: 'PA' + i,
    candidates: ['TSC_G' + (i < 4 ? 1 : 2) + '_IO' + (i % 4 + 1)],
  }));
  const route = (tscRoute: string, tscValue: string | boolean) =>
    planActivation(project, { pins } as GuiState, {
      instance: 'TSC', mode: 'Enabled', params: { tscRoute, tscValue },
    });
  return { project, route };
}

describe('TSC channel planning', () => {
  it('preserves a legacy capacitor when adding a higher numbered electrode', () => {
    const { route } = fixture();
    const next = route('TSC_G1_IO4', true);
    const params = next.peripherals.TSC?.params;
    expect(params?.sample1).toBe('TSC_G1_IO2');
    expect(tscGroups(Object.values(next.pins).map(p => p.signal), params)[0]?.channels)
      .toEqual(['TSC_G1_IO1', 'TSC_G1_IO4']);
  });

  it('pairs a new capacitor with a free electrode and preserves occupied pins', () => {
    const { project, route } = fixture();
    project.pins!.PA4 = { signal: 'GPIO_Output' };
    const next = route('sample2', 'TSC_G2_IO4');
    expect(next.pins.PA4?.signal).toBe('GPIO_Output');
    expect(next.pins.PA5?.signal).toBe('TSC_G2_IO2');
    expect(next.pins.PA7?.signal).toBe('TSC_G2_IO4');
    expect(project.pins!.PA7).toBeUndefined();
    expect(() => route('sample2', 'TSC_G2_IO1')).toThrow(/PA4/);
  });

  it('rejects incomplete groups and cross-group sample assignments', () => {
    expect(() => checkTscGroups(tscGroups(['TSC_G1_IO1']))).toThrow(/G1/);
    const { route } = fixture();
    expect(() => route('sample1', 'TSC_G2_IO2')).toThrow();
    expect(() => route('TSC_G1_IO1', false)).toThrow(/G1/);
  });

  it('excludes reserved counts and forbidden low pulse widths', () => {
    for (let pgpsc = 1; pgpsc <= 8; pgpsc++) {
      const timing = tscTiming({ pgpsc, ctpl: 1, mcv: 7 });
      expect(timing.divider).toBe(2 ** (pgpsc - 1));
      expect(timing.ctpl).toBe(Math.max(1, 4 - pgpsc));
      expect(timing.mcv).toBe(6);
    }
  });
});
