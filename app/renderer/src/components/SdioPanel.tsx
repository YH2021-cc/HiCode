import { useEffect, useState } from 'react';
import type { DmaRow, GuiPeripheral, GuiPin, NvicEntry } from '../../../shared/types';
import { DMA_DEFAULTS, directionLabel, requestSpec, requestsForInstance } from '../../../shared/dma';
import DmaSettings from './DmaSettings';
import Dropdown from './Dropdown';
import { INTERRUPT_SOURCES } from '../../../shared/interrupts';
import GpioSettingsTable from './GpioSettingsTable';

interface Props {
  peripheral: GuiPeripheral;
  config?: { mode?: string; params?: Record<string, unknown> };
  pins: GuiPin[];
  family?: string;
  busy: boolean;
  onPeripheral: (instance: string, mode: string | null, params?: Record<string, unknown>) => void;
  onConfig: (instance: string, patch: { irqs?: NvicEntry[]; dma?: DmaRow[] }) => void | Promise<void>;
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
}

const DEFAULTS: Record<string, unknown> = {
  clockEdge: 'rising',
  clockBypass: false,
  clockPowerSave: false,
  busWidth: '4',
  flowControl: false,
  clockDiv: 0,
};

const IRQS = ['SDIO_IRQn'];

export default function SdioPanel({
  peripheral,
  config,
  pins,
  family,
  busy,
  onPeripheral,
  onConfig,
  onAssignMany,
  onPinConfig,
  onLabel,
}: Props) {
  const [tab, setTab] = useState('params');
  const [selectedDma, setSelectedDma] = useState(0);
  const enabled = config?.mode === 'Enabled';
  const params: Record<string, unknown> = { ...DEFAULTS, ...(config?.params ?? {}) };
  const busWidth = String(params.busWidth ?? '4');
  const requiredSignals = ['SDIO_CK', 'SDIO_CMD', 'SDIO_D0'];
  if (busWidth !== '1') requiredSignals.push('SDIO_D1', 'SDIO_D2', 'SDIO_D3');
  if (busWidth === '8') requiredSignals.push('SDIO_D4', 'SDIO_D5', 'SDIO_D6', 'SDIO_D7');
  const preferredPins: Record<string, string> = {
    SDIO_CK: 'PC12',
    SDIO_CMD: 'PD2',
    SDIO_D0: 'PC8',
    SDIO_D1: 'PC9',
    SDIO_D2: 'PC10',
    SDIO_D3: 'PC11',
  };
  useEffect(() => {
    const current = pins.filter((pin) => pin.signal?.startsWith('SDIO_'));
    if (!enabled) {
      if (current.length > 0) void onAssignMany(current.map((pin) => ({ pin: pin.name, signal: null })));
      return;
    }
    const entries: { pin: string; signal: string | null }[] = [];
    for (const pin of current) {
      if (!requiredSignals.includes(pin.signal ?? '')) entries.push({ pin: pin.name, signal: null });
    }
    for (const signal of requiredSignals) {
      if (pins.some((pin) => pin.signal === signal)) continue;
      const preferred = preferredPins[signal];
      const candidate =
        pins.find(
          (pin) =>
            pin.name === preferred &&
            (!pin.signal || pin.signal.startsWith('SDIO_')) &&
            pin.candidates.includes(signal),
        ) ??
        pins.find(
          (pin) =>
            (!pin.signal || pin.signal.startsWith('SDIO_')) &&
            pin.candidates.includes(signal),
        );
      if (candidate) entries.push({ pin: candidate.name, signal });
    }
    if (entries.length > 0) void onAssignMany(entries);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, busWidth, pins]);

  const setValue = (key: string, value: unknown) =>
    onPeripheral(peripheral.instance, 'Enabled', { [key]: value });
  const setNumber = (key: string, value: string, min: number, max: number) => {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return;
    setValue(key, Math.min(max, Math.max(min, Math.trunc(parsed))));
  };
  const sdioPins = pins.filter((pin) => pin.signal?.startsWith(`${peripheral.instance}_`));
  const availableSdioSignals = new Set(
    pins.flatMap((pin) => [...(pin.signal ? [pin.signal] : []), ...pin.candidates]),
  );
  const supports8Bit = ['SDIO_D4', 'SDIO_D5', 'SDIO_D6', 'SDIO_D7'].every((signal) =>
    availableSdioSignals.has(signal),
  );
  const dmaRows = peripheral.dma ?? [];
  const selectedRow = dmaRows[selectedDma];
  const addDma = () => {
    const spec = requestsForInstance(peripheral.instance, family).find(
      (item) => !dmaRows.some((row) => row.request === item.request),
    );
    if (!spec) return;
    void onConfig(peripheral.instance, {
      dma: [
        ...dmaRows,
        {
          request: spec.request,
          stream: spec.streams[0]!,
          direction: spec.direction,
          priority: 'low',
          ...DMA_DEFAULTS,
        },
      ],
    });
  };
  const legacy = peripheral.irqs.find((entry) => !entry.source);
  const irqs: NvicEntry[] = (INTERRUPT_SOURCES.SDIO ?? []).map((spec) => {
    const saved = peripheral.irqs.find((entry) => entry.source === spec.source);
    return {
      name: spec.label,
      irq: 'SDIO_IRQn',
      source: spec.source,
      enabled: saved?.enabled ?? (spec.source === 'SDIO_IT_CMDREND' ? Boolean(legacy?.enabled) : false),
      preempt: saved?.preempt ?? legacy?.preempt ?? 0,
      sub: saved?.sub ?? legacy?.sub ?? 0,
    };
  });

  return (
    <div className="adc-config">
      <div className="uart-tabs">
        <button className={tab === 'params' ? 'active' : ''} onClick={() => setTab('params')}>
          Parameter Settings
        </button>
        <button className={tab === 'nvic' ? 'active' : ''} onClick={() => setTab('nvic')}>
          NVIC Settings
        </button>
        <button className={tab === 'dma' ? 'active' : ''} onClick={() => setTab('dma')}>
          DMA Settings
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
        <span>Enable SDIO</span>
      </label>

      {tab === 'params' && (
        <>
          <div className="adc-group-title">SDIO Clock</div>
          <div className="watchdog-row">
            <span className="uart-label">Clock Edge</span>
            <Dropdown
              value={String(params.clockEdge)}
              options={[
                { value: 'rising', label: 'Rising Edge' },
                { value: 'falling', label: 'Falling Edge' },
              ]}
              disabled={!enabled}
              onChange={(value) => setValue('clockEdge', value)}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Clock Bypass</span>
            <div className="uart-control">
              <input
                type="checkbox"
                checked={Boolean(params.clockBypass)}
                disabled={!enabled}
                onChange={(event) => setValue('clockBypass', event.target.checked)}
              />
            </div>
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Clock Power Save</span>
            <div className="uart-control">
              <input
                type="checkbox"
                checked={Boolean(params.clockPowerSave)}
                disabled={!enabled}
                onChange={(event) => setValue('clockPowerSave', event.target.checked)}
              />
            </div>
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Clock Divider</span>
            <div className="uart-control">
              <input
                type="text"
                inputMode="numeric"
                value={Number(params.clockDiv)}
                disabled={!enabled || Boolean(params.clockBypass)}
                onChange={(event) => setNumber('clockDiv', event.target.value, 0, 255)}
              />
            </div>
          </div>
          <div className="adc-group-title">SDIO Bus</div>
          <div className="watchdog-row">
            <span className="uart-label">Bus Width</span>
            <Dropdown
              value={String(params.busWidth)}
              options={[
                { value: '1', label: '1 Bit' },
                { value: '4', label: '4 Bits' },
                ...(supports8Bit ? [{ value: '8', label: '8 Bits' }] : []),
              ]}
              disabled={!enabled}
              onChange={(value) => setValue('busWidth', value)}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Hardware Flow Control</span>
            <Dropdown
              value={params.flowControl ? 'enabled' : 'disabled'}
              options={[
                { value: 'disabled', label: 'Disabled' },
                { value: 'enabled', label: 'Enabled' },
              ]}
              disabled={!enabled}
              onChange={(value) => setValue('flowControl', value === 'enabled')}
            />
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
                onChange={(event) =>
                  onConfig(peripheral.instance, {
                    irqs: irqs.map((entry) =>
                      (entry.source ?? entry.irq) === (irq.source ?? irq.irq) ? { ...entry, enabled: event.target.checked } : entry,
                    ),
                  })
                }
              />
              <input
                type="text"
                value={irq.preempt}
                disabled={busy || !enabled}
                onChange={(event) =>
                  onConfig(peripheral.instance, {
                    irqs: irqs.map((entry) =>
                      (entry.source ?? entry.irq) === (irq.source ?? irq.irq)
                        ? { ...entry, preempt: Number(event.target.value) }
                        : entry,
                    ),
                  })
                }
              />
              <input
                type="text"
                value={irq.sub}
                disabled={busy || !enabled}
                onChange={(event) =>
                  onConfig(peripheral.instance, {
                    irqs: irqs.map((entry) =>
                      (entry.source ?? entry.irq) === (irq.source ?? irq.irq) ? { ...entry, sub: Number(event.target.value) } : entry,
                    ),
                  })
                }
              />
            </div>
          ))}
        </div>
      )}

      {tab === 'dma' && (
        <div className="uart-pane">
          <div className={`dma-table ${family?.startsWith('STM32F1') ? 'dma-f1' : 'dma-f4'}`}>
            <div className="dma-head dma-head-row">
              <span>DMA Request</span>
              <span>{family?.startsWith('STM32F1') ? 'Channel' : 'Stream'}</span>
              {!family?.startsWith('STM32F1') && <span>Channel</span>}
              <span>Direction</span>
              <span>Priority</span>
              <span />
            </div>
            {dmaRows.map((row, index) => (
              <div className={`dma-row ${selectedDma === index ? 'selected' : ''}`} key={row.request} onClick={() => setSelectedDma(index)}>
                <span className="dma-cell">{row.request}</span>
                <span className="dma-cell">{row.stream}</span>
                {!family?.startsWith('STM32F1') && <span className="dma-cell">CH{requestSpec(row.request, family)?.channel ?? row.channel ?? 0}</span>}
                <span className="dma-cell">{directionLabel(row.direction)}</span>
                <span className="dma-cell">{row.priority}</span>
                <button
                  className="icon-btn"
                  onClick={() =>
                    void onConfig(peripheral.instance, {
                      dma: dmaRows.filter((item) => item.request !== row.request),
                    })
                  }
                ><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M4 7h16M9 7V5h6v2M6 7l1 14h10l1-14M10 11v6M14 11v6"/></svg></button>
              </div>
            ))}
          </div>
          {selectedRow && (<DmaSettings row={selectedRow} family={family} busy={busy} onChange={(patch) => { const dma = dmaRows.map((item, i) => i === selectedDma ? { ...item, ...patch } : item); void onConfig(peripheral.instance, { dma }); }} />)}
          <div className="form-actions">
            <button className="btn" disabled={busy || !enabled} onClick={addDma}>
              Add
            </button>
          </div>
        </div>
      )}

      {tab === 'gpio' && (
        <GpioSettingsTable
          pins={sdioPins}
          family={family ?? 'STM32F4'}
          onPinConfig={onPinConfig}
          onLabel={onLabel}
        />
      )}
    </div>
  );
}
