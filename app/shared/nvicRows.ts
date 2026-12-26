import { routing } from '../../src/core/routes';
import type { GuiState, NvicEntry } from './types';

export interface Row extends NvicEntry {
  key: string;
  owners: string[];
  core: boolean;
  fixed: boolean;
}

export function nvicRows(state: GuiState): Row[] {
  const profile = routing(state.project.deviceId);
  const isF0 = state.project.family.startsWith('STM32F0');
  const globalNameFor = (instance: string, irq: string): string => {
    if (/_EV_IRQn$/.test(irq)) return `${instance} event interrupt`;
    if (/_ER_IRQn$/.test(irq)) return `${instance} error interrupt`;
    if (/_TX_IRQn$/.test(irq)) return `${instance} TX interrupt`;
    if (/_RX0_IRQn$/.test(irq)) return `${instance} RX0 interrupt`;
    if (/_RX1_IRQn$/.test(irq)) return `${instance} RX1 interrupt`;
    if (/_SCE_IRQn$/.test(irq)) return `${instance} SCE interrupt`;
    if (/RTCAlarm_IRQn$/.test(irq) || /RTC_Alarm_IRQn$/.test(irq)) return `${instance} alarm interrupt`;
    if (/RTC_WKUP_IRQn$/.test(irq)) return `${instance} wakeup interrupt`;
    if (/TAMP_STAMP_IRQn$/.test(irq)) return `${instance} tamper/timestamp interrupt`;
    if (/^TIM[18]_.*BRK/.test(irq)) return `${instance} break interrupt`;
    if (/^TIM[18]_.*UP/.test(irq)) return `${instance} update interrupt`;
    if (/^TIM[18]_.*TRG_COM/.test(irq)) return `${instance} trigger and commutation interrupts`;
    if (/^TIM[18]_CC_IRQn$/.test(irq)) return `${instance} capture compare interrupt`;
    if (/^DMA2_Channel[45](_5)?_IRQn$/.test(irq)) return 'DMA2 channel4 and channel5 global interrupts';
    if (/^DMA\d+_(Stream|Channel)\d+_IRQn$/.test(irq)) return `${irq.replace('_IRQn', '')} global interrupt`;
    if (/^DMA\d+_Channel\d+_IRQn$/.test(irq)) return `${instance} global interrupt`;
    return `${instance} global interrupt`;
  };

  const result: Row[] = state.nvic.core.map((entry) => ({
    ...entry,
    key: `core:${entry.irq}`,
    owners: [],
    core: true,
    fixed: entry.irq === 'NMI_IRQn' || entry.irq === 'HardFault_IRQn',
  }));

  const map = new Map<string, Row>();
  const wwdg = state.objectConfigs.WWDG;
  if (wwdg?.mode === 'Enabled' && wwdg.params?.ewi) {
    result.push({
      key: 'irq:WWDG_IRQn',
      name: 'WWDG global interrupt',
      irq: 'WWDG_IRQn',
      enabled: true,
      preempt: Number(wwdg.params.ewiPreempt) || 0,
      sub: Number(wwdg.params.ewiSub) || 0,
      owners: ['__wwdg'],
      core: false,
      fixed: false,
    });
  }
  if (state.sys.systick?.enabled) {
    result.push({
      key: 'irq:SysTick_IRQn',
      name: 'SysTick interrupt',
      irq: 'SysTick_IRQn',
      enabled: Boolean(state.sys.systick.interrupt),
      preempt: Number(state.sys.systick.preempt) || 0,
      sub: Number(state.sys.systick.sub) || 0,
      owners: ['__systick'],
      core: false,
      fixed: false,
    });
  }
  for (const pin of state.pins) {
    if (pin.extiMode !== 'interrupt') continue;
    const line = pin.extiLine ?? pin.index;
    const group = isF0
      ? line < 2
        ? 'EXTI0_1'
        : line < 4
          ? 'EXTI2_3'
          : 'EXTI4_15'
      : line <= 4
        ? `EXTI${line}`
        : line <= 9
          ? 'EXTI9_5'
          : 'EXTI15_10';
    const irq = `${group}_IRQn`;
    const key = `irq:${irq}`;
    const existing = map.get(key);
    const owner = `__exti:${pin.name}`;
    if (existing) {
      existing.owners.push(owner);
      existing.enabled = true;
      existing.preempt = Math.min(existing.preempt, Number(pin.extiPreempt) || 0);
      existing.sub = Math.min(existing.sub, Number(pin.extiSub) || 0);
      continue;
    }
    map.set(key, {
      key,
      name: `${group} interrupt`,
      irq,
      enabled: true,
      preempt: Number(pin.extiPreempt) || 0,
      sub: Number(pin.extiSub) || 0,
      owners: [owner],
      core: false,
      fixed: false,
    });
  }
  for (const peripheral of state.peripherals) {
    if (!peripheral.active) continue;
    for (const entry of peripheral.irqs ?? []) {
      if (result.some((row) => row.irq === entry.irq)) continue;
      if (entry.irq === 'RTC_Alarm_IRQn' && result.some((r) => r.irq === 'RTCAlarm_IRQn')) continue;
      const key = `irq:${entry.irq}`;
      const existing = map.get(key);
      if (existing) {
        if(!existing.owners.includes(peripheral.instance))existing.owners.push(peripheral.instance);
        if (entry.enabled) {
          existing.name = globalNameFor(peripheral.instance, entry.irq);
          existing.enabled = true;
          existing.preempt = entry.preempt;
          existing.sub = entry.sub;
        }
        continue;
      }
      map.set(key, {
        ...entry,
        name: globalNameFor(peripheral.instance, entry.irq),
        key,
        owners: [peripheral.instance],
        core: false,
        fixed: false,
      });
    }
  }
  result.push(...map.values());
  const unique = new Map<string, Row>();
  for (const row of result) {
    const existing = unique.get(row.irq);
    if (!existing) {
      unique.set(row.irq, row);
    } else {
      existing.enabled = existing.enabled || row.enabled;
      existing.owners.push(...row.owners);
      if (row.name.includes('global') && !existing.name.includes('global')) existing.name = row.name;
    }
  }
  const aliases: Record<string, string> = {
    NonMaskableInt_IRQn: 'NMI_IRQn',
    MemoryManagement_IRQn: 'MemManage_IRQn',
    DebugMonitor_IRQn: 'DebugMon_IRQn',
    SVC_IRQn: 'SVCall_IRQn',
  };
  if (profile) {
    const ordered = new Map<string, Row>();
    for (const [raw, [name]] of Object.entries(profile.vectors)) {
      const irq = aliases[raw] ?? raw;
      const row = unique.get(irq) ?? (irq === 'RTC_Alarm_IRQn' ? unique.get('RTCAlarm_IRQn') : undefined);
      ordered.set(
        irq,
        row
          ? { ...row, name }
          : {
              key: 'off:' + irq,
              irq,
              name,
              enabled: false,
              preempt: 0,
              sub: 0,
              owners: [],
              core: false,
              fixed: true,
            },
      );
    }
    return [...ordered.values()];
  }
  return [...unique.values()];
}
