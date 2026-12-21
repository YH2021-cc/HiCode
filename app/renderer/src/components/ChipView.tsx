import { owner, routes, match } from '../../../shared/pinRoutes';
import { Choices } from './PinFlow';
import { useEffect as useJump } from 'react';
import { useState, useRef, useMemo, useEffect } from 'react';
import type { GuiState, GuiPin } from '../../../shared/types';
import { Icon, PackageDrawing, tones, type Pad } from './PackageDrawing';
type Attr = Partial<Pick<GuiPin, 'pull' | 'speed' | 'otype' | 'init' | 'extiLine' | 'extiMode' | 'extiEdge'>>;
interface Props {
  jump: number;
  focusKey?: string;
  panel?: React.ReactNode;
  state: GuiState;
  related: string[];
  selected: string | null;
  onSelect: (name: string, force?: boolean) => void;
  onAssign: (name: string, s: string | null) => void | Promise<void>;
  onLabel: (name: string, v: string) => void;
  onPinConfig: (name: string, v: Attr) => void;
  open: (id: string) => void;
  undo?: () => void;
}
const initial = { z: 1, x: 0, y: 0 };
function Label({ pin, save }: { pin: GuiPin; save: Props['onLabel'] }) {
  const [text, set] = useState(pin.label ?? '');
  useEffect(() => set(pin.label ?? ''), [pin.name, pin.label]);
  return (
    <label className="field">
      用户标签
      <input
        placeholder="输入引脚别名"
        value={text}
        onChange={(e) => set(e.target.value)}
        onBlur={() => {
          if (text !== (pin.label ?? '')) save(pin.name, text.trim());
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
        }}
      />
    </label>
  );
}
export default function ChipView({
  panel,
  state,
  related,
  selected,
  onSelect,
  onAssign,
  onLabel,
  onPinConfig,
  open,
  undo,
  focusKey,
  jump,
}: Props) {
  const { project, pins } = state;
  const indexed = /BGA|WLCSP/i.test(project.packageName);
  const pads = useMemo<Pad[]>(() => {
    const io = new Map(pins.map((p) => [p.name, p]));
    return (state.packagePins ?? pins.map((p) => ({ name: p.name, io: true, number: undefined })))
      .filter((p) => !indexed || p.io)
      .map((p) => ({ name: p.name, number: p.number, pin: p.io ? io.get(p.name) : undefined }))
      .sort((a, b) => (a.number ?? Infinity) - (b.number ?? Infinity));
  }, [state.packagePins, pins, indexed]);
  const [pos, setPos] = useState(-1),
    [view, set] = useState(initial),
    [list, L] = useState(false),
    [query, Q] = useState(''),
    [tab, T] = useState(0),
    [tip, hover] = useState<{ p: Pad; x: number; y: number }>();
  const drag = useRef<number[] | undefined>(undefined),
    canvas = useRef<HTMLDivElement>(null);
  useJump(() => {
    if (jump) {
      T(0);
      Q('');
      L(false);
      set(initial);
      hover(undefined);
      setPos(-1);
    }
  }, [jump]);
  const q = query.trim().toLowerCase(),
    { x, y, z } = view;
  const pad =
    (pads[pos]?.name === selected ? pads[pos] : pads.find((p) => p.name === selected)) ??
    pads.find((p) => p.name === 'PA9') ??
    pads.find((p) => p.pin) ??
    pads[0];
  // Keep the initially assigned function first without reordering rows under the pointer.
  const initialSignal = useMemo(() => pad?.pin?.signal, [pad?.name, jump, project.deviceId]);
  if (!pad) return <div>无封装数据</div>;
  const p = pad.pin,
    v = p?.signal,
    id = focusKey ?? owner(state, v);
  const { linked, missing, options } = routes(state, id);

  function pick(item: Pad) {
    setPos(pads.indexOf(item));
    onSelect(item.name);
    T(0);
    hover(undefined);
  }
  function locate(item: Pad) {
    pick(item);
    Q('');
    L(false);
    requestAnimationFrame(() => {
      const lead = canvas.current?.querySelector<SVGGElement>('[data-pin="' + CSS.escape(item.name) + '"]');
      if (lead?.querySelector('.land')) focus(lead, true);
    });
  }
  function zoom(scale: number, cx?: number, cy?: number) {
    const rect = canvas.current!.getBoundingClientRect(),
      nx = (cx ?? rect.left + rect.width / 2) - rect.left - rect.width / 2,
      ny = (cy ?? rect.top + rect.height / 2 - 22) - rect.top - rect.height / 2 + 22;
    const next = Math.min(5, Math.max(0.4, scale));
    set({ x: nx - ((nx - x) * next) / z, y: ny - ((ny - y) * next) / z, z: next });
    hover(undefined);
  }
  function focus(g: SVGGElement, locating = false) {
    const b = g.querySelector('.land')!.getBoundingClientRect(),
      r = canvas.current!.getBoundingClientRect(),
      scale = pads.length > 150 ? 3 : 2.2;
    set(
      !locating && z > 1.75
        ? initial
        : {
            z: scale,
            x: ((r.left + r.width / 2 + x - b.left - b.width / 2) * scale) / z,
            y: ((r.top + r.height / 2 - 22 + y - b.top - b.height / 2) * scale) / z,
          },
    );
  }
  function field(key: keyof Attr, title: string, opts: Record<string, string>) {
    if (!p) return null;
    return (
      <label className="field">
        {title}
        <select value={p[key] ?? ''} onChange={(e) => onPinConfig(p.name, { [key]: e.target.value })}>
          <option value="" disabled>
            默认
          </option>
          {Object.entries(opts).map(([val, name]) => (
            <option key={val} value={val}>
              {name}
            </option>
          ))}
        </select>
      </label>
    );
  }
  const mode = p?.extiMode ? 'EXTI' + p.index : v;
  return (
    <div className="workbench ref-ui">
      <article>
        <div className="bar">
          <div className="seg">
            <button className={!list ? 'on' : ''} onClick={() => L(false)}>
              <Icon n="cpu" />
              封装
            </button>
            <button className={list ? 'on' : ''} onClick={() => L(true)}>
              <Icon n="list" />
              列表
            </button>
          </div>
          <span className="grow" />
          <label className="search jump">
            <Icon n="search" />
            <div className="suggest">
              {q &&
                pads
                  .filter((a) => [a.name, a.pin?.signal, a.pin?.label].some((v) => v?.toLowerCase().includes(q)))
                  .slice(0, 8)
                  .map((a) => (
                    <button
                      key={a.number}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        locate(a);
                      }}
                    >
                      {a.name}
                      <small>{a.pin?.signal ?? a.pin?.label}</small>
                    </button>
                  ))}
            </div>
            <input
              onKeyDown={(e) => {
                if (e.key === 'Escape') Q('');
                if (q && e.key === 'Enter') {
                  const x = pads.find((a) =>
                    [a.name, a.pin?.signal, a.pin?.label].some((v) => v?.toLowerCase().includes(q)),
                  );
                  if (x) {
                    locate(x);
                  }
                }
              }}
              placeholder="搜索引脚或信号"
              value={query}
              onChange={(e) => Q(e.target.value)}
            />
            {query && (
              <button onClick={() => Q('')}>
                <Icon n="x" />
              </button>
            )}
          </label>
          <span className="sep" />
          <button title="撤销引脚分配" disabled={!undo} onClick={undo}>
            <Icon n="undo" />
          </button>
        </div>
        {list ? (
          <div className="scroll table">
            <div>
              <span>序号</span>
              <span>引脚</span>
              <span>功能信号</span>
              <span>用户标签</span>
            </div>
            {pads.map(
              (a, i) =>
                [a.name, a.number, a.pin?.signal, a.pin?.label].some((s) =>
                  String(s ?? '')
                    .toLowerCase()
                    .includes(q),
                ) && (
                  <button key={i} className={pad === a ? 'on' : ''} onClick={() => pick(a)}>
                    <span>{a.number ?? '—'}</span>
                    <b>{a.name}</b>
                    <span>{a.pin?.signal ?? (a.pin ? '未分配' : '专用')}</span>
                    <span>{a.pin?.label}</span>
                  </button>
                ),
            )}
          </div>
        ) : (
          <div
            className="canvas"
            ref={canvas}
            onWheel={(e) => zoom(z * (e.deltaY < 0 ? 1.12 : 1 / 1.12), e.clientX, e.clientY)}
            onPointerDown={(e) => {
              if ((e.target as Element).closest('button')) return;
              e.currentTarget.dataset.dragging = "true";
              drag.current = [e.clientX - x, e.clientY - y];
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              if (drag.current) set({ z, x: e.clientX - drag.current[0]!, y: e.clientY - drag.current[1]! });
            }}
            onLostPointerCapture={e => { drag.current = undefined; delete e.currentTarget.dataset.dragging; }}
            onMouseLeave={() => hover(undefined)}
          >
            <div className="stage" style={{ transform: 'translate(' + x + 'px,' + y + 'px) scale(' + z + ')' }}>
              <PackageDrawing
                pins={pads}
                pkg={project.packageName}
                core={
                  'CORTEX-M' +
                  (project.family.startsWith('STM32F4') ? 4 : project.family.startsWith('STM32F0') ? 0 : 3)
                }
                device={project.deviceName}
                pick={pad}
                select={pick}
                query={q}
                hover={hover}
                focus={focus}
                related={related}
              />
            </div>
            {tip && (
              <div className="tip" style={{ left: tip.x + 16, top: tip.y - 65 }}>
                <b>{tip.p.name}</b>　{tip.p.number && '#' + tip.p.number}
                <div>
                  {tip.p.pin?.signal ?? (tip.p.pin ? '未分配' : '专用引脚')} {tip.p.pin?.label}
                </div>
              </div>
            )}
            {indexed && <div className="ball-notice">I/O 引脚索引图 · 不表示实际球位</div>}
            <div className="legend">
              {['未分配', '电源', '系统', '已分配', '选中'].map((t, i) => (
                <span key={t}>
                  <i style={{ background: Object.values(tones)[i]?.[0] }} />
                  {t}
                </span>
              ))}
            </div>
            <div className="zoom">
              <button title="缩小" onClick={() => zoom(z - 0.15)}>
                <Icon n="minus" />
              </button>
              <button onClick={() => set(initial)}>{Math.round(z * 100)}%</button>
              <button title="放大" onClick={() => zoom(z + 0.15)}>
                <Icon n="plus" />
              </button>
              <span className="sep" />
              <button title="适应画布" onClick={() => set(initial)}>
                <Icon n="fit" />
              </button>
            </div>
          </div>
        )}
      </article>
      {panel ?? (
        <aside className="pin-panel">
          <div className="bar">
            <h3>引脚配置</h3>
            <span className="grow" />
            <small>{pad.number ? 'PIN　' + pad.number : project.packageName}</small>
          </div>
          <div className="scroll details" key={pad.name + ':' + jump}>
            <div className="row heading">
              <div className="square">
                <Icon n="pin" s={22} />
              </div>
              <div>
                <h2>{pad.name}</h2>
                <small>{mode || (p ? '未分配' : '专用引脚')}</small>
              </div>
              <span className="grow" />
              {p && v && (
                <button className="subtle" onClick={() => onAssign(p.name, null)}>
                  复位
                </button>
              )}
            </div>
            {!p ? (
              <p>专用引脚，无可配置的复用功能。</p>
            ) : (
              <>
                <div className="tabs">
                  {['功能选择', '电气参数'].map((t, i) => (
                    <button key={i} className={tab === i ? 'current' : ''} onClick={() => T(i)}>
                      {t}
                    </button>
                  ))}
                </div>
                {tab === 0 ? (
                  <>
                    <h4>引脚功能</h4>
                    <div className="pin-options">
                      {[...p.candidates]
                        .sort(
                          (a, b) =>
                            Number(b === initialSignal) - Number(a === initialSignal) ||
                            Number(b.startsWith('GPIO_')) - Number(a.startsWith('GPIO_')),
                        )
                        .map((s) => (
                          <button
                            key={s}
                            className={'option ' + (v === s ? 'on' : '')}
                            onClick={() => {
                              onAssign(p.name, s);
                              if (id && !match(id, s)) onSelect(p.name, true);
                            }}
                          >
                            <i className="radio" />
                            {s}
                            {v === s && <Icon n="check" s={15} />}
                          </button>
                        ))}
                    </div>
                  </>
                ) : !v ? (
                  <p>请先分配引脚功能。</p>
                ) : (
                  <>
                    {field('pull', '上下拉', { none: '无上下拉', up: '上拉', down: '下拉' })}
                    {field('otype', '输出类型', { pushpull: '推挽输出', opendrain: '开漏输出' })}
                    {field('speed', '速度', {
                      low: 'Low',
                      medium: 'Medium',
                      high: 'High',
                      veryhigh: 'Very High',
                    })}
                    {v === 'GPIO_Output' && field('init', '初始电平', { low: '低', high: '高' })}
                  </>
                )}
                {tab === 1 && (
                  <>
                    <hr />
                    <label className="field">
                      EXTI {p.index}
                      <select
                        value={p.extiMode ?? 'off'}
                        onChange={async (e) => {
                          const val = e.target.value;
                          if (val !== 'off' && !v) await onAssign(p.name, 'GPIO_Input');
                          onPinConfig(
                            p.name,
                            val === 'off'
                              ? { extiLine: undefined, extiMode: undefined, extiEdge: undefined }
                              : {
                                  extiLine: p.index,
                                  extiMode: val === 'event' ? 'event' : 'interrupt',
                                  extiEdge: p.extiEdge ?? 'rising',
                                },
                          );
                        }}
                      >
                        <option value="off">禁用</option>
                        <option value="interrupt">中断</option>
                        <option value="event">事件</option>
                      </select>
                    </label>
                    {p.extiMode &&
                      field('extiEdge', '触发沿', { rising: '上升沿', falling: '下降沿', both: '双边沿' })}
                  </>
                )}
                {v && (
                  <>
                    <hr />
                    <Label pin={p} save={onLabel} />
                  </>
                )}
                {id && (
                  <>
                    {(missing.length > 0 ||
                      (options.length > 0 && /^(ADC|DAC|TIM|TSC|COMP|FMC|FSMC|RTC)/.test(id))) && (
                      <details className="more-pins" open={missing.length > 0}>
                        <summary>{missing.length ? '待分配信号' : '添加关联引脚'}</summary>
                        <Choices
                          state={state}
                          k={id}
                          onAssign={onAssign}
                          choose={(name) => pick(pads.find((t) => t.name === name)!)}
                        />
                      </details>
                    )}
                  </>
                )}
              </>
            )}
          </div>
          {id && (
            <div className="bottom dock">
              {linked.length > 0 && (
                <div className="links">
                  <h4>关联引脚</h4>
                  <div className="wrap">
                    {linked.map((a) => (
                      <button
                        key={a.name}
                        title={a.signal ?? a.name}
                        className={p === a ? 'on' : ''}
                        onClick={() => pick(pads.find((t) => t.pin === a)!)}
                      >
                        {a.name}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              <button className="primary" onClick={() => open(id)}>
                <Icon n="sliders" />
                配置 {id === 'Debug' ? 'SYS' : id}
                <Icon n="arrow" />
              </button>
            </div>
          )}
        </aside>
      )}
    </div>
  );
}
