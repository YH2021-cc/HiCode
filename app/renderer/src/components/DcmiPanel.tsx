import { useEffect, useState } from 'react';
import type { DmaRow, GuiPeripheral, GuiPin, NvicEntry } from '../../../shared/types';
import Dropdown from './Dropdown';
import DmaSettings from './DmaSettings';

type DcmiMode = 'embedded8' | 'external8' | 'external10' | 'external12' | 'external14';

interface Props {
  peripheral: GuiPeripheral;
  pins: GuiPin[];
  busy: boolean;
  onPeripheral: (instance: string, mode: string | null, params?: Record<string, unknown>) => void | Promise<void>;
  onConfig: (instance: string, patch: { dma?: DmaRow[]; irqs?: NvicEntry[] }) => void | Promise<void>;
  onAssignMany: (entries: { pin: string; signal: string | null }[]) => void | Promise<void>;
}

const MODES: { value: DcmiMode; label: string; width: string; sync: 'embedded' | 'external' }[] = [
  { value: 'embedded8', label: 'Slave 8 bits Embedded Synchro', width: '8', sync: 'embedded' },
  { value: 'external8', label: 'Slave 8 bits External Synchro', width: '8', sync: 'external' },
  { value: 'external10', label: 'Slave 10 bits External Synchro', width: '10', sync: 'external' },
  { value: 'external12', label: 'Slave 12 bits External Synchro', width: '12', sync: 'external' },
  { value: 'external14', label: 'Slave 14 bits External Synchro', width: '14', sync: 'external' },
];

const RATES = [
  { value: 'all', label: 'All frames are captured' },
  { value: 'alternate', label: 'Every alternate frame captured' },
  { value: 'one4', label: 'One frame in 4 frames captured' },
];

const TABS = [
  ['params', 'Parameter Settings'],
  ['constants', 'User Constants'],
  ['nvic', 'NVIC Settings'],
  ['dma', 'DMA Settings'],
  ['gpio', 'GPIO Settings'],
] as const;

export default function DcmiPanel({ peripheral, pins, busy, onPeripheral, onConfig, onAssignMany }: Props) {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('params');
  const params = peripheral.params ?? {};
  const hasSignal = (signal: string) => pins.some((pin) => pin.signal === signal || (pin.candidates ?? []).includes(signal));
  const availableModes = MODES.filter((item) => {
    const required = ['DCMI_PIXCLK', ...Array.from({ length: Number(item.width) }, (_, i) => `DCMI_D${i}`)];
    if (item.sync === 'external') required.push('DCMI_HSYNC', 'DCMI_VSYNC');
    return required.every(hasSignal);
  });
  const rawMode = String(params.dcmiMode ?? 'embedded8') as DcmiMode;
  const mode = availableModes.some((item) => item.value === rawMode)
    ? rawMode
    : (availableModes[availableModes.length - 1]?.value ?? 'embedded8');
  const info = MODES.find((item) => item.value === mode) ?? MODES[0]!;
  const embedded = info.sync === 'embedded';
  const dma = peripheral.dma?.[0];
  const irqs = peripheral.irqs ?? [];
  const dmaStreamNumber = dma?.stream.match(/(\d+)/)?.[1] ?? '1';
  const dmaIrq = `DMA2_Stream${dmaStreamNumber}_IRQn`;
  const dmaOnlyIrqs = irqs.filter((entry) => !entry.irq.startsWith('DMA2_Stream'));
  const currentDmaIrq = irqs.find((entry) => entry.irq === dmaIrq);
  const nvicRows = dma
    ? [...dmaOnlyIrqs, currentDmaIrq ?? { name: `${dma.stream} global interrupt`, irq: dmaIrq, enabled: false, preempt: 0, sub: 0 }]
    : dmaOnlyIrqs;
  useEffect(() => {
    if (mode !== rawMode) {
      const next = MODES.find((item) => item.value === mode)!;
      void onPeripheral(peripheral.instance, 'Enabled', { dcmiMode: mode, dataWidth: next.width, syncMode: next.sync, jpeg: false });
    }
  }, [mode, rawMode, onPeripheral, peripheral.instance]);
  useEffect(() => {
    const stale = irqs.some((entry) => entry.irq.startsWith('DMA2_Stream') && entry.irq !== dmaIrq);
    if (stale) {
      void onConfig(peripheral.instance, { irqs: irqs.filter((entry) => !entry.irq.startsWith('DMA2_Stream') || entry.irq === dmaIrq) });
    }
  }, [dmaIrq, irqs, onConfig, peripheral.instance]);
  const dataCount = Number(info.width);
  const usedSignals = new Set<string>(['DCMI_PIXCLK']);
  for (let i = 0; i < dataCount; i += 1) usedSignals.add(`DCMI_D${i}`);
  if (!embedded) { usedSignals.add('DCMI_HSYNC'); usedSignals.add('DCMI_VSYNC'); }
  const baseOrder = embedded
    ? ['PIXCLK', ...Array.from({ length: dataCount }, (_, i) => `D${i}`)]
    : ['PIXCLK', 'HSYNC', 'VSYNC', ...Array.from({ length: dataCount }, (_, i) => `D${i}`)];
  const signalOrder = baseOrder.filter((suffix) => {
    const signal = `DCMI_${suffix}`;
    return pins.some((pin) => pin.signal === signal || (pin.candidates ?? []).includes(signal));
  });
  const preferred: Record<string, string> = {
    DCMI_PIXCLK: 'PA6', DCMI_HSYNC: 'PA4', DCMI_VSYNC: 'PB7',
    DCMI_D0: 'PC6', DCMI_D1: 'PC7', DCMI_D2: 'PC8', DCMI_D3: 'PC9',
    DCMI_D4: 'PE4', DCMI_D5: 'PB6', DCMI_D6: 'PE5', DCMI_D7: 'PE6',
    DCMI_D8: 'PC10', DCMI_D9: 'PC12', DCMI_D10: 'PB5', DCMI_D11: 'PD2',
    DCMI_D12: 'PF11', DCMI_D13: 'PG15',
  };
  const gpioRows = signalOrder.map((suffix) => {
    const signal = `DCMI_${suffix}`;
    const assigned = pins.find((pin) => pin.signal === signal);
    const candidate = pins.find((pin) => (pin.candidates ?? []).includes(signal));
    return { signal, pin: assigned?.name ?? candidate?.name ?? '—', mode: assigned ? (assigned.mode === 'af' ? 'AF' : assigned.mode) : (candidate ? 'AF' : '未分配'), af: assigned?.af ?? '—', assigned: Boolean(assigned) };
  });
  const enabled = peripheral.active;

  useEffect(() => {
    if (!enabled) {
      const stalePins = pins.filter((pin) => (pin.signal ?? '').startsWith('DCMI_')).map((pin) => ({ pin: pin.name, signal: null }));
      if (stalePins.length > 0) void onAssignMany(stalePins);
      return;
    }
    const entries: { pin: string; signal: string | null }[] = [];
    for (const suffix of signalOrder) {
      const signal = `DCMI_${suffix}`;
      if (pins.some((pin) => pin.signal === signal)) continue;
      const preferredName = preferred[signal];
      const candidate = pins.find((pin) => pin.name === preferredName && (pin.candidates ?? []).includes(signal) && (!pin.signal || pin.signal === signal))
        ?? pins.find((pin) => (pin.candidates ?? []).includes(signal) && !pin.signal);
      if (candidate) entries.push({ pin: candidate.name, signal });
    }
    for (const pin of pins) {
      if ((pin.signal ?? '').startsWith('DCMI_') && !signalOrder.some((suffix) => `DCMI_${suffix}` === pin.signal)) {
        entries.push({ pin: pin.name, signal: null });
      }
    }
    if (entries.length > 0) void onAssignMany(entries);
  }, [enabled, mode, pins, onAssignMany, signalOrder, preferred]);


  const setParam = (key: string, value: unknown) => {
    void onPeripheral(peripheral.instance, 'Enabled', { [key]: value });
  };
  const setMode = (value: string) => {
    const next = MODES.find((item) => item.value === value) ?? MODES[0]!;
    void onPeripheral(peripheral.instance, 'Enabled', {
      dcmiMode: next.value,
      dataWidth: next.width,
      syncMode: next.sync,
      jpeg: false,
    });
  };
  const addDma = () => {
    if (dma) return;
    const irq = 'DMA2_Stream1_IRQn';
    const nextIrqs = irqs.some((entry) => entry.irq === irq)
      ? irqs
      : [...irqs, { name: 'DMA2 Stream1 global interrupt', irq, enabled: false, preempt: 0, sub: 0 }];
    void onConfig(peripheral.instance, {
      dma: [{ request: 'DCMI', stream: 'DMA2 Stream1', channel: 1, direction: 'P2M', priority: 'low' }],
      irqs: nextIrqs,
    });
  };
  const removeDma = () => {
    void onConfig(peripheral.instance, { dma: [], irqs: irqs.filter((entry) => !entry.irq.startsWith('DMA2_Stream')) });
  };
  const changeStream = (stream: string) => {
    if (!dma) return;
    const old = irqs.find((entry) => entry.irq.startsWith('DMA2_Stream'));
    const n = stream.match(/(\d+)/)?.[1] ?? '1';
    const irq = `DMA2_Stream${n}_IRQn`;
    const nextIrqs = irqs.filter((entry) => !entry.irq.startsWith('DMA2_Stream'));
    nextIrqs.push({ name: `${stream} global interrupt`, irq, enabled: old?.enabled ?? false, preempt: old?.preempt ?? 0, sub: old?.sub ?? 0 });
    void onConfig(peripheral.instance, { dma: [{ ...dma, stream }], irqs: nextIrqs });
  };
  const code = (key: string) => {
    const n = Number(params[key] ?? 0);
    return `0x${(Number.isFinite(n) ? n : 0).toString(16).toUpperCase().padStart(2, '0')}`;
  };
  const setCode = (key: string, raw: string) => {
    const n = Number(raw);
    if (Number.isFinite(n)) setParam(key, Math.max(0, Math.min(255, n)));
  };

  return (
    <div className="dcmi-panel">
      <div className="dcmi-enable">
        <div>
          <b>{enabled ? 'Disable DCMI' : 'Enable DCMI'}</b>
          <span>启用 DCMI 外设并生成初始化代码</span>
        </div>
        <button
          className={`dcmi-switch ${enabled ? 'on' : ''}`}
          disabled={busy}
          aria-label={enabled ? '禁用 DCMI' : '启用 DCMI'}
          onClick={() => void onPeripheral(peripheral.instance, enabled ? null : 'Enabled')}
        />
      </div>

      <div className="dcmi-tabs">
        {TABS.map(([key, label]) => (
          <button key={key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'params' && (
        <div className="dcmi-settings">
          <div className="dcmi-titlebar">
            <div>
              <h3>Parameter Settings</h3>
              <p>{info.label} · Mode 配置</p>
            </div>
            <span>DCMI</span>
          </div>

          <div className="dcmi-metrics">
            <div><small>MODE</small><b>{info.label.replace('Slave ', 'Slave ')}</b></div>
            <div><small>DATA WIDTH</small><b>{info.width} bits</b></div>
            <div><small>SYNC</small><b>{embedded ? 'Embedded' : 'External'}</b></div>
            <div><small>CAPTURE</small><b>{String(params.captureMode ?? 'continuous') === 'snapshot' ? 'Snapshot' : 'Continuous'}</b></div>
          </div>

          <section className="dcmi-card">
            <header><b>DCMI Mode</b><span>选择模式后自动显示对应属性</span></header>
            <div className="dcmi-field">
              <label>Mode</label>
              <Dropdown
                value={mode}
                options={availableModes.map((item) => ({ value: item.value, label: item.label }))}
                disabled={busy || !enabled}
                onChange={setMode}
              />
            </div>
          </section>

          <section className="dcmi-card">
            <header><b>Mode Config</b><span>{embedded ? 'Embedded 模式属性' : 'External 模式属性'}</span></header>
            <div className="dcmi-grid">
              <div className="dcmi-field">
                <label>Pixel Clock Polarity</label>
                <Dropdown value={String(params.pixelClockPolarity ?? 'falling')} options={[{ value: 'falling', label: 'Active on Falling edge' }, { value: 'rising', label: 'Active on Rising edge' }]} disabled={busy || !enabled} onChange={(value) => setParam('pixelClockPolarity', value)} />
              </div>
              <div className="dcmi-field">
                <label>Frequency of Frame Capture</label>
                <Dropdown value={String(params.captureRate ?? 'all')} options={RATES} disabled={busy || !enabled} onChange={(value) => setParam('captureRate', value)} />
              </div>
              {!embedded && (
                <div className="dcmi-field">
                  <label>JPEG Mode</label>
                  <Dropdown value={String(Boolean(params.jpeg))} options={[{ value: 'false', label: 'Disabled' }, { value: 'true', label: 'Enabled' }]} disabled={busy || !enabled} onChange={(value) => setParam('jpeg', value === 'true')} />
                </div>
              )}

              {!embedded && (
                <>
                  <div className="dcmi-field">
                    <label>Vertical Synchronization Polarity</label>
                    <Dropdown value={String(params.vsyncPolarity ?? 'low')} options={[{ value: 'low', label: 'Active Low' }, { value: 'high', label: 'Active High' }]} disabled={busy || !enabled} onChange={(value) => setParam('vsyncPolarity', value)} />
                  </div>
                  <div className="dcmi-field">
                    <label>Horizontal Synchronization Polarity</label>
                    <Dropdown value={String(params.hsyncPolarity ?? 'low')} options={[{ value: 'low', label: 'Active Low' }, { value: 'high', label: 'Active High' }]} disabled={busy || !enabled} onChange={(value) => setParam('hsyncPolarity', value)} />
                  </div>
                </>
              )}

              {embedded && (
                <>
                  <div className="dcmi-field"><label>Frame Start Code</label><input className="dcmi-code" value={code('frameStartCode')} disabled={busy || !enabled} onChange={(event) => setCode('frameStartCode', event.target.value)} /></div>
                  <div className="dcmi-field"><label>Frame End Code</label><input className="dcmi-code" value={code('frameEndCode')} disabled={busy || !enabled} onChange={(event) => setCode('frameEndCode', event.target.value)} /></div>
                  <div className="dcmi-field"><label>Line Start Code</label><input className="dcmi-code" value={code('lineStartCode')} disabled={busy || !enabled} onChange={(event) => setCode('lineStartCode', event.target.value)} /></div>
                  <div className="dcmi-field"><label>Line End Code</label><input className="dcmi-code" value={code('lineEndCode')} disabled={busy || !enabled} onChange={(event) => setCode('lineEndCode', event.target.value)} /></div>
                </>
              )}
            </div>
          </section>

          <p className="dcmi-info">
            <b>说明</b>
            {embedded
              ? 'Embedded 模式使用 Frame/Line 同步码，不显示 VS/HS 极性。'
              : 'External 模式使用 VS/HS 极性，不显示 Embedded 同步码。'}
          </p>
        </div>
      )}

      {tab === 'constants' && (
        <div className="dcmi-settings">
          <div className="dcmi-titlebar"><div><h3>User Constants</h3><p>DCMI 用户常量</p></div><span>DCMI</span></div>
          <div className="dcmi-card"><div className="dcmi-empty">
            {peripheral.constants.length === 0 ? '当前没有用户常量。' : peripheral.constants.map((item) => <div key={item.name}>{item.name} = {item.value}</div>)}
          </div></div>
        </div>
      )}

      {tab === 'nvic' && (
        <div className="dcmi-settings">
          <div className="dcmi-titlebar"><div><h3>NVIC Settings</h3><p>DCMI 与 DMA 中断统一在此配置</p></div><span>DCMI</span></div>
          <div className="dcmi-card">
            <header><b>NVIC Interrupt Table</b><span>DCMI global / DMA Stream global</span></header>
            <div className="dcmi-irqs">
              {nvicRows.length === 0 && <p className="dcmi-info">当前没有可配置中断。</p>}
              {nvicRows.map((entry) => (
                <div className="dcmi-irq" key={entry.irq}>
                  <span><b>{entry.name || entry.irq}</b><small>{entry.irq}</small></span>
                  <label><input type="checkbox" checked={entry.enabled} disabled={busy} onChange={(event) => {
                    const next = nvicRows.map((item) => item.irq === entry.irq ? { ...item, enabled: event.target.checked } : item);
                    void onConfig(peripheral.instance, { irqs: next });
                  }} /> Enabled</label>
                </div>
              ))}
            </div>
          </div>
          <p className="dcmi-info"><b>说明</b>DMA 中断不再放在 DMA 页面，统一在 NVIC 中配置。</p>
        </div>
      )}

      {tab === 'dma' && (
        <div className="dcmi-settings">
          <div className="dcmi-titlebar"><div><h3>DMA Settings</h3><p>DCMI 数据搬运 DMA 配置</p></div><span>DCMI</span></div>
          <div className="dcmi-card">
            <header><b>DMA Request</b><span>DCMI → Memory</span></header>
            {dma ? (
              <div className="dcmi-dma">
                <table className="dcmi-dma-table">
                  <thead><tr><th>DMA Request</th><th>Stream</th><th>Direction</th><th>Priority</th><th /></tr></thead>
                  <tbody>
                    <tr>
                      <td>DCMI</td>
                      <td><Dropdown value={dma.stream} options={(peripheral.dmaStreams?.length ? peripheral.dmaStreams : ['DMA2 Stream1']).map((value) => ({ value, label: value }))} disabled={busy} onChange={changeStream} /></td>
                      <td className="dcmi-direction">Peripheral → Memory</td>
                      <td><Dropdown value={dma.priority ?? 'low'} options={[{ value: 'low', label: 'Low' }, { value: 'medium', label: 'Medium' }, { value: 'high', label: 'High' }, { value: 'veryhigh', label: 'Very High' }]} disabled={busy} onChange={(value) => void onConfig(peripheral.instance, { dma: [{ ...dma, priority: value }] })} /></td>
                      <td><button className="icon-btn" title="删除" disabled={busy} onClick={removeDma}><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M4 7h16M9 7V5h6v2M6 7l1 14h10l1-14M10 11v6M14 11v6"/></svg></button></td>
                    </tr>
                  </tbody>
                </table>
                <DmaSettings
                  row={dma}
                  family="STM32F4"
                  busy={busy}
                  fixedWord
                  memoryWordWhenNoFifo
                  bursts={[{ value: 'single', label: 'Single' }, { value: 'inc4', label: '4 Increment' }]}
                  hideBuffers
                  hideInterrupts
                  showPriority={false}
                  onChange={(patch) => void onConfig(peripheral.instance, { dma: [{ ...dma, ...patch }] })}
                />
              </div>
            ) : <p className="dcmi-info">当前未配置 DCMI DMA。</p>}
            <button className="dcmi-add" disabled={busy || Boolean(dma)} onClick={addDma}>+ Add Request</button>
          </div>
        </div>
      )}

      {tab === 'gpio' && (
        <div className="dcmi-settings">
          <div className="dcmi-titlebar"><div><h3>GPIO Settings</h3><p>DCMI 实际使用引脚</p></div><span>DCMI</span></div>
          <div className="dcmi-card">
            <header><b>DCMI GPIO</b><span>按当前模式显示实际使用的信号</span></header>
            <table className="dcmi-pins">
              <thead><tr><th>Signal</th><th>Pin</th><th>Mode</th><th>AF</th><th>Status</th></tr></thead>
              <tbody>
                
                {gpioRows.map((row) => (
                  <tr key={row.signal}><td>{row.signal}</td><td><b>{row.pin}</b></td><td>{row.mode}</td><td>{row.af}</td><td>{row.assigned ? 'OK' : '未分配'}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
