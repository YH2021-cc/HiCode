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

const ENTRIES_F4 = [
  { id: 'FSMC_NOR1', label: 'NOR/PSRAM 1' },
  { id: 'FSMC_NOR2', label: 'NOR/PSRAM 2' },
  { id: 'FSMC_NOR3', label: 'NOR/PSRAM 3' },
  { id: 'FSMC_NOR4', label: 'NOR/PSRAM 4' },
  { id: 'FSMC_NAND1', label: 'NAND 1' },
  { id: 'FSMC_NAND2', label: 'NAND 2' },
  { id: 'FSMC_CF', label: 'Compact Flash' },
  { id: 'FSMC_SDRAM1', label: 'SDRAM 1' },
  { id: 'FSMC_SDRAM2', label: 'SDRAM 2' },
];

const ENTRIES_F1 = [
  { id: 'FSMC_NOR1', label: 'NOR/PSRAM 1' },
  { id: 'FSMC_NOR2', label: 'NOR/PSRAM 2' },
  { id: 'FSMC_NOR3', label: 'NOR/PSRAM 3' },
  { id: 'FSMC_NOR4', label: 'NOR/PSRAM 4' },
  { id: 'FSMC_NAND2', label: 'NAND 2' },
  { id: 'FSMC_NAND3', label: 'NAND 3' },
  { id: 'FSMC_NAND4', label: 'NAND 4' },
  { id: 'FSMC_CF', label: 'PC Card' },
];

export default function FsmcPanel({
  configs,
  pins,
  family,
  onPeripheral,
  onAssignMany,
  onPinConfig,
  onLabel,
}: Props) {
  const baseEntries = family?.startsWith('STM32F1') ? ENTRIES_F1 : ENTRIES_F4;
  const prefix = family?.startsWith('STM32F1') ? 'FSMC' : pins.some((pin) => pin.candidates.some((signal) => signal.startsWith('FMC_'))) ? 'FMC' : 'FSMC';
  const hasSignal = (signal: string) =>
    pins.some((pin) => pin.candidates.includes(signal.replace(/^FSMC/, prefix)));
  const entries = baseEntries.filter((entry) => {
    const nor = /^FSMC_NOR(\d)$/.exec(entry.id);
    if (nor) return hasSignal(`FSMC_NE${nor[1]}`);
    const nand = /^FSMC_NAND(\d)$/.exec(entry.id);
    if (nand) return hasSignal(`FSMC_NCE${nand[1]}`);
    const sdram = /^FSMC_SDRAM(\d)$/.exec(entry.id);
    if (sdram) return hasSignal(`FSMC_SDNE${Number(sdram[1]) - 1}`);
    if (entry.id === 'FSMC_CF') {
      return (
        hasSignal('FSMC_NCE4_1') ||
        hasSignal('FSMC_NCE4_2') ||
        hasSignal('FSMC_NIORD') ||
        hasSignal('FSMC_NIOWR')
      );
    }
    return true;
  });
  const [tab, setTab] = useState(entries.find(e=>configs[e.id]?.mode==='Enabled')?.id??entries[0]?.id ?? baseEntries[0]!.id);
  const current =
    entries.find((entry) => entry.id === tab) ?? entries[0] ?? baseEntries[0]!;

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
