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
  ownAddress: 0,
  listen: false,
  signalFreeTime: 'standard',
  tolerance: 'standard',
  stopReception: false,
  bitRisingError: false,
  longBitPeriodError: false,
  brdNoGen: false,
  sftOption: false,
  interrupt: true,
};

export default function CecPanel({ peripheral, config, pins, busy, onPeripheral, onAssignMany }: Props) {
  const enabled = config?.mode === 'Enabled';
  const params: Record<string, unknown> = { ...DEFAULTS, ...(config?.params ?? {}) };
  const setValue = (key: string, value: unknown) => onPeripheral(peripheral.instance, 'Enabled', { [key]: value });

  useEffect(() => {
    if (!enabled) return;
    const current = pins.find((pin) => pin.signal === 'CEC');
    if (current) return;
    const candidate = pins.find((pin) => pin.candidates.includes('CEC'));
    if (candidate) void onAssignMany([{ pin: candidate.name, signal: 'CEC' }]);
  }, [enabled, pins, onAssignMany]);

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
          <span>Enable HDMI-CEC</span>
        </label>
      </div>

      {enabled && (
        <PropertyPanel className="adc-params">
          <div className="adc-group-title">CEC Settings</div>
          <div className="watchdog-row">
            <span className="uart-label">Own Address</span>
            <Dropdown
              value={String(params.ownAddress)}
              options={Array.from({ length: 15 }, (_, index) => ({
                value: String(index),
                label: `0x${index.toString(16).toUpperCase()}`,
              }))}
              disabled={busy}
              onChange={(value) => setValue('ownAddress', Number(value))}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label">Signal Free Time</span>
            <Dropdown
              value={String(params.signalFreeTime)}
              options={[
                { value: 'standard', label: 'Standard (4.5 bit periods)' },
                { value: '1T', label: '1.5 bit periods' },
                { value: '2T', label: '2.5 bit periods' },
                { value: '3T', label: '3.5 bit periods' },
                { value: '4T', label: '4.5 bit periods' },
                { value: '5T', label: '5.5 bit periods' },
                { value: '6T', label: '6.5 bit periods' },
                { value: '7T', label: '7.5 bit periods' },
              ]}
              disabled={busy}
              onChange={(value) => setValue('signalFreeTime', value)}
            />
          </div>
          <div className="watchdog-row">
            <span className="uart-label">RX Tolerance</span>
            <Dropdown
              value={String(params.tolerance)}
              options={[
                { value: 'standard', label: 'Standard' },
                { value: 'extended', label: 'Extended' },
              ]}
              disabled={busy}
              onChange={(value) => setValue('tolerance', value)}
            />
          </div>
          <label className="sub-toggle">
            <BooleanField
              checked={Boolean(params.listen)}
              onChange={(nextChecked) => setValue('listen', nextChecked)}
            />
            <span>Listen mode only</span>
          </label>
          <label className="sub-toggle">
            <BooleanField
              checked={Boolean(params.interrupt)}
              onChange={(nextChecked) => setValue('interrupt', nextChecked)}
            />
            <span>RX/TX interrupt</span>
          </label>
        </PropertyPanel>
      )}
    </PropertyPanel>
  );
}
