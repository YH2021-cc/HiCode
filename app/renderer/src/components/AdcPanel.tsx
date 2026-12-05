import { useEffect, useRef, useState } from 'react';
import type { DmaRow, GuiPeripheral, GuiPin, NvicEntry } from '../../../shared/types';
import { ADC_CHANNEL_PINS } from '../../../shared/adc';
import { DMA_DEFAULTS, directionLabel, requestsForInstance } from '../../../shared/dma';
import Dropdown from './Dropdown';
import { requestSpec } from '../../../shared/dma';
import DmaRemapField from './DmaRemapField';
import { groupGlobalIrqs, updateGlobalIrq } from '../../../shared/interrupts';
import GpioSettingsTable from './GpioSettingsTable';

interface AdcChannel {
  channel: string;
  samplingTime: string;
}

interface Props {
  peripheral: GuiPeripheral;
  config?: { mode?: string; params?: Record<string, unknown> };
  pins: GuiPin[];
  availablePeripherals?: string[];
  busy: boolean;
  onPeripheral: (instance: string, mode: string | null, params?: Record<string, unknown>) => void;
  onConfig: (
    instance: string,
    patch: {
      constants?: { name: string; value: string }[];
      irqs?: NvicEntry[];
      dma?: DmaRow[];
    },
  ) => void;
  onAssign: (pin: string, signal: string | null) => void | Promise<void>;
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
  deviceName?: string;
}

const CLOCK_PRESCALERS = [
  { value: 'div2', label: 'PCLK2 divided by 2' },
  { value: 'div4', label: 'PCLK2 divided by 4' },
  { value: 'div6', label: 'PCLK2 divided by 6' },
  { value: 'div8', label: 'PCLK2 divided by 8' },
];

const RESOLUTIONS = [
  { value: '12b', label: '12 bits (15 ADC Clock cycles)' },
  { value: '10b', label: '10 bits (13 ADC Clock cycles)' },
  { value: '8b', label: '8 bits (11 ADC Clock cycles)' },
  { value: '6b', label: '6 bits (9 ADC Clock cycles)' },
];

const ALIGNMENTS = [
  { value: 'right', label: 'Right alignment' },
  { value: 'left', label: 'Left alignment' },
];

const EOC_SELECTIONS = [
  { value: 'single', label: 'EOC flag at the end of single channel conversion' },
  { value: 'sequence', label: 'EOC flag at the end of sequence conversion' },
];

const TRIGGERS_F0 = [
  { value: 'software', label: 'Regular Conversion launched by software' },
  { value: 't1trgo', label: 'Timer 1 TRGO event' },
  { value: 't1cc4', label: 'Timer 1 CC4 event' },
  { value: 't2trgo', label: 'Timer 2 TRGO event' },
  { value: 't3trgo', label: 'Timer 3 TRGO event' },
  { value: 't15trgo', label: 'Timer 15 TRGO event' },
];

const TRIGGERS_ADC3_F4 = [
  { value: 'software', label: 'Regular Conversion launched by software' },
  { value: 't1cc1', label: 'Timer 1 CC1 event' },
  { value: 't1cc3', label: 'Timer 1 CC3 event' },
  { value: 't2cc3', label: 'Timer 2 CC3 event' },
  { value: 't3cc1', label: 'Timer 3 CC1 event' },
  { value: 't4cc2', label: 'Timer 4 CC2 event' },
  { value: 't5cc1', label: 'Timer 5 CC1 event' },
  { value: 't5cc3', label: 'Timer 5 CC3 event' },
  { value: 't8cc1', label: 'Timer 8 CC1 event' },
  { value: 't8trgo', label: 'Timer 8 TRGO event' },
  { value: 'exti11', label: 'EXTI Line 11 event' },
];

const TRIGGERS = [
  { value: 'software', label: 'Regular Conversion launched by software' },
  { value: 't1cc1', label: 'Timer 1 CC1 event' },
  { value: 't1cc2', label: 'Timer 1 CC2 event' },
  { value: 't1cc3', label: 'Timer 1 CC3 event' },
  { value: 't2cc2', label: 'Timer 2 CC2 event' },
  { value: 't2cc3', label: 'Timer 2 CC3 event' },
  { value: 't2cc4', label: 'Timer 2 CC4 event' },
  { value: 't2trgo', label: 'Timer 2 TRGO event' },
  { value: 't3cc1', label: 'Timer 3 CC1 event' },
  { value: 't3trgo', label: 'Timer 3 TRGO event' },
  { value: 't4cc4', label: 'Timer 4 CC4 event' },
  { value: 't5cc1', label: 'Timer 5 CC1 event' },
  { value: 't5cc2', label: 'Timer 5 CC2 event' },
  { value: 't5cc3', label: 'Timer 5 CC3 event' },
  { value: 'exti11', label: 'EXTI Line 11 event' },
];

const EDGES = [
  { value: 'none', label: 'None' },
  { value: 'rising', label: 'Rising edge' },
  { value: 'falling', label: 'Falling edge' },
  { value: 'both', label: 'Both edges' },
];

const SAMPLE_TIMES = [
  { value: '3', label: '3 Cycles' },
  { value: '15', label: '15 Cycles' },
  { value: '28', label: '28 Cycles' },
  { value: '56', label: '56 Cycles' },
  { value: '84', label: '84 Cycles' },
  { value: '112', label: '112 Cycles' },
  { value: '144', label: '144 Cycles' },
  { value: '480', label: '480 Cycles' },
];

const SAMPLE_TIMES_F1 = [
  { value: '1', label: '1.5 Cycles' },
  { value: '2', label: '7.5 Cycles' },
  { value: '3', label: '13.5 Cycles' },
  { value: '4', label: '28.5 Cycles' },
  { value: '5', label: '41.5 Cycles' },
  { value: '6', label: '55.5 Cycles' },
  { value: '7', label: '71.5 Cycles' },
  { value: '8', label: '239.5 Cycles' },
];

const ADC_MODES_F4 = [
  { value: 'independent', label: 'Independent mode' },
  { value: 'dual_regsim_inj', label: 'Dual regular simultaneous + injected simultaneous' },
  { value: 'dual_regsim_alt', label: 'Dual regular simultaneous + alternate trigger' },
  { value: 'dual_inj', label: 'Dual injected simultaneous' },
  { value: 'dual_regsim', label: 'Dual regular simultaneous' },
  { value: 'dual_interl', label: 'Dual interleaved' },
  { value: 'dual_alt', label: 'Dual alternate trigger' },
  { value: 'triple_regsim_inj', label: 'Triple regular simultaneous + injected simultaneous' },
  { value: 'triple_regsim_alt', label: 'Triple regular simultaneous + alternate trigger' },
  { value: 'triple_inj', label: 'Triple injected simultaneous' },
  { value: 'triple_regsim', label: 'Triple regular simultaneous' },
  { value: 'triple_interl', label: 'Triple interleaved' },
  { value: 'triple_alt', label: 'Triple alternate trigger' },
];

const ADC_MODES_F1 = [
  { value: 'independent', label: 'Independent mode' },
  { value: 'reginjec', label: 'Regular + Injected simultaneous' },
  { value: 'regsim_alter', label: 'Regular simultaneous + alternate trigger' },
  { value: 'injec_fast', label: 'Injected simultaneous + fast interleaved' },
  { value: 'injec_slow', label: 'Injected simultaneous + slow interleaved' },
  { value: 'injec', label: 'Injected simultaneous' },
  { value: 'regsim', label: 'Regular simultaneous' },
  { value: 'fast', label: 'Fast interleaved' },
  { value: 'slow', label: 'Slow interleaved' },
  { value: 'alter', label: 'Alternate trigger' },
];

const CHANNELS = [  ...Array.from({ length: 16 }, (_, index) => ({
    value: String(index),
    label: `Channel ${index}`,
  })),
  { value: 'temp', label: 'Temperature Sensor Channel' },
  { value: 'vrefint', label: 'Vrefint Channel' },
  { value: 'vbat', label: 'Vbat Channel' },
];

const DEFAULTS: Record<string, unknown> = {
  commonMode: 'independent',
  dmaAccessMode: 'disabled',
  twoSamplingDelay: '5',
  clockPrescaler: 'div4',
  resolution: '12b',
  dataAlign: 'right',
  scan: false,
  continuous: false,
  discontinuous: false,
  discontinuousCount: 1,
  dmaContinuous: false,
  eocSelection: 'single',
  nbrOfConversion: 1,
  extTrigger: 'software',
  extTriggerEdge: 'none',
  channels: [{ channel: '0', samplingTime: '3' }],
  injectedCount: 0,
  injTrigger: 'software',
  injectedChannel1: '0',
  injectedChannel2: '1',
  injectedSample1: '3',
  injectedSample2: '3',
  injectedChannel3: '2',
  injectedSample3: '3',
  injectedChannel4: '3',
  injectedSample4: '3',
  analogWatchdog: false,
  watchdogLow: 0,
  watchdogHigh: 4095,
  watchdogChannel: '0',
  watchdogMode: 'single',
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

export default function AdcPanel({
  peripheral,
  config,
  pins,
  availablePeripherals,
  busy,
  onPeripheral,
  onConfig,
  onAssign,
  onAssignMany,
  onPinConfig,
  onLabel,
  family,
  deviceName,
}: Props) {
  const [tab, setTab] = useState('params');
  const [selectedDma, setSelectedDma] = useState<string | null>(
    peripheral.dma[0]?.request ?? null,
  );
  const pinSyncRunning = useRef(false);
  const pinSyncQueued = useRef<AdcChannel[] | null>(null);
  const enabled = config?.mode === 'Enabled';
  const params: Record<string, unknown> = { ...DEFAULTS, ...(config?.params ?? {}) };
  const availableExternalChannels = Array.from(
    new Set(
      pins.flatMap((pin) =>
        pin.candidates
          .filter((signal) => signal.startsWith(`${peripheral.instance}_IN`))
          .map((signal) => signal.slice(`${peripheral.instance}_IN`.length))
          .filter((channel) => /^\d+$/.test(channel)),
      ),
    ),
  ).sort((a, b) => Number(a) - Number(b));
  const channelOptions = [
    ...availableExternalChannels.map((channel) => ({
      value: channel,
      label: `Channel ${channel}`,
    })),
    ...(peripheral.instance === 'ADC1'
      ? [
          { value: 'temp', label: 'Temperature Sensor Channel' },
          { value: 'vrefint', label: 'Vrefint Channel' },
          ...(family?.startsWith('STM32F1') ? [] : [{ value: 'vbat', label: 'Vbat Channel' }]),
        ]
      : []),
  ];
  const channelPin = (channel: string) =>
    pins.find((pin) => pin.candidates.includes(`${peripheral.instance}_IN${channel}`))?.name;
  const maxConversions = Math.max(1, availableExternalChannels.length || 16);
  const conversionCount = Math.max(1, Math.min(maxConversions, Number(params.nbrOfConversion) || 1));
  const rawChannels = Array.isArray(params.channels)
    ? (params.channels as AdcChannel[])
    : [];
  const channels = Array.from(
    { length: conversionCount },
    (_, index) => rawChannels[index] ?? { channel: String(index), samplingTime: '3' },
  );
  const [draftConstant, setDraftConstant] = useState({ name: '', value: '' });

  const setValue = (key: string, value: unknown) =>
    onPeripheral(peripheral.instance, 'Enabled', { [key]: value });
  const timerAvailable = (name: string) =>
    !availablePeripherals || availablePeripherals.includes(name);
  const f1 = Boolean(family?.startsWith('STM32F1'));
  const isF0 = Boolean(family?.startsWith('STM32F0'));
  const hasAdc2 = timerAvailable('ADC2');
  const hasAdc3 = timerAvailable('ADC3');
  const f4AdcModes = ADC_MODES_F4.filter((mode) => mode.value === 'independent' || (mode.value.startsWith('dual') ? hasAdc2 : hasAdc2 && hasAdc3));
  const triggerOptions = isF0
    ? TRIGGERS_F0
    : !f1
    ? (peripheral.instance === 'ADC3' ? TRIGGERS_ADC3_F4 : TRIGGERS)
    : peripheral.instance === 'ADC3'
      ? [
          { value: 'software', label: 'Regular Conversion launched by software' },
          ...(timerAvailable('TIM3') ? [{ value: 't3cc1', label: 'Timer 3 CC1 event' }] : []),
          ...(timerAvailable('TIM2') ? [{ value: 't2cc3', label: 'Timer 2 CC3 event' }] : []),
          ...(timerAvailable('TIM8')
            ? [
                { value: 't8cc1', label: 'Timer 8 CC1 event' },
                { value: 't8trgo', label: 'Timer 8 TRGO event' },
              ]
            : []),
          ...(timerAvailable('TIM5')
            ? [
                { value: 't5cc1', label: 'Timer 5 CC1 event' },
                { value: 't5cc3', label: 'Timer 5 CC3 event' },
              ]
            : []),
        ]
      : [
          { value: 'software', label: 'Regular Conversion launched by software' },
          ...(timerAvailable('TIM1')
            ? [
                { value: 't1cc1', label: 'Timer 1 CC1 event' },
                { value: 't1cc2', label: 'Timer 1 CC2 event' },
                { value: 't1cc3', label: 'Timer 1 CC3 event' },
              ]
            : []),
          ...(timerAvailable('TIM2') ? [{ value: 't2cc2', label: 'Timer 2 CC2 event' }] : []),
          ...(timerAvailable('TIM3') ? [{ value: 't3trgo', label: 'Timer 3 TRGO event' }] : []),
          ...(timerAvailable('TIM4') ? [{ value: 't4cc4', label: 'Timer 4 CC4 event' }] : []),
          { value: 'exti11', label: 'EXTI Line 11 event' },
        ];
  const setNumber = (key: string, value: string, min: number, max: number) => {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return;
    setValue(key, Math.min(max, Math.max(min, Math.trunc(parsed))));
  };

  const setChannels = (next: AdcChannel[]) => setValue('channels', next);

  const syncChannelPins = async (list: AdcChannel[]) => {
    if (pinSyncRunning.current) {
      pinSyncQueued.current = list;
      return;
    }
    pinSyncRunning.current = true;
    try {
      const desired = new Map<string, string>();
      for (const item of list) {
        const pinName = channelPin(item.channel);
        if (pinName) desired.set(pinName, `${peripheral.instance}_IN${item.channel}`);
      }

      const entries: { pin: string; signal: string | null }[] = [];
      for (const pin of pins) {
        if (
          pin.signal?.startsWith(`${peripheral.instance}_IN`) &&
          pin.signal !== desired.get(pin.name)
        ) {
          entries.push({ pin: pin.name, signal: null });
        }
      }

      for (const [pinName, signal] of desired) {
        entries.push({ pin: pinName, signal });
      }

      if (entries.length > 0) await onAssignMany(entries);
    } finally {
      pinSyncRunning.current = false;
      const queued = pinSyncQueued.current;
      pinSyncQueued.current = null;
      if (queued) void syncChannelPins(queued);
    }
  };

  useEffect(() => {
    if (enabled) void syncChannelPins(channels);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, channels.map((item) => item.channel).join(',')]);

  const dmaSpec = requestsForInstance(peripheral.instance, family, peripheral.dmaControllers)[0];
  const addDma = () => {
    if (!dmaSpec) return;
    const used = new Set(peripheral.dma.map((row) => row.stream));
    const stream = dmaSpec.streams.find((item) => !used.has(item)) ?? dmaSpec.streams[0]!;
    const row: DmaRow = {
      request: dmaSpec.request,
      stream,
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

  const removeDma = (request: string) => {
    onConfig(peripheral.instance, {
      dma: peripheral.dma.filter((row) => row.request !== request),
    });
  };

  const adcPins = pins.filter((pin) =>
    pin.signal?.startsWith(`${peripheral.instance}_IN`),
  );
  const selectedDmaRow =
    peripheral.dma.find((row) => row.request === selectedDma) ?? null;

  useEffect(() => {
    if (!selectedDmaRow && peripheral.dma.length > 0) {
      setSelectedDma(peripheral.dma[0]!.request);
    }
  }, [peripheral.dma.length, selectedDmaRow]);

  const adcIrq = family?.startsWith('STM32F1')
    ? peripheral.instance === 'ADC3'
      ? 'ADC3_IRQn'
      : deviceName?.startsWith('STM32F100')
        ? 'ADC1_IRQn'
        : 'ADC1_2_IRQn'
    : 'ADC_IRQn';
  const irqs = (() => {
    const rows = groupGlobalIrqs(peripheral.irqs, peripheral.instance);
    if (!rows.some((row) => row.irq === adcIrq)) {
      rows.unshift({ name: `${peripheral.instance} global interrupt`, irq: adcIrq, enabled: false, preempt: 0, sub: 0 });
    }
    return rows;
  })();

  const updateIrq = (irq: NvicEntry, patch: Partial<NvicEntry>) => {
    onConfig(peripheral.instance, { irqs: updateGlobalIrq(peripheral.irqs, irq.irq, patch) });
  };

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
            onChange={(event) => {
              const next = event.target.checked;
              onPeripheral(peripheral.instance, next ? 'Enabled' : null, { ...params });
              if (next) void syncChannelPins(channels);
              else void syncChannelPins([]);
            }}
          />
          <span>Enable ADC</span>
        </label>
      </div>

      {tab === 'params' && (
        <div className="adc-params">
          {!isF0 && (
            <>
              <div className="adc-group-title">ADC_Common_Settings</div>
              <div className="watchdog-row">
                <span className="uart-label">Mode</span>
                <Dropdown
                  value={String(params.commonMode)}
                  options={family?.startsWith('STM32F1') ? ADC_MODES_F1 : f4AdcModes}
                  disabled={!enabled}
                  onChange={(value) => setValue('commonMode', value)}
                />
              </div>
              <div className="watchdog-row">
                <span className="uart-label">Clock Prescaler</span>
                <Dropdown
                  value={String(params.clockPrescaler)}
                  options={CLOCK_PRESCALERS}
                  disabled={!enabled}
                  onChange={(value) => setValue('clockPrescaler', value)}
                />
              </div>
            </>
          )}

          {!family?.startsWith('STM32F1') && !isF0 && (
            <>
              <div className="watchdog-row">
                <span className="uart-label">DMA Access Mode</span>
                <Dropdown
                  value={String(params.dmaAccessMode)}
                  options={[
                    { value: 'disabled', label: 'Disabled' },
                    { value: 'mode1', label: 'DMA mode 1' },
                    { value: 'mode2', label: 'DMA mode 2' },
                    { value: 'mode3', label: 'DMA mode 3' },
                  ]}
                  disabled={!enabled}
                  onChange={(value) => setValue('dmaAccessMode', value)}
                />
              </div>
              <div className="watchdog-row">
                <span className="uart-label">Two Sampling Delay</span>
                <Dropdown
                  value={String(params.twoSamplingDelay)}
                  options={['5','6','7','8','9','10','11','12','13','14','15','16','17','18','19','20'].map((v) => ({ value: v, label: v + ' Cycles' }))}
                  disabled={!enabled}
                  onChange={(value) => setValue('twoSamplingDelay', value)}
                />
              </div>
            </>
          )}

          <div className="adc-group-title">ADC_Settings</div>
          {!family?.startsWith('STM32F1') && (
            <div className="watchdog-row">
              <span className="uart-label">Resolution</span>
              <Dropdown
                value={String(params.resolution)}
                options={RESOLUTIONS}
                disabled={!enabled}
                onChange={(value) => setValue('resolution', value)}
              />
            </div>
          )}
          <div className="watchdog-row">
            <span className="uart-label">Data Alignment</span>
            <Dropdown
              value={String(params.dataAlign)}
              options={ALIGNMENTS}
              disabled={!enabled}
              onChange={(value) => setValue('dataAlign', value)}
            />
          </div>
          {isF0 ? (
            <div className="watchdog-row">
              <span className="uart-label">Scan Direction</span>
              <Dropdown
                value={String(params.scanDirection ?? 'upward')}
                options={[
                  { value: 'upward', label: 'Upward' },
                  { value: 'backward', label: 'Backward' },
                ]}
                disabled={!enabled}
                onChange={(value) => setValue('scanDirection', value)}
              />
            </div>
          ) : (
            <div className="watchdog-row">
              <span className="uart-label">Scan Conversion Mode</span>
              <div className="uart-control">
                <input
                  type="checkbox"
                  checked={Boolean(params.scan)}
                  disabled={!enabled}
                  onChange={(event) => setValue('scan', event.target.checked)}
                />
              </div>
            </div>
          )}
          <div className="watchdog-row">
            <span className="uart-label">Continuous Conversion Mode</span>
            <div className="uart-control">
              <input
                type="checkbox"
                checked={Boolean(params.continuous)}
                disabled={!enabled}
                onChange={(event) => setValue('continuous', event.target.checked)}
              />
            </div>
          </div>
          {!isF0 && (
            <>
          <div className="watchdog-row">
            <span className="uart-label">Discontinuous Conversion Mode</span>
            <div className="uart-control">
              <input
                type="checkbox"
                checked={Boolean(params.discontinuous)}
                disabled={!enabled}
                onChange={(event) => setValue('discontinuous', event.target.checked)}
              />
            </div>
          </div>
          {Boolean(params.discontinuous) && (
            <div className="watchdog-row">
              <span className="uart-label">Discontinuous Channel Count</span>
              <div className="uart-control">
                <input
                  type="text"
                  inputMode="numeric"
                  value={Number(params.discontinuousCount)}
                  disabled={!enabled}
                  onChange={(event) =>
                    setValue('discontinuousCount', Math.max(1, Math.min(8, Number(event.target.value) || 1)))
                  }
                />
              </div>
            </div>
          )}
            </>
          )}
          {!family?.startsWith('STM32F1') && !isF0 && (
            <>
          <div className="watchdog-row">
            <span className="uart-label">DMA Continuous Requests</span>
            <div className="uart-control">
              <input
                type="checkbox"
                checked={Boolean(params.dmaContinuous)}
                disabled={!enabled}
                onChange={(event) => setValue('dmaContinuous', event.target.checked)}
              />
            </div>
          </div>
          <div className="watchdog-row">
            <span className="uart-label">End Of Conversion Selection</span>
            <Dropdown
              value={String(params.eocSelection)}
              options={EOC_SELECTIONS}
              disabled={!enabled}
              onChange={(value) => setValue('eocSelection', value)}
            />
          </div>
            </>
          )}

          <div className="adc-group-title">ADC_Regular_ConversionMode</div>
          {!isF0 && (
          <div className="watchdog-row">
            <span className="uart-label">Number Of Conversion</span>
            <div className="uart-control">
              <input
                type="text"
                inputMode="numeric"
                value={Number(params.nbrOfConversion) || 1}
                disabled={!enabled}
                onChange={(event) => {
                  const count = Math.max(1, Math.min(maxConversions, Number(event.target.value) || 1));
                  const next = Array.from({ length: count }, (_, index) =>
                    channels[index] ?? { channel: String(index), samplingTime: '3' },
                  );
                  setValue('nbrOfConversion', count);
                  setChannels(next);
                  void syncChannelPins(next);
                }}
              />
            </div>
          </div>
          )}
          <div className="watchdog-row">
            <span className="uart-label">External Trigger Conversion Source</span>
            <Dropdown
              value={String(params.extTrigger)}
              options={triggerOptions}
              disabled={!enabled}
              onChange={(value) => setValue('extTrigger', value)}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label">External Trigger Conversion Edge</span>
            <Dropdown
              value={String(params.extTriggerEdge)}
              options={EDGES}
              disabled={!enabled}
              onChange={(value) => setValue('extTriggerEdge', value)}
            />
          </div>
          {channels.map((channel, index) => (
            <div className="adc-rank" key={`rank-${index}`}>
              <div className="adc-rank-title">Rank {index + 1}</div>
              <div className="watchdog-row">
                <span className="uart-label">Channel</span>
                <Dropdown
                  value={channel.channel}
                  options={channelOptions}
                  disabled={!enabled}
                  onChange={(value) => {
                    const next = channels.map((item, i) =>
                      i === index ? { ...item, channel: value } : item,
                    );
                    setChannels(next);
                    void syncChannelPins(next);
                  }}
                />
              </div>
              <div className="watchdog-row">
                <span className="uart-label">Sampling Time</span>
                <Dropdown
                  value={channel.samplingTime}
                  options={
                    family?.startsWith('STM32F1') || family?.startsWith('STM32F0') ? SAMPLE_TIMES_F1 : SAMPLE_TIMES
                  }
                  disabled={!enabled}
                  onChange={(value) => {
                    const next = channels.map((item, i) =>
                      i === index ? { ...item, samplingTime: value } : item,
                    );
                    setChannels(next);
                  }}
                />
              </div>
            </div>
          ))}

          <div className={isF0 ? 'f0-hidden' : ''}>
          <div className="adc-group-title">ADC_Injected_ConversionMode</div>
          <div className="watchdog-row">
            <span className="uart-label">Number Of Conversions</span>
            <div className="uart-control">
              <input
                type="text"
                inputMode="numeric"
                value={Number(params.injectedCount) || 0}
                disabled={!enabled}
                onChange={(event) => setValue('injectedCount', Math.max(0, Math.min(4, Number(event.target.value) || 0)))}
              />
            </div>
          </div>

          {Number(params.injectedCount) > 0 && (
            <>
            <div className="watchdog-row">
              <span className="uart-label">Injected Trigger</span>
              <Dropdown
                value={String(params.injTrigger)}
                options={
                  peripheral.instance === 'ADC3'
                    ? [
                        { value: 'software', label: 'Software' },
                        { value: 't1trgo', label: 'Timer 1 TRGO' },
                        { value: 't1cc4', label: 'Timer 1 CC4' },
                        { value: 't4cc3', label: 'Timer 4 CC3' },
                        { value: 't8cc2', label: 'Timer 8 CC2' },
                        { value: 't8cc4', label: 'Timer 8 CC4' },
                        { value: 't5trgo', label: 'Timer 5 TRGO' },
                        { value: 't5cc4', label: 'Timer 5 CC4' },
                        { value: 'exti15', label: 'EXTI Line 15' },
                      ]
                    : [
                        { value: 'software', label: 'Software' },
                        { value: 't1trgo', label: 'Timer 1 TRGO' },
                        { value: 't1cc4', label: 'Timer 1 CC4' },
                        { value: 't2trgo', label: 'Timer 2 TRGO' },
                        { value: 't2cc1', label: 'Timer 2 CC1' },
                        { value: 't3cc4', label: 'Timer 3 CC4' },
                        { value: 't4trgo', label: 'Timer 4 TRGO' },
                        { value: 'exti15', label: 'EXTI Line 15' },
                      ]
                }
                disabled={!enabled}
                onChange={(value) => setValue('injTrigger', value)}
              />
            </div>
            <div className="watchdog-row">
              <span className="uart-label">Injected Channel 1</span>
              <Dropdown
                value={String(params.injectedChannel1)}
                options={channelOptions}
                disabled={!enabled}
                onChange={(value) => setValue('injectedChannel1', value)}
              />
            </div>
            <div className="watchdog-row">
              <span className="uart-label">Injected Sampling Time 1</span>
              <Dropdown
                value={String(params.injectedSample1)}
                options={
                  family?.startsWith('STM32F1') || family?.startsWith('STM32F0') ? SAMPLE_TIMES_F1 : SAMPLE_TIMES
                }
                disabled={!enabled}
                onChange={(value) => setValue('injectedSample1', value)}
              />
            </div>
            </>
          )}
          {Number(params.injectedCount) > 1 && (
            <>
            <div className="watchdog-row">
              <span className="uart-label">Injected Channel 2</span>
              <Dropdown
                value={String(params.injectedChannel2)}
                options={channelOptions}
                disabled={!enabled}
                onChange={(value) => setValue('injectedChannel2', value)}
              />
            </div>
            <div className="watchdog-row">
              <span className="uart-label">Injected Sampling Time 2</span>
              <Dropdown
                value={String(params.injectedSample2)}
                options={
                  family?.startsWith('STM32F1') || family?.startsWith('STM32F0') ? SAMPLE_TIMES_F1 : SAMPLE_TIMES
                }
                disabled={!enabled}
                onChange={(value) => setValue('injectedSample2', value)}
              />
            </div>
            </>
          )}

          {Number(params.injectedCount) > 2 && (
            <>
            <div className="watchdog-row">
              <span className="uart-label">Injected Channel 3</span>
              <Dropdown
                value={String(params.injectedChannel3)}
                options={channelOptions}
                disabled={!enabled}
                onChange={(value) => setValue('injectedChannel3', value)}
              />
            </div>
            <div className="watchdog-row">
              <span className="uart-label">Injected Sampling Time 3</span>
              <Dropdown
                value={String(params.injectedSample3)}
                options={family?.startsWith('STM32F1') || family?.startsWith('STM32F0') ? SAMPLE_TIMES_F1 : SAMPLE_TIMES}
                disabled={!enabled}
                onChange={(value) => setValue('injectedSample3', value)}
              />
            </div>
            </>
          )}
          {Number(params.injectedCount) > 3 && (
            <>
            <div className="watchdog-row">
              <span className="uart-label">Injected Channel 4</span>
              <Dropdown
                value={String(params.injectedChannel4)}
                options={channelOptions}
                disabled={!enabled}
                onChange={(value) => setValue('injectedChannel4', value)}
              />
            </div>
            <div className="watchdog-row">
              <span className="uart-label">Injected Sampling Time 4</span>
              <Dropdown
                value={String(params.injectedSample4)}
                options={family?.startsWith('STM32F1') || family?.startsWith('STM32F0') ? SAMPLE_TIMES_F1 : SAMPLE_TIMES}
                disabled={!enabled}
                onChange={(value) => setValue('injectedSample4', value)}
              />
            </div>
            </>
          )}

          </div>
          <div className="adc-group-title">WatchDog</div>
          <div className="watchdog-row">
            <span className="uart-label">Enable Analog WatchDog Mode</span>
            <div className="uart-control">
              <input
                type="checkbox"
                checked={Boolean(params.analogWatchdog)}
                disabled={!enabled}
                onChange={(event) => setValue('analogWatchdog', event.target.checked)}
              />
            </div>
          </div>
          {Boolean(params.analogWatchdog) && (
            <>
              <div className="watchdog-row">
                <span className="uart-label">Watchdog Mode</span>
                <Dropdown
                  value={String(params.watchdogMode)}
                  options={
                    isF0
                      ? [
                          { value: 'single', label: 'Single regular channel' },
                          { value: 'allRegular', label: 'All regular channels' },
                        ]
                      : [
                          { value: 'single', label: 'Single regular channel' },
                          { value: 'singleInjected', label: 'Single injected channel' },
                          { value: 'allRegular', label: 'All regular channels' },
                          { value: 'allInjected', label: 'All injected channels' },
                          { value: 'all', label: 'All regular + injected' },
                        ]
                  }
                  disabled={!enabled}
                  onChange={(value) => setValue('watchdogMode', value)}
                />
              </div>
              {params.watchdogMode !== 'allRegular' &&
                params.watchdogMode !== 'allInjected' &&
                params.watchdogMode !== 'all' && (
              <div className="watchdog-row">
                <span className="uart-label">Watchdog Channel</span>
                <Dropdown
                  value={String(params.watchdogChannel)}
                  options={channelOptions}
                  disabled={!enabled}
                  onChange={(value) => setValue('watchdogChannel', value)}
                />
              </div>
                )}
              <div className="watchdog-row">
                <span className="uart-label">Watchdog Low Threshold</span>
                <div className="uart-control">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={Number(params.watchdogLow)}
                    disabled={!enabled}
                    onChange={(event) => setNumber('watchdogLow', event.target.value, 0, 4095)}
                  />
                </div>
              </div>
              <div className="watchdog-row">
                <span className="uart-label">Watchdog High Threshold</span>
                <div className="uart-control">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={Number(params.watchdogHigh)}
                    disabled={!enabled}
                    onChange={(event) => setNumber('watchdogHigh', event.target.value, 0, 4095)}
                  />
                </div>
              </div>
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
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M4 7h16M9 7V5h6v2M6 7l1 14h10l1-14M10 11v6M14 11v6"/></svg>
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
                onChange={(event) => updateIrq(irq, { enabled: event.target.checked })}
              />
              <input
                type="text"
                value={irq.preempt}
                disabled={busy || !enabled}
                onChange={(event) => updateIrq(irq, { preempt: Number(event.target.value) })}
              />
              <input
                type="text"
                value={irq.sub}
                disabled={busy || !enabled}
                onChange={(event) => updateIrq(irq, { sub: Number(event.target.value) })}
              />
            </div>
          ))}
        </div>
      )}

      {tab === 'dma' && (
        <>
          <div className={`dma-table ${family?.startsWith('STM32F1') ? 'dma-f1' : 'dma-f4'}`}>
            <div className="dma-head dma-head-row">
              <span>DMA Request</span>
              <span>{family?.startsWith('STM32F1') ? 'Channel' : 'Stream'}</span>
              {!family?.startsWith('STM32F1') && <span>Channel</span>}
              <span>Direction</span>
              <span>Priority</span>
              <span />
            </div>
            {peripheral.dma.map((row) => (
              <div
                className={`dma-row ${selectedDma === row.request ? 'selected' : ''}`}
                key={row.request}
                onClick={() => setSelectedDma(row.request)}
              >
                <span className="dma-cell">{row.request}</span>
                <Dropdown
                  value={row.stream}
                  options={(dmaSpec?.streams ?? [row.stream]).map((stream) => ({
                    value: stream,
                    label: stream,
                  }))}
                  disabled={busy || !enabled}
                  onChange={(stream) => updateDma(row.request, { stream })}
                />
                {!family?.startsWith('STM32F1') && (
                  <span className="dma-cell">CH{requestSpec(row.request, family)?.channel ?? row.channel ?? 0}</span>
                )}
                <span className="dma-cell">{directionLabel(row.direction)}</span>
                <Dropdown
                  value={row.priority}
                  options={[
                    { value: 'low', label: 'Low' },
                    { value: 'medium', label: 'Medium' },
                    { value: 'high', label: 'High' },
                    { value: 'veryhigh', label: 'Very High' },
                  ]}
                  context="dma-priority"
                  disabled={busy || !enabled}
                  onChange={(priority) => updateDma(row.request, { priority })}
                />
                <button
                  className="icon-btn"
                  disabled={busy || !enabled}
                  onClick={(event) => {
                    event.stopPropagation();
                    removeDma(row.request);
                    if (selectedDma === row.request) setSelectedDma(null);
                  }}
                >
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M4 7h16M9 7V5h6v2M6 7l1 14h10l1-14M10 11v6M14 11v6"/></svg>
                </button>
              </div>
            ))}
          </div>
          <div className="form-actions">
            <button
              className="btn"
              disabled={busy || !enabled || !dmaSpec || peripheral.dma.length > 0}
              onClick={addDma}
            >
              Add
            </button>
            <button
              className="btn"
              disabled={busy || !enabled || peripheral.dma.length === 0}
              onClick={() => {
                onConfig(peripheral.instance, { dma: [] });
                setSelectedDma(null);
              }}
            >
              Delete
            </button>
          </div>

          {selectedDmaRow && (
            <div className="dma-settings">
              <div className="dma-settings-title">DMA Request Settings</div>
              <DmaRemapField row={selectedDmaRow} family={family} busy={busy} enabled={enabled} onChange={(patch) => updateDma(selectedDmaRow.request, patch)} />
              {!family?.startsWith('STM32F1') && !family?.startsWith('STM32F0') && (
                <div className="dma-settings-row">
                  <span>Buffer Size</span>
                  <input
                    type="number"
                    min={1}
                    max={65535}
                    value={selectedDmaRow.bufferSize ?? ''}
                    placeholder="默认"
                    disabled={busy || !enabled}
                    onChange={(event) => updateDma(selectedDmaRow.request, { bufferSize: Math.max(1, Math.min(65535, Number(event.target.value) || 1)) })}
                  />
                  <span />
                </div>
              )}

              <div className="dma-settings-row">
                <span>Mode</span>
                <div className="dma-span2">
                  <Dropdown
                    value={selectedDmaRow.mode ?? DMA_DEFAULTS.mode}
                    options={[
                      { value: 'normal', label: 'Normal' },
                      { value: 'circular', label: 'Circular' },
                    ]}
                    disabled={busy || !enabled}
                    onChange={(mode) => updateDma(selectedDmaRow.request, { mode })}
                  />
                </div>
              </div>

              <div className="dma-settings-row">
                <span>Increment Address</span>
                <label className="dma-check">
                  <span>Peripheral</span>
                  <input
                    type="checkbox"
                    checked={selectedDmaRow.periphInc ?? DMA_DEFAULTS.periphInc}
                    disabled={busy || !enabled}
                    onChange={(event) =>
                      updateDma(selectedDmaRow.request, { periphInc: event.target.checked })
                    }
                  />
                </label>
                <label className="dma-check">
                  <span>Memory</span>
                  <input
                    type="checkbox"
                    checked={selectedDmaRow.memInc ?? DMA_DEFAULTS.memInc}
                    disabled={busy || !enabled}
                    onChange={(event) =>
                      updateDma(selectedDmaRow.request, { memInc: event.target.checked })
                    }
                  />
                </label>
              </div>

              <div className="dma-settings-row">
                <span>Data Width</span>
                <div className="dma-field">
                  <span className="dma-field-label">Peripheral</span>
                  <Dropdown
                    value={selectedDmaRow.periphDataWidth ?? DMA_DEFAULTS.periphDataWidth}
                    options={DMA_WIDTHS}
                    disabled={busy || !enabled}
                    onChange={(value) =>
                      updateDma(selectedDmaRow.request, { periphDataWidth: value })
                    }
                  />
                </div>
                <div className="dma-field">
                  <span className="dma-field-label">Memory</span>
                  <Dropdown
                    value={selectedDmaRow.memDataWidth ?? DMA_DEFAULTS.memDataWidth}
                    options={DMA_WIDTHS}
                    disabled={busy || !enabled}
                    onChange={(value) =>
                      updateDma(selectedDmaRow.request, { memDataWidth: value })
                    }
                  />
                </div>
              </div>

              {!family?.startsWith('STM32F1') && (
                <>
                  <div className="dma-settings-row">
                    <span>Use Fifo</span>
                    <input
                      type="checkbox"
                      checked={selectedDmaRow.useFifo ?? DMA_DEFAULTS.useFifo}
                      disabled={busy || !enabled}
                      onChange={(event) =>
                        updateDma(
                          selectedDmaRow.request,
                          event.target.checked
                            ? { useFifo: true }
                            : {
                                useFifo: false,
                                fifoThreshold: 'full',
                                periphBurst: 'single',
                                memBurst: 'single',
                              },
                        )
                      }
                    />
                    <span />
                  </div>

                  <div className="dma-settings-row">
                    <span>FIFO Threshold</span>
                    <div className="dma-span2">
                      <Dropdown
                        value={selectedDmaRow.fifoThreshold ?? DMA_DEFAULTS.fifoThreshold}
                        options={DMA_THRESHOLDS}
                        disabled={busy || !enabled || !selectedDmaRow.useFifo}
                        onChange={(value) =>
                          updateDma(selectedDmaRow.request, { fifoThreshold: value })
                        }
                      />
                    </div>
                  </div>

                  <div className="dma-settings-row">
                    <span>Burst Size</span>
                    <div className="dma-field">
                      <span className="dma-field-label">Peripheral</span>
                      <Dropdown
                        value={selectedDmaRow.periphBurst ?? DMA_DEFAULTS.periphBurst}
                        options={DMA_BURSTS}
                        disabled={busy || !enabled || !selectedDmaRow.useFifo}
                        onChange={(value) =>
                          updateDma(selectedDmaRow.request, { periphBurst: value })
                        }
                      />
                    </div>
                    <div className="dma-field">
                      <span className="dma-field-label">Memory</span>
                      <Dropdown
                        value={selectedDmaRow.memBurst ?? DMA_DEFAULTS.memBurst}
                        options={DMA_BURSTS}
                        disabled={busy || !enabled || !selectedDmaRow.useFifo}
                        onChange={(value) =>
                          updateDma(selectedDmaRow.request, { memBurst: value })
                        }
                      />
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </>
      )}

      {tab === 'gpio' && (
        <GpioSettingsTable
          pins={adcPins}
          family={family ?? 'STM32F4'}
          onPinConfig={onPinConfig}
          onLabel={onLabel}
        />
      )}
    </div>
  );
}

