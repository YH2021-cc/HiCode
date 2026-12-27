import PropertyPanel from './PropertyPanel';
import {RouteTab} from './RouteTab';
import { Fragment, useState } from 'react';
import type { GuiPeripheral, GuiState } from '../../../shared/types';
import { sdioChange, sdioModel } from '../../../shared/sdio';

import Dropdown from './Dropdown';

import GpioSettingsTable from './GpioSettingsTable';

interface Props {
  peripheral: GuiPeripheral;
  state: GuiState;
  busy: boolean;
  onPeripheral: (instance: string, mode: string | null, params?: Record<string, unknown>) => void;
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

export default function SdioPanel({ peripheral, state, busy, onPeripheral, onPinConfig, onLabel }: Props) {
  const [tab, setTab] = useState('params');
  const sdioPins = state.pins.filter(pin=>pin.signal?.startsWith('SDIO_'));
  const family = state.project.family;
  function change(key:string,value:string|number) {
    const next = sdioChange(state,{key,value});
    onPeripheral(next.instance,next.mode,next.params);
  }
  return (
    <PropertyPanel className="adc-config">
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

      {tab === 'params' && sdioModel(state,peripheral).map(group=>(
        <Fragment key={group.title}>
          <div className="adc-group-title">{group.title}</div>
          {group.fields.map(f=>(
            <div className="watchdog-row" key={f.label}>
              <span className="uart-label" title={f.hint}>{f.label}</span>
              <div className="uart-control">
                {!f.key ? <span className="hint">{f.value}</span> : f.options?.length ? (
                  <Dropdown value={String(f.value)} options={f.options.map(o=>({label:o.text,value:o.text}))}
                    disabled={busy||!peripheral.active} onChange={value=>change(f.key!,value)} />
                ) : (
                  <input type="number" key={f.value} min={f.min} max={f.max} disabled={busy||!peripheral.active}
                    defaultValue={f.value} onBlur={e=>{
                      if(e.currentTarget.validity.valid && e.currentTarget.value!=='')change(f.key!,e.currentTarget.valueAsNumber);
                      else e.currentTarget.value=String(f.value);
                    }} />
                )}
              </div>
            </div>
          ))}
        </Fragment>
      ))}

      {tab === 'nvic' && <RouteTab type="nvic" />}

      {tab === 'dma' && <RouteTab type="dma" />}

      {tab === 'gpio' && (
        <GpioSettingsTable
          pins={sdioPins}
          family={family ?? 'STM32F4'}
          onPinConfig={onPinConfig}
          onLabel={onLabel}
        />
      )}
    </PropertyPanel>
  );
}
