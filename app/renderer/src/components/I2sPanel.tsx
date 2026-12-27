import { i2sParams, AUDIO_FREQS, DATA_FORMATS, STANDARD_LABELS, MODE_LABELS, realAudioFreq } from '../../../../src/core/spi';
import PropertyPanel from './PropertyPanel';
import {RouteTab} from './RouteTab';
import { useEffect, useRef, useState } from 'react';
import type { DmaRow, GuiPeripheral, GuiPin, NvicEntry } from '../../../shared/types';
import Dropdown from './Dropdown';

import GpioSettingsTable from './GpioSettingsTable';

interface Props {
  peripheral: GuiPeripheral;
  config?: { mode?: string; params?: Record<string, unknown> };
  pins: GuiPin[];
  family?: string;
  i2sClockHz: number;
  busy: boolean;
  onPeripheral: (instance: string, mode: string | null, params?: Record<string, unknown>) => void;
  onConfig: (
    instance: string,
    patch: { dma?: DmaRow[]; irqs?: NvicEntry[]; constants?: { name: string; value: string }[] },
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

const PREFERRED: Record<string, Record<string, string>> = {
  I2S2: { WS: 'PB12', CK: 'PB13', SD: 'PB15', MCK: 'PC6' },
  I2S3: { WS: 'PA15', CK: 'PB3', SD: 'PB5', MCK: 'PC7' },
};

const MODE_LABEL: Record<string, string> = {
  'master-tx': 'Master Transmit',
  'master-rx': 'Master Receive',
  'slave-tx': 'Slave Transmit',
  'slave-rx': 'Slave Receive',
};

export default function I2sPanel({
  peripheral,
  config,
  pins,
  family,
  i2sClockHz,
  busy,
  onPeripheral,
  onConfig,
  onAssignMany,
  onPinConfig,
  onLabel,
}: Props) {
  const [tab, setTab] = useState('params');

  const [draftConstant, setDraftConstant] = useState({ name: '', value: '' });
  const syncRunning = useRef(false);
  const syncQueued = useRef<{ pin: string; signal: string | null }[] | null>(null);
  const enabled = config?.mode === 'Enabled';
  const params: Record<string, unknown> = i2sParams(config?.params);
  const realFreq = realAudioFreq(i2sClockHz, params);
  const freqError = ((realFreq - (Number(params.audioFreq) || 8000)) / (Number(params.audioFreq) || 8000)) * 100;
  const setValue = (key: string, value: unknown) =>
    onPeripheral(peripheral.instance, 'Enabled', { ...params, [key]: value });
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
    const wanted = ['WS', 'CK', 'SD', ...(params.mclk ? ['MCK'] : [])].map(
      (signal) => `${peripheral.instance}_${signal}`,
    );
    const entries: { pin: string; signal: string | null }[] = [];
    for (const pin of pins) {
      if (pin.signal?.startsWith(`${peripheral.instance}_`) && !wanted.includes(pin.signal)) {
        entries.push({ pin: pin.name, signal: null });
      }
    }
    for (const signal of wanted) {
      if (pins.some((pin) => pin.signal === signal)) continue;
      const preferred = PREFERRED[peripheral.instance]?.[signal.split('_')[1] ?? ''];
      const candidate =
        pins.find(
          (pin) =>
            pin.name === preferred &&
            (!pin.signal || pin.signal.startsWith(`${peripheral.instance}_`)) &&
            pin.candidates.includes(signal),
        ) ??
        pins.find(
          (pin) =>
            (!pin.signal || pin.signal.startsWith(`${peripheral.instance}_`)) &&
            pin.candidates.includes(signal),
        );
      if (candidate) entries.push({ pin: candidate.name, signal });
    }
    if (entries.length > 0) void syncPins(entries);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, params.mclk]);

  const i2sPins = pins.filter((pin) => pin.signal?.startsWith(`${peripheral.instance}_`));
  const irqs = peripheral.irqs ?? [];

  const isMaster = !String(params.i2sMode).includes('-slave');

  return (
    <PropertyPanel className="adc-config">
      <div className="uart-tabs">
        {[
          ['params', 'Parameter Settings'],
          ['constants', 'User Constants'],
          ['nvic', 'NVIC Settings'],
          ['dma', 'DMA Settings'],
          ['gpio', 'GPIO Settings'],
        ].map(([id, label]) => (
          <button
            key={id}
            className={tab === id ? 'active' : ''}
            onClick={() => setTab(id ?? 'params')}
          >
            {label}
          </button>
        ))}
      </div>

      <label className="generic-enable">
        <input
          type="checkbox"
          checked={enabled}
          disabled={busy}
          onChange={(event) =>
            onPeripheral(
              peripheral.instance,
              event.target.checked ? 'Enabled' : null,
              params,
            )
          }
        />
        <span>Enable {peripheral.instance}</span>
      </label>

      {tab === 'params' && (
        <>
          <div className="adc-group-title">I2S Configuration</div>
          <div className="watchdog-row">
            <span className="uart-label" title="选择 I2S 的主/从与发送/接收方向">Transmission Mode</span>
            <Dropdown
              value={enabled ? String(params.i2sMode) : 'disable'}
              options={[
                { value: 'disable', label: 'Disable' },
                ...Object.entries(MODE_LABELS).map(([value, label]) => ({ value, label })),
              ]}
              disabled={busy}
              onChange={(value) => {
                if (value === 'disable') {
                  onPeripheral(peripheral.instance, null, params);
                  return;
                }
                const nextMaster = !value.includes('-slave');
                onPeripheral(peripheral.instance, 'Enabled', {
                  ...params,
                  i2sMode: value,
                  mclk: nextMaster ? Boolean(params.mclk) : false,
                });
              }}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label" title="I2S 协议格式：Philips、MSB、LSB 或 PCM">Communication Standard</span>
            <Dropdown
              value={String(params.standard)}
              options={Object.entries(STANDARD_LABELS).map(([value, label]) => ({ value, label }))}
              disabled={!enabled}
              onChange={(value) => setValue('standard', value)}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label" title="音频采样数据位数，影响 DMA 数据宽度">Data and Frame Format</span>
            <Dropdown
              value={String(params.dataFormat)}
              options={Object.entries(DATA_FORMATS).map(([value, item]) => ({ value, label: item.label }))}
              disabled={!enabled}
              onChange={(value) => setValue('dataFormat', value)}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label" title="选择标准采样率，或选择 Custom Freq 手动输入">Selected Audio Frequency</span>
            <Dropdown
              value={
                params.audioCustom || !AUDIO_FREQS.includes(Number(params.audioFreq))
                  ? 'custom'
                  : String(params.audioFreq)
              }
              options={[
                { value: 'custom', label: 'Custom Freq' },
                ...AUDIO_FREQS.map((freq) => ({
                  value: String(freq),
                  label: freq >= 1000 ? `${freq / 1000} KHz` : `${freq} Hz`,
                })),
              ]}
              disabled={!enabled}
              onChange={(value) => {
                if (value === 'custom') return setValue('audioCustom', true);
                onPeripheral(peripheral.instance, 'Enabled', {
                  ...params,
                  audioCustom: false,
                  audioFreq: Number(value),
                });
              }}
            />
          </div>
          {(params.audioCustom || !AUDIO_FREQS.includes(Number(params.audioFreq))) && (
            <div className="watchdog-row">
              <span className="uart-label" title="Custom Freq，范围 8 kHz 到 192 kHz">Custom Audio Frequency (Hz)</span>
              <div className="uart-control">
                <input
                  type="text"
                  inputMode="numeric"
                  value={Number(params.audioFreq)}
                  disabled={!enabled}
                  onChange={(event) => setNumber('audioFreq', event.target.value, 8000, 192000)}
                />
              </div>
            </div>
          )}
          <div className="watchdog-row">
            <span className="uart-label" title="SPL 根据 SYSCLK、MCLK 和 I2S 分频实际计算出的采样率，只读">Real Audio Frequency</span>
            <div className="uart-control">
              <span className="hint">{realFreq.toFixed(2)} Hz</span>
            </div>
          </div>
          <div className="watchdog-row">
            <span className="uart-label" title="实际采样率与目标采样率的相对误差，只读">Error between Selected and Real</span>
            <div className="uart-control">
              <span className="hint">{freqError.toFixed(3)} %</span>
            </div>
          </div>

          <div className="adc-group-title">Clock Parameters</div>
          <div className="watchdog-row">
            <span className="uart-label" title="主模式下是否输出 MCLK 给外部音频器件；启用后额外占用 MCK 引脚">Master Clock Output</span>
            <Dropdown
              value={isMaster && params.mclk ? 'enabled' : 'disabled'}
              options={[
                { value: 'disabled', label: 'Disabled' },
                { value: 'enabled', label: 'Enabled' },
              ]}
              disabled={!enabled || !isMaster}
              onChange={(value) => setValue('mclk', value === 'enabled')}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label" title="I2S 空闲时钟电平，多数音频器件使用 Low">Clock Polarity</span>
            <Dropdown
              value={String(params.cpol)}
              options={[
                { value: 'low', label: 'Low' },
                { value: 'high', label: 'High' },
              ]}
              disabled={!enabled}
              onChange={(value) => setValue('cpol', value)}
            />
          </div>
          <div className="hint">
            自动引脚：{i2sPins.length > 0 ? i2sPins.map((pin) => `${pin.name} ${pin.signal}`).join(' · ') : '启用后自动分配'}
          </div>
        </>
      )}

      {tab === 'constants' && (
        <PropertyPanel className="adc-params">
          {(peripheral.constants ?? []).map((constant, index) => (
            <div className="constant-row" key={index}>
              <input
                defaultValue={constant.name}
                placeholder="Name"
                onBlur={(event) =>
                  onConfig(peripheral.instance, {
                    constants: (peripheral.constants ?? []).map((item, i) =>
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
                    constants: (peripheral.constants ?? []).map((item, i) =>
                      i === index ? { ...item, value: event.target.value } : item,
                    ),
                  })
                }
              />
              <button
                className="icon-btn"
                title="删除常量"
                onClick={() =>
                  onConfig(peripheral.instance, {
                    constants: (peripheral.constants ?? []).filter((_, i) => i !== index),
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
                void onConfig(peripheral.instance, {
                  constants: [...(peripheral.constants ?? []), draftConstant],
                });
                setDraftConstant({ name: '', value: '' });
              }}
            >
              Add
            </button>
          </div>
          <p className="hint">User Constants 会写入外设头文件，例如 I2S_BUFFER_SIZE 64。</p>
        </PropertyPanel>
      )}

      {tab === 'nvic' && <RouteTab type="nvic" />}

      {tab === 'dma' && <RouteTab type="dma" />}

      {tab === 'gpio' && (
        <GpioSettingsTable
          pins={i2sPins}
          family={family ?? 'STM32F1'}
          onPinConfig={onPinConfig}
          onLabel={onLabel}
        />
      )}

      <p className="hint">
        {peripheral.instance.replace('I2S', 'SPI')} 与本外设互斥；启用本外设时对应 SPI 会自动关闭。
      </p>
    </PropertyPanel>
  );
}
