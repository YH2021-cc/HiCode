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

  const toggle = (key: string) => (
    <Dropdown
      value={params[key] ? 'enabled' : 'disabled'}
      options={ENABLE_OPTIONS}
      disabled={!enabled}
      onChange={(value) => setValue(key, value === 'enabled')}
    />
  );

  return (
    <div className="adc-config">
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
      <label className="generic-enable">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(event) =>
            onPeripheral(peripheral.instance, event.target.checked ? 'Enabled' : null, {
              ...params,
            })
          }
        />
        <span>Enable {peripheral.instance}</span>
      </label>

      {tab === 'params' && (
        <>
          <div className="adc-group-title">Bit Timings Parameters</div>
          <div className="watchdog-row">
            <span className="uart-label">Prescaler (for Time Quantum)</span>
            <div className="uart-control">
              <input
                type="text"
                inputMode="numeric"
                value={Number(params.prescaler)}
                disabled={!enabled}
                onChange={(event) => setNumber('prescaler', event.target.value, 1, 1024)}
              />
            </div>
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Time Quantum</span>
            <span className="uart-value">{(tqSeconds * 1e9).toFixed(14)} ns</span>
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Time Quanta in Bit Segment 1</span>
            <Dropdown
              value={String(params.bs1)}
              options={TQ_OPTIONS(16)}
              disabled={!enabled}
              onChange={(value) => setValue('bs1', Number(value))}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Time Quanta in Bit Segment 2</span>
            <Dropdown
              value={String(params.bs2)}
              options={TQ_OPTIONS(8)}
              disabled={!enabled}
              onChange={(value) => setValue('bs2', Number(value))}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Time for one Bit</span>
            <span className="uart-value">{Math.floor(bitSeconds * 1e9)} ns</span>
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Baud Rate</span>
            <span className="uart-value">{Math.round(baudRate)} bit/s</span>
          </div>
          <div className="watchdog-row">
            <span className="uart-label">ReSynchronization Jump Width</span>
            <Dropdown
              value={String(params.sjw)}
              options={TQ_OPTIONS(4)}
              disabled={!enabled}
              onChange={(value) => setValue('sjw', Number(value))}
            />
          </div>

          <div className="adc-group-title">Basic Parameters</div>
          <div className="watchdog-row">
            <span className="uart-label">Time Triggered Communication Mode</span>
            {toggle('ttcm')}
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Automatic Bus-Off Management</span>
            {toggle('abom')}
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Automatic Wake-Up Mode</span>
            {toggle('awum')}
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Automatic Retransmission</span>
            <Dropdown
              value={params.nart ? 'disabled' : 'enabled'}
              options={ENABLE_OPTIONS}
              disabled={!enabled}
              onChange={(value) => setValue('nart', value === 'disabled')}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Receive Fifo Locked Mode</span>
            {toggle('rflm')}
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Transmit Fifo Priority</span>
            {toggle('txfrq')}
          </div>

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
                    <span className="uart-label">Filter Mode</span>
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
                    <span className="uart-label">Filter Scale</span>
                    <Dropdown
                      value={row.scale}
                      options={[
                        { value: '16', label: '16-bit' },
                        { value: '32', label: '32-bit' },
                      ]}
                      disabled={!enabled}
                      onChange={(value) => patchFilter(index, { scale: value })}
                    />
                  </div>
                  <div className="watchdog-row">
                    <span className="uart-label">Filter ID</span>
                    <div className="uart-control">
                      <input
                        type="text"
                        inputMode="numeric"
                        value={row.id}
                        disabled={!enabled}
                        onChange={(event) =>
                          patchFilter(index, { id: Number(event.target.value) || 0 })
                        }
                      />
                    </div>
                  </div>
                  {row.scale === '16' && row.mode === 'list' && (
                    <div className="watchdog-row">
                      <span className="uart-label">Second Filter ID</span>
                      <div className="uart-control">
                        <input
                          type="text"
                          inputMode="numeric"
                          value={row.id2 ?? 0}
                          disabled={!enabled}
                          onChange={(event) =>
                            patchFilter(index, { id2: Number(event.target.value) || 0 })
                          }
                        />
                      </div>
                    </div>
                  )}
                  {row.mode === 'mask' && (
                    <div className="watchdog-row">
                      <span className="uart-label">Filter Mask</span>
                      <div className="uart-control">
                        <input
                          type="text"
                          inputMode="numeric"
                          value={row.mask}
                          disabled={!enabled}
                          onChange={(event) =>
                            patchFilter(index, { mask: Number(event.target.value) || 0 })
                          }
                        />
                      </div>
                    </div>
                  )}
                  <div className="watchdog-row">
                    <span className="uart-label">FIFO Assignment</span>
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

          <div className="adc-group-title">Advanced Parameters</div>
          <div className="watchdog-row">
            <span className="uart-label">Operating Mode</span>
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
              <span className="uart-label">CAN2 Filter Start Bank</span>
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
          family="STM32F4"
          onPinConfig={onPinConfig}
          onLabel={onLabel}
        />
      )}
    </div>
  );
}
