import {RouteTab} from './RouteTab';
import BooleanField from './BooleanField';
import { useEffect, useRef, useState } from 'react';
import type { DmaRow, GuiPeripheral, GuiPin } from '../../../shared/types';
import { DMA_DEFAULTS, F1_DAC_REMAP_REQUESTS, directionLabel, requestsForInstance } from '../../../shared/dma';
import Dropdown from './Dropdown';
import { requestSpec } from '../../../shared/dma';
import DmaRemapField from './DmaRemapField';
import { groupGlobalIrqs, updateGlobalIrq } from '../../../shared/interrupts';
import GpioSettingsTable from './GpioSettingsTable';

interface Props {
  peripheral: GuiPeripheral;
  config?: { mode?: string; params?: Record<string, unknown> };
  pins: GuiPin[];
  availablePeripherals?: string[];
  hasIrq?: boolean;
  busy: boolean;
  onPeripheral: (instance: string, mode: string | null, params?: Record<string, unknown>) => void;
  onConfig: (
    instance: string,
    patch: {
      constants?: { name: string; value: string }[];
      dma?: DmaRow[];
      irqs?: { name: string; irq: string; enabled: boolean; preempt: number; sub: number }[];
    },
  ) => void;
  onAssignMany: (entries: { pin: string; signal: string | null }[]) => void | Promise<void>;
  onPinConfig: (
    pin: string,
    patch: {
      init?: 'low' | 'high';
      pull?: 'none' | 'up' | 'down';
      speed?: 'low' | 'medium' | 'high' | 'veryhigh';
      otype?: 'pushpull' | 'opendrain';
      extiLine?: number;
      extiMode?: 'interrupt' | 'event';
      extiEdge?: 'rising' | 'falling' | 'both';
    },
  ) => void;
  onLabel: (pin: string, label: string) => void;
  family?: string;
  chip?: string;
  flashKB?: number;
}

const TRIGGERS = [
  { value: 'none', label: 'None' },
  { value: 't2trgo', label: 'Timer 2 TRGO' },
  { value: 't4trgo', label: 'Timer 4 TRGO' },
  { value: 't5trgo', label: 'Timer 5 TRGO' },
  { value: 't6trgo', label: 'Timer 6 TRGO' },
  { value: 't7trgo', label: 'Timer 7 TRGO' },
  { value: 't8trgo', label: 'Timer 8 TRGO' },
  { value: 'exti9', label: 'EXTI Line 9' },
  { value: 'software', label: 'Software Trigger' },
];

const TRIGGERS_F1 = [
  ...TRIGGERS,
  { value: 't3trgo', label: 'Timer 3 TRGO' },
  { value: 't15trgo', label: 'Timer 15 TRGO' },
];

const TRIGGERS_F0 = [
  { value: 'none', label: 'None' },
  { value: 't2trgo', label: 'Timer 2 TRGO' },
  { value: 't3trgo', label: 'Timer 3 TRGO' },
  { value: 't6trgo', label: 'Timer 6 TRGO' },
  { value: 't7trgo', label: 'Timer 7 TRGO' },
  { value: 't15trgo', label: 'Timer 15 TRGO' },
  { value: 'exti9', label: 'EXTI Line 9' },
  { value: 'software', label: 'Software trigger' },
];

const WAVES = [
  { value: 'none', label: 'Disable' },
  { value: 'noise', label: 'Noise Wave' },
  { value: 'triangle', label: 'Triangle Wave' },
];

const AMPLITUDES = [1, 3, 7, 15, 31, 63, 127, 255, 511, 1023, 2047, 4095].map((value) => ({
  value: String(value),
  label: String(value),
}));

const DEFAULTS: Record<string, unknown> = {
  out1: true,
  out1Buffer: true,
  out1Underrun: false,
  out1Trigger: 'none',
  out1Wave: 'none',
  out1Amplitude: '4095',
  out2: false,
  out2Buffer: true,
  out2Underrun: false,
  tim67DacDmaRemap: false,
  out2Trigger: 'none',
  out2Wave: 'none',
  out2Amplitude: '4095',
  externalTrigger: false,
  extiPin: 'PF9',
  extiEdge: 'rising',
  extiInterrupt: false,
  extiPreempt: 0,
  extiSub: 0,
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

const EXTI_PINS = ['PA9', 'PB9', 'PC9', 'PD9', 'PE9', 'PF9', 'PG9', 'PH9', 'PI9'].map(
  (pin) => ({ value: pin, label: pin }),
);

export default function DacPanel({
  peripheral,
  config,
  pins,
  availablePeripherals,
  hasIrq = true,
  family,
  chip,
  flashKB,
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
  const [draftConstant, setDraftConstant] = useState({ name: '', value: '' });
  const syncRunning = useRef(false);
  const syncQueued = useRef<{ pin: string; signal: string | null }[] | null>(null);

  const enabled = config?.mode === 'Enabled';
  const isF0 = Boolean(family?.startsWith('STM32F0'));
  const legacyDma = Boolean(family?.startsWith('STM32F1') || family?.startsWith('STM32F0'));
  const dacPrefix = peripheral.instance === 'DAC1' ? 'DAC1' : 'DAC';
  const hasOut2 = pins.some(
    (pin) => pin.signal === `${dacPrefix}_OUT2` || pin.candidates.includes(`${dacPrefix}_OUT2`),
  );
  const params: Record<string, unknown> = { ...DEFAULTS, ...(config?.params ?? {}) };
  const useExternalTrigger = !isF0 && Boolean(params.externalTrigger);
  const setUnderrun = (key: string, checked: boolean) => {
    setValue(key, checked);
    if (checked) {
      void onConfig?.('DAC', {
        irqs: dacIrqs.map((entry) =>
          entry.irq === 'TIM6_DAC_IRQn' ? { ...entry, enabled: true } : entry,
        ),
      });
    }
  };
  const setValue = (key: string, value: unknown) =>
    onPeripheral(peripheral.instance, 'Enabled', { [key]: value });
  const triggerOptions = (isF0 ? TRIGGERS_F0 : family?.startsWith('STM32F1') ? TRIGGERS_F1 : TRIGGERS).filter(
    (option) => {
      const match = /^t(\d+)/.exec(option.value);
      if (!match) return true;
      return !availablePeripherals || availablePeripherals.includes(`TIM${match[1]}`);
    },
  );

  const out1 = Boolean(params.out1);
  const out2 = Boolean(params.out2);
  const f100High = Boolean(family?.startsWith('STM32F1') && chip?.startsWith('STM32F100') && Number(flashKB) >= 256);
  const dacSpecs = f100High && Boolean(params.tim67DacDmaRemap)
    ? F1_DAC_REMAP_REQUESTS
    : requestsForInstance(peripheral.instance, family, peripheral.dmaControllers);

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
        .filter((pin) => pin.signal?.startsWith(`${dacPrefix}_OUT`))
        .map((pin) => ({ pin: pin.name, signal: null }));
      if (stale.length > 0) void syncPins(stale);
      return;
    }
    const entries: { pin: string; signal: string | null }[] = [];
    for (const pin of pins) {
      const wanted =
        pin.name === 'PA4' ? out1 : pin.name === 'PA5' ? out2 : false;
      if (pin.signal?.startsWith(`${dacPrefix}_OUT`) && !wanted) {
        entries.push({ pin: pin.name, signal: null });
      }
    }
    if (out1) entries.push({ pin: 'PA4', signal: `${dacPrefix}_OUT1` });
    if (out2) entries.push({ pin: 'PA5', signal: `${dacPrefix}_OUT2` });
    const extiPin = 'PF9';
    if (useExternalTrigger) {
      for (const pin of pins) {
        if (pin.label === 'DAC_EXTI9' && pin.name !== extiPin) {
          entries.push({ pin: pin.name, signal: null });
        }
      }
      entries.push({ pin: extiPin, signal: 'GPIO_Input' });
    } else {
      for (const pin of pins) {
        if (pin.label === 'DAC_EXTI9') {
          entries.push({ pin: pin.name, signal: null });
        }
      }
    }
    if (entries.length > 0) {
      void (async () => {
        await syncPins(entries);
        if (useExternalTrigger) {
          const current = pins.find((pin) => pin.name === extiPin);
          if (!current?.extiLine) {
            onPinConfig(extiPin, {
              extiLine: 9,
              extiMode: 'interrupt',
              extiEdge: 'rising',
            });
          }
          if (current?.label !== 'DAC_EXTI9') onLabel(extiPin, 'DAC_EXTI9');
          if (!peripheral.irqs.some((entry) => entry.irq === 'EXTI9_5_IRQn')) {
            onConfig(peripheral.instance, {
              irqs: [
                ...peripheral.irqs,
                {
                  name: 'EXTI Line 9-5 interrupt',
                  irq: 'EXTI9_5_IRQn',
                  enabled: Boolean(params.extiInterrupt),
                  preempt: Number(params.extiPreempt) || 0,
                  sub: Number(params.extiSub) || 0,
                },
              ],
            });
          }
        } else {
          for (const pin of pins) {
            if (pin.label === 'DAC_EXTI9') onLabel(pin.name, '');
          }
          if (peripheral.irqs.some((entry) => entry.irq === 'EXTI9_5_IRQn')) {
            onConfig(peripheral.instance, {
              irqs: peripheral.irqs.filter((entry) => entry.irq !== 'EXTI9_5_IRQn'),
            });
          }
        }
      })();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, out1, out2, useExternalTrigger]);

  const setTrigger = (key: string, value: string) => {
    setValue(key, value);
    if (value === 'exti9') {
      setValue('externalTrigger', true);
    }
  };

  useEffect(() => {
    if (!family?.startsWith('STM32F1')) return;
    if (f100High) {
      const remap = Boolean(params.tim67DacDmaRemap);
      const normalizedDac = peripheral.dma.map((row) => {
        if (row.request !== 'DAC1' && row.request !== 'DAC2') return row;
        const stream = remap
          ? row.request === 'DAC1' ? 'DMA1 Channel3' : 'DMA1 Channel4'
          : row.request === 'DAC1' ? 'DMA2 Channel3' : 'DMA2 Channel4';
        return { ...row, stream };
      });
      if (JSON.stringify(normalizedDac) !== JSON.stringify(peripheral.dma)) {
        onConfig(peripheral.instance, { dma: normalizedDac });
      }
    }
    const specs = dacSpecs;
    const normalized = peripheral.dma.map((row) => {
      const spec = specs.find((item) => item.request === row.request);
      if (!spec || spec.streams.includes(row.stream)) return row;
      return { ...row, stream: spec.streams[0]! };
    });
    if (JSON.stringify(normalized) !== JSON.stringify(peripheral.dma)) {
      onConfig(peripheral.instance, { dma: normalized });
    }
  }, [family, peripheral.dma, peripheral.instance, onConfig]);

  const selectedDmaRow =
    peripheral.dma.find((row) => row.request === selectedDma) ?? null;

  useEffect(() => {
    if (!selectedDmaRow && peripheral.dma.length > 0) {
      setSelectedDma(peripheral.dma[0]!.request);
    }
  }, [peripheral.dma.length, selectedDmaRow]);
  const dmaSpec = dacSpecs.find(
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

  const dacPins = pins.filter(
    (pin) => pin.signal?.startsWith(`${dacPrefix}_OUT`) || pin.label === 'DAC_EXTI9',
  );

  const dacIrqs = groupGlobalIrqs(peripheral.irqs, peripheral.instance).filter(
    (entry) => entry.irq !== 'EXTI9_5_IRQn' || useExternalTrigger,
  );
  if (enabled && !dacIrqs.some((entry) => entry.irq === 'TIM6_DAC_IRQn')) {
    dacIrqs.unshift({
      name: 'TIM6 global interrupt, DAC1 and DAC2 underrun error interrupts',
      irq: 'TIM6_DAC_IRQn',
      enabled: false,
      preempt: 0,
      sub: 0,
    });
  }
  if (
    useExternalTrigger &&
    !dacIrqs.some((entry) => entry.irq === 'EXTI9_5_IRQn')
  ) {
    dacIrqs.push({
      name: 'EXTI Line 9-5 interrupt',
      irq: 'EXTI9_5_IRQn',
      enabled: Boolean(params.extiInterrupt),
      preempt: Number(params.extiPreempt) || 0,
      sub: Number(params.extiSub) || 0,
    });
  }

  const updateIrq = (irq: string, patch: Partial<{ enabled: boolean; preempt: number; sub: number }>) => {
    if (irq === 'EXTI9_5_IRQn') {
      if (patch.enabled !== undefined) setValue('extiInterrupt', patch.enabled);
      if (patch.preempt !== undefined) setValue('extiPreempt', patch.preempt);
      if (patch.sub !== undefined) setValue('extiSub', patch.sub);
    }
    onConfig(peripheral.instance, { irqs: updateGlobalIrq(peripheral.irqs, irq, patch) });
  };

  useEffect(() => {
    if (!enabled) return;
    if (peripheral.irqs.some((entry) => entry.irq === 'TIM6_DAC_IRQn')) return;
    onConfig(peripheral.instance, {
      irqs: [
        ...peripheral.irqs,
        {
          name: 'TIM6 global interrupt, DAC1 and DAC2 underrun error interrupts',
          irq: 'TIM6_DAC_IRQn',
          enabled: false,
          preempt: 0,
          sub: 0,
        },
      ],
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, peripheral.irqs.length]);

  return (
    <div className="adc-config">
      <div className="uart-tabs">
        <button className={tab === 'params' ? 'active' : ''} onClick={() => setTab('params')}>
          Parameter Settings
        </button>
        <button className={tab === 'constants' ? 'active' : ''} onClick={() => setTab('constants')}>
          User Constants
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

      <div className="adc-enable-row">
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
          <span>Enable DAC</span>
        </label>
      </div>

      {tab === 'params' && (
        <div className="adc-params">
          <div className="watchdog-row">
            <span className="uart-label">OUT1 Configuration</span>
            <div className="uart-control">
              <BooleanField
                checked={out1}
                disabled={!enabled}
                onChange={(nextChecked) => setValue('out1', nextChecked)}
              />
            </div>
          </div>
          {hasOut2 && (
          <div className="watchdog-row">
            <span className="uart-label">OUT2 Configuration</span>
            <div className="uart-control">
              <BooleanField
                checked={out2}
                disabled={!enabled}
                onChange={(nextChecked) => setValue('out2', nextChecked)}
              />
            </div>
          </div>
          )}
          {f100High && (
            <div className="watchdog-row">
              <span className="uart-label">TIM6/TIM7/DAC DMA Remap</span>
              <Dropdown
                value={params.tim67DacDmaRemap ? 'enabled' : 'disabled'}
                options={[
                  { value: 'disabled', label: 'DMA2 Channel3/4 (default)' },
                  { value: 'enabled', label: 'DMA1 Channel3/4 (remapped)' },
                ]}
                disabled={!enabled}
                onChange={(value) => setValue('tim67DacDmaRemap', value === 'enabled')}
              />
            </div>
          )}
          <div className={`watchdog-row${isF0 ? ' f0-hidden' : ''}`}>
            <span className="uart-label">External Trigger</span>
            <div className="uart-control">
              <BooleanField
                checked={Boolean(params.externalTrigger)}
                disabled={!enabled}
                onChange={(nextChecked) => {
                  setValue('externalTrigger', nextChecked);
                }}
              />
            </div>
          </div>

          {out1 && (
            <>
              <div className="adc-group-title">DAC Out1 Settings</div>
              <div className="watchdog-row">
                <span className="uart-label">Output Buffer</span>
                <div className="uart-control">
                  <BooleanField
                    checked={Boolean(params.out1Buffer)}
                    disabled={!enabled}
                    onChange={(nextChecked) => setValue('out1Buffer', nextChecked)}
                  />
                </div>
              </div>
              {hasIrq && (
              <div className={`watchdog-row${isF0 ? ' f0-hidden' : ''}`}>
                <span className="uart-label">DMA Underrun Interrupt</span>
                <div className="uart-control">
                  <BooleanField
                    checked={Boolean(params.out1Underrun)}
                    disabled={!enabled}
                    onChange={(nextChecked) => setUnderrun('out1Underrun', nextChecked)}
                  />
                </div>
              </div>
              )}
              <div className="watchdog-row">
                <span className="uart-label">Trigger</span>
                <Dropdown
                  value={String(params.out1Trigger)}
                  options={triggerOptions}
                  disabled={!enabled}
                  onChange={(value) => setTrigger('out1Trigger', value)}
                />
              </div>
              {!isF0 && params.out1Trigger !== 'none' && (
                <>
                  <div className="watchdog-row">
                    <span className="uart-label">Wave Generation</span>
                    <Dropdown
                      value={String(params.out1Wave)}
                      options={WAVES}
                      disabled={!enabled}
                      onChange={(value) => setValue('out1Wave', value)}
                    />
                  </div>
                  {params.out1Wave !== 'none' && (
                    <div className="watchdog-row">
                      <span className="uart-label">Amplitude</span>
                      <Dropdown
                        value={String(params.out1Amplitude)}
                        options={AMPLITUDES}
                        disabled={!enabled}
                        onChange={(value) => setValue('out1Amplitude', value)}
                      />
                    </div>
                  )}
                </>
              )}
            </>
          )}

          {hasOut2 && out2 && (
            <>
              <div className="adc-group-title">DAC Out2 Settings</div>
              <div className="watchdog-row">
                <span className="uart-label">Output Buffer</span>
                <div className="uart-control">
                  <BooleanField
                    checked={Boolean(params.out2Buffer)}
                    disabled={!enabled}
                    onChange={(nextChecked) => setValue('out2Buffer', nextChecked)}
                  />
                </div>
              </div>
              {hasIrq && (
              <div className={`watchdog-row${isF0 ? ' f0-hidden' : ''}`}>
                <span className="uart-label">DMA Underrun Interrupt</span>
                <div className="uart-control">
                  <BooleanField
                    checked={Boolean(params.out2Underrun)}
                    disabled={!enabled}
                    onChange={(nextChecked) => setUnderrun('out2Underrun', nextChecked)}
                  />
                </div>
              </div>
              )}
              <div className="watchdog-row">
                <span className="uart-label">Trigger</span>
                <Dropdown
                  value={String(params.out2Trigger)}
                  options={triggerOptions}
                  disabled={!enabled}
                  onChange={(value) => setTrigger('out2Trigger', value)}
                />
              </div>
              {!isF0 && params.out2Trigger !== 'none' && (
                <>
                  <div className="watchdog-row">
                    <span className="uart-label">Wave Generation</span>
                    <Dropdown
                      value={String(params.out2Wave)}
                      options={WAVES}
                      disabled={!enabled}
                      onChange={(value) => setValue('out2Wave', value)}
                    />
                  </div>
                  {params.out2Wave !== 'none' && (
                    <div className="watchdog-row">
                      <span className="uart-label">Amplitude</span>
                      <Dropdown
                        value={String(params.out2Amplitude)}
                        options={AMPLITUDES}
                        disabled={!enabled}
                        onChange={(value) => setValue('out2Amplitude', value)}
                      />
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>
      )}

      {tab === 'constants' && (
        <div className="adc-params">
          {peripheral.constants.map((constant, index) => (
            <div className="constant-row" key={index}>
              <input
                defaultValue={constant.name}
                placeholder="Name"
                onBlur={(event) =>
                  onConfig(peripheral.instance, {
                    constants: peripheral.constants.map((item, i) =>
                      i === index ? { ...item, name: event.target.value } : item,
                    ),
                  })
                }
              />
              <input
                defaultValue={constant.value}
                placeholder="Value"
                onBlur={(event) =>
                  onConfig(peripheral.instance, {
                    constants: peripheral.constants.map((item, i) =>
                      i === index ? { ...item, value: event.target.value } : item,
                    ),
                  })
                }
              />
              <button
                className="icon-btn"
                onClick={() =>
                  onConfig(peripheral.instance, {
                    constants: peripheral.constants.filter((_, i) => i !== index),
                  })
                }
              >
                ×
              </button>
            </div>
          ))}
          <div className="constant-row">
            <input
              placeholder="Name"
              value={draftConstant.name}
              onChange={(event) => setDraftConstant({ ...draftConstant, name: event.target.value })}
            />
            <input
              placeholder="Value"
              value={draftConstant.value}
              onChange={(event) => setDraftConstant({ ...draftConstant, value: event.target.value })}
            />
            <button
              className="btn"
              disabled={!draftConstant.name}
              onClick={() => {
                onConfig(peripheral.instance, {
                  constants: [...peripheral.constants, draftConstant],
                });
                setDraftConstant({ name: '', value: '' });
              }}
            >
              Add
            </button>
          </div>
        </div>
      )}

      {tab === 'dma' && <RouteTab type="dma" />}

      {tab === 'gpio' && (
        <GpioSettingsTable
          pins={dacPins}
          family="STM32F4"
          onPinConfig={onPinConfig}
          onLabel={onLabel}
        />
      )}

      {tab === 'nvic' && <RouteTab type="nvic" />}
    </div>
  );
}
