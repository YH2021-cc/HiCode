import { nvicRows, type Row } from '../../../shared/nvicRows';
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

  const rows = useMemo(() => nvicRows(state), [state]);

  const enabled = (row: Row) =>
    row.core || row.enabled || (forceDma && row.owners.length > 0 && /^DMA[12]_/.test(row.irq));
  const requestsByIrq = new Map<string, string[]>();
  for (const p of state.peripherals) {
    if (!p.active || (scope && p.instance !== scope)) continue;
    for (const d of p.dma ?? []) {
      const irq = profile?.slots[d.stream];
      if (irq) requestsByIrq.set(irq, [...(requestsByIrq.get(irq) ?? []), d.request]);
    }
  }
  const detail = (irq: string) => [irq, ...(requestsByIrq.get(irq) ?? [])].join(' · ');
  const filtered = rows.filter((row) => {
    if (scope && !row.owners.includes(scope)) return false;
    if (!scope && search && !(row.name + ' ' + detail(row.irq)).toLowerCase().includes(search.trim().toLowerCase()))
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
      <div className={'route-grid ' + (code ? 'code' : isF0 ? 'm0' : rtos ? 'rtos' : '')}>
        <div className="route-line heading">
          <span>{code ? 'Enabled interrupt table' : 'NVIC Interrupt Table'}</span>
          {code ? (
            <>
              <span>Generate Enable in Init</span>
              <span>Generate IRQ handler</span>
              <span>Init sequence</span>
            </>
          ) : (
            <>
              <span>Enable</span>
              <span>Preemption Priority</span>
              {!isF0 && <span>Sub Priority</span>}
              {rtos && !isF0 && <span>Uses FreeRTOS functions</span>}
            </>
          )}
        </div>
        {visible.map((row) => {
          const item = { ...row, ...pending[row.key] },
            forced = forceDma && /^DMA[12]_/.test(row.irq) && !!row.owners.length;
          const locked = busy || row.fixed || !enabled(row);
          const init = !row.core && row.owners.some((x) => !x.startsWith('__')) && row.irq !== 'SysTick_IRQn';
          const initEnabled = state.nvic.initEnabled?.[row.irq] !== false;
          const uses = maxPreempt >= 5 && state.nvic.usesRtos?.[row.irq] && rtos && !isF0;
          return (
            <div
              key={row.key}
              className={'route-line ' + (enabled(row) ? 'on' : '') + (row.fixed && !row.core ? ' muted' : '')}
            >
              <div className="route-vector">
                <span>{row.name}</span>
                <small>{detail(row.irq)}</small>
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
                  {rtos && !isF0 && (
                    <label title="调用 FreeRTOS API 的中断抢占优先级数值不能小于 5">
                      <input
                        type="checkbox"
                        aria-label={'FreeRTOS ' + row.irq}
                        disabled={!init || locked || maxPreempt < 5}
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
