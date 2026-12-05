import { useEffect, useRef, useState } from 'react';
import type { DmaRow, GuiPeripheral, GuiPin, NvicEntry } from '../../../shared/types';
import Dropdown from './Dropdown';
import GpioSettingsTable from './GpioSettingsTable';

interface Props {
  peripheral: GuiPeripheral;
  config?: { mode?: string; params?: Record<string, unknown> };
  pins: GuiPin[];
  family?: string;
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

const DEFAULTS: Record<string, unknown> = {
  usbRole: 'device',
  speed: 'full',
  vbusSensing: true,
  sofOutput: false,
  usbClass: 'hid',
  vid: '0x0483',
  pid: '0x5710',
  manufacturer: 'STMicroelectronics',
  product: 'HiCode HID Device',
  maxPower: 100,
};

const PREFERRED: Record<string, string> = { DM: 'PA11', DP: 'PA12', VBUS: 'PA9', ID: 'PA10' };

export default function UsbPanel({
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
  const [draftConstant, setDraftConstant] = useState({ name: '', value: '' });
  const syncRunning = useRef(false);
  const syncQueued = useRef<{ pin: string; signal: string | null }[] | null>(null);
  const enabled = config?.mode === 'Enabled';
  const params: Record<string, unknown> = { ...DEFAULTS, ...(config?.params ?? {}) };
  const isOtg = peripheral.instance === 'USB_OTG_FS';
  const signalPrefix = peripheral.instance === 'USB_OTG_HS' ? 'USB_OTG_HS' : isOtg ? 'USB_OTG_FS' : 'USB';
  const showDevice = String(params.usbRole) !== 'host';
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
        .filter((pin) => (pin.signal ?? '').startsWith(`${signalPrefix}_`))
        .map((pin) => ({ pin: pin.name, signal: null }));
      if (stale.length > 0) void syncPins(stale);
      return;
    }
    const entries: { pin: string; signal: string | null }[] = [];
    const signals = [`${signalPrefix}_DM`, `${signalPrefix}_DP`];
    if (isOtg && params.vbusSensing) signals.push(`${signalPrefix}_VBUS`);
    if (isOtg && (params.usbRole === 'otg' || params.usbRole === 'host')) signals.push(`${signalPrefix}_ID`);
    for (const signal of signals) {
      if (pins.some((pin) => pin.signal === signal)) continue;
      const suffix = signal.split('_').pop() ?? '';
      const preferred = PREFERRED[suffix];
      const candidate =
        pins.find((pin) => pin.name === preferred && (!pin.signal || pin.signal.startsWith(signalPrefix))) ??
        pins.find((pin) => !pin.signal && pin.candidates.includes(signal));
      if (candidate) entries.push({ pin: candidate.name, signal });
    }
    if (entries.length > 0) void syncPins(entries);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, isOtg, params.vbusSensing, params.usbRole]);

  const usbPins = pins.filter((pin) => (pin.signal ?? '').startsWith(`${signalPrefix}_`));
  const irqs = peripheral.irqs ?? [];
  const updateIrq = (irq: string, patch: Partial<NvicEntry>) => {
    void onConfig(peripheral.instance, {
      irqs: irqs.map((entry) =>
        (entry.source ?? entry.irq) === irq ? { ...entry, ...patch } : entry,
      ),
    });
  };

  return (
    <div className="adc-config">
      <div className="uart-tabs">
        {[
          ['params', 'Parameter Settings'],
          ['constants', 'User Constants'],
          ['nvic', 'NVIC Settings'],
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
            onPeripheral(peripheral.instance, event.target.checked ? 'Enabled' : null, params)
          }
        />
        <span data-tip="启用 USB 外设；F103 生成 Device FS，F105/F107 按所选角色生成 Host/Device/OTG">Enable USB</span>
      </label>

      {tab === 'params' && (
        <>
          <div className="adc-group-title">USB Configuration</div>
          <div className="watchdog-row">
            <span className="uart-label" data-tip={isOtg ? 'OTG FS 支持 Device / Host / OTG；F103 USB 只支持 Device' : 'F103 USB 只支持 Device FS，不支持 Host/OTG'}>USB Mode</span>
            <Dropdown
              value={String(params.usbRole)}
              options={
                isOtg
                  ? [
                      { value: 'device', label: 'Device only' },
                      { value: 'host', label: 'Host only' },
                      { value: 'otg', label: 'OTG' },
                    ]
                  : [{ value: 'device', label: 'Device only' }]
              }
              disabled={!enabled || !isOtg}
              onChange={(value) => setValue('usbRole', value)}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label" data-tip="STM32F1 USB 固定为 Full Speed 12 Mbit/s">Speed</span>
            <Dropdown
              value="full"
              options={[{ value: 'full', label: 'Full Speed (12 Mbit/s)' }]}
              disabled
              onChange={() => undefined}
            />
          </div>
          {isOtg && (
            <>
              <div className="watchdog-row">
                <span className="uart-label" data-tip="OTG 模式下检测 VBUS 输入">VBUS Sensing</span>
                <Dropdown
                  value={params.vbusSensing ? 'enabled' : 'disabled'}
                  options={[
                    { value: 'enabled', label: 'Enabled' },
                    { value: 'disabled', label: 'Disabled' },
                  ]}
                  disabled={!enabled}
                  onChange={(value) => setValue('vbusSensing', value === 'enabled')}
                />
              </div>
              <div className="watchdog-row">
                <span className="uart-label" data-tip="OTG Host 模式输出 SOF">SOF Output</span>
                <Dropdown
                  value={params.sofOutput ? 'enabled' : 'disabled'}
                  options={[
                    { value: 'enabled', label: 'Enabled' },
                    { value: 'disabled', label: 'Disabled' },
                  ]}
                  disabled={!enabled || String(params.usbRole) !== 'host'}
                  onChange={(value) => setValue('sofOutput', value === 'enabled')}
                />
              </div>
            </>
          )}

          {showDevice && (
            <>
          <div className="adc-group-title">Device Descriptor</div>
          <div className="watchdog-row">
            <span className="uart-label" data-tip="第一版实现 HID 类，使用 STM32 USB-FS-Device Library">USB Class</span>
            <Dropdown
              value="hid"
              options={[{ value: 'hid', label: 'HID' }]}
              disabled
              onChange={() => undefined}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label" data-tip="USB Vendor ID，默认使用 ST 示例值 0x0483">VID</span>
            <div className="uart-control">
              <input
                type="text"
                value={String(params.vid)}
                disabled={!enabled}
                onChange={(event) => setValue('vid', event.target.value)}
              />
            </div>
          </div>
          <div className="watchdog-row">
            <span className="uart-label" data-tip="USB Product ID">PID</span>
            <div className="uart-control">
              <input
                type="text"
                value={String(params.pid)}
                disabled={!enabled}
                onChange={(event) => setValue('pid', event.target.value)}
              />
            </div>
          </div>
          <div className="watchdog-row">
            <span className="uart-label" data-tip="设备描述符中的厂商字符串">Manufacturer String</span>
            <div className="uart-control">
              <input
                type="text"
                value={String(params.manufacturer)}
                disabled={!enabled}
                onChange={(event) => setValue('manufacturer', event.target.value)}
              />
            </div>
          </div>
          <div className="watchdog-row">
            <span className="uart-label" data-tip="设备描述符中的产品字符串">Product String</span>
            <div className="uart-control">
              <input
                type="text"
                value={String(params.product)}
                disabled={!enabled}
                onChange={(event) => setValue('product', event.target.value)}
              />
            </div>
          </div>
          <div className="watchdog-row">
            <span className="uart-label" data-tip="USB 配置描述符中的最大功耗，单位 mA">Max Power (mA)</span>
            <div className="uart-control">
              <input
                type="text"
                inputMode="numeric"
                value={Number(params.maxPower)}
                disabled={!enabled}
                onChange={(event) => setNumber('maxPower', event.target.value, 0, 500)}
              />
            </div>
          </div>
            </>
          )}
          <p className="hint">
            {isOtg
              ? '时钟：USB OTG FS 48 MHz。GPIO：PA11 USB_OTG_FS_DM、PA12 USB_OTG_FS_DP；OTG 可增加 PA9 VBUS、PA10 ID。驱动：STM32 USB OTG Library。'
              : '时钟：USB 48 MHz。GPIO：PA11 USB_DM、PA12 USB_DP。驱动：STM32 USB-FS-Device Library。'}
          </p>
        </>
      )}

      {tab === 'constants' && (
        <div className="adc-params">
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
        </div>
      )}

      {tab === 'nvic' && (
        <div className="nvic-table">
          <div className="nvic-head">
            <span data-tip="USB 中断向量表。F103 USB FS 使用 LP/HP 与 USBWakeUp；F105/F107 OTG 使用 OTG_FS 与 OTG_FS_WKUP">NVIC Interrupt Table</span>
            <span data-tip="使能该中断向量">Enable</span>
            <span data-tip="抢占优先级，数值越小越优先">Preemption Priority</span>
            <span data-tip="子优先级，仅在同抢占优先级时比较">Sub Priority</span>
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
                onChange={(event) => updateIrq(irq.source ?? irq.irq, { preempt: Number(event.target.value) })}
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
          pins={usbPins}
          family={family ?? 'STM32F1'}
          onPinConfig={onPinConfig}
          onLabel={onLabel}
        />
      )}
    </div>
  );
}
