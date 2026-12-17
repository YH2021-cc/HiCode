import {RouteTab} from './RouteTab';
import BooleanField from './BooleanField';
import { useEffect, useRef, useState } from 'react';
import type { DmaRow, GuiPeripheral, GuiPin, NvicEntry } from '../../../shared/types';
import { DMA_DEFAULTS, directionLabel, requestsForInstance } from '../../../shared/dma';
import Dropdown from './Dropdown';
import { requestSpec } from '../../../shared/dma';
import { F0_DMA_REMAP } from '../../../shared/dma-f0-remap.generated';
import { groupGlobalIrqs, updateGlobalIrq } from '../../../shared/interrupts';
import GpioSettingsTable from './GpioSettingsTable';

interface Props {
  peripheral: GuiPeripheral;
  config?: { mode?: string; params?: Record<string, unknown> };
  pins: GuiPin[];
  family?: string;
  clock?: { pclk1: number; pclk2: number };
  busy: boolean;
  onPeripheral: (instance: string, mode: string | null, params?: Record<string, unknown>) => void;
  onConfig: (
    instance: string,
    patch: {
      dma?: DmaRow[];
      irqs?: NvicEntry[];
    },
  ) => void | Promise<void>;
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
  spiMode: 'full-master',
  dataSize: '8',
  cpol: 'low',
  cpha: '1edge',
  nss: 'soft',
  baudRatePrescaler: '2',
  firstBit: 'msb',
  crc: false,
  crcPolynomial: 7,
  tiMode: false,
  ssOutput: false,
  i2sStandard: 'philips',
  i2sDataFormat: '16',
  i2sMclk: false,
  i2sAudioFreq: 8000,
  i2sCpol: 'low',
};

const DMA_WIDTHS = [
  { value: 'byte', label: 'Byte' },
  { value: 'halfword', label: 'Half Word' },
  { value: 'word', label: 'Word' },
];

const DMA_BURSTS = [
  { value: 'single', label: 'Single' },
  { value: 'inc4', label: '4 Beats' },
  { value: 'inc8', label: '8 Beats' },
  { value: 'inc16', label: '16 Beats' },
];

const DMA_THRESHOLDS = [
  { value: 'quarter', label: '1/4' },
  { value: 'half', label: '1/2' },
  { value: 'threeQuarter', label: '3/4' },
  { value: 'full', label: 'Full' },
];

const spiDirection = (mode: string) => {
  if (mode.startsWith('full')) return 'full';
  if (mode.startsWith('rx')) return 'rx';
  if (mode.startsWith('tx') || mode.startsWith('half')) return 'tx';
  return 'full';
};

const wantedSignals = (mode: string, nss: string, i2sMclk = false) => {
  if (mode.startsWith('i2s')) return ['WS', 'CK', 'SD', ...(i2sMclk ? ['MCK'] : [])];
  const signals = ['SCK'];
  const direction = spiDirection(mode);
  if (direction === 'full') signals.push('MISO', 'MOSI');
  else if (direction === 'rx') signals.push('MISO');
  else signals.push('MOSI');
  if (nss === 'hard') signals.push('NSS');
  return signals;
};

const PREFERRED_PINS: Record<string, Record<string, string>> = {
  SPI1: { SCK: 'PB3', MISO: 'PA6', MOSI: 'PA7', NSS: 'PA15' },
  SPI2: { SCK: 'PB10', MISO: 'PC2', MOSI: 'PC3', NSS: 'PB12' },
  SPI3: { SCK: 'PC10', MISO: 'PC11', MOSI: 'PC12', NSS: 'PA15' },
  I2S2: { WS: 'PB12', CK: 'PB13', SD: 'PB15', MCK: 'PC6' },
  I2S3: { WS: 'PA15', CK: 'PB3', SD: 'PB5', MCK: 'PC7' },
};

export default function SpiPanel({
  peripheral,
  config,
  pins,
  family,
  clock,
  busy,
  onPeripheral,
  onConfig,
  onAssignMany,
  onPinConfig,
  onLabel,
}: Props) {
  const [tab, setTab] = useState('params');
  const [selectedDma, setSelectedDma] = useState<string | null>(
    peripheral.dma[0]?.request ?? null,
  );
  const syncRunning = useRef(false);
  const syncQueued = useRef<{ pin: string; signal: string | null }[] | null>(null);
  const enabled = config?.mode === 'Enabled';
  const isF0 = Boolean(family?.startsWith('STM32F0'));
  const params: Record<string, unknown> = { ...DEFAULTS, ...(config?.params ?? {}) };
  const isI2s = String(params.spiMode).startsWith('i2s');
  const i2sPrefix = `I2S${peripheral.instance.slice(-1)}`;
  const signalPrefix = isI2s ? i2sPrefix : peripheral.instance;
  const legacyDma = family?.startsWith('STM32F1') || family?.startsWith('STM32F0');
  const fixedDmaWidth = legacyDma
    ? (String(params.dataSize) === '16' ? 'halfword' : 'byte')
    : undefined;
  const setValue = (key: string, value: unknown) =>
    onPeripheral(peripheral.instance, 'Enabled', { [key]: value });
  const setNumber = (key: string, value: string, min: number, max: number) => {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return;
    setValue(key, Math.min(max, Math.max(min, Math.trunc(parsed))));
  };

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
    const wanted = new Set(
      wantedSignals(String(params.spiMode), String(params.nss), Boolean(params.i2sMclk)).map(
        (signal) => `${signalPrefix}_${signal}`,
      ),
    );
    const entries: { pin: string; signal: string | null }[] = [];
    for (const pin of pins) {
      if (
        (pin.signal?.startsWith(`${peripheral.instance}_`) || pin.signal?.startsWith(`${i2sPrefix}_`)) &&
        !wanted.has(pin.signal)
      ) {
        entries.push({ pin: pin.name, signal: null });
      }
    }
    for (const signal of wanted) {
      const existing = pins.find((pin) => pin.signal === signal);
      if (existing) continue;
      const preferred = PREFERRED_PINS[signalPrefix]?.[signal.slice(signalPrefix.length + 1)];
      const preferredPin = pins.find(
        (pin) =>
          pin.name === preferred &&
          (!pin.signal || pin.signal.startsWith(`${peripheral.instance}_`) || pin.signal.startsWith(`${i2sPrefix}_`)) &&
          pin.candidates.includes(signal),
      );
      const candidate =
        preferredPin ??
        pins.find(
          (pin) =>
            (!pin.signal || pin.signal.startsWith(`${peripheral.instance}_`) || pin.signal.startsWith(`${i2sPrefix}_`)) &&
            pin.candidates.includes(signal),
        );
      if (candidate) entries.push({ pin: candidate.name, signal });
    }
    if (entries.length > 0) void syncPins(entries);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, params.spiMode, params.nss]);

  const spiPins = pins.filter((pin) =>
    pin.signal?.startsWith(`${peripheral.instance}_`),
  );

  const selectedDmaRow =
    peripheral.dma.find((row) => row.request === selectedDma) ?? null;
  useEffect(() => {
    if (!selectedDmaRow && peripheral.dma.length > 0) {
      setSelectedDma(peripheral.dma[0]!.request);
    }
  }, [peripheral.dma.length, selectedDmaRow]);

  const dmaChannel = selectedDmaRow
    ? selectedDmaRow.channel ?? Number(/Channel\s*(\d+)/.exec(String(selectedDmaRow.stream ?? ''))?.[1] ?? 1)
    : 1;
  const remapOptions = family?.startsWith('STM32F0') ? F0_DMA_REMAP[String(dmaChannel)] ?? [] : [];
  const defaultRemap = remapOptions.find((option) => option.value.endsWith(`_${selectedDmaRow?.request ?? ''}`))?.value
    ?? remapOptions[0]?.value
    ?? '';

  const dmaSpec = requestsForInstance(peripheral.instance, family, peripheral.dmaControllers).find(
    (spec) => !peripheral.dma.some((row) => row.request === spec.request),
  );

  const addDma = () => {
    if (!dmaSpec) return;
    const row: DmaRow = {
      request: dmaSpec.request,
      stream: dmaSpec.streams[0]!,
      direction: dmaSpec.direction,
      priority: 'low',
      ...DMA_DEFAULTS,
    };
    onConfig(peripheral.instance, { dma: [...peripheral.dma, row] });
    setSelectedDma(row.request);
  };

  const updateDma = (request: string, patch: Partial<DmaRow>) => {
    onConfig(peripheral.instance, {
      dma: peripheral.dma.map((row) =>
        row.request === request ? { ...row, ...patch } : row,
      ),
    });
  };

  const irqs = (() => {
    const rows = groupGlobalIrqs(peripheral.irqs, peripheral.instance);
    const irq = `${peripheral.instance}_IRQn`;
    if (!rows.some((row) => row.irq === irq)) {
      rows.unshift({ name: `${peripheral.instance} global interrupt`, irq, enabled: false, preempt: 0, sub: 0 });
    }
    return rows;
  })();
  const updateIrq = (key: string, patch: Partial<NvicEntry>) => {
    onConfig(peripheral.instance, { irqs: updateGlobalIrq(peripheral.irqs, key, patch) });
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
          <div className="adc-group-title">SPI Configuration</div>
          <div className="watchdog-row">
            <span className="uart-label">Mode</span>
            <Dropdown
              value={String(params.spiMode)}
              options={[
                { value: 'full-master', label: 'Full-Duplex Master' },
                { value: 'full-slave', label: 'Full-Duplex Slave' },
                { value: 'half-master', label: 'Half-Duplex Master' },
                { value: 'half-slave', label: 'Half-Duplex Slave' },
                { value: 'rx-master', label: 'Receive Only Master' },
                { value: 'rx-slave', label: 'Receive Only Slave' },
                { value: 'tx-master', label: 'Transmit Only Master' },
                { value: 'tx-slave', label: 'Transmit Only Slave' },
              ]}
              disabled={!enabled}
              onChange={(value) => setValue('spiMode', value)}
            />
          </div>
          {isI2s && (
            <>
              <div className="watchdog-row">
                <span className="uart-label">I2S Standard</span>
                <Dropdown
                  value={String(params.i2sStandard)}
                  options={[
                    { value: 'philips', label: 'Philips' },
                    { value: 'msb', label: 'MSB Justified' },
                    { value: 'lsb', label: 'LSB Justified' },
                    { value: 'pcm', label: 'PCM' },
                  ]}
                  disabled={!enabled}
                  onChange={(value) => setValue('i2sStandard', value)}
                />
              </div>
              <div className="watchdog-row">
                <span className="uart-label">I2S Data Format</span>
                <Dropdown
                  value={String(params.i2sDataFormat)}
                  options={[
                    { value: '16', label: '16-bit' },
                    { value: '24', label: '24-bit' },
                    { value: '32', label: '32-bit' },
                  ]}
                  disabled={!enabled}
                  onChange={(value) => setValue('i2sDataFormat', value)}
                />
              </div>
              <div className="watchdog-row">
                <span className="uart-label">Master Clock Output</span>
                <Dropdown
                  value={params.i2sMclk ? 'enabled' : 'disabled'}
                  options={[
                    { value: 'disabled', label: 'Disabled' },
                    { value: 'enabled', label: 'Enabled' },
                  ]}
                  disabled={!enabled}
                  onChange={(value) => setValue('i2sMclk', value === 'enabled')}
                />
              </div>
              <div className="watchdog-row">
                <span className="uart-label">Audio Frequency (Hz)</span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={Number(params.i2sAudioFreq)}
                  disabled={!enabled}
                  onChange={(event) => setNumber('i2sAudioFreq', event.target.value, 8000, 192000)}
                />
              </div>
              <div className="watchdog-row">
                <span className="uart-label">I2S Clock Polarity</span>
                <Dropdown
                  value={String(params.i2sCpol)}
                  options={[
                    { value: 'low', label: 'Low' },
                    { value: 'high', label: 'High' },
                  ]}
                  disabled={!enabled}
                  onChange={(value) => setValue('i2sCpol', value)}
                />
              </div>
            </>
          )}
          <div className="watchdog-row">
            <span className="uart-label">Data Size</span>
            <Dropdown
              value={String(params.dataSize)}
              options={[
                { value: '8', label: '8-bit' },
                { value: '16', label: '16-bit' },
              ]}
              disabled={!enabled}
              onChange={(value) => setValue('dataSize', value)}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Clock Polarity (CPOL)</span>
            <Dropdown
              value={String(params.cpol)}
              options={[
                { value: 'low', label: 'Low' },
                { value: 'high', label: 'High' },
              ]}
              context="spi-cpol"
              disabled={!enabled}
              onChange={(value) => setValue('cpol', value)}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Clock Phase (CPHA)</span>
            <Dropdown
              value={String(params.cpha)}
              options={[
                { value: '1edge', label: '1 Edge' },
                { value: '2edge', label: '2 Edge' },
              ]}
              disabled={!enabled}
              onChange={(value) => setValue('cpha', value)}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label">NSS</span>
            <Dropdown
              value={String(params.nss)}
              options={[
                { value: 'soft', label: 'Software' },
                { value: 'hard', label: 'Hardware' },
              ]}
              disabled={!enabled}
              onChange={(value) => setValue('nss', value)}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Baud Rate Prescaler</span>
            <Dropdown
              value={String(params.baudRatePrescaler)}
              options={['2', '4', '8', '16', '32', '64', '128', '256'].map((value) => ({
                value,
                label: `/${value}`,
              }))}
              disabled={!enabled}
              onChange={(value) => setValue('baudRatePrescaler', value)}
            />
          </div>
          <div className="watchdog-row derived-row">
            <span className="uart-label">Actual Baud Rate</span>
            <div className="uart-control derived-value">
              {String(params.spiMode).includes('slave') ? (
                <span className="derived-note">从机模式：SCK 由主机提供</span>
              ) : (() => {
                const bus = peripheral.instance === 'SPI1' ? 'APB2' : 'APB1';
                const busHz = bus === 'APB2' ? clock?.pclk2 : clock?.pclk1;
                const div = Number(params.baudRatePrescaler) || 2;
                if (!busHz) return <span className="derived-note">时钟未计算</span>;
                const hz = busHz / div;
                const text = hz >= 1_000_000 ? `${(hz / 1_000_000).toFixed(1)} MBits/s` : `${(hz / 1_000).toFixed(1)} kBits/s`;
                return <><strong>{text}</strong><small>{bus} {busHz / 1_000_000} MHz ÷ {div}</small></>;
              })()}
            </div>
          </div>
          <div className="watchdog-row">
            <span className="uart-label">First Bit</span>
            <Dropdown
              value={String(params.firstBit)}
              options={[
                { value: 'msb', label: 'MSB First' },
                { value: 'lsb', label: 'LSB First' },
              ]}
              disabled={!enabled}
              onChange={(value) => setValue('firstBit', value)}
            />
          </div>
          <div className={isF0 ? 'f0-hidden' : ''}>
          <div className="watchdog-row">
            <span className="uart-label">CRC Enable</span>
            <div className="uart-control">
              <BooleanField
                checked={Boolean(params.crc)}
                disabled={!enabled}
                onChange={(nextChecked) => setValue('crc', nextChecked)}
              />
            </div>
          </div>
          {Boolean(params.crc) && (
            <div className="watchdog-row">
              <span className="uart-label">CRC Polynomial</span>
              <div className="uart-control">
                <input
                  type="text"
                  inputMode="numeric"
                  value={Number(params.crcPolynomial)}
                  disabled={!enabled}
                  onChange={(event) =>
                    setNumber('crcPolynomial', event.target.value, 0, 0xffff)
                  }
                />
              </div>
            </div>
          )}
          {!family?.startsWith('STM32F1') && (
            <div className="watchdog-row">
              <span className="uart-label">TI Mode</span>
              <div className="uart-control">
                <BooleanField
                  checked={Boolean(params.tiMode)}
                  disabled={!enabled}
                  onChange={(nextChecked) => setValue('tiMode', nextChecked)}
                />
              </div>
            </div>
          )}
          <div className="watchdog-row">
            <span className="uart-label">NSS Output</span>
            <div className="uart-control">
              <BooleanField
                checked={Boolean(params.ssOutput)}
                disabled={!enabled || params.nss !== 'hard'}
                onChange={(nextChecked) => setValue('ssOutput', nextChecked)}
              />
            </div>
          </div>
          </div>
        </>
      )}

      {tab === 'nvic' && <RouteTab type="nvic" />}

      {tab === 'dma' && <RouteTab type="dma" />}

      {tab === 'gpio' && (
        <GpioSettingsTable
          pins={spiPins}
          family={family ?? 'STM32F4'}
          onPinConfig={onPinConfig}
          onLabel={onLabel}
        />
      )}
    </div>
  );
}
