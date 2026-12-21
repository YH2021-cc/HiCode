import PropertyPanel from './PropertyPanel';
import { type ReactNode } from 'react';
import type { GuiPin } from '../../../shared/types';
import Dropdown from './Dropdown';

interface Props {
  id: string;
  config?: { mode?: string; params?: Record<string, unknown> };
  pins: GuiPin[];
  family?: string;
  onPeripheral: (instance: string, mode: string | null, params?: Record<string, unknown>) => void;
  onAssignMany: (entries: { pin: string; signal: string | null }[]) => void | Promise<void>;
}

const DEFAULTS = {
  bank: '0',
  columnBits: '9',
  rowBits: '12',
  dataWidth: '16',
  casLatency: '3',
  readBurst: false,
  writeProtection: false,
  loadToActiveDelay: 2,
  exitSelfRefreshDelay: 7,
  selfRefreshTime: 4,
  rowCycleDelay: 7,
  writeRecoveryTime: 2,
  rpDelay: 2,
  rcdDelay: 2,
};

export default function SdramSection({ id, config, pins, family, onPeripheral, onAssignMany }: Props) {
  const enabled = config?.mode === 'Enabled';
  const params: Record<string, unknown> = { ...DEFAULTS, bank:id.endsWith("2")?"1":"0", ...(config?.params ?? {}) };
  const setValue = (key: string, value: unknown) => onPeripheral(id, 'Enabled', { ...params, [key]: value });
  const setNumber = (key: string, value: string, min: number, max: number) => {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) setValue(key, Math.min(max, Math.max(min, Math.trunc(parsed))));
  };

  const row = (label: string, control: ReactNode) => (
    <div className="watchdog-row">
      <span className="uart-label">{label}</span>
      {control}
    </div>
  );
  const number = (key: string, label: string, min: number, max: number) =>
    row(
      label,
      <div className="uart-control">
        <input
          type="text"
          inputMode="numeric"
          value={Number(params[key])}
          disabled={!enabled}
          onChange={(event) => setNumber(key, event.target.value, min, max)}
        />
      </div>,
    );

  return (
    <PropertyPanel className="adc-config">
      <label className="bank-state">
        <span>{id.replace('FSMC_', '')} Bank</span>
        <select
          value={enabled ? '1' : '0'}
          onChange={(e) => onPeripheral(id, e.target.value === '1' ? 'Enabled' : null, { ...params })}
        >
          <option value="0">Disabled</option>
          <option value="1">Enabled</option>
        </select>
      </label>
      <div className="adc-group-title">SDRAM control</div>
      {row(
        'Bank',
        <Dropdown
          value={String(params.bank)}
          options={[
            { value: '0', label: 'SDRAM Bank 1' },
            { value: '1', label: 'SDRAM Bank 2' },
          ]}
          disabled={!enabled}
          onChange={(value) => setValue('bank', value)}
        />,
      )}
      {row(
        'Column bits',
        <Dropdown
          value={String(params.columnBits)}
          options={['8', '9', '10', '11'].map((value) => ({ value, label: value }))}
          disabled={!enabled}
          onChange={(value) => setValue('columnBits', value)}
        />,
      )}
      {row(
        'Row bits',
        <Dropdown
          value={String(params.rowBits)}
          options={['11', '12', '13'].map((value) => ({ value, label: value }))}
          disabled={!enabled}
          onChange={(value) => setValue('rowBits', value)}
        />,
      )}
      {row(
        'Data width',
        <Dropdown
          value={String(params.dataWidth)}
          options={[
            { value: '8', label: '8 bits' },
            { value: '16', label: '16 bits' },
            { value: '32', label: '32 bits' },
          ]}
          disabled={!enabled}
          onChange={(value) => setValue('dataWidth', value)}
        />,
      )}
      {row(
        'CAS latency',
        <Dropdown
          value={String(params.casLatency)}
          options={[
            { value: '2', label: '2 cycles' },
            { value: '3', label: '3 cycles' },
          ]}
          disabled={!enabled}
          onChange={(value) => setValue('casLatency', value)}
        />,
      )}
      {row(
        'Read burst',
        <Dropdown
          value={params.readBurst ? 'enabled' : 'disabled'}
          options={[
            { value: 'enabled', label: 'Enabled' },
            { value: 'disabled', label: 'Disabled' },
          ]}
          disabled={!enabled}
          onChange={(value) => setValue('readBurst', value === 'enabled')}
        />,
      )}
      {row(
        'Write protection',
        <Dropdown
          value={params.writeProtection ? 'enabled' : 'disabled'}
          options={[
            { value: 'enabled', label: 'Enabled' },
            { value: 'disabled', label: 'Disabled' },
          ]}
          disabled={!enabled}
          onChange={(value) => setValue('writeProtection', value === 'enabled')}
        />,
      )}
      <div className="adc-group-title">SDRAM timing</div>
      {number('loadToActiveDelay', 'Load to active delay', 1, 16)}
      {number('exitSelfRefreshDelay', 'Exit self-refresh delay', 1, 16)}
      {number('selfRefreshTime', 'Self-refresh time', 1, 16)}
      {number('rowCycleDelay', 'Row cycle delay', 1, 16)}
      {number('writeRecoveryTime', 'Write recovery time', 1, 16)}
      {number('rpDelay', 'RP delay', 1, 16)}
      {number('rcdDelay', 'RCD delay', 1, 16)}
    </PropertyPanel>
  );
}
