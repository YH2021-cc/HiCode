import { Fragment } from 'react';
import type { GuiPeripheral, GuiState } from '../../../shared/types';
import { touchModel, touchChange } from '../../../shared/tsc';
import PropertyPanel from './PropertyPanel';
import Dropdown from './Dropdown';

interface Props {
  peripheral: GuiPeripheral;
  state: GuiState;
  busy: boolean;
  onPeripheral: (instance: string, mode: string | null, params?: Record<string, unknown>) => void;
}

export default function TscPanel({ peripheral, state, busy, onPeripheral }: Props) {
  const { instance } = peripheral;
  const { settings, channels } = touchModel(state, peripheral);
  const change = (key: string, value: string | number) => {
    const { params } = touchChange(state, { instance, key, value });
    onPeripheral(instance, 'Enabled', params);
  };
  return (
    <PropertyPanel className="adc-params">
      {[...settings, ...channels].map(group => (
        <Fragment key={group.title}>
          <div className="adc-group-title">{group.title}</div>
          {group.fields.map(field => (
            <div className="watchdog-row" key={field.key ?? field.label}>
              <span className="uart-label" title={field.hint}>{field.label}</span>
              {!field.key ? <span className="hint">{field.value}</span> :
                field.options?.length ? (
                  <Dropdown
                    value={String(field.value)}
                    options={field.options.map(o => ({ value: o.text, label: o.text }))}
                    disabled={busy || !peripheral.active}
                    onChange={value => change(field.key!, value)}
                  />
                ) : (
                  <input type="number" disabled={busy || !peripheral.active}
                    min={field.min} max={field.max} key={field.value} defaultValue={field.value}
                    onBlur={e => {
                      if (e.currentTarget.validity.valid && e.currentTarget.value !== '')
                        change(field.key!, e.currentTarget.valueAsNumber);
                      else e.currentTarget.value = String(field.value);
                    }}
                  />
                )}
            </div>
          ))}
        </Fragment>
      ))}
    </PropertyPanel>
  );
}
