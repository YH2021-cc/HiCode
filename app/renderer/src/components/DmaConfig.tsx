import { useMemo, useState } from 'react';
import type { DmaRow, GuiState } from '../../../shared/types';
import {
  DMA_DEFAULTS,
  DMA_PRIORITIES,
  controllerOfStream,
  directionLabel,
  requestSpec,
  requestsForInstance,
} from '../../../shared/dma';
import Dropdown from './Dropdown';

interface Props {
  state: GuiState;
  busy: boolean;
  onConfig: (instance: string, patch: { dma?: DmaRow[] }) => void | Promise<void>;
}

interface RowRef {
  key: string;
  owner: string;
  row: DmaRow;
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

const THRESHOLDS = [
  { value: 'quarter', label: '1/4' },
  { value: 'half', label: '1/2' },
  { value: 'threeQuarter', label: '3/4' },
  { value: 'full', label: 'Full' },
];

export default function DmaConfig({ state, busy, onConfig }: Props) {
  const family = state.project.pack.startsWith('st.stm32f1')
    ? 'STM32F1'
    : state.project.family;
  const isF1 = family.startsWith('STM32F1');
  const chipName = state.project.deviceName;
  const capacityCode = /^STM32F10[0-9][A-Z]([0-9A-Z])/.exec(chipName)?.[1] ?? '';
  const capacityKb: Record<string, number> = {
    '4': 16,
    '6': 32,
    '8': 64,
    B: 128,
    C: 256,
    D: 384,
    E: 512,
    F: 768,
    G: 1024,
  };
  const hasDma2 =
    !isF1 ||
    /^STM32F10[57]/.test(chipName) ||
    (capacityKb[capacityCode] ?? 0) >= 256;
  const [controller, setController] = useState('DMA1');
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [addRequest, setAddRequest] = useState('');

  const rows = useMemo<RowRef[]>(
    () =>
      state.peripherals.flatMap((peripheral) =>
        (peripheral.dma ?? []).map((row) => ({
          key: `${peripheral.instance}:${row.request}`,
          owner: peripheral.instance,
          row,
        })),
      ),
    [state.peripherals],
  );

  const visible = controller === 'MemToMem'
    ? []
    : rows.filter((item) => controllerOfStream(item.row.stream) === controller);

  const selected = visible.find((item) => item.key === selectedKey) ?? null;

  const available = useMemo(() => {
    if (controller === 'MemToMem') return [];
    const used = new Set(rows.map((item) => item.row.request));
    return state.peripherals
      .filter(
        (peripheral) =>
          peripheral.active &&
          ['serial', 'adc', 'dac', 'tim', 'spi', 'i2c', 'sdio'].includes(peripheral.kind),
      )
      .flatMap((peripheral) => requestsForInstance(peripheral.instance, family, peripheral.dmaControllers))
      .filter(
        (spec) =>
          !used.has(spec.request) &&
          spec.streams.some((stream) => controllerOfStream(stream) === controller),
      );
  }, [state.peripherals, rows, controller, family]);

  const update = (patch: Partial<DmaRow>) => {
    if (!selected) return;
    const owner = state.peripherals.find((item) => item.instance === selected.owner);
    if (!owner?.dma) return;
    const dma = owner.dma.map((row) =>
      row.request === selected.row.request ? { ...row, ...patch } : row,
    );
    void onConfig(selected.owner, { dma });
  };

  const remove = () => {
    if (!selected) return;
    const owner = state.peripherals.find((item) => item.instance === selected.owner);
    if (!owner?.dma) return;
    const dma = owner.dma.filter((row) => row.request !== selected.row.request);
    void onConfig(selected.owner, { dma });
    setSelectedKey(null);
  };

  const beginAdd = () => {
    setAdding(true);
    setAddRequest(available[0]?.request ?? '');
  };

  const confirmAdd = async () => {
    const spec = requestSpec(addRequest, family);
    if (!spec) return;
    const owner = state.peripherals.find((item) => item.instance === spec.instance);
    if (!owner) return;
    const used = new Set(rows.map((item) => item.row.stream));
    const preferred = spec.streams.find(
      (stream) => controllerOfStream(stream) === controller && !used.has(stream),
    );
    const stream = preferred ?? spec.streams.find((item) => !used.has(item)) ?? spec.streams[0]!;
    const row: DmaRow = {
      request: spec.request,
      stream,
      direction: spec.direction,
      priority: 'low',
      ...DMA_DEFAULTS,
      channel: spec.channel,
    };
    await onConfig(spec.instance, { dma: [...(owner.dma ?? []), row] });
    setAdding(false);
    setSelectedKey(`${spec.instance}:${spec.request}`);
  };

  const rowStreamOptions = (item: RowRef) => {
    const otherUsed = new Set(
      rows.filter((other) => other.key !== item.key).map((other) => other.row.stream),
    );
    const spec = requestSpec(item.row.request, family);
    const options = (spec?.streams ?? [item.row.stream])
      .filter((stream) => !otherUsed.has(stream))
      .map((stream) => ({ value: stream, label: stream }));
    if (!options.some((option) => option.value === item.row.stream) && !isF1) {
      options.unshift({ value: item.row.stream, label: item.row.stream });
    }
    return options;
  };

  const streamCounts = new Map<string, number>();
  for (const item of rows) {
    streamCounts.set(item.row.stream, (streamCounts.get(item.row.stream) ?? 0) + 1);
  }
  const conflictingStreams = [...streamCounts.entries()]
    .filter(([, count]) => count > 1)
    .map(([stream]) => stream);
  const invalidDma2 = isF1 && !hasDma2 && rows.some((item) => item.row.stream.startsWith('DMA2'));

  return (
    <div className="dma-config">
      <div className="dma-tabs">
        {(isF1
          ? ['DMA1', ...(hasDma2 ? ['DMA2'] : [])]
          : ['DMA1', 'DMA2', 'MemToMem']
        ).map((tab) => (
          <button
            key={tab}
            className={controller === tab ? 'active' : ''}
            onClick={() => {
              setController(tab);
              setSelectedKey(null);
              setAdding(false);
            }}
          >
            {tab}
          </button>
        ))}
      </div>

      {invalidDma2 && (
        <div className="dma-conflict">
          当前 F1 型号没有 DMA2，请把 DMA2 请求改为 DMA1 通道。
        </div>
      )}

      {conflictingStreams.length > 0 && (
        <div className="dma-conflict">
          DMA 通道冲突：{conflictingStreams.join('、')}，生成前必须修改。
        </div>
      )}

      {adding && (
        <div className="dma-add-bar">
          <Dropdown
            value={addRequest}
            options={available.map((spec) => ({ value: spec.request, label: spec.request }))}
            onChange={setAddRequest}
          />
          <button className="btn" disabled={busy || !addRequest} onClick={() => void confirmAdd()}>
            Add
          </button>
          <button className="btn" onClick={() => setAdding(false)}>
            Cancel
          </button>
        </div>
      )}

      <div className={`dma-table ${isF1 ? 'dma-f1' : 'dma-f4'}`}>
        <div className="dma-head dma-head-row">
          <span>DMA Request</span>
          <span>{isF1 ? 'Channel' : 'Stream'}</span>
          {!isF1 && <span>Channel</span>}
          <span>Direction</span>
          <span>Priority</span>
          <span />
        </div>
        {visible.map((item) => (
          <div
            className={`dma-row ${selectedKey === item.key ? 'selected' : ''}`}
            key={item.key}
            onClick={() => setSelectedKey(item.key)}
          >
            <span className="dma-cell">{item.row.request}</span>
            <Dropdown
              value={item.row.stream}
              options={rowStreamOptions(item)}
              disabled={busy}
              onChange={(stream) => {
                const owner = state.peripherals.find((p) => p.instance === item.owner);
                if (!owner?.dma) return;
                const dma = owner.dma.map((row) =>
                  row.request === item.row.request ? { ...row, stream } : row,
                );
                void onConfig(item.owner, { dma });
              }}
            />
            {!isF1 && (
              <span className="dma-cell">CH{requestSpec(item.row.request, family)?.channel ?? item.row.channel ?? 0}</span>
            )}
            <span className="dma-cell">{directionLabel(item.row.direction)}</span>
            <Dropdown
              value={item.row.priority}
              options={DMA_PRIORITIES.map((priority) => ({ ...priority, description: ({ low: '低优先级：多个 DMA 请求竞争时最后仲裁', medium: '中优先级：低于高优先级请求', high: '高优先级：优先于低/中优先级', veryhigh: '最高优先级：最先获得总线' } as Record<string, string>)[priority.value] ?? '' }))}
              context="dma-priority"
              disabled={busy}
              onChange={(priority) => {
                const owner = state.peripherals.find((p) => p.instance === item.owner);
                if (!owner?.dma) return;
                const dma = owner.dma.map((row) =>
                  row.request === item.row.request ? { ...row, priority } : row,
                );
                void onConfig(item.owner, { dma });
              }}
            />
            <button
              className="icon-btn"
              title="删除"
              disabled={busy}
              onClick={(event) => {
                event.stopPropagation();
                const owner = state.peripherals.find((p) => p.instance === item.owner);
                if (!owner?.dma) return;
                const dma = owner.dma.filter((row) => row.request !== item.row.request);
                void onConfig(item.owner, { dma });
                if (selectedKey === item.key) setSelectedKey(null);
              }}
            ><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M4 7h16M9 7V5h6v2M6 7l1 14h10l1-14M10 11v6M14 11v6"/></svg></button>
          </div>
        ))}
        {visible.length === 0 && <div className="dma-empty" />}
      </div>

      <div className="form-actions">
        <button
          className="btn"
          disabled={busy || adding || controller === 'MemToMem' || available.length === 0}
          onClick={beginAdd}
        >
          Add
        </button>
        <button className="btn" disabled={busy || !selected} onClick={remove}>
          Delete
        </button>
      </div>

      {selected && (
        <div className="dma-settings">
          <div className="dma-settings-title">DMA Request Settings</div>

          {!isF1 && (
            <div className="dma-settings-row">
              <span>Buffer Size</span>
              <div className="dma-span2">
                <input
                  type="number"
                  min={1}
                  max={65535}
                  value={selected.row.bufferSize ?? ''}
                  placeholder="默认" 
                  disabled={busy}
                  onChange={(e) => update({ bufferSize: Math.max(1, Math.min(65535, Number(e.target.value) || 1)) })}
                />
              </div>
            </div>
          )}

          <div className="dma-settings-row">
            <span>Mode</span>
            <div className="dma-span2">
              <Dropdown
                value={selected.row.mode ?? DMA_DEFAULTS.mode}
                options={[
                  { value: 'normal', label: 'Normal' },
                  { value: 'circular', label: 'Circular' },
                ]}
                disabled={busy}
                onChange={(mode) => update({ mode })}
              />
            </div>
          </div>

          <div className="dma-settings-row">
            <span>Increment Address</span>
            <label className="dma-check">
              <span>Peripheral</span>
              <input
                type="checkbox"
                checked={selected.row.periphInc ?? DMA_DEFAULTS.periphInc}
                disabled={busy}
                onChange={(e) => update({ periphInc: e.target.checked })}
              />
            </label>
            <label className="dma-check">
              <span>Memory</span>
              <input
                type="checkbox"
                checked={selected.row.memInc ?? DMA_DEFAULTS.memInc}
                disabled={busy}
                onChange={(e) => update({ memInc: e.target.checked })}
              />
            </label>
          </div>

          <div className="dma-settings-row">
            <span>Data Width</span>
            <div className="dma-field">
              <span className="dma-field-label">Peripheral</span>
              <Dropdown
                value={selected.row.periphDataWidth ?? DMA_DEFAULTS.periphDataWidth}
                options={WIDTHS}
                disabled={busy}
                onChange={(periphDataWidth) => update({ periphDataWidth })}
              />
            </div>
            <div className="dma-field">
              <span className="dma-field-label">Memory</span>
              <Dropdown
                value={selected.row.memDataWidth ?? DMA_DEFAULTS.memDataWidth}
                options={WIDTHS}
                disabled={busy}
                onChange={(memDataWidth) => update({ memDataWidth })}
              />
            </div>
          </div>

          <div className="dma-settings-row dma-interrupts">
            <span>Interrupts</span>
            <label className="dma-check">
              <span>TC</span>
              <input type="checkbox" checked={selected.row.irqTc ?? false} disabled={busy} onChange={(e) => update({ irqTc: e.target.checked })} />
            </label>
            <label className="dma-check">
              <span>HT</span>
              <input type="checkbox" checked={selected.row.irqHt ?? false} disabled={busy} onChange={(e) => update({ irqHt: e.target.checked })} />
            </label>
            <label className="dma-check">
              <span>TE</span>
              <input type="checkbox" checked={selected.row.irqTe ?? false} disabled={busy} onChange={(e) => update({ irqTe: e.target.checked })} />
            </label>
          </div>

          {!isF1 && (
            <>
          <div className="dma-settings-row">
            <span>Use Fifo</span>
            <input
              type="checkbox"
              checked={selected.row.useFifo ?? DMA_DEFAULTS.useFifo}
              disabled={busy}
              onChange={(e) =>
                update(
                  e.target.checked
                    ? { useFifo: true }
                    : {
                        useFifo: false,
                        fifoThreshold: 'full',
                        periphBurst: 'single',
                        memBurst: 'single',
                      },
                )
              }
            />
            <span />
          </div>

          <div className="dma-settings-row">
            <span>FIFO Threshold</span>
            <div className="dma-span2">
              <Dropdown
                value={selected.row.fifoThreshold ?? DMA_DEFAULTS.fifoThreshold}
                options={THRESHOLDS}
                disabled={busy || !selected.row.useFifo}
                onChange={(fifoThreshold) => update({ fifoThreshold })}
              />
            </div>
          </div>

          <div className="dma-settings-row">
            <span>Burst Size</span>
            <div className="dma-field">
              <span className="dma-field-label">Peripheral</span>
              <Dropdown
                value={selected.row.periphBurst ?? DMA_DEFAULTS.periphBurst}
                options={BURSTS}
                disabled={busy || !selected.row.useFifo}
                onChange={(periphBurst) => update({ periphBurst })}
              />
            </div>
            <div className="dma-field">
              <span className="dma-field-label">Memory</span>
              <Dropdown
                value={selected.row.memBurst ?? DMA_DEFAULTS.memBurst}
                options={BURSTS}
                disabled={busy || !selected.row.useFifo}
                onChange={(memBurst) => update({ memBurst })}
              />
            </div>
          </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
