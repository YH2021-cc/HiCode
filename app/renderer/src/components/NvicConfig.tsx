import { useMemo, useState } from 'react';
import type { GuiPin, GuiState, NvicEntry } from '../../../shared/types';
import Dropdown from './Dropdown';

interface Props {
  state: GuiState;
  busy: boolean;
  onConfig: (
    instance: string,
    patch: { irqs?: NvicEntry[] },
  ) => void | Promise<void>;
  onNvic: (patch: {
    priorityGroup?: number;
    forceDma?: boolean;
    core?: NvicEntry[];
  }) => void | Promise<void>;
  onWwdg: (patch: { ewi?: boolean; ewiPreempt?: number; ewiSub?: number }) => void | Promise<void>;
  onRtc: (patch: {
    alarmInterrupt?: boolean;
    alarmPreempt?: number;
    alarmSub?: number;
    wakeupInterrupt?: boolean;
    wakeupPreempt?: number;
    wakeupSub?: number;
    timestampInterrupt?: boolean;
    timestampPreempt?: number;
    timestampSub?: number;
  }) => void | Promise<void>;
  onTimer: (
    instance: string,
    patch: { updateInterrupt?: boolean; updatePreempt?: number; updateSub?: number },
  ) => void | Promise<void>;
  onPinConfig: (pin: string, patch: { extiPreempt?: number; extiSub?: number; extiMode?: 'interrupt' | 'event' }) => void | Promise<void>;
  onSys: (patch: Partial<import('../../../shared/types').SysConfig>) => void | Promise<void>;
}

interface Row extends NvicEntry {
  key: string;
  owners: string[];
  core: boolean;
  fixed: boolean;
}

const GROUPS = Array.from({ length: 5 }, (_, group) => ({
  value: String(group),
  label:
    group === 0
      ? '0 bits for pre-emption priority, 4 bits for subpriority'
      : group === 4
        ? '4 bits for pre-emption priority, 0 bits for subpriority'
        : `${group} bits for pre-emption priority, ${4 - group} bits for subpriority`,
}));

const SHOW = [
  { value: 'available', label: 'available interrupts' },
  { value: 'all', label: 'all interrupts' },
];

export default function NvicConfig({ state, busy, onConfig, onNvic, onWwdg, onRtc, onTimer, onPinConfig, onSys }: Props) {
  const [search, setSearch] = useState('');
  const [show, setShow] = useState('available');
  const [sort, setSort] = useState(false);
  const [forceView, setForceView] = useState<boolean | null>(null);
  const [pending, setPending] = useState<Record<string, Partial<NvicEntry>>>({});
  const forceDma = forceView ?? state.nvic.forceDma;
  const isF0 = state.project.family.startsWith('STM32F0');

  const group = isF0 ? 2 : state.nvic.priorityGroup;
  const maxPreempt = isF0 ? 3 : 2 ** group - 1;
  const maxSub = isF0 ? 0 : 2 ** (4 - group) - 1;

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

  const rows = useMemo<Row[]>(() => {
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
    const rtc = state.objectConfigs.RTC;
    if (rtc?.mode === 'Enabled' && (rtc.params?.alarmAEnable || rtc.params?.alarmBEnable)) {
      result.push({
        key: `irq:${isF0 ? 'RTC_IRQn' : state.project.family.startsWith('STM32F1') ? 'RTCAlarm_IRQn' : 'RTC_Alarm_IRQn'}`,
        name: 'RTC alarm interrupt',
        irq: isF0 ? 'RTC_IRQn' : state.project.family.startsWith('STM32F1') ? 'RTCAlarm_IRQn' : 'RTC_Alarm_IRQn',
        enabled: Boolean(rtc.params.alarmAInterrupt || rtc.params.alarmBInterrupt),
        preempt: Number(rtc.params.alarmPreempt) || 0,
        sub: Number(rtc.params.alarmSub) || 0,
        owners: ['__rtc_alarm'],
        core: false,
        fixed: false,
      });
    }
    if (rtc?.mode === 'Enabled' && rtc.params?.wakeupEnable) {
      result.push({
        key: 'irq:RTC_WKUP_IRQn',
        name: 'RTC wakeup interrupt',
        irq: 'RTC_WKUP_IRQn',
        enabled: Boolean(rtc.params.wakeupInterrupt),
        preempt: Number(rtc.params.wakeupPreempt) || 0,
        sub: Number(rtc.params.wakeupSub) || 0,
        owners: ['__rtc_wakeup'],
        core: false,
        fixed: false,
      });
    }
    if (rtc?.mode === 'Enabled' && rtc.params?.timestampEnable) {
      result.push({
        key: 'irq:TAMP_STAMP_IRQn',
        name: 'Tamper and TimeStamp interrupts',
        irq: 'TAMP_STAMP_IRQn',
        enabled: Boolean(rtc.params.timestampInterrupt),
        preempt: Number(rtc.params.timestampPreempt) || 0,
        sub: Number(rtc.params.timestampSub) || 0,
        owners: ['__rtc_timestamp'],
        core: false,
        fixed: false,
      });
    }
    const isF4 = state.project.family.startsWith('STM32F4');
    const isF1 = state.project.family.startsWith('STM32F1');
    const f100 = isF1 && state.project.deviceName.startsWith('STM32F100');
    const f1Xl = isF1 && !f100 && state.project.flashKB > 512 && !/^STM32F10[57]/.test(state.project.deviceName);
    const sharedTimerVector = (instance: string) => {
      if (f100) {
        if (instance === 'TIM15') return 'TIM1_BRK_TIM15_IRQn';
        if (instance === 'TIM16') return 'TIM1_UP_TIM16_IRQn';
        if (instance === 'TIM17') return 'TIM1_TRG_COM_TIM17_IRQn';
      }
      if (f1Xl) {
        if (instance === 'TIM9') return 'TIM1_BRK_TIM9_IRQn';
        if (instance === 'TIM10') return 'TIM1_UP_TIM10_IRQn';
        if (instance === 'TIM11') return 'TIM1_TRG_COM_TIM11_IRQn';
        if (instance === 'TIM12') return 'TIM8_BRK_TIM12_IRQn';
        if (instance === 'TIM13') return 'TIM8_UP_TIM13_IRQn';
        if (instance === 'TIM14') return 'TIM8_TRG_COM_TIM14_IRQn';
      }
      return `${instance}_IRQn`;
    };
    const timerVector = (instance: string, kind: 'BRK' | 'UP' | 'TRG_COM') => {
      if (isF4) return `${instance}_${kind}_TIM${kind === 'BRK' ? (instance === 'TIM1' ? '9' : '12') : kind === 'UP' ? (instance === 'TIM1' ? '10' : '13') : (instance === 'TIM1' ? '11' : '14')}_IRQn`;
      if (f100 && instance === 'TIM1') return `${instance}_${kind}_TIM${kind === 'BRK' ? '15' : kind === 'UP' ? '16' : '17'}_IRQn`;
      if (f1Xl) return `${instance}_${kind}_TIM${kind === 'BRK' ? (instance === 'TIM1' ? '9' : '12') : kind === 'UP' ? (instance === 'TIM1' ? '10' : '13') : (instance === 'TIM1' ? '11' : '14')}_IRQn`;
      return `${instance}_${kind}_IRQn`;
    };
    for (const [instance, config] of Object.entries(state.objectConfigs)) {
      if (!/^TIM\d+$/.test(instance) || config.mode !== 'Enabled') continue;
      const advanced = instance === 'TIM1' || instance === 'TIM8';
      const defs = advanced
        ? [
            { name: `${instance} break interrupt`, irq: timerVector(instance, 'BRK'), sources: ['TIM_IT_Break'], update: false },
            { name: `${instance} update interrupt`, irq: timerVector(instance, 'UP'), sources: ['TIM_IT_Update'], update: true },
            { name: `${instance} trigger and commutation interrupts`, irq: timerVector(instance, 'TRG_COM'), sources: ['TIM_IT_Trigger', 'TIM_IT_COM'], update: false },
            { name: `${instance} capture compare interrupt`, irq: `${instance}_CC_IRQn`, sources: ['TIM_IT_CC1', 'TIM_IT_CC2', 'TIM_IT_CC3', 'TIM_IT_CC4'], update: false },
          ]
        : [
            { name: `${instance} global interrupt`, irq: instance === 'TIM6' ? (f100 ? 'TIM6_DAC_IRQn' : 'TIM6_IRQn') : sharedTimerVector(instance), sources: ['TIM_IT_Update'], update: true },
          ];
      const peripheral = state.peripherals.find((item) => item.instance === instance);
      for (const def of defs) {
        const saved = (peripheral?.irqs ?? []).filter((entry) => entry.source && def.sources.includes(entry.source));
        const enabled = def.update
          ? Boolean(config.params?.updateInterrupt) || saved.some((entry) => entry.enabled)
          : saved.some((entry) => entry.enabled);
        const first = saved.find((entry) => entry.enabled) ?? saved[0];
        const existing = result.find((row) => row.irq === def.irq);
        if (existing) {
          existing.owners.push(`__timer_${instance}`);
          existing.enabled = existing.enabled || enabled;
          existing.name = def.name;
          continue;
        }
        result.push({
          key: `irq:${def.irq}`,
          name: def.name,
          irq: def.irq,
          enabled,
          preempt: first?.preempt ?? (Number(config.params?.updatePreempt) || 0),
          sub: first?.sub ?? (Number(config.params?.updateSub) || 0),
          owners: [`__timer_${instance}`],
          core: false,
          fixed: false,
        });
      }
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
      const group = line <= 4 ? `EXTI${line}` : line <= 9 ? 'EXTI9_5' : 'EXTI15_10';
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
      for (const entry of peripheral.irqs ?? []) {
        if (result.some((row) => row.irq === entry.irq)) continue;
        const key = `irq:${entry.irq}`;
        const existing = map.get(key);
        if (existing) {
          existing.owners.push(peripheral.instance);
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
    return [...unique.values()];
  }, [state.nvic.core, state.peripherals, state.objectConfigs, state.pins, state.sys.systick]);

  const filtered = rows.filter((row) => {
    if (
      (state.project.pack.startsWith('st.stm32f1') ||
        state.project.family.startsWith('STM32F1')) &&
      row.irq.startsWith('DMA') &&
      !row.irq.includes('Channel')
    ) {
      return false;
    }
    if (search && !row.name.toLowerCase().includes(search.toLowerCase()) && !row.irq.toLowerCase().includes(search.toLowerCase())) {
      return false;
    }
    const forced = forceDma && row.irq.startsWith('DMA');
    if (show === 'available' && !row.core && !row.enabled && !forced) {
      return false;
    }
    return true;
  });

  const visible = sort
    ? [...filtered].sort((a, b) => a.preempt - b.preempt || a.sub - b.sub || a.irq.localeCompare(b.irq))
    : filtered;

  const updateCore = (row: Row, patch: Partial<NvicEntry>) => {
    const core = state.nvic.core.map((entry) =>
      entry.irq === row.irq ? { ...entry, ...patch } : entry,
    );
    return onNvic({ core });
  };

  const updatePeripheral = async (row: Row, patch: Partial<NvicEntry>) => {
    for (const owner of row.owners) {
      if (owner === '__wwdg') {
        const wwdgPatch: { ewi?: boolean; ewiPreempt?: number; ewiSub?: number } = {};
        if (patch.enabled !== undefined) wwdgPatch.ewi = patch.enabled;
        if (patch.preempt !== undefined) wwdgPatch.ewiPreempt = patch.preempt;
        if (patch.sub !== undefined) wwdgPatch.ewiSub = patch.sub;
        await onWwdg(wwdgPatch);
        continue;
      }
      if (owner === '__rtc_alarm') {
        await onRtc({
          alarmInterrupt: patch.enabled,
          alarmPreempt: patch.preempt,
          alarmSub: patch.sub,
        });
        continue;
      }
      if (owner === '__rtc_wakeup') {
        await onRtc({
          wakeupInterrupt: patch.enabled,
          wakeupPreempt: patch.preempt,
          wakeupSub: patch.sub,
        });
        continue;
      }
      if (owner === '__rtc_timestamp') {
        await onRtc({
          timestampInterrupt: patch.enabled,
          timestampPreempt: patch.preempt,
          timestampSub: patch.sub,
        });
        continue;
      }
      if (owner === '__systick') {
        await onSys({
          systick: {
            ...state.sys.systick,
            ...(patch.enabled !== undefined ? { enabled: true, interrupt: patch.enabled } : {}),
            ...(patch.preempt !== undefined ? { preempt: patch.preempt } : {}),
            ...(patch.sub !== undefined ? { sub: patch.sub } : {}),
          },
        });
        continue;
      }
      if (owner.startsWith('__exti:')) {
        const pinName = owner.slice('__exti:'.length);
        await onPinConfig(pinName, {
          ...(patch.preempt !== undefined ? { extiPreempt: patch.preempt } : {}),
          ...(patch.sub !== undefined ? { extiSub: patch.sub } : {}),
          ...(patch.enabled !== undefined ? { extiMode: patch.enabled ? 'interrupt' : 'event' } : {}),
        });
        continue;
      }
      if (owner.startsWith('__timer_')) {
        const instance = owner.slice('__timer_'.length);
        await onTimer(instance, {
          updateInterrupt: patch.enabled,
          updatePreempt: patch.preempt,
          updateSub: patch.sub,
        });
        continue;
      }
      const peripheral = state.peripherals.find((item) => item.instance === owner);
      if (!peripheral) continue;
      const irqs = (peripheral.irqs ?? []).map((entry) =>
        entry.irq === row.irq ? { ...entry, ...patch } : entry,
      );
      await onConfig(owner, { irqs });
    }
  };

  const clampPreempt = (value: number) => Math.max(0, Math.min(maxPreempt, Number(value) || 0));
  const clampSub = (value: number) => Math.max(0, Math.min(maxSub, Number(value) || 0));

  const apply = (row: Row, patch: Partial<NvicEntry>) => {
    setPending((prev) => ({ ...prev, [row.key]: { ...prev[row.key], ...patch } }));
    const result = row.core ? updateCore(row, patch) : updatePeripheral(row, patch);
    void Promise.resolve(result).finally(() => {
      setPending((prev) => {
        const next = { ...prev };
        delete next[row.key];
        return next;
      });
    });
  };

  return (
    <div className="nvic-config">
      <div className="nvic-toolbar">
        <label>
          Priority Group
          {isF0 ? (
            <span className="hint">STM32F0 Cortex-M0：2 位抢占优先级，无子优先级</span>
          ) : (
            <Dropdown
              value={String(group)}
              options={GROUPS}
              disabled={busy}
              onChange={(value) => {
                const next = Number(value);
                const nextPreempt = 2 ** next - 1;
                const nextSub = 2 ** (4 - next) - 1;
                const core = state.nvic.core.map((entry) => ({
                  ...entry,
                  preempt: Math.min(entry.preempt, nextPreempt),
                  sub: Math.min(entry.sub, nextSub),
                }));
                void onNvic({ priorityGroup: next, core });
              }}
            />
          )}
        </label>
      </div>

      <div className="nvic-toolbar">
        <input
          className="nvic-search"
          placeholder="Search (Ctrl+F)"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <label>
          Show
          <Dropdown value={show} options={SHOW} onChange={setShow} />
        </label>
        <label className="nvic-check">
          <input
            type="checkbox"
            checked={forceDma}
            onChange={(event) => {
              const next = event.target.checked;
              setForceView(next);
              void Promise.resolve(onNvic({ forceDma: next })).finally(() =>
                setForceView(null),
              );
            }}
          />
          Force DMA channels Interrupts
        </label>
        <label className="nvic-check">
          <input
            type="checkbox"
            checked={sort}
            onChange={(event) => setSort(event.target.checked)}
          />
          Sort by Preemption Priority and Sub Priority
        </label>
      </div>

      <div className="nvic-table">
        <div className="nvic-head">
          <span>NVIC Interrupt Table</span>
          <span>Enable</span>
          <span>Preemption Priority</span>
          <span>Sub Priority</span>
        </div>
        {visible.map((row) => {
          const effective = { ...row, ...(pending[row.key] ?? {}) };
          const forced = forceDma && row.irq.startsWith('DMA');
          return (
          <div className={`nvic-row ${row.core ? 'core' : ''}`} key={row.key}>
            <span className="nvic-name" title={row.irq}>
              {row.name}
            </span>
            <span>
              <input
                type="checkbox"
                checked={row.core || forced ? true : effective.enabled}
                disabled={row.core || forced}
                onChange={(event) => apply(row, { enabled: event.target.checked })}
              />
            </span>
            <span>
              <input
                type="text"
                inputMode="numeric"
                value={effective.preempt}
                disabled={row.fixed}
                onChange={(event) =>
                  apply(row, { preempt: clampPreempt(Number(event.target.value)) })
                }
              />
            </span>
            <span>
              <input
                type="text"
                inputMode="numeric"
                value={effective.sub}
                disabled={row.fixed}
                onChange={(event) =>
                  apply(row, { sub: clampSub(Number(event.target.value)) })
                }
              />
            </span>
          </div>
          );
        })}
      </div>
    </div>
  );
}
