import { saiRx } from '../../../../src/core/sai';
import { useState } from 'react';
import type { GuiState, DmaRow } from '../../../shared/types';
import { DMA_DEFAULTS, DMA_PRIORITIES, directionLabel } from '../../../shared/dma';
import { routing, requests } from '../../../../src/core/routes';
import DmaSettings from './DmaSettings';
import Dropdown from './Dropdown';

interface Props {
  state: GuiState;
  busy: boolean;
  scope?: string;
  onConfig: (instance: string, patch: { dma?: DmaRow[] }) => void | Promise<void>;
}
export default function DmaConfig({ state, busy, scope, onConfig }: Props) {
  const [tab, setTab] = useState('DMA1'),
    [selected, setSelected] = useState(''),
    [adding, setAdding] = useState(false),
    [choice, setChoice] = useState('');
  const { deviceId: id, family } = state.project,
    profile = routing(id);
  if (!profile) return <div>DMA unavailable</div>;
  const stream = family.startsWith('STM32F4'),
    memory = !scope && tab === 'MemToMem';
  const tabs = [
    ...new Set(Object.keys(profile.slots).map((k) => k.split(' ')[0]!)),
    ...(profile.routes.MEMTOMEM ? ['MemToMem'] : []),
  ];
  const active = state.peripherals.filter((p) => p.active);
  const sources = [
    ...active.map((p) => ({ owner: p.instance, rows: p.dma })),
    { owner: 'MEMTOMEM', rows: state.dmaMemory ?? [] },
  ];
  const all = sources.flatMap((source) =>
    source.rows.map((row, index) => ({ ...source, row, index, key: source.owner + ':' + index })),
  );
  type Item = (typeof all)[number];
  const visible = all.filter((i) =>
    scope
      ? i.owner === scope
      : memory
        ? i.owner === 'MEMTOMEM'
        : i.owner !== 'MEMTOMEM' && i.row.stream.startsWith(tab + ' '),
  );
  const focus = visible.find((i) => i.key === selected) ?? visible[0];
  const specs = sources
    .filter((s) => (scope ? s.owner === scope : memory === (s.owner === 'MEMTOMEM')))
    .flatMap((s) =>
      requests(id, s.owner).filter((spec) => {
        const p = active.find((a) => a.instance === s.owner);
        if (!p) return true;
        if (s.owner === 'SAI1') {
          const block=state.objectConfigs.SAI1?.params?.block??'A';
          return block==='AB'||spec.request==='SAI1_'+block;
        }
        if (s.owner.startsWith('TIM') && /_CH[1-4]$/.test(spec.request)) {
          const n = spec.request.slice(-1);
          return !['disable', 'disabled'].includes(String(p.params['ch' + n + 'Mode'] ?? 'disable'));
        }
        if (s.owner.startsWith('I2S'))
          return spec.request.endsWith(String(p.params.i2sMode ?? '').includes('-rx-') ? '_RX' : '_TX');
        if (s.owner === 'DAC') return spec.request.endsWith('2') ? !!p.params.out2 : p.params.out1 !== false;
        if (/^(USART|UART)/.test(s.owner)) {
          if (p.params.dataDirection === 'tx') return spec.request.endsWith('_TX');
          if (p.params.dataDirection === 'rx') return spec.request.endsWith('_RX');
        }
        return true;
      }),
    );
  const free = (slot: string, current?: Item) => !all.some((i) => i.key !== current?.key && i.row.stream === slot);
  const mapped = (request: string, slot: string) => {
    if (!id.includes('STM32F100') || !/^(TIM[67]_UP|DAC[12])$/.test(request)) return true;
    const hasDefault = Object.keys(profile.routes[request] ?? {}).some((k) => k.startsWith('DMA2'));
    return !hasDefault || slot.startsWith(state.objectConfigs.DAC?.params?.tim67DacDmaRemap ? 'DMA1' : 'DMA2');
  };
  const slots = (s: (typeof specs)[number]) =>
    Object.keys(s.slots).filter(
      (x) => (scope || memory || x.startsWith(tab + ' ')) && free(x) && mapped(s.request, x),
    );
  const available = specs.filter(
    (s) => slots(s).length && (memory || !all.some((i) => i.row.request === s.request)),
  );
  const spec = available.find((x) => x.request === choice) ?? available[0];
  function add() {
    if (!spec) return;
    const source = sources.find((x) => x.owner === spec.instance)!;
    const target = slots(spec)[0]!;
    const word = /^ADC|^DAC|^SAI|^TIM/.test(spec.request) ? 'halfword' : /SDIO|DCMI/.test(spec.request) ? 'word' : 'byte';
    const row: DmaRow = {
      ...DMA_DEFAULTS,
      request: spec.request,
      stream: target,
      channel: spec.slots[target],
      direction: memory ? 'm2m' : spec.instance === 'SAI1' && saiRx(state.objectConfigs.SAI1?.params??{},spec.request) ? 'p2m' : spec.direction,
      priority: 'low',
      memDataWidth: word,
      periphDataWidth: word,
      periphInc: memory,
      useFifo: memory && stream,
    };
    void onConfig(source.owner, { dma: [...source.rows, row] });
    setSelected(source.owner + ':' + source.rows.length);
    setAdding(false);
  }
  function change(i: Item, patch?: Partial<DmaRow>) {
    const dma = i.rows.flatMap((row, j) => (i.index !== j ? [row] : patch ? [{ ...row, ...patch }] : []));
    void onConfig(i.owner, { dma });
  }
  const count = (t: string) =>
    all.filter((i) =>
      t === 'MemToMem' ? i.owner === 'MEMTOMEM' : i.owner !== 'MEMTOMEM' && i.row.stream.startsWith(t + ' '),
    ).length;
  return (
    <section className="route-dma">
      {!scope && (
        <div className="route-tabs">
          {tabs.map((t) => (
            <button
              key={t}
              className={t === tab ? 'active' : ''}
              onClick={() => {
                setTab(t);
                setSelected('');
                setAdding(false);
                setChoice('');
              }}
            >
              {t}
              <small>{count(t)}</small>
            </button>
          ))}
        </div>
      )}
      <div className="route-bar">
        <strong>DMA Requests</strong>
        <span className="route-metric">{visible.length} assigned</span>
        <div className="route-space" />
        <button className="btn" disabled={!focus || busy} onClick={() => focus && change(focus)}>
          Delete
        </button>
        <button
          className="btn primary"
          disabled={busy || !available.length || adding}
          onClick={() => (memory ? add() : setAdding(true))}
        >
          ＋ Add
        </button>
      </div>
      {adding && (
        <div className="route-bar route-pick">
          <Dropdown
            options={available.map((s) => ({
              value: s.request,
              label: s.request,
              description: slots(s).join(' / '),
            }))}
            value={spec?.request ?? ''}
            onChange={setChoice}
          />
          <button className="btn" onClick={() => setAdding(false)}>
            Cancel
          </button>
          <button className="btn primary" disabled={!spec || busy} onClick={add}>
            Add request
          </button>
        </div>
      )}
      <div className="route-grid">
        <div className="route-line heading">
          <span>DMA Request</span>
          <span>{stream ? 'Stream' : 'Channel'}</span>
          <span>Direction</span>
          <span>Priority</span>
        </div>
        {visible.map((i) => {
          const row = i.row,
            choices = profile.routes[row.request] ?? {},
            options = Object.keys(choices).filter((k) => free(k, i) && mapped(row.request, k));
          return (
            <div
              key={i.key}
              className={'route-line ' + (i === focus ? 'current' : '')}
              onClickCapture={() => setSelected(i.key)}
            >
              <button className="route-name" onClick={() => setSelected(i.key)}>
                {row.request}
                {stream && <small>CH{choices[row.stream] ?? row.channel}</small>}
              </button>
              <Dropdown
                value={row.stream}
                disabled={busy}
                options={[...new Set([...options, row.stream])].map((value) => ({ value, label: value }))}
                onChange={(value) => change(i, { stream: value, channel: choices[value], remap: undefined })}
              />
              {i.owner.startsWith('TIM') ? (
                <Dropdown
                  value={row.direction}
                  options={['m2p', 'p2m'].map((value) => ({ value, label: directionLabel(value) }))}
                  disabled={busy}
                  onChange={(direction) => change(i, { direction })}
                />
              ) : (
                <span>{memory ? 'Memory To Memory' : directionLabel(row.direction)}</span>
              )}
              <Dropdown
                value={row.priority}
                options={DMA_PRIORITIES}
                disabled={busy}
                onChange={(priority) => change(i, { priority })}
              />
            </div>
          );
        })}
        {!visible.length && (
          <div className="route-empty">
            <strong>{available.length ? 'No requests assigned' : 'No available DMA requests'}</strong>
            <span>
              {available.length
                ? 'Select Add to assign a request.'
                : scope
                  ? 'Check the peripheral mode and channel availability.'
                  : 'Enable a compatible peripheral or free a channel.'}
            </span>
          </div>
        )}
      </div>
      {focus && (
        <DmaSettings
          key={focus.key}
          row={focus.row}
          hideBuffers={memory}
          family={family}
          busy={busy}
          fixedBothWord={focus.owner === 'SDIO'}
          fixedWord={focus.owner === 'DCMI'}
          showPriority={false}
          onChange={(patch) => change(focus, patch)}
        />
      )}
    </section>
  );
}
