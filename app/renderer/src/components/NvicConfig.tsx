import { routing } from '../../../../src/core/routes';
import { useMemo, useState } from 'react';
import type { GuiPin, GuiState, NvicEntry } from '../../../shared/types';
import Dropdown from './Dropdown';

interface Props {
  scope?: string;
  state: GuiState;
  busy: boolean;
  onConfig: (instance: string, patch: { irqs?: NvicEntry[] }) => void | Promise<void>;
  onNvic: (patch: {
    handlers?: Record<string, boolean>;
    initEnabled?: Record<string, boolean>;
    order?: string[];
    usesRtos?: Record<string, boolean>;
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
  onPinConfig: (
    pin: string,
    patch: { extiPreempt?: number; extiSub?: number; extiMode?: 'interrupt' | 'event' },
  ) => void | Promise<void>;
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
  { value: 'enabled', label: 'enabled interrupts' },
  { value: 'all', label: 'all interrupts' },
];

export default function NvicConfig({
  scope,
  state,
  busy,
  onConfig,
  onNvic,
  onWwdg,
  onRtc,
  onTimer,
  onPinConfig,
  onSys,
}: Props) {
  const [page, setPage] = useState('NVIC');
  const profile = routing(state.project.deviceId);
  const [search, setSearch] = useState('');
  const [show, setShow] = useState('available');
  const [alpha, setAlpha] = useState(false);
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
  }, [state.nvic.core, state.peripherals, state.objectConfigs, state.pins, state.sys.systick]);

  const enabled = (row: Row) =>
    row.core || row.enabled || (forceDma && row.owners.length > 0 && /^DMA[12]_/.test(row.irq));
  const filtered = rows.filter((row) => {
    if (scope && !row.owners.includes(scope)) return false;
    if (!scope && search && !(row.name + ' ' + row.irq).toLowerCase().includes(search.trim().toLowerCase()))
      return false;
    if (!scope && (page === 'Code generation' || show === 'enabled')) return enabled(row);
    return scope || show === 'all' || row.core || row.owners.length > 0;
  });
  const visible = alpha
    ? [...filtered].sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true }))
    : sort
      ? [...filtered].sort((a, b) => a.preempt - b.preempt || a.sub - b.sub || a.irq.localeCompare(b.irq))
      : filtered;
  const updateCore = (row: Row, patch: Partial<NvicEntry>) => {
    const core = state.nvic.core.map((entry) => (entry.irq === row.irq ? { ...entry, ...patch } : entry));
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
      const peripheral = state.peripherals.find((item) => item.instance === owner);
      if (!peripheral?.active) continue;
      const irqs = (peripheral.irqs ?? []).map((entry) =>
        entry.irq === row.irq ? { ...entry, ...patch } : entry,
      );
      await onConfig(owner, { irqs });
      break;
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

  const levels = (max: number) =>
    Array.from({ length: max + 1 }, (_, n) => ({ value: String(n), label: String(n) }));
  const rtos = state.project.middlewareConfig.freertos.enabled;
  const code = page === 'Code generation';
  const order = state.nvic.order ?? [];
  const swap = (irq: string, delta: number) => {
    const next = [...order],
      i = next.indexOf(irq);
    if (i === -1 || i + delta < 0 || i + delta >= next.length) return;
    next.splice(i, 1);
    next.splice(i + delta, 0, irq);
    void onNvic({ order: next });
  };
  return (
    <section
      className="route-nvic"
      onKeyDown={(e) => {
        if (e.ctrlKey && e.key === 'f') {
          e.preventDefault();
          e.currentTarget.querySelector('input')?.focus();
        }
      }}
    >
      {!scope && (
        <>
          <div className="route-tabs">
            {['NVIC', 'Code generation'].map((p) => (
              <button key={p} className={page === p ? 'active' : ''} onClick={() => setPage(p)}>
                {p}
              </button>
            ))}
          </div>
          {!code && (
            <div className="route-bar">
              <strong>Priority Group</strong>
              {isF0 ? (
                <span className="route-metric">2 bits for pre-emption priority</span>
              ) : (
                <Dropdown
                  value={String(group)}
                  disabled={busy || rtos}
                  options={GROUPS}
                  onChange={(v) => {
                    const n = Number(v);
                    void onNvic({
                      priorityGroup: n,
                      core: state.nvic.core.map((e) => ({
                        ...e,
                        preempt: Math.min(e.preempt, 2 ** n - 1),
                        sub: Math.min(e.sub, 2 ** (4 - n) - 1),
                      })),
                    });
                  }}
                />
              )}
            </div>
          )}
          <div className="route-bar route-filter">
            <input
              type="search"
              placeholder="Search interrupts"
              aria-label="Search interrupts"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {!code && (
              <>
                <span>Show</span>
                <Dropdown options={SHOW} value={show} onChange={setShow} />
              </>
            )}
            <div className="route-space" />
            <span className="route-metric">{visible.length} interrupts</span>
          </div>
          {!code && (
            <div className="route-bar route-checks">
              <label title="强制开启已分配的 DMA 通道中断">
                <input
                  type="checkbox"
                  checked={forceDma}
                  disabled={busy}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setForceView(next);
                    void Promise.resolve(onNvic({ forceDma: next })).finally(() => setForceView(null));
                  }}
                />
                Force DMA channels Interrupts
              </label>
              <label title="优先级数值越小，响应越优先">
                <input
                  type="checkbox"
                  checked={sort}
                  onChange={(e) => {
                    setSort(e.target.checked);
                    setAlpha(false);
                  }}
                />
                Sort by Preemption Priority{!isF0 && ' and Sub Priority'}
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={alpha}
                  onChange={(e) => {
                    setAlpha(e.target.checked);
                    setSort(false);
                  }}
                />
                Sort by interrupt name
              </label>
            </div>
          )}
        </>
      )}
      <div className={'route-grid ' + (code ? 'code' + (rtos && !isF0 ? ' rtos' : '') : isF0 ? 'm0' : '')}>
        <div className="route-line heading">
          <span>{code ? 'Enabled interrupt table' : 'NVIC Interrupt Table'}</span>
          {code ? (
            <>
              <span>Generate Enable in Init</span>
              <span>Generate IRQ handler</span>
              <span>Init sequence</span>
              {rtos && !isF0 && <span>Uses FreeRTOS functions</span>}
            </>
          ) : (
            <>
              <span>Enable</span>
              <span>Preemption Priority</span>
              {!isF0 && <span>Sub Priority</span>}
            </>
          )}
        </div>
        {visible.map((row) => {
          const item = { ...row, ...pending[row.key] },
            forced = forceDma && /^DMA[12]_/.test(row.irq) && !!row.owners.length;
          const locked = busy || row.fixed || !enabled(row);
          const init = !row.core && row.owners.some((x) => !x.startsWith('__')) && row.irq !== 'SysTick_IRQn';
          const initEnabled = state.nvic.initEnabled?.[row.irq] !== false;
          const uses = state.nvic.usesRtos?.[row.irq] && rtos && !isF0;
          return (
            <div
              key={row.key}
              className={'route-line ' + (enabled(row) ? 'on' : '') + (row.fixed && !row.core ? ' muted' : '')}
            >
              <div className="route-vector">
                <span>{row.name}</span>
                <small>{row.irq}</small>
              </div>
              {code ? (
                <>
                  <label title="在初始化时使能中断，取消后由用户代码自行使能">
                    <input
                      aria-label={'Init ' + row.irq}
                      type="checkbox"
                      disabled={!init || busy}
                      checked={initEnabled}
                      onChange={(e) =>
                        void onNvic({
                          initEnabled: { ...state.nvic.initEnabled, [row.irq]: e.target.checked },
                          order: order.filter((k) => k !== row.irq),
                        })
                      }
                    />
                  </label>
                  <label title={row.core ? '系统异常由启动文件或系统时基管理' : '生成对应的标准库中断入口'}>
                    <input
                      type="checkbox"
                      aria-label={'Generate ' + row.irq}
                      disabled={row.core || busy || row.irq === 'SysTick_IRQn'}
                      checked={state.nvic.handlers?.[row.irq] !== false}
                      onChange={(e) =>
                        void onNvic({ handlers: { ...state.nvic.handlers, [row.irq]: e.target.checked } })
                      }
                    />
                  </label>
                  <label title="选中后移到全部外设初始化完成时按指定顺序开启">
                    <input
                      type="checkbox"
                      aria-label={'Sequence ' + row.irq}
                      checked={order.includes(row.irq)}
                      disabled={busy || !init || !initEnabled}
                      onChange={(e) =>
                        void onNvic({
                          order: e.target.checked ? [...order, row.irq] : order.filter((k) => k !== row.irq),
                        })
                      }
                    />
                  </label>
                  {rtos && !isF0 && (
                    <label title="调用 FreeRTOS API 的中断抢占优先级数值不能小于 5">
                      <input
                        type="checkbox"
                        disabled={!init || busy}
                        checked={!!uses}
                        onChange={async (e) => {
                          const next = e.target.checked;
                          if (next && item.preempt < 5) await updatePeripheral(row, { preempt: 5 });
                          void onNvic({ usesRtos: { ...state.nvic.usesRtos, [row.irq]: next } });
                        }}
                      />
                    </label>
                  )}
                </>
              ) : (
                <>
                  <input
                    type="checkbox"
                    aria-label={row.irq}
                    checked={row.core || forced || item.enabled}
                    disabled={busy || row.fixed || row.core || forced}
                    onChange={(e) => apply(row, { enabled: e.target.checked })}
                  />
                  {row.fixed ? (
                    <span>—</span>
                  ) : (
                    <Dropdown
                      options={levels(maxPreempt).filter((v) => !uses || Number(v.value) >= 5)}
                      value={String(clampPreempt(item.preempt))}
                      disabled={locked || !maxPreempt}
                      onChange={(v) => apply(row, { preempt: Number(v) })}
                    />
                  )}
                  {!isF0 &&
                    (row.fixed ? (
                      <span>—</span>
                    ) : (
                      <Dropdown
                        options={levels(maxSub)}
                        value={String(clampSub(item.sub))}
                        disabled={locked || !maxSub}
                        onChange={(v) => apply(row, { sub: Number(v) })}
                      />
                    ))}
                </>
              )}
            </div>
          );
        })}
        {!visible.length && <div className="route-empty">No matching interrupts</div>}
      </div>
      {code && order.length > 0 && (
        <>
          <strong>Interrupt unmasking order</strong>
          <div className="route-grid">
            {order.map(
              (irq, i) =>
                rows.some((row) => row.irq === irq && enabled(row)) && (
                  <div className="route-bar route-order" key={irq}>
                    <small>{i + 1}</small>
                    {irq}
                    <div className="route-space" />
                    <button className="btn" disabled={!i || busy} onClick={() => swap(irq, -1)}>
                      Move up
                    </button>
                    <button className="btn" disabled={i === order.length - 1 || busy} onClick={() => swap(irq, 1)}>
                      Move down
                    </button>
                  </div>
                ),
            )}
          </div>
        </>
      )}
    </section>
  );
}
