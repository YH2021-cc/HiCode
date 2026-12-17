import {RouteTab} from './RouteTab';
import BooleanField from './BooleanField';
import { useEffect, useRef, useState } from 'react';
import type { DmaRow, GuiPeripheral, GuiPin, NvicEntry } from '../../../shared/types';
import { DMA_DEFAULTS, directionLabel, requestsForInstance } from '../../../shared/dma';
import Dropdown from './Dropdown';
import { requestSpec } from '../../../shared/dma';
import DmaRemapField from './DmaRemapField';
import { groupGlobalIrqs, updateGlobalIrq } from '../../../shared/interrupts';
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
    patch: { dma?: DmaRow[]; irqs?: NvicEntry[] },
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
  speedMode: 'fast',
  mode: 'i2c',
  clockSpeed: 400000,
  dutyCycle: '2',
  ownAddress1: 0,
  addressingMode: '7',
  ack: true,
  dualAddress: false,
  ownAddress2: 0,
  generalCall: false,
  noStretch: false,
  analogFilter: true,
  digitalFilter: 0,
  smbusAlert: false,
  smbusDeviceAddress: 0x61,
  smbusAlertAddress: 0x0c,
  packetErrorCheck: false,
};

const PREFERRED_PINS: Record<string, Record<string, string>> = {
  I2C1: { SCL: 'PB6', SDA: 'PB7' },
  I2C2: { SCL: 'PF1', SDA: 'PF0' },
  I2C3: { SCL: 'PA8', SDA: 'PC9' },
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

export default function I2cPanel({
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
  const [selectedDma, setSelectedDma] = useState<string | null>(
    peripheral.dma[0]?.request ?? null,
  );
  const syncRunning = useRef(false);
  const syncQueued = useRef<{ pin: string; signal: string | null }[] | null>(null);
  const enabled = config?.mode === 'Enabled';
  const params: Record<string, unknown> = { ...DEFAULTS, ...(config?.params ?? {}) };
  const isF1 = Boolean(family?.startsWith('STM32F1'));
  const isF0 = Boolean(family?.startsWith('STM32F0'));
  const legacyDma = isF1 || isF0;
  const modeValue = String(params.mode ?? 'i2c') === 'smbus-device'
    ? 'smbus-two-wire'
    : String(params.mode ?? 'i2c') === 'smbus-host'
      ? 'smbus-alert'
      : String(params.mode ?? 'i2c');
  const displayedMode = isF0 ? (modeValue === 'disable' ? 'disable' : 'i2c') : modeValue;
  const fixedDmaWidth = isF1;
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
    const entries: { pin: string; signal: string | null }[] = [];
    for (const signal of ['SCL', 'SDA']) {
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

  const i2cPins = pins.filter((pin) =>
    pin.signal?.startsWith(`${peripheral.instance}_`),
  );

  const selectedDmaRow =
    peripheral.dma.find((row) => row.request === selectedDma) ?? null;
  useEffect(() => {
    if (!selectedDmaRow && peripheral.dma.length > 0) {
      setSelectedDma(peripheral.dma[0]!.request);
    }
  }, [peripheral.dma.length, selectedDmaRow]);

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
    for (const [suffix, name] of [['EV', 'event'], ['ER', 'error']] as const) {
      const irq = `${peripheral.instance}_${suffix}_IRQn`;
      if (!rows.some((row) => row.irq === irq)) rows.push({ name: `${peripheral.instance} ${name} interrupt`, irq, enabled: false, preempt: 0, sub: 0 });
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
          <div className="adc-group-title">I2C Configuration</div>
          <div className="watchdog-row">
            <span className="uart-label" title="选择 I2C 或 SMBus 工作模式；Disable 会关闭并删除该外设配置">I2C Mode</span>
            <Dropdown
              value={displayedMode}
              options={
                isF0
                  ? [
                      { value: 'disable', label: 'Disable' },
                      { value: 'i2c', label: 'I2C' },
                    ]
                  : [
                      { value: 'disable', label: 'Disable' },
                      { value: 'i2c', label: 'I2C' },
                      { value: 'smbus-alert', label: 'SMBus-Alert-mode' },
                      { value: 'smbus-two-wire', label: 'SMBus-two-wire-Interface' },
                    ]
              }
              disabled={busy || !enabled}
              onChange={(value) => {
                if (value === 'disable') {
                  onPeripheral(peripheral.instance, null, { ...params, mode: value });
                } else {
                  setValue('mode', value);
                }
              }}
            />
          </div>

          {displayedMode === 'i2c' ? (
            <>
              <div className="adc-group-title">Master Features</div>
              <div className="watchdog-row">
                <span className="uart-label" title="I2C 总线速率模式；Standard 最高 100 kHz，Fast 最高 400 kHz">I2C Speed Mode</span>
                <Dropdown
                  value={String(params.speedMode)}
                  options={[
                    { value: 'standard', label: 'Standard Mode' },
                    { value: 'fast', label: 'Fast Mode' },
                  ]}
                  disabled={!enabled}
                  onChange={(value) => {
                    setValue('speedMode', value);
                    if (value === 'standard' && Number(params.clockSpeed) > 100000) {
                      setValue('clockSpeed', 100000);
                    }
                  }}
                />
              </div>
              <div className="watchdog-row">
                <span className="uart-label" title="I2C 时钟频率，必须符合 Standard/Fast 模式的芯片上限">I2C Clock Speed (Hz)</span>
                <div className="uart-control">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={Number(params.clockSpeed)}
                    disabled={!enabled}
                    onChange={(event) =>
                      setNumber(
                        'clockSpeed',
                        event.target.value,
                        10000,
                        params.speedMode === 'standard' ? 100000 : 400000,
                      )
                    }
                  />
                </div>
              </div>
              {params.speedMode === 'fast' && (
                <div className="watchdog-row">
                  <span className="uart-label" title="Fast 模式下 SCL 高/低电平占空比；2/16 或 16/9">Fast Mode Duty Cycle</span>
                  <Dropdown
                    value={String(params.dutyCycle)}
                    options={[
                      { value: '2', label: '2 / 16' },
                      { value: '16', label: '16 / 9' },
                    ]}
                    disabled={!enabled}
                    onChange={(value) => setValue('dutyCycle', value)}
                  />
                </div>
              )}

              <div className={isF0 ? 'f0-hidden' : ''}>
              <div className="adc-group-title">Slave Features</div>
              <div className="watchdog-row">
                <span className="uart-label" title="Slave 模式关闭时钟延展。NOSTRETCH=1 时从机不会拉低 SCL 等待数据">Clock No Stretch Mode</span>
                <Dropdown
                  value={params.noStretch ? 'enabled' : 'disabled'}
                  options={[
                    { value: 'disabled', label: 'Disabled' },
                    { value: 'enabled', label: 'Enabled' },
                  ]}
                  disabled={!enabled}
                  onChange={(value) => setValue('noStretch', value === 'enabled')}
                />
              </div>
              <div className="watchdog-row">
                <span className="uart-label" title="从机自身地址长度；7 位或 10 位">Primary Address Length selection</span>
                <Dropdown
                  value={String(params.addressingMode)}
                  options={[
                    { value: '7', label: '7-bit' },
                    { value: '10', label: '10-bit' },
                  ]}
                  disabled={!enabled}
                  onChange={(value) => setValue('addressingMode', value)}
                />
              </div>
              <div className="watchdog-row">
                <span className="uart-label" title="启用第二个从机地址 OAR2；匹配 Secondary address 时也会响应">Dual Address Acknowledged</span>
                <Dropdown
                  value={params.dualAddress ? 'enabled' : 'disabled'}
                  options={[
                    { value: 'disabled', label: 'Disabled' },
                    { value: 'enabled', label: 'Enabled' },
                  ]}
                  disabled={!enabled}
                  onChange={(value) => setValue('dualAddress', value === 'enabled')}
                />
              </div>
              <div className="watchdog-row">
                <span className="uart-label" title="Primary slave address，写入 I2C_OAR1">Primary slave address</span>
                <div className="uart-control">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={Number(params.ownAddress1)}
                    disabled={!enabled}
                    onChange={(event) =>
                      setNumber(
                        'ownAddress1',
                        event.target.value,
                        0,
                        params.addressingMode === '10' ? 0x3ff : 0x7f,
                      )
                    }
                  />
                </div>
              </div>
              {Boolean(params.dualAddress) && (
                <div className="watchdog-row">
                  <span className="uart-label" title="Secondary slave address，写入 I2C_OAR2">Secondary slave address</span>
                  <div className="uart-control">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={Number(params.ownAddress2)}
                      disabled={!enabled}
                      onChange={(event) => setNumber('ownAddress2', event.target.value, 0, 0x7f)}
                    />
                  </div>
                </div>
              )}
              <div className="watchdog-row">
                <span className="uart-label" title="允许响应 I2C 通用调用地址 0x00">General Call address detection</span>
                <Dropdown
                  value={params.generalCall ? 'enabled' : 'disabled'}
                  options={[
                    { value: 'disabled', label: 'Disabled' },
                    { value: 'enabled', label: 'Enabled' },
                  ]}
                  disabled={!enabled}
                  onChange={(value) => setValue('generalCall', value === 'enabled')}
                />
              </div>
              <div className="watchdog-row">
                <span className="uart-label" title="I2C 接收时是否自动返回 ACK">Acknowledge Enable</span>
                <Dropdown
                  value={params.ack === false ? 'disabled' : 'enabled'}
                  options={[
                    { value: 'enabled', label: 'Enabled' },
                    { value: 'disabled', label: 'Disabled' },
                  ]}
                  disabled={!enabled}
                  onChange={(value) => setValue('ack', value === 'enabled')}
                />
              </div>
              {!isF1 && (
                <div className="watchdog-row">
                  <span className="uart-label" title="I2C 模拟噪声滤波器使能">Analog Filter</span>
                  <div className="uart-control">
                    <BooleanField
                      checked={Boolean(params.analogFilter)}
                      disabled={!enabled}
                      onChange={(nextChecked) => setValue('analogFilter', nextChecked)}
                    />
                  </div>
                </div>
              )}
              {!isF1 && (
                <div className="watchdog-row">
                  <span className="uart-label" title="I2C 数字噪声滤波器，0 表示关闭">Digital Filter</span>
                  <div className="uart-control">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={Number(params.digitalFilter)}
                      disabled={!enabled}
                      onChange={(event) => setNumber('digitalFilter', event.target.value, 0, 15)}
                    />
                  </div>
                </div>
              )}
              </div>
            </>
          ) : (
            <div className={isF0 ? 'f0-hidden' : ''}>
              <div className="adc-group-title">SMBus Slave Features</div>
              <div className="watchdog-row">
                <span className="uart-label" title="SMBus 设备主地址，写入 I2C_OAR1；SMBALERT 与 PEC 将自动生成">Primary slave address</span>
                <div className="uart-control">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={Number(params.ownAddress1)}
                    disabled={!enabled}
                    onChange={(event) => setNumber('ownAddress1', event.target.value, 0, 0x7f)}
                  />
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {tab === 'nvic' && <RouteTab type="nvic" />}

      {tab === 'dma' && <RouteTab type="dma" />}

      {tab === 'gpio' && (
        <GpioSettingsTable
          pins={i2cPins}
          family={family ?? 'STM32F4'}
          onPinConfig={onPinConfig}
          onLabel={onLabel}
        />
      )}
    </div>
  );
}
