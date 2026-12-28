import {memoryEntries} from '../../../../src/core/memory';
import PropertyPanel from './PropertyPanel';
import { useState } from 'react';
import type { GuiPin } from '../../../shared/types';
import FsmcSection from './FsmcSection';
import SdramSection from './SdramSection';

interface Props {
  configs: Record<string, { mode?: string; params?: Record<string, unknown> }>;
  pins: GuiPin[];
  family?: string;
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

export default function FsmcPanel({
  configs,
  pins,
  family,
  onPeripheral,
  onAssignMany,
  onPinConfig,
  onLabel,
}: Props) {
  const entries = memoryEntries(pins,family);
  const [tab, setTab] = useState(entries.find(e=>configs[e.id]?.mode==='Enabled')?.id??entries[0]?.id ?? '');
  const current =
    entries.find((entry) => entry.id === tab) ?? entries[0];

  if(!current) return null;
  return (
    <PropertyPanel className="adc-config">
      <div className="uart-tabs fsmc-tabs">
        {entries.map((entry) => (
          <button
            key={entry.id}
            className={tab === entry.id ? 'active' : ''}
            onClick={() => setTab(entry.id)}
          >
            {entry.label}
          </button>
        ))}
      </div>
      {current.id.startsWith('FSMC_SDRAM') ? (
        <SdramSection
          key={current.id}
          id={current.id}
          config={configs[current.id]}
          pins={pins}
          family={family}
          onPeripheral={onPeripheral}
          onAssignMany={onAssignMany}
        />
      ) : (
        <FsmcSection
          key={current.id}
          id={current.id}
          config={configs[current.id]}
          pins={pins}
          family={family}
          onPeripheral={onPeripheral}
          onAssignMany={onAssignMany}
          onPinConfig={onPinConfig}
          onLabel={onLabel}
        />
      )}
    </PropertyPanel>
  );
}
