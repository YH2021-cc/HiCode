import { it, expect } from 'vitest';
import { join } from 'node:path';
import { repoRoot } from '../src/core/paths.js';
import { loadPack } from '../src/core/pack.js';
import { loadProjectFile, resolveProject } from '../src/core/resolve.js';
import { planActivation } from '../app/shared/activation';
import type { GuiState } from '../app/shared/types';

it('enables and releases NOR1 on every listed FSMC/FMC package without overwriting occupied pins', async () => {
  const base = await loadProjectFile(join(repoRoot, 'workspace', 'STM32F103C8Tx', 'STM32F103C8Tx.mgproj'));
  const counts = { FSMC: 0, FMC: 0 };
  for (const family of ['f0', 'f1', 'f4']) {
    const packId = 'st.stm32' + family;
    const pack = await loadPack(join(repoRoot, 'packs', packId));
    for (const device of pack.devices.values()) {
      const instance = device.peripherals.find((p) => p.instance === 'FSMC' || p.instance === 'FMC')?.instance;
      if (instance !== 'FSMC' && instance !== 'FMC') continue;
      for (const pkg of device.packages) {
        const state = {
          pins: pkg.pins.map((pin) => ({ name: pin.name, candidates: pin.mux?.map((m) => m.signal) ?? [] })),
        } as GuiState;
        const project = {
          ...base,
          device: { id: device.id, package: pkg.name, pack: packId },
          sdk: { ...base.sdk, adapter: 'st-spl-' + family, path: join(repoRoot, 'packages', 'st.spl.' + family) },
          clocks: {
            sources: { HSE: { enabled: true, freq: 8000000 } },
            targets: { SYSCLK: device.core.maxClockHz },
          },
          pins: {},
          peripherals: {},
        };
        const command = { instance, mode: 'Enabled' };
        const { pins, peripherals } = planActivation(project, state, command);
        expect(Object.keys(pins)).toHaveLength(19);
        expect(peripherals.FSMC_NOR1?.mode).toBe('Enabled');
        const active = { ...project, pins, peripherals };
        const resolved = await resolveProject(active);
        expect(
          resolved.diagnostics.filter((d) => d.severity === 'error'),
          device.id,
        ).toEqual([]);
        expect(planActivation(active, state, { instance, mode: null })).toMatchObject({
          pins: {},
          peripherals: {},
        });
        const used = Object.keys(pins).find((p) => pins[p]?.signal === instance + '_NE1')!;
        const busy = { ...project, pins: { [used]: { signal: 'GPIO_Output' } } };
        const before = structuredClone(busy);
        expect(() => planActivation(busy, state, command)).toThrow(/引脚冲突.*GPIO_Output/);
        expect(busy).toEqual(before);
        counts[instance]++;
      }
    }
  }
  expect(counts.FSMC).toBeGreaterThanOrEqual(59);
  expect(counts.FMC).toBeGreaterThanOrEqual(56);
}, 30000);

it('rejects occupied default pins even if a different route exists and preserves explicit routing', async () => {
  const base = await loadProjectFile(join(repoRoot, 'workspace', 'STM32F103C8Tx', 'STM32F103C8Tx.mgproj'));
  const state = {
    objectConfigs: {},
    peripherals: [],
    pins: ['PA9', 'PA10', 'PB6', 'PB7'].map((name, i) => ({
      name,
      candidates: [i % 2 ? 'USART1_RX' : 'USART1_TX'],
    })),
  } as unknown as GuiState;
  const project = { ...base, peripherals: {}, pins: { PA9: { signal: 'GPIO_Output' } } };
  const command = { instance: 'USART1', mode: 'Asynchronous' };
  expect(() => planActivation(project, state, command)).toThrow(/引脚冲突.*PA9.*GPIO_Output/);
  const manual = {
    ...project,
    pins: { ...project.pins, PB6: { signal: 'USART1_TX' }, PB7: { signal: 'USART1_RX' } },
  };
  expect(planActivation(manual, state, command).pins).toEqual(manual.pins);
  expect(() =>
    planActivation({ ...project, peripherals: { SPI2: { mode: 'Enabled' } } }, state, {
      instance: 'I2S2',
      mode: 'Enabled',
    }),
  ).toThrow(/冲突.*SPI2/);
});
