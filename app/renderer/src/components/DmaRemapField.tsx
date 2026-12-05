import type { DmaRow } from '../../../shared/types';
import { F0_DMA_REMAP } from '../../../shared/dma-f0-remap.generated';
import Dropdown from './Dropdown';

interface Props {
  row: DmaRow;
  family?: string;
  busy?: boolean;
  enabled?: boolean;
  onChange: (patch: Partial<DmaRow>) => void;
}

export default function DmaRemapField({ row, family, busy, enabled = true, onChange }: Props) {
  if (!family?.startsWith('STM32F0')) return null;
  const channel = row.channel ?? Number(/Channel\s*(\d+)/.exec(String(row.stream ?? ''))?.[1] ?? 1);
  const options = F0_DMA_REMAP[String(channel)] ?? [];
  if (options.length === 0) return null;
  const fallback = options.find((option) => option.value.endsWith(`_${row.request}`))?.value ?? options[0]!.value;
  return (
    <div className="dma-settings-row">
      <span>Remap</span>
      <div className="dma-span2">
        <Dropdown
          value={row.remap ?? fallback}
          options={options}
          disabled={busy || !enabled}
          onChange={(remap) => onChange({ remap })}
        />
      </div>
    </div>
  );
}
