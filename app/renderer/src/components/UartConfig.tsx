import BooleanField from './BooleanField';
import { Icon } from './PackageDrawing';
import { useEffect, useRef, useState } from 'react';
import type { DmaRow, GuiPeripheral, GuiPeripheralParam, GuiPin } from '../../../shared/types';
import Dropdown from './Dropdown';
import { groupGlobalIrqs, updateGlobalIrq } from '../../../shared/interrupts';
import GpioSettingsTable from './GpioSettingsTable';
import { requestSpec, requestsForInstance } from '../../../shared/dma';
import DmaRemapField from './DmaRemapField';

interface Props {
  compact?: boolean;
  jumpToPin?: (name: string) => void;
  peripheral: GuiPeripheral;
  pins: GuiPin[];
  family: string;
  clock?: { pclk1: number; pclk2: number };
  busy: boolean;
  onPeripheral: (instance: string, mode: string | null, params?: Record<string, unknown>) => void | Promise<void>;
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
  onAssignMany?: (entries: { pin: string; signal: string | null }[]) => void | Promise<void>;
  onConfig: (
    instance: string,
    patch: {
      constants?: { name: string; value: string }[];
      nvic?: { enabled: boolean; preempt: number; sub: number };
      dma?: DmaRow[];
      irqs?: { name: string; irq: string; enabled: boolean; preempt: number; sub: number }[];
    },
  ) => void | Promise<void>;
}

type Tab = 'params' | 'constants' | 'nvic' | 'dma' | 'gpio';

const WORD_LENGTH: Record<string, string> = {
  '8b': '8 Bits (including Parity)',
  '9b': '9 Bits (including Parity)',
};

const PARITY: Record<string, string> = {
  none: 'None',
  even: 'Even',
  odd: 'Odd',
};

const STOP_BITS: Record<string, string> = {
  '1': '1 Stop Bit',
  '2': '2 Stop Bits',
};

const DIRECTION: Record<string, string> = {
  rx_tx: 'Receive and Transmit',
  rx: 'Receive Only',
  tx: 'Transmit Only',
};

const OVERSAMPLING: Record<string, string> = {
  '16': '16 Samples',
  '8': '8 Samples',
};

const MODE_LABELS: Record<string, string> = {
  clockPolarity: 'Clock Polarity',
  clockPhase: 'Clock Phase',
  lastBit: 'Last Bit',
  address: 'USART Address',
  wakeUp: 'WakeUp Method',
  irdaMode: 'IrDA Mode',
  linBreak: 'LIN Break Detection',
  guardTime: 'Guard Time',
  prescaler: 'Prescaler',
  smartcardNack: 'SmartCard NACK',
};

const MODE_VALUE_LABELS: Record<string, Record<string, string>> = {
  clockPolarity: { low: 'Low', high: 'High' },
  clockPhase: { '1edge': '1 Edge', '2edge': '2 Edge' },
  lastBit: { disable: 'Disable', enable: 'Enable' },
  wakeUp: { idle: 'Idle Line', address: 'Address Mark' },
  irdaMode: { normal: 'Normal', lowpower: 'Low Power' },
  linBreak: { '10b': '10 Bits', '11b': '11 Bits' },
  smartcardNack: { disable: 'Disable', enable: 'Enable' },
};

const MODE_KEYS = Object.keys(MODE_LABELS);

const MODE_PARAM_KEYS: Record<string, string[]> = {
  'Single Wire (Half-Duplex)': [],
  Multiplexed: ['address', 'wakeUp'],
  IrDA: ['irdaMode'],
  LIN: ['linBreak'],
  SmartCard: ['guardTime', 'prescaler', 'smartcardNack'],
  Asynchronous: [],
};

const DMA_STREAMS: Record<string, Record<string, string[]>> = {
  STM32F4: {
    USART1_RX: ['DMA2 Stream2', 'DMA2 Stream5'],
    USART1_TX: ['DMA2 Stream7'],
    USART2_RX: ['DMA1 Stream5'],
    USART2_TX: ['DMA1 Stream6'],
    USART3_RX: ['DMA1 Stream1'],
    USART3_TX: ['DMA1 Stream3', 'DMA1 Stream4'],
    USART6_RX: ['DMA2 Stream1', 'DMA2 Stream2'],
    USART6_TX: ['DMA2 Stream6', 'DMA2 Stream7'],
    UART4_RX: ['DMA1 Stream2'],
    UART4_TX: ['DMA1 Stream4'],
    UART5_RX: ['DMA1 Stream0'],
    UART5_TX: ['DMA1 Stream7'],
  },
  STM32F1: {
    USART1_RX: ['DMA1 Channel5'],
    USART1_TX: ['DMA1 Channel4'],
    USART2_RX: ['DMA1 Channel6'],
    USART2_TX: ['DMA1 Channel7'],
    USART3_RX: ['DMA1 Channel3'],
    USART3_TX: ['DMA1 Channel2'],
    UART4_RX: ['DMA2 Channel3'],
    UART4_TX: ['DMA2 Channel5'],
  },
};

const DMA_DEFAULTS = {
  mode: 'normal',
  periphInc: false,
  memInc: true,
  useFifo: false,
  fifoThreshold: 'full',
  periphDataWidth: 'byte',
  memDataWidth: 'byte',
  periphBurst: 'single',
  memBurst: 'single',
  irqTc: false,
  irqHt: false,
  irqTe: false,
};

const GPIO_MODE: Record<string, string> = {
  af: 'Alternate Function',
  'gpio-out': 'Output',
  'gpio-in': 'Input',
  analog: 'Analog',
};

const streamLabel = (stream: string) => stream.replace(/Stream(\d+)/, 'stream$1');
const streamIrq = (stream: string) => `${stream.replace(' ', '_')}_IRQn`;

export default function UartConfig({
  compact,
  jumpToPin,
  peripheral,
  pins,
  family,
  clock,
  busy,
  onPeripheral,
  onConfig,
  onPinConfig,
  onLabel,
  onAssignMany,
}: Props) {
  const [tab, setTab] = useState<Tab>('params');
  const [baud, setBaud] = useState(String(peripheral.params.baudRate ?? 115200));
  const [selectedDma, setSelectedDma] = useState(0);
  const settingsRef = useRef<HTMLDivElement>(null);
  const mode = peripheral.mode ?? '';
  const modeParamKeys = MODE_PARAM_KEYS[mode] ?? [];
  const active = Boolean(mode);
  const uart45 = /^UART[45]$/.test(peripheral.instance);
  const modeChoices = (peripheral.modes.length > 0 ? peripheral.modes : ['Asynchronous']).filter(
    (item) => !uart45 || !['SmartCard', 'Synchronous'].includes(item),
  );
  const params = peripheral.params;

  useEffect(() => {
    setBaud(String(peripheral.params.baudRate ?? 115200));
  }, [mode, peripheral.params.baudRate]);

  const setUartEnabled = async (next: boolean) => {
    if (!next) {
      if (onAssignMany) {
        const stale = pins
          .filter((pin) => pin.signal?.startsWith(`${peripheral.instance}_`))
          .map((pin) => ({ pin: pin.name, signal: null }));
        if (stale.length > 0) {
          try {
            await onAssignMany(stale);
          } catch {
            /* backend still removes the peripheral */
          }
        }
      }
      await onPeripheral(peripheral.instance, null);
      return;
    }
    await onPeripheral(peripheral.instance, mode || peripheral.modes[0] || 'Asynchronous', params);
  };

  const setParam = (key: string, value: unknown) => {
    onPeripheral(peripheral.instance, peripheral.mode ?? null, { [key]: value });
  };

  const baudError = (() => {
    const target = Number(baud) || 0;
    if (!target || !clock) return 0;
    const divisions = String(params.overSampling ?? '16') === '8' ? 8 : 16;
    const pclk = ['USART1', 'USART6'].includes(peripheral.instance) ? clock.pclk2 : clock.pclk1;
    const div = pclk / (divisions * target);
    let mantissa = Math.floor(div);
    let fraction = Math.round((div - mantissa) * divisions);
    if (fraction === divisions) {
      mantissa += 1;
      fraction = 0;
    }
    const actual = pclk / (divisions * (mantissa + fraction / divisions));
    return (Math.abs(actual - target) / target) * 100;
  })();

  const commitBaud = (value: string | number) => {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return;
    const clamped = Math.min(10_500_000, Math.max(1200, Math.round(parsed)));
    setBaud(String(clamped));
    setParam('baudRate', clamped);
  };

  const stepBaud = (delta: number) => commitBaud((Number(baud) || 115200) + delta);

  const reset = async () => {
    const defaults: Record<string, unknown> = {};
    for (const [key, spec] of Object.entries(peripheral.paramSpecs)) defaults[key] = spec.default;
    await onPeripheral(peripheral.instance, peripheral.mode ?? null, defaults);
    await onConfig(peripheral.instance, {
      constants: [],
      dma: [],
      nvic: { enabled: false, preempt: 0, sub: 0 },
      irqs: [
        {
          name: `${peripheral.instance} global interrupt`,
          irq: `${peripheral.instance}_IRQn`,
          enabled: false,
          preempt: 0,
          sub: 0,
        },
      ],
    });
  };

  const enumParam = (key: string, labels?: Record<string, string>) => {
    const spec: GuiPeripheralParam | undefined = peripheral.paramSpecs[key];
    const values = spec?.values ?? (labels ? Object.keys(labels) : []);
    if (values.length === 0) return null;
    return (
      <Dropdown
        value={String(params[key] ?? spec?.default ?? values[0])}
        disabled={busy || !active}
        options={values.map((value) => ({
          value: String(value),
          label: labels?.[String(value)] ?? String(value),
        }))}
        onChange={(value) => setParam(key, value)}
      />
    );
  };

  const modeNote =
    mode && mode !== 'Asynchronous'
      ? `${mode} 的初始化代码已接入标准库（HalfDuplex / IrDA / LIN / SmartCard），生成时会按该模式输出。`
      : '';

  const familyKey = family.startsWith('STM32F4') ? 'STM32F4' : family;
  const legacyDma = family.startsWith('STM32F1') || family.startsWith('STM32F0');
  const streamMap = DMA_STREAMS[familyKey] ?? {};
  const dmaSpecs = requestsForInstance(peripheral.instance, family, peripheral.dmaControllers);
  const instanceRequests = [
    ...new Set([
      ...Object.keys(streamMap).filter((request) => request.startsWith(`${peripheral.instance}_`)),
      ...dmaSpecs.map((spec) => spec.request),
    ]),
  ];
  const usedDma = new Set(peripheral.dma.map((row) => row.request));
  const nextDma = instanceRequests.find((request) => !usedDma.has(request));
  const streamOptions = (request: string) =>
    dmaSpecs.find((spec) => spec.request === request)?.streams ?? streamMap[request] ?? [];
  const directionFor = (request: string) => (request.endsWith('_RX') ? 'p2m' : 'm2p');
  const selectedRow = peripheral.dma[selectedDma];
  const dmaCaps = familyKey === 'STM32F4' ? { fifo: true, burst: true } : { fifo: false, burst: false };

  const irqRows = (() => {
    const rows = groupGlobalIrqs(peripheral.irqs, peripheral.instance);
    const usartIrq = `${peripheral.instance}_IRQn`;
    if (!rows.some((row) => row.irq === usartIrq)) {
      rows.unshift({
        name: `${peripheral.instance} global interrupt`,
        irq: usartIrq,
        enabled: false,
        preempt: 0,
        sub: 0,
      });
    }
    return rows;
  })();

  useEffect(() => {
    if (selectedDma >= peripheral.dma.length) {
      setSelectedDma(Math.max(0, peripheral.dma.length - 1));
    }
  }, [peripheral.dma.length, selectedDma]);

  useEffect(() => {
    if (tab !== 'dma' || !selectedRow) return;
    settingsRef.current?.scrollIntoView({ block: 'nearest' });
  }, [selectedDma, tab]);

  useEffect(() => {
    if (!active) return;
    const normalized = peripheral.dma
      .filter((row) => streamOptions(row.request).length > 0)
      .map((row) => {
        const options = streamOptions(row.request);
        const stream = options.includes(row.stream) ? row.stream : options[0]!;
        return { ...row, stream, direction: directionFor(row.request) };
      });
    if (JSON.stringify(normalized) !== JSON.stringify(peripheral.dma)) {
      onConfig(peripheral.instance, { dma: normalized });
    }
  }, [peripheral.dma]);

  const updateIrq = (key: string, patch: Partial<{ enabled: boolean; preempt: number; sub: number }>) => {
    onConfig(peripheral.instance, { irqs: updateGlobalIrq(peripheral.irqs, key, patch) });
  };

  const updateDma = (index: number, patch: Record<string, unknown>) => {
    const next = peripheral.dma.map((row, i) => (i === index ? { ...row, ...patch } : row));
    onConfig(peripheral.instance, { dma: next });
  };

  if (compact)
    return (
      <>
        <div className="row heading">
          <div className="square">
            <Icon n="sliders" s={22} />
          </div>
          <div>
            <h2>{peripheral.instance}</h2>
            <small>{active ? '已启用' : '未启用'}</small>
          </div>
          <span className="grow" />
          <button
            className="device-switch"
            role="switch"
            aria-label="启用串口"
            aria-checked={active}
            disabled={busy}
            onClick={() => void setUartEnabled(!active)}
          />
        </div>
        <h4>参数设置</h4>
        <label className="field">
          模式
          <select
            disabled={!active || busy}
            value={mode || modeChoices[0]}
            onChange={(e) => void onPeripheral(peripheral.instance, e.target.value, params)}
          >
            {modeChoices.map((x) => (
              <option key={x} value={x}>
                {x === 'Asynchronous' ? '异步' : x === 'Synchronous' ? '同步' : x}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          波特率
          <input
            disabled={!active || busy}
            type="number"
            value={baud}
            onChange={(e) => setBaud(e.target.value)}
            onBlur={() => commitBaud(baud)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
          />
        </label>
        {Object.entries({ wordLength: '字长', stopBits: '停止位', parity: '校验' }).map(([key, label]) => {
          const values = peripheral.paramSpecs[key]?.values;
          return values?.length ? (
            <label key={key} className="field">
              {label}
              <select
                disabled={!active || busy}
                value={String(params[key])}
                onChange={(e) => setParam(key, values[e.target.selectedIndex])}
              >
                {values.map((v) => (
                  <option key={String(v)}>{String(v)}</option>
                ))}
              </select>
            </label>
          ) : null;
        })}
        <hr />
        <h4>关联引脚</h4>
        <div className="wrap">
          {pins.map((p) => (
            <button key={p.name} title={p.signal ?? p.name} onClick={() => jumpToPin?.(p.name)}>
              {p.name}
            </button>
          ))}
        </div>
      </>
    );
  return (
    <div className="uart-config serial-all" key={mode || 'disabled'}>
      <label className="generic-enable">
        <input
          type="checkbox"
          checked={active}
          disabled={busy}
          onChange={(event) => void setUartEnabled(event.target.checked)}
        />
        <span>Enable {peripheral.instance}</span>
      </label>

      <div className="uart-mode-row">
        <label className="uart-label">Mode</label>
        <Dropdown
          value={mode || (peripheral.modes[0] ?? 'Asynchronous')}
          disabled={busy || !active}
          options={modeChoices.map((item) => ({
            value: item,
            label: item,
          }))}
          onChange={(value) => void onPeripheral(peripheral.instance, value, params)}
        />
      </div>

      {!uart45 && (
        <div className="uart-mode-row">
          <label className="uart-label">Hardware Flow Control (RS232)</label>
          <Dropdown
            value={String(params.flowControl ?? 'none')}
            disabled={busy || !active}
            options={[
              { value: 'none', label: 'Disable' },
              { value: 'rtscts', label: 'Enable' },
            ]}
            onChange={(value) => setParam('flowControl', value)}
          />
        </div>
      )}

      <div className="uart-toolbar">
        <button className="btn" onClick={reset} disabled={busy || !active}>
          Reset Configuration
        </button>
      </div>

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

      {tab === 'params' && (
        <div className="uart-pane">
          <p className="hint"></p>

          {!active ? (
            <p className="hint">Mode 为 Disable 时没有可配置参数。</p>
          ) : (
            <>
              <div className="uart-group">
                <div className="uart-group-title">Basic Parameters</div>
                <div className="uart-row">
                  <span className="uart-label">Baud Rate</span>
                  <div className="uart-control">
                    <div className="number-stepper">
                      <input
                        type="number"
                        value={baud}
                        disabled={busy}
                        onChange={(e) => setBaud(e.target.value)}
                        onBlur={() => commitBaud(baud)}
                        min={1200}
                        max={10500000}
                      />
                      <div className="stepper-buttons">
                        <button
                          type="button"
                          aria-label="增加波特率"
                          disabled={busy}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => stepBaud(100)}
                        >
                          <svg width="9" height="9" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="3">
                            <path d="M6 15l6-6 6 6" />
                          </svg>
                        </button>
                        <button
                          type="button"
                          aria-label="降低波特率"
                          disabled={busy}
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => stepBaud(-100)}
                        >
                          <svg width="9" height="9" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="3">
                            <path d="M6 9l6 6 6-6" />
                          </svg>
                        </button>
                      </div>
                    </div>
                    <small>Bits/s</small>
                  </div>
                </div>
                <div className="uart-row">
                  <span className="uart-label">Baud Error</span>
                  <div className="uart-control">
                    <span className={baudError > 3 ? 'baud-error bad' : 'baud-error'}>
                      {baudError.toFixed(2)}%
                    </span>
                  </div>
                </div>
                <div className="uart-row">
                  <span className="uart-label">Word Length</span>
                  <div className="uart-control">{enumParam('wordLength', WORD_LENGTH)}</div>
                </div>
                <div className="uart-row">
                  <span className="uart-label">Parity</span>
                  <div className="uart-control">{enumParam('parity', PARITY)}</div>
                </div>
                <div className="uart-row">
                  <span className="uart-label">Stop Bits</span>
                  <div className="uart-control">{enumParam('stopBits', STOP_BITS)}</div>
                </div>
              </div>

              <div className="uart-group">
                <div className="uart-group-title">Advanced Parameters</div>
                <div className="uart-row">
                  <span className="uart-label">Data Direction</span>
                  <div className="uart-control">{enumParam('dataDirection', DIRECTION)}</div>
                </div>
                {!family?.startsWith('STM32F1') && (
                  <>
                    <div className="uart-row">
                      <span className="uart-label">Over Sampling</span>
                      <div className="uart-control">{enumParam('overSampling', OVERSAMPLING)}</div>
                    </div>
                    <div className="uart-row">
                      <span className="uart-label">One Bit Sampling</span>
                      <div className="uart-control">
                        <BooleanField
                          checked={Boolean(params.oneBitMethod)}
                          onChange={(nextChecked) => setParam('oneBitMethod', nextChecked)}
                        />
                      </div>
                    </div>
                  </>
                )}
              </div>

              {modeParamKeys.length > 0 && (
                <div className="uart-group">
                  <div className="uart-group-title">Mode Parameters</div>
                  {modeParamKeys.map((key) => {
                    const spec = peripheral.paramSpecs[key];
                    const labels = MODE_VALUE_LABELS[key];
                    return (
                      <div className="uart-row" key={key}>
                        <span className="uart-label">{MODE_LABELS[key]}</span>
                        <div className="uart-control">
                          {labels || spec?.values ? (
                            enumParam(key, labels)
                          ) : (
                            <input
                              type="text"
                              inputMode="numeric"
                              key={`${mode}-${key}`}
                              defaultValue={String(peripheral.params[key] ?? spec?.default ?? 0)}
                              disabled={busy}
                              onBlur={(e) => setParam(key, Number(e.target.value))}
                            />
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {modeNote && <p className="note">{modeNote}</p>}
            </>
          )}
        </div>
      )}

      {tab === 'constants' && (
        <div className="uart-pane">
          {peripheral.constants.length === 0 ? (
            <p className="hint">No user constants are defined.</p>
          ) : (
            peripheral.constants.map((constant, index) => (
              <div className="constant-row" key={index}>
                <input
                  defaultValue={constant.name}
                  placeholder="Name"
                  onBlur={(e) => {
                    const next = peripheral.constants.map((item, i) =>
                      i === index ? { ...item, name: e.target.value } : item,
                    );
                    onConfig(peripheral.instance, { constants: next });
                  }}
                />
                <input
                  defaultValue={constant.value}
                  placeholder="Value"
                  onBlur={(e) => {
                    const next = peripheral.constants.map((item, i) =>
                      i === index ? { ...item, value: e.target.value } : item,
                    );
                    onConfig(peripheral.instance, { constants: next });
                  }}
                />
                <button
                  className="icon-btn"
                  title="删除常量"
                  onClick={() =>
                    onConfig(peripheral.instance, {
                      constants: peripheral.constants.filter((_, i) => i !== index),
                    })
                  }
                >
                  ×
                </button>
              </div>
            ))
          )}
          <button
            className="btn"
            onClick={() =>
              onConfig(peripheral.instance, {
                constants: [...peripheral.constants, { name: '', value: '' }],
              })
            }
          >
            Add Constant
          </button>
        </div>
      )}

      {tab === 'nvic' && (
        <div className="uart-pane">
          <div className="nvic-table">
            <div className="nvic-head">
              <span>NVIC Interrupt Table</span>
              <span>Add</span>
              <span>Preemption Priority</span>
              <span>Sub Priority</span>
            </div>
            {irqRows.map((row) => (
              <div className="nvic-row" key={row.source ?? row.irq}>
                <span>{row.name}</span>
                <input
                  type="checkbox"
                  checked={row.enabled}
                  disabled={!active}
                  onChange={(e) => updateIrq(row.source ?? row.irq, { enabled: e.target.checked })}
                />
                <input
                  type="text"
                  inputMode="numeric"
                  value={row.preempt}
                  disabled={!active || !row.enabled}
                  onChange={(e) => updateIrq(row.source ?? row.irq, { preempt: Number(e.target.value) })}
                />
                <input
                  type="text"
                  inputMode="numeric"
                  value={row.sub}
                  disabled={!active || !row.enabled}
                  onChange={(e) => updateIrq(row.source ?? row.irq, { sub: Number(e.target.value) })}
                />
              </div>
            ))}
          </div>
          <p className="hint">
            启用 DMA 后，对应 DMA Stream 中断会自动加入此表并默认使能；生成时每个勾选项写入一条 NVIC_Init。
          </p>
        </div>
      )}

      {tab === 'dma' && (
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
            {peripheral.dma.length === 0 ? (
              <div className="dma-empty">暂无 DMA 请求</div>
            ) : (
              peripheral.dma.map((row, index) => (
                <div
                  className={`dma-row ${index === selectedDma ? 'selected' : ''}`}
                  key={index}
                  onClick={() => setSelectedDma(index)}
                >
                  <span className="dma-cell">{row.request}</span>
                  <Dropdown
                    size="sm"
                    value={row.stream}
                    options={streamOptions(row.request).map((stream) => ({
                      value: stream,
                      label: stream,
                    }))}
                    onChange={(value) => updateDma(index, { stream: value, direction: directionFor(row.request) })}
                  />
                  {!legacyDma && (
                    <span className="dma-cell">
                      CH{requestSpec(row.request, family)?.channel ?? row.channel ?? 0}
                    </span>
                  )}
                  <span className="dma-cell">
                    {directionFor(row.request) === 'p2m' ? 'Peripheral → Memory' : 'Memory → Peripheral'}
                  </span>
                  <Dropdown
                    size="sm"
                    value={row.priority}
                    options={[
                      { value: 'low', label: 'Low' },
                      { value: 'medium', label: 'Medium' },
                      { value: 'high', label: 'High' },
                      { value: 'veryhigh', label: 'Very High' },
                    ]}
                    context="dma-priority"
                    onChange={(value) => updateDma(index, { priority: value })}
                  />
                  <button
                    className="icon-btn"
                    title="删除 DMA 请求"
                    onClick={() =>
                      onConfig(peripheral.instance, {
                        dma: peripheral.dma.filter((_, i) => i !== index),
                      })
                    }
                  >
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      aria-hidden="true"
                    >
                      <path d="M4 7h16M9 7V5h6v2M6 7l1 14h10l1-14M10 11v6M14 11v6" />
                    </svg>
                  </button>
                </div>
              ))
            )}
          </div>
          <button
            className="btn"
            style={{ marginTop: 10 }}
            disabled={!active || busy || !nextDma}
            onClick={() => {
              if (!nextDma) return;
              const stream = streamOptions(nextDma)[0] ?? '';
              onConfig(peripheral.instance, {
                dma: [
                  ...peripheral.dma,
                  {
                    request: nextDma,
                    stream,
                    direction: directionFor(nextDma),
                    priority: 'low',
                    channel: requestSpec(nextDma, family)?.channel ?? 0,
                    ...DMA_DEFAULTS,
                  },
                ],
              });
              setSelectedDma(peripheral.dma.length);
            }}
          >
            {nextDma ? 'Add Request' : 'All Requests Added'}
          </button>
          {selectedRow && (
            <div className="dma-settings" ref={settingsRef}>
              <div className="dma-settings-title">DMA Request Settings</div>
              <DmaRemapField
                row={selectedRow}
                family={family}
                busy={busy}
                onChange={(patch) => updateDma(selectedDma, patch)}
              />
              {!family.startsWith('STM32F1') && !family.startsWith('STM32F0') && (
                <div className="dma-settings-row">
                  <span>Buffer Size</span>
                  <input
                    type="number"
                    min={1}
                    max={65535}
                    value={selectedRow.bufferSize ?? ''}
                    placeholder="默认"
                    onChange={(e) =>
                      updateDma(selectedDma, {
                        bufferSize: Math.max(1, Math.min(65535, Number(e.target.value) || 1)),
                      })
                    }
                  />
                  <span />
                </div>
              )}

              <div className="dma-settings-row">
                <span>Mode</span>
                <div className="dma-span2">
                  <Dropdown
                    value={selectedRow.mode ?? DMA_DEFAULTS.mode}
                    options={[
                      { value: 'normal', label: 'Normal' },
                      { value: 'circular', label: 'Circular' },
                    ]}
                    onChange={(value) => updateDma(selectedDma, { mode: value })}
                  />
                </div>
              </div>
              <div className="dma-settings-row">
                <span>Increment Address</span>
                <label className="dma-check">
                  <span>Peripheral</span>
                  <input
                    type="checkbox"
                    checked={selectedRow.periphInc ?? DMA_DEFAULTS.periphInc}
                    onChange={(e) => updateDma(selectedDma, { periphInc: e.target.checked })}
                  />
                </label>
                <label className="dma-check">
                  <span>Memory</span>
                  <input
                    type="checkbox"
                    checked={selectedRow.memInc ?? DMA_DEFAULTS.memInc}
                    onChange={(e) => updateDma(selectedDma, { memInc: e.target.checked })}
                  />
                </label>
              </div>
              <div className="dma-settings-row">
                <span>Data Width</span>
                <div className="dma-field">
                  <span className="dma-field-label">Peripheral</span>
                  <Dropdown
                    value={selectedRow.periphDataWidth ?? DMA_DEFAULTS.periphDataWidth}
                    options={[
                      { value: 'byte', label: 'Byte' },
                      { value: 'halfword', label: 'Half Word' },
                      { value: 'word', label: 'Word' },
                    ]}
                    onChange={(value) => updateDma(selectedDma, { periphDataWidth: value })}
                  />
                </div>
                <div className="dma-field">
                  <span className="dma-field-label">Memory</span>
                  <Dropdown
                    value={selectedRow.memDataWidth ?? DMA_DEFAULTS.memDataWidth}
                    options={[
                      { value: 'byte', label: 'Byte' },
                      { value: 'halfword', label: 'Half Word' },
                      { value: 'word', label: 'Word' },
                    ]}
                    onChange={(value) => updateDma(selectedDma, { memDataWidth: value })}
                  />
                </div>
              </div>
              {dmaCaps.fifo && (
                <>
                  <div className="dma-settings-row">
                    <span>Use Fifo</span>
                    <input
                      type="checkbox"
                      checked={selectedRow.useFifo ?? DMA_DEFAULTS.useFifo}
                      onChange={(e) =>
                        updateDma(
                          selectedDma,
                          e.target.checked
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
                    <Dropdown
                      value={selectedRow.fifoThreshold ?? DMA_DEFAULTS.fifoThreshold}
                      disabled={!selectedRow.useFifo}
                      options={[
                        { value: 'quarter', label: '1/4' },
                        { value: 'half', label: '1/2' },
                        { value: 'threeQuarter', label: '3/4' },
                        { value: 'full', label: 'Full' },
                      ]}
                      onChange={(value) => updateDma(selectedDma, { fifoThreshold: value })}
                    />
                    <span />
                  </div>
                  <div className="dma-settings-row">
                    <span>Burst Size</span>
                    <div className="dma-field">
                      <span className="dma-field-label">Peripheral</span>
                      <Dropdown
                        value={selectedRow.periphBurst ?? DMA_DEFAULTS.periphBurst}
                        disabled={!selectedRow.useFifo}
                        options={[
                          { value: 'single', label: 'Single' },
                          { value: 'inc4', label: '4 Beats' },
                          { value: 'inc8', label: '8 Beats' },
                          { value: 'inc16', label: '16 Beats' },
                        ]}
                        onChange={(value) => updateDma(selectedDma, { periphBurst: value })}
                      />
                    </div>
                    <div className="dma-field">
                      <span className="dma-field-label">Memory</span>
                      <Dropdown
                        value={selectedRow.memBurst ?? DMA_DEFAULTS.memBurst}
                        disabled={!selectedRow.useFifo}
                        options={[
                          { value: 'single', label: 'Single' },
                          { value: 'inc4', label: '4 Beats' },
                          { value: 'inc8', label: '8 Beats' },
                          { value: 'inc16', label: '16 Beats' },
                        ]}
                        onChange={(value) => updateDma(selectedDma, { memBurst: value })}
                      />
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {tab === 'gpio' && (
        <div className="uart-pane">
          <GpioSettingsTable pins={pins} family={family} onPinConfig={onPinConfig} onLabel={onLabel} />
          <p className="hint">点击引脚行可编辑 GPIO 输出电平、模式、上下拉、速度与标签。</p>
        </div>
      )}
    </div>
  );
}
