import type { DmaRow } from '../../../shared/types';
import { DMA_DEFAULTS, DMA_PRIORITIES } from '../../../shared/dma';
import Dropdown from './Dropdown';

interface Props {
  row: DmaRow;
  family?: string;
  busy?: boolean;
  fixedWord?: boolean;
  fixedBothWord?: boolean;
  memoryWordWhenNoFifo?: boolean;
  bursts?: { value: string; label: string }[];
  hideBuffers?: boolean;
  hideInterrupts?: boolean;
  showPriority?: boolean;
  onChange: (patch: Partial<DmaRow>) => void;
}

const WIDTHS = [
  { value: 'byte', label: 'Byte' },
  { value: 'halfword', label: 'Half Word' },
  { value: 'word', label: 'Word' },
];

const BURSTS = [
  { value: 'single', label: 'Single' },
  { value: 'inc4', label: '4 Beats' },
  { value: 'inc8', label: '8 Beats' },
  { value: 'inc16', label: '16 Beats' },
];

export default function DmaSettings({
  row,
  family,
  busy,
  fixedWord,
  fixedBothWord,
  memoryWordWhenNoFifo,
  bursts,
  hideBuffers,
  hideInterrupts,
  showPriority = true,
  onChange,
}: Props) {
  const memory = row.request === 'MEMTOMEM';
  const useFifo = row.useFifo ?? DMA_DEFAULTS.useFifo;
  const burstOptions = bursts ?? BURSTS;
  const isF1 = family?.startsWith('STM32F1') === true;
  const isF0 = family?.startsWith('STM32F0') === true;
  const legacyDma = isF1 || isF0;
  return (
    <div className="dma-settings">
      <div className="dma-settings-title">DMA Request Settings</div>
      {!hideBuffers && (
        <div className="dma-settings-row">
          <span>Buffer Size</span>
          <input
            type="number"
            min={1}
            max={65535}
            value={row.bufferSize ?? ''}
            placeholder="64"
            disabled={busy}
            onChange={(event) =>
              onChange({ bufferSize: Math.max(1, Math.min(65535, Number(event.target.value) || 1)) })
            }
          />
          <span />
        </div>
      )}
      {showPriority && (
        <div className="dma-settings-row">
          <span>Priority</span>
          <div className="dma-span2">
            <Dropdown
              value={row.priority ?? 'low'}
              options={DMA_PRIORITIES}
              disabled={busy}
              onChange={(priority) => onChange({ priority })}
            />
          </div>
        </div>
      )}
      <div className="dma-settings-row">
        <span>Mode</span>
        <div className="dma-span2">
          <Dropdown
            value={row.mode ?? DMA_DEFAULTS.mode}
            options={[
              { value: 'normal', label: 'Normal' },
              { value: 'circular', label: 'Circular' },
            ]}
            disabled={busy || memory}
            onChange={(mode) => onChange({ mode })}
          />
        </div>
      </div>
      <div className="dma-settings-row">
        <span>Increment Address</span>
        <label className="dma-check">
          <span>Peripheral</span>
          <input
            type="checkbox"
            checked={row.periphInc ?? DMA_DEFAULTS.periphInc}
            disabled={busy}
            onChange={(e) => onChange({ periphInc: e.target.checked })}
          />
        </label>
        <label className="dma-check">
          <span>Memory</span>
          <input
            type="checkbox"
            checked={row.memInc ?? DMA_DEFAULTS.memInc}
            disabled={busy}
            onChange={(e) => onChange({ memInc: e.target.checked })}
          />
        </label>
      </div>
      <div className="dma-settings-row">
        <span>Data Width</span>
        <div className="dma-field">
          <span className="dma-field-label">Peripheral</span>
          <Dropdown
            value={fixedWord ? 'word' : (row.periphDataWidth ?? DMA_DEFAULTS.periphDataWidth)}
            options={WIDTHS}
            disabled={busy || fixedWord}
            onChange={(periphDataWidth) => onChange({ periphDataWidth })}
          />
        </div>
        <div className="dma-field">
          <span className="dma-field-label">Memory</span>
          <Dropdown
            value={
              fixedBothWord || (memoryWordWhenNoFifo && !useFifo)
                ? 'word'
                : (row.memDataWidth ?? DMA_DEFAULTS.memDataWidth)
            }
            options={WIDTHS}
            disabled={busy || fixedBothWord || (memoryWordWhenNoFifo && !useFifo)}
            onChange={(memDataWidth) => onChange({ memDataWidth })}
          />
        </div>
      </div>
      {!hideInterrupts && (
        <div className="dma-settings-row dma-interrupts">
          <span>Interrupts</span>
          <label className="dma-check">
            <span>TC</span>
            <input
              type="checkbox"
              checked={row.irqTc ?? false}
              disabled={busy}
              onChange={(e) => onChange({ irqTc: e.target.checked })}
            />
          </label>
          <label className="dma-check">
            <span>HT</span>
            <input
              type="checkbox"
              checked={row.irqHt ?? false}
              disabled={busy}
              onChange={(e) => onChange({ irqHt: e.target.checked })}
            />
          </label>
          <label className="dma-check">
            <span>TE</span>
            <input
              type="checkbox"
              checked={row.irqTe ?? false}
              disabled={busy}
              onChange={(e) => onChange({ irqTe: e.target.checked })}
            />
          </label>
        </div>
      )}
      {!legacyDma && (
        <>
          <div className="dma-settings-row">
            <span>Use Fifo</span>
            <input
              type="checkbox"
              checked={row.useFifo ?? DMA_DEFAULTS.useFifo}
              disabled={busy || memory}
              onChange={(e) =>
                onChange(
                  e.target.checked
                    ? { useFifo: true }
                    : { useFifo: false, fifoThreshold: 'full', periphBurst: 'single', memBurst: 'single' },
                )
              }
            />
            <span />
          </div>
          {!hideBuffers && (
            <div className="dma-settings-row">
              <span>Buffer Address</span>
              <input
                type="text"
                value={row.buffer ?? '0x20000000'}
                disabled={busy}
                onChange={(event) => onChange({ buffer: event.target.value })}
              />
              <span />
            </div>
          )}
          {!hideBuffers && (
            <div className="dma-settings-row">
              <span>Double Buffer</span>
              <input
                type="checkbox"
                checked={row.doubleBuffer ?? false}
                disabled={busy}
                onChange={(e) =>
                  onChange(e.target.checked ? { doubleBuffer: true, mode: 'circular' } : { doubleBuffer: false })
                }
              />
              <span />
            </div>
          )}
          {row.doubleBuffer && (
            <div className="dma-settings-row">
              <span>Buffer 2 Address</span>
              <input
                type="text"
                value={row.buffer2 ?? '0x20001000'}
                disabled={busy}
                onChange={(e) => onChange({ buffer2: e.target.value })}
              />
              <span />
            </div>
          )}
          <div className="dma-settings-row">
            <span>FIFO Threshold</span>
            <div className="dma-span2">
              <Dropdown
                value={row.fifoThreshold ?? DMA_DEFAULTS.fifoThreshold}
                disabled={busy || !useFifo}
                options={[
                  { value: 'quarter', label: '1/4' },
                  { value: 'half', label: '1/2' },
                  { value: 'threeQuarter', label: '3/4' },
                  { value: 'full', label: 'Full' },
                ]}
                onChange={(fifoThreshold) => onChange({ fifoThreshold })}
              />
            </div>
          </div>
          <div className="dma-settings-row">
            <span>Burst Size</span>
            <div className="dma-field">
              <span className="dma-field-label">Peripheral</span>
              <Dropdown
                value={row.periphBurst ?? DMA_DEFAULTS.periphBurst}
                options={burstOptions}
                disabled={busy || !row.useFifo}
                onChange={(periphBurst) => onChange({ periphBurst })}
              />
            </div>
            <div className="dma-field">
              <span className="dma-field-label">Memory</span>
              <Dropdown
                value={row.memBurst ?? DMA_DEFAULTS.memBurst}
                options={BURSTS}
                disabled={busy || !row.useFifo}
                onChange={(memBurst) => onChange({ memBurst })}
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
