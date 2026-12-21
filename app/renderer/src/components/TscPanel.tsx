import PropertyPanel from './PropertyPanel';
import BooleanField from './BooleanField';
import { useEffect } from 'react';
import type { GuiPeripheral, GuiPin } from '../../../shared/types';
import Dropdown from './Dropdown';

interface Props {
  peripheral: GuiPeripheral;
  config?: { mode?: string; params?: Record<string, unknown> };
  pins: GuiPin[];
  busy: boolean;
  onPeripheral: (instance: string, mode: string | null, params?: Record<string, unknown>) => void;
  onAssignMany: (entries: { pin: string; signal: string | null }[]) => void | Promise<void>;
}

const DEFAULTS: Record<string, unknown> = {
  ctph: 8,
  ctpl: 8,
  ssd: 0,
  pgpsc: 1,
  mcv: 0,
  interrupt: true,
};

export default function TscPanel({ peripheral, config, pins, busy, onPeripheral, onAssignMany }: Props) {
  const enabled = config?.mode === 'Enabled';
  const params: Record<string, unknown> = { ...DEFAULTS, ...(config?.params ?? {}) };
  const setValue = (key: string, value: unknown) => onPeripheral(peripheral.instance, 'Enabled', { [key]: value });
  const assigned = pins.filter((pin) => /^TSC_G\d+_IO\d+$/.test(pin.signal ?? ''));
  const nextChannelPin = pins.find(
    (pin) => !pin.signal && pin.candidates.some((signal) => /^TSC_G\d+_IO\d+$/.test(signal)),
  );
  const nextChannelSignal = nextChannelPin?.candidates.find((signal) => /^TSC_G\d+_IO\d+$/.test(signal));

  useEffect(() => {
    if (!enabled || assigned.length > 0) return;
    const wanted = ['TSC_G1_IO1', 'TSC_G1_IO2', 'TSC_G1_IO3', 'TSC_G1_IO4'];
    const entries = wanted
      .map((signal) => pins.find((pin) => pin.candidates.includes(signal)))
      .filter(Boolean)
      .map((pin, index) => ({ pin: pin!.name, signal: wanted[index]! }));
    if (entries.length === wanted.length) void onAssignMany(entries);
  }, [enabled, assigned.length, pins, onAssignMany]);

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
          <span>Enable TSC</span>
        </label>
        <span className="hint">{assigned.length} channel(s)</span>
      </div>

      {enabled && (
        <PropertyPanel className="adc-params">
          <div className="adc-group-title">TSC Timing</div>
          <div className="watchdog-row">
            <span className="uart-label">Charge Transfer High</span>
            <Dropdown
              value={String(params.ctph)}
              options={Array.from({ length: 15 }, (_, index) => ({
                value: String(index + 2),
                label: `${index + 2} cycles`,
              }))}
              disabled={busy}
              onChange={(value) => setValue('ctph', Number(value))}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Charge Transfer Low</span>
            <Dropdown
              value={String(params.ctpl)}
              options={Array.from({ length: 15 }, (_, index) => ({
                value: String(index + 2),
                label: `${index + 2} cycles`,
              }))}
              disabled={busy}
              onChange={(value) => setValue('ctpl', Number(value))}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Pulse Generator Prescaler</span>
            <Dropdown
              value={String(params.pgpsc)}
              options={Array.from({ length: 8 }, (_, index) => ({
                value: String(index + 1),
                label: `HCLK / ${(index + 1) * 2}`,
              }))}
              disabled={busy}
              onChange={(value) => setValue('pgpsc', Number(value))}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Max Count Value</span>
            <Dropdown
              value={String(params.mcv)}
              options={Array.from({ length: 8 }, (_, index) => ({
                value: String(index),
                label: `${(1 << index) * 8192} max`,
              }))}
              disabled={busy}
              onChange={(value) => setValue('mcv', Number(value))}
            />
          </div>
          <label className="sub-toggle">
            <BooleanField
              checked={Boolean(params.interrupt)}
              onChange={(nextChecked) => setValue('interrupt', nextChecked)}
            />
            <span>End of acquisition interrupt</span>
          </label>

          <div className="adc-group-title">Touch Channels</div>
          {assigned.length === 0 && (
            <p className="hint">启用后自动分配 G1 IO1–IO4；也可在 GPIO 设置中手动分配。</p>
          )}
          <div className="watchdog-row">
            <span className="uart-label">Add channel</span>
            <button
              type="button"
              className="btn"
              disabled={busy || !nextChannelPin || !nextChannelSignal}
              onClick={() =>
                nextChannelPin &&
                nextChannelSignal &&
                void onAssignMany([{ pin: nextChannelPin.name, signal: nextChannelSignal }])
              }
            >
              添加
            </button>
          </div>
          {assigned.map((pin) => (
            <div className="watchdog-row" key={pin.name}>
              <span className="uart-label">{pin.name}</span>
              <span className="hint">{pin.signal}</span>
              <button
                type="button"
                className="icon-btn"
                disabled={busy}
                onClick={() => void onAssignMany([{ pin: pin.name, signal: null }])}
              >
                移除
              </button>
            </div>
          ))}
        </PropertyPanel>
      )}
    </PropertyPanel>
  );
}
