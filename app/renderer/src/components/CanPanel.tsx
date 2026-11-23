import { useEffect, useRef, useState } from 'react';
import type { GuiPeripheral, GuiPin, NvicEntry } from '../../../shared/types';
import Dropdown from './Dropdown';
import { INTERRUPT_SOURCES } from '../../../shared/interrupts';
import GpioSettingsTable from './GpioSettingsTable';

interface Props {
  peripheral: GuiPeripheral;
  config?: { mode?: string; params?: Record<string, unknown> };
  pins: GuiPin[];
  busy: boolean;
  onPeripheral: (instance: string, mode: string | null, params?: Record<string, unknown>) => void;
  onConfig: (instance: string, patch: { irqs?: NvicEntry[] }) => void | Promise<void>;
  onAssignMany: (entries: { pin: string; signal: string | null }[]) => void | Promise<void>;
  onPinConfig: (
    pin: string,
    patch: {
      init?: 'low' | 'high';
      pull?: 'none' | 'up' | 'down';
      speed?: 'low' | 'medium' | 'high' | 'veryhigh';
      otype?: 'pushpull' | 'opendrain';
    },
  ) => void;
  onLabel: (pin: string, label: string) => void;
  apb1Hz?: number;
  family?: string;
}

const DEFAULTS: Record<string, unknown> = {
  prescaler: 16,
  bs1: 1,
  bs2: 1,
  sjw: 1,
  ttcm: false,
  abom: false,
  awum: false,
  nart: true,
  rflm: false,
  txfrq: false,
  operatingMode: 'normal',
  filterEnabled: false,
  filterBank: 0,
  filterMode: 'mask',
  filterScale: '32',
  filterId: 0,
  filterMask: 0,
  can2StartBank: 14,
};

const PREFERRED_PINS: Record<string, Record<string, string>> = {
  CAN1: { RX: 'PA11', TX: 'PA12' },
  CAN2: { RX: 'PB12', TX: 'PB13' },
};

const APB1_HZ = 42_000_000;

const ENABLE_OPTIONS = [
  { value: 'disabled', label: 'Disable' },
  { value: 'enabled', label: 'Enable' },
];

const TQ_OPTIONS = (max: number) =>
  Array.from({ length: max }, (_, index) => ({
    value: String(index + 1),
    label: `${index + 1} Time`,
  }));

export default function CanPanel({
  peripheral,
  config,
  pins,
  busy,
  onPeripheral,
  onConfig,
  onAssignMany,
  onPinConfig,
  onLabel,
  apb1Hz = APB1_HZ,
  family,
}: Props) {
  const [tab, setTab] = useState('params');
  const [paramTab, setParamTab] = useState<'timing' | 'basic' | 'filter' | 'advanced'>('timing');
  const syncRunning = useRef(false);
  const syncQueued = useRef<{ pin: string; signal: string | null }[] | null>(null);
  const enabled = config?.mode === 'Enabled';
  const params: Record<string, unknown> = { ...DEFAULTS, ...(config?.params ?? {}) };
  const setValue = (key: string, value: unknown) =>
    onPeripheral(peripheral.instance, 'Enabled', { [key]: value });
  const setNumber = (key: string, value: string, min: number, max: number) => {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return;
    setValue(key, Math.min(max, Math.max(min, Math.trunc(parsed))));
  };
  type CanFilterRow = {
    bank: number;
    mode: string;
    scale: string;
    id: number;
    id2?: number;
    mask: number;
    idHigh?: number;
    idLow?: number;
    maskHigh?: number;
    maskLow?: number;
    fifo: string;
  };
  const filters: CanFilterRow[] =
    Array.isArray(params.filters) && params.filters.length > 0
      ? (params.filters as CanFilterRow[])
      : [
          {
            bank: Number(params.filterBank ?? 0),
            mode: String(params.filterMode ?? 'mask'),
            scale: String(params.filterScale ?? '32'),
            id: Number(params.filterId ?? 0),
            id2: 0,
            mask: Number(params.filterMask ?? 0),
            fifo: 'fifo0',
          },
        ];
  const filterField = (
    row: CanFilterRow,
    field: 'idHigh' | 'idLow' | 'maskHigh' | 'maskLow',
  ): number => {
    const explicit = row[field];
    if (explicit !== undefined) return Number(explicit) & 0xffff;
    const sixteen = row.scale === '16';
    if (field === 'idHigh') return sixteen ? (row.id << 5) & 0xffff : (row.id >> 13) & 0xffff;
    if (field === 'idLow') return sixteen ? ((row.id2 ?? 0) << 5) & 0xffff : ((row.id << 3) | 0x4) & 0xffff;
    if (field === 'maskHigh') return sixteen ? (row.mask << 5) & 0xffff : (row.mask >> 13) & 0xffff;
    return sixteen ? 0 : ((row.mask << 3) | 0x4) & 0xffff;
  };

  const setFilters = (next: CanFilterRow[]) => setValue('filters', next);
  const patchFilter = (index: number, patch: Partial<CanFilterRow>) =>
    setFilters(filters.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  const syncPins = async (entries: { pin: string; signal: string | null }[]) => {
    if (syncRunning.current) {
      syncQueued.current = entries;
      return;
    }
    syncRunning.current = true;
    try {
      if (entries.length > 0) await onAssignMany(entries);
    } finally {
      syncRunning.current = false;
      const queued = syncQueued.current;
      syncQueued.current = null;
      if (queued) void syncPins(queued);
    }
  };

  useEffect(() => {
    if (!enabled) {
      const stale = pins
        .filter((pin) => pin.signal?.startsWith(`${peripheral.instance}_`))
        .map((pin) => ({ pin: pin.name, signal: null }));
      if (stale.length > 0) void syncPins(stale);
      return;
    }
    const entries: { pin: string; signal: string | null }[] = [];
    for (const signal of ['RX', 'TX']) {
      const full = `${peripheral.instance}_${signal}`;
      if (pins.some((pin) => pin.signal === full)) continue;
      const preferred = PREFERRED_PINS[peripheral.instance]?.[signal];
      const candidate =
        pins.find(
          (pin) =>
            pin.name === preferred &&
            (!pin.signal || pin.signal.startsWith(`${peripheral.instance}_`)) &&
            pin.candidates.includes(full),
        ) ??
        pins.find(
          (pin) =>
            (!pin.signal || pin.signal.startsWith(`${peripheral.instance}_`)) &&
            pin.candidates.includes(full),
        );
      if (candidate) entries.push({ pin: candidate.name, signal: full });
    }
    if (entries.length > 0) void syncPins(entries);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled]);

  const canPins = pins.filter((pin) =>
    pin.signal?.startsWith(`${peripheral.instance}_`),
  );

  const defaultIrqs: NvicEntry[] = [
    {
      name: `${peripheral.instance} TX interrupts`,
      irq: `${peripheral.instance}_TX_IRQn`,
      enabled: false,
      preempt: 0,
      sub: 0,
    },
    {
      name: `${peripheral.instance} RX0 interrupts`,
      irq: `${peripheral.instance}_RX0_IRQn`,
      enabled: false,
      preempt: 0,
      sub: 0,
    },
    {
      name: `${peripheral.instance} RX1 interrupt`,
      irq: `${peripheral.instance}_RX1_IRQn`,
      enabled: false,
      preempt: 0,
      sub: 0,
    },
    {
      name: `${peripheral.instance} SCE interrupt`,
      irq: `${peripheral.instance}_SCE_IRQn`,
      enabled: false,
      preempt: 0,
      sub: 0,
    },
  ];
  const canIrqFor = (source: string) => {
    if (source === 'CAN_IT_TME') return `${peripheral.instance}_TX_IRQn`;
    if (['CAN_IT_FMP0', 'CAN_IT_FF0', 'CAN_IT_FOV0'].includes(source)) return `${peripheral.instance}_RX0_IRQn`;
    if (['CAN_IT_FMP1', 'CAN_IT_FF1', 'CAN_IT_FOV1'].includes(source)) return `${peripheral.instance}_RX1_IRQn`;
    return `${peripheral.instance}_SCE_IRQn`;
  };
  const irqs: NvicEntry[] = (INTERRUPT_SOURCES.CAN ?? []).map((spec) => {
    const saved = peripheral.irqs.find((entry) => entry.source === spec.source);
    return {
      name: spec.label,
      irq: canIrqFor(spec.source),
      source: spec.source,
      enabled: Boolean(saved?.enabled),
      preempt: saved?.preempt ?? 0,
      sub: saved?.sub ?? 0,
    };
  });
  const updateIrq = (irq: string, patch: Partial<NvicEntry>) => {
    onConfig(peripheral.instance, {
      irqs: irqs.map((entry) => ((entry.source ?? entry.irq) === irq ? { ...entry, ...patch } : entry)),
    });
  };
  const prescaler = Math.max(1, Number(params.prescaler) || 1);
  const bs1 = Math.max(1, Number(params.bs1) || 1);
  const bs2 = Math.max(1, Number(params.bs2) || 1);
  const tqSeconds = prescaler / apb1Hz;
  const bitSeconds = tqSeconds * (1 + bs1 + bs2);
  const baudRate = 1 / bitSeconds;
  const samplePoint = ((1 + bs1) / (1 + bs1 + bs2)) * 100;

  const toggle = (key: string) => (
    <Dropdown
      value={params[key] ? 'enabled' : 'disabled'}
      options={ENABLE_OPTIONS}
      disabled={!enabled}
      onChange={(value) => setValue(key, value === 'enabled')}
    />
  );

  return (
    <div className="adc-config can-config">
      <div className="can-enable-card">
        <div className="can-enable-copy">
          <strong>Enable {peripheral.instance}</strong>
          <span>启用该 CAN 外设并生成初始化代码</span>
        </div>
        <label className="can-switch">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(event) =>
              onPeripheral(peripheral.instance, event.target.checked ? 'Enabled' : null, {
                ...params,
              })
            }
          />
          <span className="can-switch-track" />
        </label>
      </div>
      <div className="uart-tabs">
        <button className={tab === 'params' ? 'active' : ''} onClick={() => setTab('params')}>
          Parameter Settings
        </button>
        <button className={tab === 'nvic' ? 'active' : ''} onClick={() => setTab('nvic')}>
          NVIC Settings
        </button>
        <button className={tab === 'gpio' ? 'active' : ''} onClick={() => setTab('gpio')}>
          GPIO Settings
        </button>
      </div>

      {tab === 'params' && (
        <>
          <div className="can-param-layout">
            <aside className="can-param-nav">
              <div className="can-param-nav-title">Parameter Groups</div>
              {([['timing', '01', 'Bit Timings', 'Prescaler · BS1 · BS2 · SJW'], ['basic', '02', 'Basic', 'Mode · ABOM · AWUM · NART'], ['filter', '03', 'CAN Filter', 'Bank · ID · Mask · FIFO'], ['advanced', '04', 'Advanced', 'Operating mode · CAN2 bank']] as const).map(([key, num, label, hint]) => (
                <button key={key} className={paramTab === key ? 'active' : ''} onClick={() => setParamTab(key)}>
                  <span className="can-param-num">{num}</span>
                  <span><b>{label}</b><small>{hint}</small></span>
                </button>
              ))}
              <div className="can-param-foot">APB1 clock<br /><b>{Math.round(apb1Hz / 1e6)} MHz</b></div>
            </aside>
            <div className="can-param-detail">
              <div className="can-detail-head">
                <div><b>{paramTab === 'timing' ? 'Bit Timings' : paramTab === 'basic' ? 'Basic' : paramTab === 'filter' ? 'CAN Filter' : 'Advanced'}</b>
                  <small>{paramTab === 'timing' ? '配置 CAN 位时间和波特率' : paramTab === 'basic' ? '基本工作模式与发送/接收行为' : paramTab === 'filter' ? '验收滤波器组与 FIFO 分配' : '高级工作模式和 CAN2 资源'}</small>
                </div>
                <span className="can-detail-count">{paramTab === 'timing' ? '1' : paramTab === 'basic' ? '2' : paramTab === 'filter' ? '3' : '4'} / 4</span>
              </div>
          {paramTab === 'timing' && (
            <>
              <div className="can-timing-summary">
                <div><span>Baud rate</span><b>{Math.round(baudRate)} bit/s</b></div>
                <div><span>Time quantum</span><b>{(tqSeconds * 1e9).toFixed(4)} ns</b></div>
                <div><span>Bit time</span><b>{(bitSeconds * 1e9).toFixed(3)} ns</b></div>
                <div><span>Sample point</span><b>{samplePoint.toFixed(1)}%</b></div>
              </div>
              <div className="can-timing-card">
                <div className="can-timing-card-head"><b>Bit time composition</b><span>1 + {bs1} + {bs2} Time Quantum</span></div>
                <div className="can-timing-bar">
                  <div className="sync" style={{ width: 100 / (1 + bs1 + bs2) + '%' }}>Sync 1T</div>
                  <div className="bs1" style={{ width: (bs1 * 100) / (1 + bs1 + bs2) + '%' }}>BS1 {bs1}T</div>
                  <div className="bs2" style={{ width: (bs2 * 100) / (1 + bs1 + bs2) + '%' }}>BS2 {bs2}T</div>
                </div>
                <div className="can-timing-legend"><span><i className="sync" />Sync</span><span><i className="bs1" />Bit Segment 1</span><span><i className="bs2" />Bit Segment 2</span></div>
              </div>
              <div className="can-timing-grid">
                <div className="can-timing-card">
                  <div className="can-timing-card-head"><b>Clock &amp; Prescaler</b><span>APB1</span></div>
                  <label className="can-field"><span>Prescaler (for Time Quantum)</span>
                    <input type="text" inputMode="numeric" value={Number(params.prescaler)} disabled={!enabled} onChange={(event) => setNumber('prescaler', event.target.value, 1, 1024)} />
                  </label>
                  <div className="can-field"><span>Time Quantum</span><span className="can-readonly">{(tqSeconds * 1e9).toFixed(4)} ns</span></div>
                </div>
                <div className="can-timing-card">
                  <div className="can-timing-card-head"><b>Bit Segments</b><span>Sample point {samplePoint.toFixed(1)}%</span></div>
                  <label className="can-field"><span>Time Quanta in Bit Segment 1</span>
                    <Dropdown value={String(params.bs1)} options={TQ_OPTIONS(16)} disabled={!enabled} onChange={(value) => setValue('bs1', Number(value))} />
                  </label>
                  <label className="can-field"><span>Time Quanta in Bit Segment 2</span>
                    <Dropdown value={String(params.bs2)} options={TQ_OPTIONS(8)} disabled={!enabled} onChange={(value) => setValue('bs2', Number(value))} />
                  </label>
                  <label className="can-field"><span>ReSynchronization Jump Width</span>
                    <Dropdown value={String(params.sjw)} options={TQ_OPTIONS(4)} disabled={!enabled} onChange={(value) => setValue('sjw', Number(value))} />
                  </label>
                </div>
              </div>
              <div className="can-detail-foot"><span>Timing values update live</span><button type="button" onClick={() => setParamTab('basic')}>Next: Basic →</button></div>
            </>
          )}
          {paramTab === 'basic' && (
            <>
          <div className="adc-group-title">Basic Parameters</div>
          <div className="watchdog-row">
            <span className="uart-label" title="时间触发通信模式，报文携带时间戳">Time Triggered Communication Mode</span>
            {toggle('ttcm')}
          </div>
          <div className="watchdog-row">
            <span className="uart-label" title="总线关闭后自动恢复，无需软件重新初始化">Automatic Bus-Off Management</span>
            {toggle('abom')}
          </div>
          <div className="watchdog-row">
            <span className="uart-label" title="检测到总线活动时自动退出睡眠；Disable 时需软件唤醒">Automatic Wake-Up Mode</span>
            {toggle('awum')}
          </div>
          <div className="watchdog-row">
            <span className="uart-label" title="Disable 表示发送失败不自动重传，对应 CAN_NART=ENABLE">Automatic Retransmission</span>
            <Dropdown
              value={params.nart ? 'disabled' : 'enabled'}
              options={[
                { value: 'disabled', label: 'Disable', description: '发送失败不自动重传，生成 CAN_NART=ENABLE' },
                { value: 'enabled', label: 'Enable', description: '发送失败自动重传，生成 CAN_NART=DISABLE' },
              ]}
              disabled={!enabled}
              onChange={(value) => setValue('nart', value === 'disabled')}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label" title="FIFO 满后锁定，新报文被丢弃；Disable 时覆盖旧报文">Receive Fifo Locked Mode</span>
            {toggle('rflm')}
          </div>
          <div className="watchdog-row">
            <span className="uart-label" title="Enable 按请求顺序发送；Disable 按标识符优先级发送">Transmit Fifo Priority</span>
            {toggle('txfrq')}
          </div>

            </>
          )}
          {paramTab === 'filter' && (
            <>
          <div className="adc-group-title">CAN Filter</div>
          <div className="watchdog-row">
            <span className="uart-label">Enable Filter</span>
            <div className="uart-control">
              <input
                type="checkbox"
                checked={Boolean(params.filterEnabled)}
                disabled={!enabled}
                onChange={(event) => setValue('filterEnabled', event.target.checked)}
              />
            </div>
          </div>
          {Boolean(params.filterEnabled) && (
            <>
              {filters.map((row, index) => (
                <div className="can-filter-card" key={index}>
                  <div className="watchdog-row">
                    <span className="uart-label">Filter {index + 1} Bank</span>
                    <div className="uart-control">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={row.bank}
                        disabled={!enabled}
                        onChange={(event) =>
                          patchFilter(index, {
                            bank: Math.min(
                              family?.startsWith('STM32F1') ? 13 : 27,
                              Math.max(0, Number(event.target.value) || 0),
                            ),
                          })
                        }
                      />
                      <button
                        className="icon-btn"
                        title="删除滤波器"
                        disabled={!enabled}
                        onClick={() => setFilters(filters.filter((_, i) => i !== index))}
                      >
                        ×
                      </button>
                    </div>
                  </div>
                  <div className="watchdog-row">
                    <span className="uart-label" title="Mask 模式按屏蔽位匹配；List 模式使用标识符列表">Filter Mode</span>
                    <Dropdown
                      value={row.mode}
                      options={[
                        { value: 'mask', label: 'Mask Mode' },
                        { value: 'list', label: 'Identifier List Mode' },
                      ]}
                      disabled={!enabled}
                      onChange={(value) => patchFilter(index, { mode: value })}
                    />
                  </div>
                  <div className="watchdog-row">
                    <span className="uart-label" title="选择 16 位还是 32 位滤波器">Filter Scale</span>
                    <Dropdown
                      value={row.scale}
                      options={[
                        { value: '16', label: '16-bit' },
                        { value: '32', label: '32-bit' },
                      ]}
                      disabled={!enabled}
                      onChange={(value) => patchFilter(index, { scale: value, idHigh: undefined, idLow: undefined, maskHigh: undefined, maskLow: undefined })}
                    />
                  </div>
                  <div className="watchdog-row" title="FilterIdHigh：滤波器 ID 高 16 位">
                    <span className="uart-label">Filter ID High</span>
                    <div className="uart-control">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={filterField(row, 'idHigh')}
                        disabled={!enabled}
                        onChange={(event) =>
                          patchFilter(index, { idHigh: Number(event.target.value) || 0 })
                        }
                      />
                    </div>
                  </div>
                  <div className="watchdog-row" title="FilterIdLow：滤波器 ID 低 16 位">
                    <span className="uart-label">Filter ID Low</span>
                    <div className="uart-control">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={filterField(row, 'idLow')}
                        disabled={!enabled}
                        onChange={(event) =>
                          patchFilter(index, { idLow: Number(event.target.value) || 0 })
                        }
                      />
                    </div>
                  </div>
                  {row.mode === 'mask' && (
                    <>
                      <div className="watchdog-row" title="FilterMaskIdHigh：滤波器屏蔽值高 16 位">
                        <span className="uart-label">Filter Mask ID High</span>
                        <div className="uart-control">
                          <input
                            type="text"
                            inputMode="numeric"
                            value={filterField(row, 'maskHigh')}
                            disabled={!enabled}
                            onChange={(event) =>
                              patchFilter(index, { maskHigh: Number(event.target.value) || 0 })
                            }
                          />
                        </div>
                      </div>
                      <div className="watchdog-row" title="FilterMaskIdLow：滤波器屏蔽值低 16 位">
                        <span className="uart-label">Filter Mask ID Low</span>
                        <div className="uart-control">
                          <input
                            type="text"
                            inputMode="numeric"
                            value={filterField(row, 'maskLow')}
                            disabled={!enabled}
                            onChange={(event) =>
                              patchFilter(index, { maskLow: Number(event.target.value) || 0 })
                            }
                          />
                        </div>
                      </div>
                    </>
                  )}
                  <div className="watchdog-row">
                    <span className="uart-label" title="匹配报文进入 FIFO0 或 FIFO1">FIFO Assignment</span>
                    <Dropdown
                      value={row.fifo}
                      options={[
                        { value: 'fifo0', label: 'FIFO0' },
                        { value: 'fifo1', label: 'FIFO1' },
                      ]}
                      disabled={!enabled}
                      onChange={(value) => patchFilter(index, { fifo: value })}
                    />
                  </div>
                </div>
              ))}
              <div className="form-actions">
                <button
                  className="btn"
                  disabled={!enabled}
                  onClick={() =>
                    setFilters([
                      ...filters,
                      {
                        bank: filters.length,
                        mode: 'mask',
                        scale: '32',
                        id: 0,
                        mask: 0,
                        fifo: 'fifo0',
                      },
                    ])
                  }
                >
                  Add Filter
                </button>
              </div>
            </>
          )}

            </>
          )}
          {paramTab === 'advanced' && (
            <>
          <div className="adc-group-title">Advanced Parameters</div>
          <div className="watchdog-row">
            <span className="uart-label" title="Normal、Loopback、Silent 或 Silent Loopback">Operating Mode</span>
            <Dropdown
              value={String(params.operatingMode)}
              options={[
                { value: 'normal', label: 'Normal' },
                { value: 'loopback', label: 'Loopback' },
                { value: 'silent', label: 'Silent' },
                { value: 'silent-loopback', label: 'Silent Loopback' },
              ]}
              disabled={!enabled}
              onChange={(value) => setValue('operatingMode', value)}
            />
          </div>
          {peripheral.instance === 'CAN2' && (
            <div className="watchdog-row">
              <span className="uart-label" title="CAN2 使用的起始滤波器组，需与 CAN1 共享滤波器资源">CAN2 Filter Start Bank</span>
              <div className="uart-control">
                <input
                  type="text"
                  inputMode="numeric"
                  value={Number(params.can2StartBank)}
                  disabled={!enabled}
                  onChange={(event) => setNumber('can2StartBank', event.target.value, 0, 27)}
                />
              </div>
            </div>
          )}
            </>
          )}
            </div>
          </div>
        </>
      )}

      {tab === 'nvic' && (
        <div className="nvic-table">
          <div className="nvic-head">
            <span>NVIC Interrupt Table</span>
            <span>Enable</span>
            <span>Preemption Priority</span>
            <span>Sub Priority</span>
          </div>
          {irqs.map((irq) => (
            <div className="nvic-row" key={irq.source ?? irq.irq}>
              <span>{irq.name}</span>
              <input
                type="checkbox"
                checked={irq.enabled}
                disabled={busy || !enabled}
                onChange={(event) => updateIrq(irq.source ?? irq.irq, { enabled: event.target.checked })}
              />
              <input
                type="text"
                value={irq.preempt}
                disabled={busy || !enabled}
                onChange={(event) =>
                  updateIrq(irq.source ?? irq.irq, { preempt: Number(event.target.value) })
                }
              />
              <input
                type="text"
                value={irq.sub}
                disabled={busy || !enabled}
                onChange={(event) => updateIrq(irq.source ?? irq.irq, { sub: Number(event.target.value) })}
              />
            </div>
          ))}
        </div>
      )}

      {tab === 'gpio' && (
        <GpioSettingsTable
          pins={canPins}
          family={family ?? 'STM32F4'}
          onPinConfig={onPinConfig}
          onLabel={onLabel}
        />
      )}
    </div>
  );
}
