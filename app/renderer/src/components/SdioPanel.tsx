import {RouteTab} from './RouteTab';
import BooleanField from './BooleanField';
import { useEffect, useState } from 'react';
import type { DmaRow, GuiPeripheral, GuiPin, NvicEntry } from '../../../shared/types';
import {
  DMA_DEFAULTS,
  DMA_PRIORITIES,
  directionLabel,
  requestSpec,
  requestsForInstance,
} from '../../../shared/dma';
import DmaSettings from './DmaSettings';
import Dropdown from './Dropdown';
import { groupGlobalIrqs, updateGlobalIrq } from '../../../shared/interrupts';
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

const SD_MODES = ['SD 1 bit', 'SD 4 bits Wide bus', 'MMC 1 bit', 'MMC 4 bits Wide bus', 'MMC 8 bits Wide bus'];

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
  const configuredMode = config?.mode ?? 'Disabled';
  const mode = configuredMode === 'Enabled' ? 'SD 4 bits Wide bus' : configuredMode;
  const enabled = Boolean(mode && mode !== 'Disabled');
  const params: Record<string, unknown> = { ...DEFAULTS, ...(config?.params ?? {}) };
  const busWidth = mode.includes('8') ? '8' : mode.includes('4') ? '4' : '1';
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
        pins.find((pin) => (!pin.signal || pin.signal.startsWith('SDIO_')) && pin.candidates.includes(signal));
      if (candidate) entries.push({ pin: candidate.name, signal });
    }
    if (entries.length > 0) void onAssignMany(entries);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, busWidth, pins]);

  const setValue = (key: string, value: unknown) =>
    onPeripheral(peripheral.instance, mode === 'Disabled' ? 'SD 4 bits Wide bus' : mode, { [key]: value });
  const setMode = (next: string) =>
    onPeripheral(peripheral.instance, next === 'Disabled' ? null : next, {
      ...params,
      busWidth: next.includes('8') ? '8' : next.includes('4') ? '4' : '1',
    });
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
  const maxDmaRows = family?.startsWith('STM32F1') ? 1 : 2;
  const canAddDma = dmaRows.length < maxDmaRows;
  const addDma = () => {
    const spec = requestsForInstance(peripheral.instance, family, peripheral.dmaControllers).find(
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
          periphDataWidth: 'word',
        },
      ],
    });
  };
  const sdioGlobal = groupGlobalIrqs(peripheral.irqs, peripheral.instance).filter(
    (entry) => entry.irq === 'SDIO_IRQn',
  );
  const dmaIrqDefs = (() => {
    if (dmaRows.length === 0) return [];
    if (family?.startsWith('STM32F1')) {
      return [{ name: 'DMA2 channel4 and channel5 global interrupts', irq: 'DMA2_Channel4_5_IRQn' }];
    }
    return [...new Set(dmaRows.map((row) => row.stream))].filter(Boolean).map((stream) => ({
      name: stream.replace(/Stream(\d+)/, 'Stream$1') + ' global interrupt',
      irq: stream.replace(' ', '_') + '_IRQn',
    }));
  })();
  const nvicRows: NvicEntry[] = [
    {
      name: 'SDIO global interrupt',
      irq: 'SDIO_IRQn',
      enabled: Boolean(sdioGlobal[0]?.enabled),
      preempt: sdioGlobal[0]?.preempt ?? 0,
      sub: sdioGlobal[0]?.sub ?? 0,
    },
    ...dmaIrqDefs.map((def) => {
      const saved = peripheral.irqs.find((entry) => entry.irq === def.irq);
      return {
        name: def.name,
        irq: def.irq,
        enabled: saved?.enabled ?? false,
        preempt: saved?.preempt ?? 0,
        sub: saved?.sub ?? 0,
      };
    }),
  ];
  const updateNvic = (row: NvicEntry, patch: Partial<NvicEntry>) => {
    if (row.irq === 'SDIO_IRQn') {
      void onConfig(peripheral.instance, { irqs: updateGlobalIrq(peripheral.irqs, row.irq, patch) });
      return;
    }
    void onConfig(peripheral.instance, { irqs: updateGlobalIrq(peripheral.irqs, row.irq, patch) });
  };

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

      <div className="uart-mode-row">
        <label className="uart-label">Mode</label>
        <Dropdown
          value={mode}
          disabled={busy}
          options={[
            { value: 'SD 1 bit', label: 'SD 1 bit', description: 'SD 卡 1 位总线模式' },
            { value: 'SD 4 bits Wide bus', label: 'SD 4 bits Wide bus', description: 'SD 卡 4 位宽总线模式' },
            { value: 'MMC 1 bit', label: 'MMC 1 bit', description: 'MMC 1 位总线模式' },
            { value: 'MMC 4 bits Wide bus', label: 'MMC 4 bits Wide bus', description: 'MMC 4 位宽总线模式' },
            { value: 'MMC 8 bits Wide bus', label: 'MMC 8 bits Wide bus', description: 'MMC 8 位宽总线模式' },
          ]}
          onChange={setMode}
        />
      </div>

      {tab === 'params' && (
        <>
          <div className="adc-group-title">SDIO Clock</div>
          <div className="watchdog-row">
            <span className="uart-label">Clock transition on which the bit capture is made</span>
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
            <span className="uart-label">SDIO Clock divider bypass</span>
            <div className="uart-control">
              <BooleanField
                checked={Boolean(params.clockBypass)}
                disabled={!enabled}
                onChange={(nextChecked) => setValue('clockBypass', nextChecked)}
              />
            </div>
          </div>
          <div className="watchdog-row">
            <span className="uart-label">SDIO Clock output enable when the bus is idle</span>
            <div className="uart-control">
              <BooleanField
                checked={Boolean(params.clockPowerSave)}
                disabled={!enabled}
                onChange={(nextChecked) => setValue('clockPowerSave', nextChecked)}
              />
            </div>
          </div>
          <div className="watchdog-row">
            <span className="uart-label">SDIOCLK clock divide factor</span>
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
            <span className="uart-label">SDIO hardware flow control</span>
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

      {tab === 'nvic' && <RouteTab type="nvic" />}

      {tab === 'dma' && <RouteTab type="dma" />}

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
