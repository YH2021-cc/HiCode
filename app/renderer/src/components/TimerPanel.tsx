import { useEffect, useRef, useState } from 'react';
import type { DmaRow, GuiPeripheral, GuiPin, NvicEntry } from '../../../shared/types';
import { INTERRUPT_SOURCES } from '../../../shared/interrupts';
import {
  DMA_DEFAULTS,
  F1_TIM67_REMAP_REQUESTS,
  directionLabel,
  requestSpec,
  requestsForInstance,
} from '../../../shared/dma';
import Dropdown from './Dropdown';
import GpioSettingsTable from './GpioSettingsTable';
import DmaSettings from './DmaSettings';

interface Props {
  id: string;
  config?: { mode?: string; params?: Record<string, unknown> };
  family?: string;
  chip?: string;
  dacRemap?: boolean;
  flashKB?: number;
  peripheral?: GuiPeripheral;
  pins?: GuiPin[];
  onPeripheral: (instance: string, mode: string | null, params?: Record<string, unknown>) => void;
  onConfig?: (instance: string, patch: { dma?: DmaRow[]; irqs?: NvicEntry[] }) => void | Promise<void>;
  onAssignMany?: (entries: { pin: string; signal: string | null }[]) => void | Promise<void>;
  onPinConfig?: (
    pin: string,
    patch: {
      init?: 'low' | 'high';
      pull?: 'none' | 'up' | 'down';
      speed?: 'low' | 'medium' | 'high' | 'veryhigh';
      otype?: 'pushpull' | 'opendrain';
    },
  ) => void;
  onLabel?: (pin: string, label: string) => void;
}

type TimerKind = 'advanced' | 'general' | 'basic';

const TIMER_INFO: Record<string, { kind: TimerKind; channels: number }> = {
  TIM1: { kind: 'advanced', channels: 4 },
  TIM2: { kind: 'general', channels: 4 },
  TIM3: { kind: 'general', channels: 4 },
  TIM4: { kind: 'general', channels: 4 },
  TIM5: { kind: 'general', channels: 4 },
  TIM6: { kind: 'basic', channels: 0 },
  TIM7: { kind: 'basic', channels: 0 },
  TIM8: { kind: 'advanced', channels: 4 },
  TIM9: { kind: 'general', channels: 2 },
  TIM10: { kind: 'general', channels: 1 },
  TIM11: { kind: 'general', channels: 1 },
  TIM12: { kind: 'general', channels: 2 },
  TIM13: { kind: 'general', channels: 1 },
  TIM14: { kind: 'general', channels: 1 },
  TIM15: { kind: 'advanced', channels: 2 },
  TIM16: { kind: 'advanced', channels: 1 },
  TIM17: { kind: 'advanced', channels: 1 },
};

export const timerInfo = (id: string) => TIMER_INFO[id] ?? { kind: 'general' as const, channels: 4 };

const DEFAULTS: Record<string, unknown> = {
  clockSource: 'internal',
  encoderMode: 'disable',
  prescaler: 0,
  counterMode: 'up',
  counterPeriod: 0,
  clockDivision: '1',
  autoReloadPreload: false,
  onePulse: false,
  triggerOutput: 'reset',
  masterSlaveMode: 'disable',
  slaveMode: 'disable',
  triggerSource: 'disable',
  etrPolarity: 'noninverted',
  etrPrescaler: 'div1',
  etrFilter: 0,
  repetitionCounter: 0,
  breakEnable: false,
  breakPolarity: 'low',
  breakFilter: 0,
  ossr: false,
  ossi: false,
  deadTime: 0,
  automaticOutput: false,
  updateInterrupt: false,
  updatePreempt: 0,
  updateSub: 0,
  ch1Mode: 'disable',
  ch1Pulse: 0,
  ch1Polarity: 'high',
  ch1Preload: false,
  ch1FastMode: false,
  ch1IdleState: 'reset',
  ch1Complementary: false,
  ch1PolarityN: 'high',
  ch1IdleStateN: 'reset',
  ch1Compare: 'pwm1',
  ch1InputPrescaler: 'div1',
  ch1InputFilter: 0,
  ch1InputSelection: 'direct',
  ch2Mode: 'disable',
  ch2Pulse: 0,
  ch2Polarity: 'high',
  ch2Preload: false,
  ch2FastMode: false,
  ch2IdleState: 'reset',
  ch2Complementary: false,
  ch2PolarityN: 'high',
  ch2IdleStateN: 'reset',
  ch2Compare: 'pwm1',
  ch2InputPrescaler: 'div1',
  ch2InputFilter: 0,
  ch2InputSelection: 'direct',
  ch3Mode: 'disable',
  ch3Pulse: 0,
  ch3Polarity: 'high',
  ch3Preload: false,
  ch3FastMode: false,
  ch3IdleState: 'reset',
  ch3Complementary: false,
  ch3PolarityN: 'high',
  ch3IdleStateN: 'reset',
  ch3Compare: 'pwm1',
  ch3InputPrescaler: 'div1',
  ch3InputFilter: 0,
  ch3InputSelection: 'direct',
  ch4Mode: 'disable',
  ch4Pulse: 0,
  ch4Polarity: 'high',
  ch4Preload: false,
  ch4FastMode: false,
  ch4IdleState: 'reset',
  ch4Complementary: false,
  ch4PolarityN: 'high',
  ch4IdleStateN: 'reset',
  ch4Compare: 'pwm1',
  ch4InputPrescaler: 'div1',
  ch4InputFilter: 0,
  ch4InputSelection: 'direct',
};

export default function TimerPanel({
  id,
  config,
  family,
  chip,
  dacRemap,
  flashKB,
  peripheral,
  pins = [],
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
  const { kind, channels } = timerInfo(id);
  const dmaCapable = /^TIM[1-8]$/.test(id);
  const dmaRows = peripheral?.dma ?? [];
  const selectedDmaRow = dmaRows[selectedDma];
  const f1Family = Boolean(family?.startsWith('STM32F1'));
  const legacyDma = f1Family || family?.startsWith('STM32F0') === true;
  const isF0 = Boolean(family?.startsWith('STM32F0'));
  const f100 = f1Family && Boolean(chip?.startsWith('STM32F100'));
  const f1Xl = f1Family && !f100 && Number(flashKB) > 512 && !/^STM32F10[57]/.test(chip ?? '');
  const advanced = id === 'TIM1' || id === 'TIM8';
  const supportsEncoder = ['TIM1', 'TIM2', 'TIM3', 'TIM4', 'TIM5', 'TIM8'].includes(id);
  const advancedIrq = (kind: 'BRK' | 'UP' | 'TRG_COM') => {
    if (!advanced) return '';
    if (isF0 && id === 'TIM1') return 'TIM1_BRK_UP_TRG_COM_IRQn';
    const n =
      kind === 'BRK'
        ? id === 'TIM1'
          ? 9
          : 12
        : kind === 'UP'
          ? id === 'TIM1'
            ? 10
            : 13
          : id === 'TIM1'
            ? 11
            : 14;
    const f100n = kind === 'BRK' ? 15 : kind === 'UP' ? 16 : 17;
    if (f100 && id === 'TIM1') return `${id}_${kind}_TIM${f100n}_IRQn`;
    if (f1Xl) return `${id}_${kind}_TIM${n}_IRQn`;
    if (f1Family) return `${id}_${kind}_IRQn`;
    return `${id}_${kind}_TIM${n}_IRQn`;
  };
  const sharedTimerIrq = (instance: string) => {
    if (isF0) return instance === 'TIM6' ? 'TIM6_DAC_IRQn' : `${instance}_IRQn`;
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
  const timerIrq = advanced
    ? advancedIrq('UP')
    : id === 'TIM6'
      ? f100 || isF0
        ? 'TIM6_DAC_IRQn'
        : 'TIM6_IRQn'
      : sharedTimerIrq(id);
  const timerSources = (INTERRUPT_SOURCES.TIM ?? []).filter((spec) => {
    const cc = /^TIM_IT_CC(\d)$/.exec(spec.source);
    if (cc) return Number(cc[1]) <= channels;
    if (spec.source === 'TIM_IT_COM' || spec.source === 'TIM_IT_Break') return kind === 'advanced';
    if (spec.source === 'TIM_IT_Trigger') return kind !== 'basic';
    return true;
  });
  const isF4 = Boolean(family?.startsWith('STM32F4'));
  const f0Advanced = isF0 && id === 'TIM1';
  const irqGroupDefs = f0Advanced
    ? [
        {
          key: 'brkup',
          name: `${id} break / update / trigger interrupt`,
          irq: 'TIM1_BRK_UP_TRG_COM_IRQn',
          sources: ['TIM_IT_Break', 'TIM_IT_Update', 'TIM_IT_Trigger', 'TIM_IT_COM'],
        },
        {
          key: 'cc',
          name: `${id} capture compare interrupt`,
          irq: 'TIM1_CC_IRQn',
          sources: timerSources.filter((spec) => /^TIM_IT_CC\d$/.test(spec.source)).map((spec) => spec.source),
        },
      ]
    : advanced
      ? [
          {
            key: 'brk',
            name: `${id} break interrupt`,
            irq: advancedIrq('BRK'),
            sources: ['TIM_IT_Break'],
          },
          {
            key: 'up',
            name: `${id} update interrupt`,
            irq: advancedIrq('UP'),
            sources: ['TIM_IT_Update'],
          },
          {
            key: 'trgcom',
            name: `${id} trigger and commutation interrupts`,
            irq: advancedIrq('TRG_COM'),
            sources: ['TIM_IT_Trigger', 'TIM_IT_COM'],
          },
          {
            key: 'cc',
            name: `${id} capture compare interrupt`,
            irq: `${id}_CC_IRQn`,
            sources: timerSources.filter((spec) => /^TIM_IT_CC\d$/.test(spec.source)).map((spec) => spec.source),
          },
        ]
      : [
          {
            key: 'global',
            name: `${id} global interrupt`,
            irq: timerIrq,
            sources: timerSources.map((spec) => spec.source),
          },
        ];
  const timerIrqs: NvicEntry[] = irqGroupDefs.map((group) => {
    const saved = group.sources
      .map((source) => peripheral?.irqs.find((entry) => entry.source === source))
      .filter(Boolean) as NvicEntry[];
    const legacy = peripheral?.irqs.find((entry) => !entry.source && entry.irq === group.irq);
    const isUpdate = group.sources.includes('TIM_IT_Update');
    const enabled = saved.some((entry) => entry.enabled) || (isUpdate && Boolean(params.updateInterrupt));
    const first = saved.find((entry) => entry.enabled) ?? saved[0] ?? (isUpdate ? legacy : undefined);
    return {
      name: group.name,
      irq: group.irq,
      enabled,
      preempt: first?.preempt ?? (isUpdate ? Number(params.updatePreempt) || 0 : 0),
      sub: first?.sub ?? (isUpdate ? Number(params.updateSub) || 0 : 0),
    };
  });
  const updateTimerNvic = (group: (typeof irqGroupDefs)[number], patch: Partial<NvicEntry>) => {
    const base = peripheral?.irqs ?? [];
    const groupSources = new Set(group.sources);
    let found = false;
    const next = base.map((entry) => {
      if (entry.source && groupSources.has(entry.source)) {
        found = true;
        return { ...entry, ...patch, name: group.name, irq: group.irq };
      }
      if (!entry.source && entry.irq === group.irq) {
        found = true;
        return { ...entry, ...patch, name: group.name, irq: group.irq, source: group.sources[0] };
      }
      return entry;
    });
    if (!found) {
      next.push({
        name: group.name,
        irq: group.irq,
        source: group.sources[0],
        enabled: false,
        preempt: Number(params.updatePreempt) || 0,
        sub: Number(params.updateSub) || 0,
        ...patch,
      });
    }
    void onConfig?.(id, { irqs: next });
    if (group.sources.includes('TIM_IT_Update') && patch.enabled !== undefined) {
      setValue('updateInterrupt', patch.enabled);
    }
  };
  const dmaRequests =
    dacRemap && (id === 'TIM6' || id === 'TIM7')
      ? F1_TIM67_REMAP_REQUESTS.filter((item) => item.instance === id)
      : requestsForInstance(id, family, peripheral?.dmaControllers);
  const allowedDmaRequests = dmaRequests.filter((spec) => {
    const channelMatch = /^TIM\d+_CH(\d)$/.exec(spec.request);
    if (channelMatch) {
      return params[`ch${channelMatch[1]}Mode`] !== 'disable';
    }
    if (/_TRIG$|_COM$/.test(spec.request)) return kind === 'advanced';
    return true;
  });
  const pinSync = useRef(false);
  const pinSyncQueued = useRef<{ pin: string; signal: string | null }[] | null>(null);
  const setValue = (key: string, value: unknown) => onPeripheral(id, 'Enabled', { [key]: value });
  const setNumber = (key: string, value: string, min: number, max: number) => {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return;
    setValue(key, Math.min(max, Math.max(min, Math.trunc(parsed))));
  };

  const addDma = () => {
    if (!onConfig) return;
    const spec = allowedDmaRequests.find((item) => !dmaRows.some((row) => row.request === item.request));
    if (!spec) return;
    void onConfig(id, {
      dma: [
        ...dmaRows,
        {
          request: spec.request,
          stream: spec.streams[0]!,
          direction: spec.direction,
          priority: 'low',
          ...DMA_DEFAULTS,
          channel: spec.channel,
        },
      ],
    });
  };

  const removeDma = (request: string) => {
    void onConfig?.(id, { dma: dmaRows.filter((row) => row.request !== request) });
  };

  useEffect(() => {
    if (!enabled || !onConfig) return;
    const allowed = new Set(allowedDmaRequests.map((spec) => spec.request));
    const keep = dmaRows.filter((row) => allowed.has(row.request));
    if (keep.length !== dmaRows.length) {
      void onConfig(id, { dma: keep });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, JSON.stringify(params), dmaRows.length]);

  useEffect(() => {
    if (!onAssignMany) return;
    if (!enabled) {
      const stale = pins
        .filter((pin) => pin.signal?.startsWith(`${id}_`))
        .map((pin) => ({ pin: pin.name, signal: null }));
      if (stale.length > 0) void onAssignMany(stale);
      return;
    }
    const entries: { pin: string; signal: string | null }[] = [];
    for (let channel = 1; channel <= channels; channel += 1) {
      const signal = `${id}_CH${channel}`;
      const mode = params[`ch${channel}Mode`];
      const isInput = mode === 'input' || mode === 'pwmi';
      const inputDirect =
        isInput &&
        params[`ch${channel}InputSelection`] !== 'indirect' &&
        params[`ch${channel}InputSelection`] !== 'trc';
      const shouldUse = mode !== 'disable' && (!isInput || inputDirect);
      const assigned = pins.find((pin) => pin.signal === signal);
      if (!shouldUse) {
        if (assigned) entries.push({ pin: assigned.name, signal: null });
        continue;
      }
      if (assigned) continue;
      const pin = pins.find((item) => !item.signal && item.candidates.includes(signal));
      if (pin) entries.push({ pin: pin.name, signal });
      const nSignal = `${id}_CH${channel}N`;
      const nWanted =
        kind === 'advanced' &&
        mode !== 'disable' &&
        mode !== 'input' &&
        mode !== 'pwmi' &&
        Boolean(params[`ch${channel}Complementary`]);
      const nAssigned = pins.find((item) => item.signal === nSignal);
      if (!nWanted) {
        if (nAssigned) entries.push({ pin: nAssigned.name, signal: null });
      } else if (!nAssigned) {
        const nPin = pins.find((item) => !item.signal && item.candidates.includes(nSignal));
        if (nPin) entries.push({ pin: nPin.name, signal: nSignal });
      }
    }
    if (entries.length === 0) return;
    if (pinSync.current) {
      pinSyncQueued.current = entries;
      return;
    }
    pinSync.current = true;
    void Promise.resolve(onAssignMany(entries)).finally(() => {
      pinSync.current = false;
      const next = pinSyncQueued.current;
      pinSyncQueued.current = null;
      if (next) void onAssignMany(next);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, channels, JSON.stringify(params), id]);

  return (
    <div className="adc-config">
      <div className="uart-tabs">
        <button className={tab === 'params' ? 'active' : ''} onClick={() => setTab('params')}>
          Parameter Settings
        </button>
        <button className={tab === 'nvic' ? 'active' : ''} onClick={() => setTab('nvic')}>
          NVIC Settings
        </button>
        {dmaCapable && (
          <button className={tab === 'dma' ? 'active' : ''} onClick={() => setTab('dma')}>
            DMA Settings
          </button>
        )}
        <button className={tab === 'gpio' ? 'active' : ''} onClick={() => setTab('gpio')}>
          GPIO Settings
        </button>
      </div>

      <label className="generic-enable">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(event) => onPeripheral(id, event.target.checked ? 'Enabled' : null, { ...params })}
        />
        <span>Enable {id}</span>
        <span className={`timer-kind-tag ${kind}`}>
          {kind === 'advanced' ? 'Advanced' : kind === 'basic' ? 'Basic' : 'General'}
        </span>
      </label>

      {tab === 'params' && (
        <>
          <details className="timer-section" open>
            <summary className="timer-section-head">
              <span>Time Base</span>
              <span className="timer-section-summary">Counter and Time Base</span>
            </summary>
            <div className="timer-section-body">
              <div className="watchdog-row">
                <span className="uart-label">Clock Source</span>
                <Dropdown
                  value={String(params.clockSource)}
                  options={
                    kind === 'basic' || isF0
                      ? [{ value: 'internal', label: 'Internal Clock' }]
                      : [
                          { value: 'internal', label: 'Internal Clock' },
                          { value: 'etr', label: 'External Clock (ETR)' },
                          { value: 'itr', label: 'Internal Trigger (ITRx)' },
                        ]
                  }
                  disabled={!enabled}
                  onChange={(value) => setValue('clockSource', value)}
                />
              </div>
              {supportsEncoder && (
                <div className="watchdog-row">
                  <span className="uart-label">Encoder Mode</span>
                  <Dropdown
                    value={String(params.encoderMode)}
                    options={[
                      { value: 'disable', label: 'Disable' },
                      { value: 'ti1', label: 'Encoder TI1' },
                      { value: 'ti2', label: 'Encoder TI2' },
                      { value: 'ti12', label: 'Encoder TI1 + TI2' },
                    ]}
                    disabled={!enabled}
                    onChange={(value) => {
                      const patch: Record<string, unknown> = { encoderMode: value };
                      if (value !== 'disable') {
                        patch.ch1Mode = 'input';
                        patch.ch1InputSelection = 'direct';
                        patch.ch2Mode = 'input';
                        patch.ch2InputSelection = 'direct';
                      }
                      onPeripheral(id, 'Enabled', patch);
                    }}
                  />
                </div>
              )}
              <div className="watchdog-row">
                <span className="uart-label">Prescaler (PSC)</span>
                <div className="uart-control">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={Number(params.prescaler)}
                    disabled={!enabled}
                    onChange={(event) => setNumber('prescaler', event.target.value, 0, 0xffff)}
                  />
                </div>
              </div>
              <div className="watchdog-row">
                <span className="uart-label">Counter Mode</span>
                <Dropdown
                  value={String(params.counterMode)}
                  options={
                    kind === 'basic'
                      ? [{ value: 'up', label: 'Up' }]
                      : [
                          { value: 'up', label: 'Up' },
                          { value: 'down', label: 'Down' },
                          { value: 'center1', label: 'Center Aligned Mode 1' },
                          { value: 'center2', label: 'Center Aligned Mode 2' },
                          { value: 'center3', label: 'Center Aligned Mode 3' },
                        ]
                  }
                  disabled={!enabled}
                  onChange={(value) => setValue('counterMode', value)}
                />
              </div>
              <div className="watchdog-row">
                <span className="uart-label">Counter Period (ARR)</span>
                <div className="uart-control">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={Number(params.counterPeriod)}
                    disabled={!enabled}
                    onChange={(event) =>
                      setNumber(
                        'counterPeriod',
                        event.target.value,
                        0,
                        family?.startsWith('STM32F1')
                          ? 0xffff
                          : id === 'TIM2' || id === 'TIM5'
                            ? 0xffffffff
                            : 0xffff,
                      )
                    }
                  />
                </div>
              </div>
              {kind !== 'basic' && (
                <div className="watchdog-row">
                  <span className="uart-label">Clock Division</span>
                  <Dropdown
                    value={String(params.clockDivision)}
                    options={[
                      { value: '1', label: '1' },
                      { value: '2', label: '2' },
                      { value: '4', label: '4' },
                    ]}
                    disabled={!enabled}
                    onChange={(value) => setValue('clockDivision', value)}
                  />
                </div>
              )}
              {kind !== 'basic' && (
                <div className="watchdog-row">
                  <span className="uart-label">Auto-reload Preload</span>
                  <div className="uart-control">
                    <input
                      type="checkbox"
                      checked={Boolean(params.autoReloadPreload)}
                      disabled={!enabled}
                      onChange={(event) => setValue('autoReloadPreload', event.target.checked)}
                    />
                  </div>
                </div>
              )}
              {kind !== 'basic' && (
                <div className="watchdog-row">
                  <span className="uart-label">One Pulse Mode</span>
                  <div className="uart-control">
                    <input
                      type="checkbox"
                      checked={Boolean(params.onePulse)}
                      disabled={!enabled}
                      onChange={(event) => setValue('onePulse', event.target.checked)}
                    />
                  </div>
                </div>
              )}
            </div>
          </details>

          {!isF0 && (kind as string) !== 'basic' && (
            <details className="timer-section">
              <summary className="timer-section-head">
                <span>Trigger &amp; Sync</span>
                <span className="timer-section-summary">触发、主从与外部时钟</span>
              </summary>
              <div className="timer-section-body">
                {kind !== 'basic' && (
                  <div className="watchdog-row">
                    <span className="uart-label">Trigger Output (TRGO)</span>
                    <Dropdown
                      value={String(params.triggerOutput)}
                      options={[
                        { value: 'disable', label: 'Disable' },
                        { value: 'reset', label: 'Reset' },
                        { value: 'enable', label: 'Enable' },
                        { value: 'update', label: 'Update Event' },
                        { value: 'oc1', label: 'Compare Pulse OC1' },
                        { value: 'oc1ref', label: 'OC1REF' },
                        { value: 'oc2ref', label: 'OC2REF' },
                        { value: 'oc3ref', label: 'OC3REF' },
                        { value: 'oc4ref', label: 'OC4REF' },
                      ]}
                      disabled={!enabled}
                      onChange={(value) => setValue('triggerOutput', value)}
                    />
                  </div>
                )}

                {kind !== 'basic' && (
                  <div className="watchdog-row">
                    <span className="uart-label">Master/Slave Mode</span>
                    <Dropdown
                      value={String(params.masterSlaveMode)}
                      options={[
                        { value: 'disable', label: 'Disable' },
                        { value: 'enable', label: 'Enable' },
                      ]}
                      disabled={!enabled}
                      onChange={(value) => setValue('masterSlaveMode', value)}
                    />
                  </div>
                )}

                {kind !== 'basic' && (
                  <>
                    <div className="watchdog-row">
                      <span className="uart-label">Slave Mode</span>
                      <Dropdown
                        value={String(params.slaveMode)}
                        options={[
                          { value: 'disable', label: 'Disable' },
                          { value: 'reset', label: 'Reset Mode' },
                          { value: 'trigger', label: 'Trigger Mode' },
                          { value: 'gated', label: 'Gated Mode' },
                          { value: 'external1', label: 'External Clock Mode 1' },
                        ]}
                        disabled={!enabled}
                        onChange={(value) => setValue('slaveMode', value)}
                      />
                    </div>
                    <div className="watchdog-row">
                      <span className="uart-label">Trigger Source</span>
                      <Dropdown
                        value={String(params.triggerSource)}
                        options={[
                          { value: 'disable', label: 'Disable' },
                          { value: 'itr0', label: 'ITR0' },
                          { value: 'itr1', label: 'ITR1' },
                          { value: 'itr2', label: 'ITR2' },
                          { value: 'itr3', label: 'ITR3' },
                          { value: 'ti1f_ed', label: 'TI1F_ED' },
                          { value: 'ti1fp1', label: 'TI1FP1' },
                          { value: 'ti2fp2', label: 'TI2FP2' },
                          { value: 'etrf', label: 'ETRF' },
                        ]}
                        disabled={!enabled}
                        onChange={(value) => setValue('triggerSource', value)}
                      />
                    </div>
                    {params.clockSource === 'etr' && (
                      <>
                        <div className="watchdog-row">
                          <span className="uart-label">ETR Polarity</span>
                          <Dropdown
                            value={String(params.etrPolarity)}
                            options={[
                              { value: 'noninverted', label: 'Non Inverted' },
                              { value: 'inverted', label: 'Inverted' },
                            ]}
                            disabled={!enabled}
                            onChange={(value) => setValue('etrPolarity', value)}
                          />
                        </div>
                        <div className="watchdog-row">
                          <span className="uart-label">ETR Prescaler</span>
                          <Dropdown
                            value={String(params.etrPrescaler)}
                            options={[
                              { value: 'div1', label: '1' },
                              { value: 'div2', label: '2' },
                              { value: 'div4', label: '4' },
                              { value: 'div8', label: '8' },
                            ]}
                            disabled={!enabled}
                            onChange={(value) => setValue('etrPrescaler', value)}
                          />
                        </div>
                        <div className="watchdog-row">
                          <span className="uart-label">ETR Filter</span>
                          <div className="uart-control">
                            <input
                              type="text"
                              inputMode="numeric"
                              value={Number(params.etrFilter)}
                              disabled={!enabled}
                              onChange={(event) => setNumber('etrFilter', event.target.value, 0, 15)}
                            />
                          </div>
                        </div>
                      </>
                    )}
                  </>
                )}
              </div>
            </details>
          )}

          {!isF0 && (kind as string) === 'advanced' && (
            <details className="timer-section">
              <summary className="timer-section-head">
                <span>Advanced</span>
                <span className="timer-section-summary">Break / Dead Time / OSSR / OSSI</span>
              </summary>
              <div className="timer-section-body">
                {kind === 'advanced' && (
                  <>
                    <div className="adc-group-title">Advanced Control</div>
                    <div className="watchdog-row">
                      <span className="uart-label">Repetition Counter (RCR)</span>
                      <div className="uart-control">
                        <input
                          type="text"
                          inputMode="numeric"
                          value={Number(params.repetitionCounter)}
                          disabled={!enabled}
                          onChange={(event) => setNumber('repetitionCounter', event.target.value, 0, 0xff)}
                        />
                      </div>
                    </div>
                    <div className="watchdog-row">
                      <span className="uart-label">OSSR State</span>
                      <div className="uart-control">
                        <input
                          type="checkbox"
                          checked={Boolean(params.ossr)}
                          disabled={!enabled}
                          onChange={(event) => setValue('ossr', event.target.checked)}
                        />
                      </div>
                    </div>
                    <div className="watchdog-row">
                      <span className="uart-label">OSSI State</span>
                      <div className="uart-control">
                        <input
                          type="checkbox"
                          checked={Boolean(params.ossi)}
                          disabled={!enabled}
                          onChange={(event) => setValue('ossi', event.target.checked)}
                        />
                      </div>
                    </div>
                    <div className="watchdog-row">
                      <span className="uart-label">Break Enable</span>
                      <div className="uart-control">
                        <input
                          type="checkbox"
                          checked={Boolean(params.breakEnable)}
                          disabled={!enabled}
                          onChange={(event) => setValue('breakEnable', event.target.checked)}
                        />
                      </div>
                    </div>
                    {params.breakEnable && (
                      <>
                        <div className="watchdog-row">
                          <span className="uart-label">Break Polarity</span>
                          <Dropdown
                            value={String(params.breakPolarity)}
                            options={[
                              { value: 'low', label: 'Low' },
                              { value: 'high', label: 'High' },
                            ]}
                            context="break-polarity"
                            disabled={!enabled}
                            onChange={(value) => setValue('breakPolarity', value)}
                          />
                        </div>
                        <div className="watchdog-row">
                          <span className="uart-label">Break Filter</span>
                          <div className="uart-control">
                            <input
                              type="text"
                              inputMode="numeric"
                              value={Number(params.breakFilter)}
                              disabled={!enabled}
                              onChange={(event) => setNumber('breakFilter', event.target.value, 0, 0xf)}
                            />
                          </div>
                        </div>
                        <div className="watchdog-row">
                          <span className="uart-label">Dead Time</span>
                          <div className="uart-control">
                            <input
                              type="text"
                              inputMode="numeric"
                              value={Number(params.deadTime)}
                              disabled={!enabled}
                              onChange={(event) => setNumber('deadTime', event.target.value, 0, 0xff)}
                            />
                          </div>
                        </div>
                        <div className="watchdog-row">
                          <span className="uart-label">Automatic Output</span>
                          <div className="uart-control">
                            <input
                              type="checkbox"
                              checked={Boolean(params.automaticOutput)}
                              disabled={!enabled}
                              onChange={(event) => setValue('automaticOutput', event.target.checked)}
                            />
                          </div>
                        </div>
                      </>
                    )}
                  </>
                )}
              </div>
            </details>
          )}

          {channels > 0 && (
            <details className="timer-section" open>
              <summary className="timer-section-head">
                <span>Channels</span>
                <span className="timer-section-summary">Channel Configuration</span>
              </summary>
              <div className="timer-section-body">
                <div className="timer-channel-grid">
                  {Array.from({ length: channels }, (_, index) => index + 1).map((channel) => {
                    const sibling = channel % 2 === 1 ? channel + 1 : channel - 1;
                    const siblingDirect =
                      sibling >= 1 &&
                      sibling <= channels &&
                      params[`ch${sibling}Mode`] === 'input' &&
                      params[`ch${sibling}InputSelection`] === 'direct';
                    return (
                      <div className="timer-channel-card" key={channel}>
                        <div className="adc-group-title">Channel {channel}</div>
                        <div className="watchdog-row">
                          <span className="uart-label">Mode</span>
                          <Dropdown
                            value={String(params[`ch${channel}Mode`])}
                            options={[
                              { value: 'disable', label: 'Disable' },
                              { value: 'output', label: 'Output Compare' },
                              { value: 'pwm', label: 'PWM Generation' },
                              { value: 'input', label: 'Input Capture' },
                              ...(channel <= 2 && channels >= 2 ? [{ value: 'pwmi', label: 'PWM Input' }] : []),
                            ]}
                            disabled={!enabled}
                            onChange={(value) => {
                              if (value === 'pwmi') {
                                onPeripheral(
                                  id,
                                  'Enabled',
                                  channel === 1
                                    ? {
                                        ch1Mode: 'pwmi',
                                        ch1InputSelection: 'direct',
                                        ch2Mode: 'input',
                                        ch2InputSelection: 'indirect',
                                        triggerSource: 'ti1fp1',
                                        slaveMode: 'reset',
                                      }
                                    : {
                                        ch1Mode: 'input',
                                        ch1InputSelection: 'indirect',
                                        ch2Mode: 'pwmi',
                                        ch2InputSelection: 'direct',
                                        triggerSource: 'ti2fp2',
                                        slaveMode: 'reset',
                                      },
                                );
                              } else {
                                setValue(`ch${channel}Mode`, value);
                              }
                            }}
                          />
                        </div>
                        {params[`ch${channel}Mode`] !== 'disable' && (
                          <>
                            {params[`ch${channel}Mode`] !== 'input' && (
                              <div className="watchdog-row">
                                <span className="uart-label">Output Compare Mode</span>
                                <Dropdown
                                  value={String(params[`ch${channel}Compare`] ?? 'pwm1')}
                                  options={[
                                    { value: 'pwm1', label: 'PWM Mode 1' },
                                    { value: 'pwm2', label: 'PWM Mode 2' },
                                    { value: 'active', label: 'Active Level' },
                                    { value: 'inactive', label: 'Inactive Level' },
                                    { value: 'toggle', label: 'Toggle' },
                                    { value: 'forcedactive', label: 'Force Active' },
                                    { value: 'forcedinactive', label: 'Force Inactive' },
                                  ]}
                                  disabled={!enabled}
                                  onChange={(value) => setValue(`ch${channel}Compare`, value)}
                                />
                              </div>
                            )}
                            {['input', 'pwmi'].includes(String(params[`ch${channel}Mode`])) && (
                              <>
                                <div className="watchdog-row">
                                  <span className="uart-label">Input Capture Prescaler</span>
                                  <Dropdown
                                    value={String(params[`ch${channel}InputPrescaler`] ?? 'div1')}
                                    options={[
                                      { value: 'div1', label: '1' },
                                      { value: 'div2', label: '2' },
                                      { value: 'div4', label: '4' },
                                      { value: 'div8', label: '8' },
                                    ]}
                                    disabled={!enabled}
                                    onChange={(value) => setValue(`ch${channel}InputPrescaler`, value)}
                                  />
                                </div>
                                {params[`ch${channel}Mode`] !== 'pwmi' && (
                                  <div className="watchdog-row">
                                    <span className="uart-label">Input Capture Selection</span>
                                    <Dropdown
                                      value={String(params[`ch${channel}InputSelection`] ?? 'direct')}
                                      options={[
                                        ...(siblingDirect ? [] : [{ value: 'direct', label: 'Direct TI' }]),
                                        { value: 'indirect', label: 'Indirect TI' },
                                        { value: 'trc', label: 'TRC' },
                                      ]}
                                      disabled={!enabled}
                                      onChange={(value) => {
                                        const patch: Record<string, unknown> = {
                                          [`ch${channel}InputSelection`]: value,
                                        };
                                        if (value === 'direct' && siblingDirect) {
                                          patch[`ch${sibling}InputSelection`] = 'indirect';
                                        }
                                        onPeripheral(id, 'Enabled', patch);
                                      }}
                                    />
                                  </div>
                                )}
                                <div className="watchdog-row">
                                  <span className="uart-label">Input Filter</span>
                                  <div className="uart-control">
                                    <input
                                      type="text"
                                      inputMode="numeric"
                                      value={Number(params[`ch${channel}InputFilter`] ?? 0)}
                                      disabled={!enabled}
                                      onChange={(event) =>
                                        setNumber(`ch${channel}InputFilter`, event.target.value, 0, 15)
                                      }
                                    />
                                  </div>
                                </div>
                              </>
                            )}
                            {!['input', 'pwmi'].includes(String(params[`ch${channel}Mode`])) && (
                              <div className="watchdog-row">
                                <span className="uart-label">Pulse</span>
                                <div className="uart-control">
                                  <input
                                    type="text"
                                    inputMode="numeric"
                                    value={Number(params[`ch${channel}Pulse`])}
                                    disabled={!enabled}
                                    onChange={(event) =>
                                      setNumber(
                                        `ch${channel}Pulse`,
                                        event.target.value,
                                        0,
                                        Number(params.counterPeriod) || 0xffff,
                                      )
                                    }
                                  />
                                </div>
                              </div>
                            )}
                            <div className="watchdog-row">
                              <span className="uart-label">Polarity</span>
                              <Dropdown
                                value={String(params[`ch${channel}Polarity`])}
                                options={[
                                  { value: 'high', label: 'High' },
                                  { value: 'low', label: 'Low' },
                                ]}
                                context="timer-polarity"
                                disabled={!enabled}
                                onChange={(value) => setValue(`ch${channel}Polarity`, value)}
                              />
                            </div>
                            {params[`ch${channel}Mode`] !== 'input' && (
                              <div className={`watchdog-row${isF0 ? ' f0-hidden' : ''}`}>
                                <span className="uart-label">Output Compare Preload</span>
                                <div className="uart-control">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(params[`ch${channel}Preload`])}
                                    disabled={!enabled}
                                    onChange={(event) => setValue(`ch${channel}Preload`, event.target.checked)}
                                  />
                                </div>
                              </div>
                            )}
                            {params[`ch${channel}Mode`] !== 'input' && (
                              <>
                                <div className={`watchdog-row${isF0 ? ' f0-hidden' : ''}`}>
                                  <span className="uart-label">Fast Mode</span>
                                  <div className="uart-control">
                                    <input
                                      type="checkbox"
                                      checked={Boolean(params[`ch${channel}FastMode`])}
                                      disabled={!enabled}
                                      onChange={(event) => setValue(`ch${channel}FastMode`, event.target.checked)}
                                    />
                                  </div>
                                </div>
                                {!isF0 && kind === 'advanced' && (
                                  <div className="watchdog-row">
                                    <span className="uart-label">CH Idle State</span>
                                    <Dropdown
                                      value={String(params[`ch${channel}IdleState`] ?? 'reset')}
                                      options={[
                                        { value: 'reset', label: 'Reset' },
                                        { value: 'set', label: 'Set' },
                                      ]}
                                      disabled={!enabled}
                                      onChange={(value) => setValue(`ch${channel}IdleState`, value)}
                                    />
                                  </div>
                                )}
                                {!isF0 && kind === 'advanced' && channel <= 3 && (
                                  <>
                                    <div className="watchdog-row">
                                      <span className="uart-label">Complementary Output CH{channel}N</span>
                                      <div className="uart-control">
                                        <input
                                          type="checkbox"
                                          checked={Boolean(params[`ch${channel}Complementary`])}
                                          disabled={!enabled}
                                          onChange={(event) =>
                                            setValue(`ch${channel}Complementary`, event.target.checked)
                                          }
                                        />
                                      </div>
                                    </div>
                                    {Boolean(params[`ch${channel}Complementary`]) && (
                                      <>
                                        <div className="watchdog-row">
                                          <span className="uart-label">CH{channel}N Polarity</span>
                                          <Dropdown
                                            value={String(params[`ch${channel}PolarityN`] ?? 'high')}
                                            options={[
                                              { value: 'high', label: 'High' },
                                              { value: 'low', label: 'Low' },
                                            ]}
                                            disabled={!enabled}
                                            onChange={(value) => setValue(`ch${channel}PolarityN`, value)}
                                          />
                                        </div>
                                        <div className="watchdog-row">
                                          <span className="uart-label">CH{channel}N Idle State</span>
                                          <Dropdown
                                            value={String(params[`ch${channel}IdleStateN`] ?? 'reset')}
                                            options={[
                                              { value: 'reset', label: 'Reset' },
                                              { value: 'set', label: 'Set' },
                                            ]}
                                            disabled={!enabled}
                                            onChange={(value) => setValue(`ch${channel}IdleStateN`, value)}
                                          />
                                        </div>
                                      </>
                                    )}
                                  </>
                                )}
                              </>
                            )}
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </details>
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
          {timerIrqs.map((irq) => {
            const group = irqGroupDefs.find((item) => item.irq === irq.irq)!;
            return (
              <div className="nvic-row" key={irq.irq}>
                <span>{irq.name}</span>
                <input
                  type="checkbox"
                  checked={irq.enabled}
                  disabled={!enabled}
                  onChange={(event) => updateTimerNvic(group, { enabled: event.target.checked })}
                />
                <input
                  type="text"
                  value={irq.preempt}
                  disabled={!enabled}
                  onChange={(event) => updateTimerNvic(group, { preempt: Number(event.target.value) })}
                />
                <input
                  type="text"
                  value={irq.sub}
                  disabled={!enabled}
                  onChange={(event) => updateTimerNvic(group, { sub: Number(event.target.value) })}
                />
              </div>
            );
          })}
        </div>
      )}
      {!dmaCapable && <p className="hint">STM32F4 的 TIM9–TIM14 没有 DMA 请求通道，因此不提供 DMA 配置。</p>}

      {tab === 'dma' && dmaCapable && (
        <div className="uart-pane">
          <div className={`dma-table ${legacyDma ? 'dma-f1' : 'dma-f4'}`}>
            <div className="dma-head dma-head-row">
              <span>DMA Request</span>
              <span>{legacyDma ? 'Channel' : 'Stream'}</span>
              {!legacyDma && <span>Channel</span>}
              <span>Direction</span>
              <span>Priority</span>
              <span />
            </div>
            {dmaRows.map((row, index) => (
              <div
                className={`dma-row ${selectedDma === index ? 'selected' : ''}`}
                key={row.request}
                onClick={() => setSelectedDma(index)}
              >
                <span className="dma-cell">{row.request}</span>
                <span className="dma-cell">{row.stream}</span>
                {!legacyDma && (
                  <span className="dma-cell">
                    CH{requestSpec(row.request, family)?.channel ?? row.channel ?? 0}
                  </span>
                )}
                <span className="dma-cell">{directionLabel(row.direction)}</span>
                <Dropdown
                  size="sm"
                  value={row.priority}
                  options={[
                    { value: 'low', label: 'Low', description: '低优先级：多个 DMA 请求竞争时最后仲裁' },
                    { value: 'medium', label: 'Medium', description: '中优先级：低于高优先级请求' },
                    { value: 'high', label: 'High', description: '高优先级：优先于低/中优先级' },
                    { value: 'veryhigh', label: 'Very High', description: '最高优先级：最先获得总线' },
                  ]}
                  context="dma-priority"
                  disabled={!enabled || !onConfig}
                  onChange={(priority) =>
                    void onConfig?.(id, {
                      dma: dmaRows.map((item) => (item.request === row.request ? { ...item, priority } : item)),
                    })
                  }
                />
                <button className="icon-btn" onClick={() => removeDma(row.request)}>
                  ×
                </button>
              </div>
            ))}
          </div>
          {selectedDmaRow && (
            <DmaSettings
              row={selectedDmaRow}
              family={family}
              busy={!enabled || !onConfig}
              onChange={(patch) => {
                const next = dmaRows.map((item, i) => (i === selectedDma ? { ...item, ...patch } : item));
                void onConfig?.(id, { dma: next });
              }}
            />
          )}
          <div className="form-actions">
            <button
              className="btn"
              disabled={
                !enabled ||
                !onConfig ||
                allowedDmaRequests.every((spec) => dmaRows.some((row) => row.request === spec.request))
              }
              onClick={addDma}
            >
              Add
            </button>
          </div>
        </div>
      )}

      {tab === 'gpio' && (
        <GpioSettingsTable
          pins={pins.filter((pin) => pin.signal?.startsWith(`${id}_`))}
          family={family ?? 'STM32F4'}
          onPinConfig={onPinConfig ?? (() => undefined)}
          onLabel={onLabel ?? (() => undefined)}
        />
      )}
    </div>
  );
}
