import { it, expect } from 'vitest';
import { join } from 'node:path';
import { repoRoot } from '../src/core/paths.js';
import { loadPack } from '../src/core/pack.js';
import { loadProjectFile, resolveProject } from '../src/core/resolve.js';
import { serialRoles } from '../src/core/serial.js';
import { checkBusEdit, planActivation, syncTimerPins } from '../app/shared/activation';
import type { GuiState } from '../app/shared/types';

it('keeps both channels in the same F1 timer remap bank', () => {
  for (const [id, first, second] of [['TIM9','PA2','PE6'], ['TIM12','PC4','PB13'], ['TIM15','PA2','PB15']] as const) {
    const pins = new Map([[id+'_CH1',first]]);
    expect(() => syncTimerPins(id,{},true,pins,new Map<string,string>(pins).set(id+'_CH2', second))).toThrow(/AFIO/);
  }
});

it('rejects missing USB and CAN signals and mixed AFIO mappings in saved projects', async () => {
  const p = await loadProjectFile('workspace/STM32F103C8Tx/STM32F103C8Tx.mgproj');
  p.peripherals = { CAN: { mode: 'Enabled' } };
  p.pins = { PA11: { signal: 'CAN_RX' } };
  const codes = async () => (await resolveProject(p)).diagnostics.map(d => d.code);
  expect(await codes()).toContain('PERIPHERAL_PINS_MISSING');
  p.pins.PB9 = { signal: 'CAN_TX' };
  expect(await codes()).toContain('CAN_REMAP');
  p.pins = { PB8: { signal: 'CAN_RX' }, PB9: { signal: 'CAN_TX' } };
  expect(await codes()).not.toContain('CAN_REMAP');
  p.peripherals = { USB: { mode: 'Enabled' } };
  p.pins = { PA11: { signal: 'USB_DM' } };
  expect(await codes()).toContain('PERIPHERAL_PINS_MISSING');
});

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

it('rejects mixed AFIO groups but accepts consistent partial and full timer remaps', () => {
  const pins = new Map([['TIM1_CH1','PA8']]);
  const add = (pin:string) => syncTimerPins('TIM1',{ch1Mode:'pwm'},true,pins,new Map(pins).set('TIM1_CH1N',pin));
  expect(()=>add('PE8')).toThrow(/AFIO/);
  expect(()=>add('PA7')).not.toThrow();
  expect(()=>add('PB13')).not.toThrow();
  const full = new Map([['TIM1_CH1','PE9']]);
  expect(()=>syncTimerPins('TIM1',{ch1Mode:'pwm'},true,full,new Map(full).set('TIM1_CH1N','PE8'))).not.toThrow();
});

it('protects timer pins used by paired inputs, triggers and complementary outputs', () => {
  const first = new Map([['TIM1_CH1','PA8']]);
  for (const params of [
    {encoderMode:'ti12'}, {ch1Mode:'pwmi'}, {triggerSource:'ti1fp1'},
    {ch2Mode:'input',ch2InputSelection:'indirect'}
  ]) expect(()=>syncTimerPins('TIM1',params,true,first,new Map())).toThrow();
  const both=new Map(first).set('TIM1_CH1N','PB13');
  expect(()=>syncTimerPins('TIM1',{ch1Mode:'pwm',ch1Complementary:true},true,both,
    new Map([['TIM1_CH1N','PB13']]))).toThrow();
  expect(()=>syncTimerPins('TIM1',{ch1Mode:'input'},true,first,both)).toThrow();
  expect(()=>syncTimerPins('TIM1',{triggerSource:'etrf'},true,new Map([['TIM1_ETR','PA12']]),new Map())).toThrow();
});

it('keeps serial pin roles consistent with the selected physical interface', () => {
  expect(serialRoles('Asynchronous',{dataDirection:'rx'})).toEqual(['RX']);
  expect(serialRoles('Asynchronous',{dataDirection:'tx',flowControl:'rtscts'})).toEqual(['TX','RTS','CTS']);
  expect(serialRoles('Single Wire (Half-Duplex)',{dataDirection:'rx'})).toEqual(['TX']);
  expect(serialRoles('SmartCard',{})).toEqual(['TX','CK']);
  expect(serialRoles('Synchronous',{})).toEqual(['TX','RX','CK']);
});

it('rejects mixing AFIO groups or disconnecting a required bus signal', async () => {
  const base = await loadProjectFile(join(repoRoot,'workspace','STM32F103C8Tx','STM32F103C8Tx.mgproj'));
  const pins = { PA9:{signal:'USART1_TX'},PA10:{signal:'USART1_RX'} };
  const project = {...base,peripherals:{USART1:{mode:'Asynchronous'}}};
  expect(()=>checkBusEdit({...project,pins:{PB6:pins.PA9,PA10:pins.PA10}},pins)).toThrow(/AFIO/);
  expect(()=>checkBusEdit({...project,pins:{PA9:pins.PA9}},pins)).toThrow(/USART1_RX/);
  expect(()=>checkBusEdit({...project,pins:{PB6:pins.PA9,PB7:pins.PA10}},pins)).not.toThrow();
});
