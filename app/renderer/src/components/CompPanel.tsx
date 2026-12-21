import PropertyPanel from './PropertyPanel';
import { useState } from 'react';
import type { GuiPeripheral, GuiPin } from '../../../shared/types';
import Dropdown from './Dropdown';

interface Props {
  peripheral: GuiPeripheral;
  config?: { mode?: string; params?: Record<string, unknown> };
  pins: GuiPin[];
  family?: string;
  busy: boolean;
  onPeripheral: (instance: string, mode: string | null, params?: Record<string, unknown>) => void;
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
  inverting: 'io',
  output: 'none',
  polarity: 'notinverted',
  hysteresis: 'none',
  speed: 'medium',
  window: false,
};

const INVERTING = [
  { value: '1_4vref', label: '1/4 VREFINT' },
  { value: '1_2vref', label: '1/2 VREFINT' },
  { value: '3_4vref', label: '3/4 VREFINT' },
  { value: 'vref', label: 'VREFINT' },
  { value: 'dac1', label: 'DAC1_OUT' },
  { value: 'dac2', label: 'DAC2_OUT' },
  { value: 'io', label: 'I/O pin' },
];

const OUTPUTS = [
  { value: 'none', label: 'None' },
  { value: 'tim1bkin', label: 'TIM1 Break Input' },
  { value: 'tim1ic1', label: 'TIM1 Input Capture 1' },
  { value: 'tim1ocrefclr', label: 'TIM1 OCREF Clear' },
  { value: 'tim2ic4', label: 'TIM2 Input Capture 4' },
  { value: 'tim2ocrefclr', label: 'TIM2 OCREF Clear' },
  { value: 'tim3ic1', label: 'TIM3 Input Capture 1' },
  { value: 'tim3ocrefclr', label: 'TIM3 OCREF Clear' },
];

export default function CompPanel({
  peripheral,
  config,
  pins,
  busy,
  onPeripheral,
  onAssignMany,
}: Props) {
  const enabled = config?.mode === 'Enabled';
  const params: Record<string, unknown> = { ...DEFAULTS, ...(config?.params ?? {}) };
  const setValue = (key: string, value: unknown) =>
    onPeripheral(peripheral.instance, 'Enabled', { [key]: value });
  const [selectedOutput] = useState<string>('none');
  void selectedOutput;
  void pins;
  void onAssignMany;

  const outputPin = pins.find((pin) => pin.signal === `${peripheral.instance}_OUT`);
  return (
    <PropertyPanel className="adc-config">
      <div className="adc-enable-row">
        <label className="generic-enable">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(event) =>
              onPeripheral(peripheral.instance, event.target.checked ? 'Enabled' : null, params)
            }
          />
          <span>Enable {peripheral.instance}</span>
        </label>
        {outputPin && <span className="hint">输出：{outputPin.name}</span>}
      </div>

      {enabled && (
        <PropertyPanel className="adc-params">
          <div className="adc-group-title">Comparator Settings</div>
          <div className="watchdog-row">
            <span className="uart-label">Inverting Input</span>
            <Dropdown
              value={String(params.inverting)}
              options={INVERTING}
              disabled={busy}
              onChange={(value) => setValue('inverting', value)}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Output</span>
            <Dropdown
              value={String(params.output)}
              options={OUTPUTS}
              disabled={busy}
              onChange={(value) => setValue('output', value)}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Output Polarity</span>
            <Dropdown
              value={String(params.polarity)}
              options={[
                { value: 'notinverted', label: 'Not Inverted' },
                { value: 'inverted', label: 'Inverted' },
              ]}
              disabled={busy}
              onChange={(value) => setValue('polarity', value)}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Hysteresis</span>
            <Dropdown
              value={String(params.hysteresis)}
              options={[
                { value: 'none', label: 'None' },
                { value: 'low', label: 'Low' },
                { value: 'medium', label: 'Medium' },
                { value: 'high', label: 'High' },
              ]}
              disabled={busy}
              onChange={(value) => setValue('hysteresis', value)}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Speed / Power Mode</span>
            <Dropdown
              value={String(params.speed)}
              options={[
                { value: 'low', label: 'Low speed / low power' },
                { value: 'medium', label: 'Medium speed' },
                { value: 'high', label: 'High speed' },
              ]}
              disabled={busy}
              onChange={(value) => setValue('speed', value)}
            />
          </div>
        </PropertyPanel>
      )}
    </PropertyPanel>
  );
}
