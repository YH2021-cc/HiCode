import { exitMotion } from '../transitions';
import { useState as use } from 'react';
import { createPortal } from 'react-dom';
import type { DeviceSummary } from '../../../shared/types';
import { Icon } from './PackageDrawing';
import Dropdown from './Dropdown';
export const Search = ({ val, set, hint }: { val: string; set: (v: string) => void; hint: string }) => (
  <label className="find">
    <Icon n="search" />
    <input autoFocus placeholder={hint} value={val} onChange={(e) => set(e.target.value)} />
    {val && (
      <button onClick={() => set('')}>
        <Icon n="x" />
      </button>
    )}
  </label>
);
export const Seg = ({ list, val, set }: { list: string[]; val: string; set: (v: string) => void }) => (
  <div className="seg">
    {list.map((t) => (
      <button key={t} className={val === t ? 'sel' : ''} onClick={() => set(t)}>
        {t}
      </button>
    ))}
  </div>
);
const opts = (a: string[]) => a.map((value) => ({ value, label: value }));
export function Picker({ items, choose }: { items: DeviceSummary[]; choose: (d: DeviceSummary) => void }) {
  const name = '',
    devices = items.map((d) => ({
      ...d,
      f: d.name.slice(5, 7),
      pkg: d.packages.join(', '),
      flash: d.flashKB,
      ram: d.ramKB,
    }));
  let [q, Q] = use(''),
    [f, F] = use('全部'),
    [pkg, P] = use('所有封装'),
    [pick, S] = use(name),
    [sort, T] = use<'' | 'name' | 'pkg' | 'flash' | 'ram'>(''),
    [rev, R] = use(false);
  let all = devices.filter((d) => f === '全部' || d.f === f),
    rows = all.filter(
      (d) =>
        (pkg === '所有封装' || d.pkg === pkg) &&
        q
          .toLowerCase()
          .trim()
          .split(/\s+/)
          .every((t) =>
            (
              d.name +
              ' ' +
              d.id +
              ' ' +
              d.core +
              ' ' +
              d.packName +
              ' ' +
              d.pkg +
              ' ' +
              d.flash +
              'kb ' +
              d.ram +
              'kb'
            )
              .toLowerCase()
              .includes(t),
          ),
    );
  if (sort)
    rows.sort((a, b) => ('' + a[sort]).localeCompare('' + b[sort], 'en', { numeric: true }) * (rev ? -1 : 1));
  else rows.sort((a, b) => Number(b.name === name) - Number(a.name === name));
  let current = rows.find((d) => d.name === pick) ?? rows[0];
  return (
    <>
      <div className="actions">
        <Search val={q} set={Q} hint="搜索型号、封装或容量" />
        <Seg
          list={['全部', 'F0', 'F1', 'F4']}
          set={(v) => {
            F(v);
            P('所有封装');
          }}
          val={f}
        />
        <Dropdown
          value={pkg}
          options={opts(['所有封装', ...new Set(all.map((d) => d.pkg).sort())])}
          onChange={P}
        />
      </div>
      <div className="cols rowhead">
        {['型号', '封装', 'Flash', 'RAM'].map((label, i) => {
          let key = (['name', 'pkg', 'flash', 'ram'] as const)[i]!;
          return (
            <button
              key={key}
              onClick={() => {
                T(key);
                R(key === sort ? !rev : false);
              }}
            >
              {label} {sort === key ? (rev ? '↓' : '↑') : ''}
            </button>
          );
        })}
      </div>
      <div className="rows">
        {rows.map((d) => (
          <button
            className={'cols line ' + (d === current ? 'chosen' : '')}
            key={d.name}
            onClick={() => S(d.name)}
            onDoubleClick={() => choose(d)}
          >
            <b>
              <Icon n="cpu" />
              {d.name}
            </b>
            <span>{d.pkg}</span>
            <span>{d.flash} KB</span>
            <span>{d.ram} KB</span>
            {d === current && <Icon n="check" />}
          </button>
        ))}
        {!rows.length && (
          <div className="nothing">
            没有匹配的芯片{' '}
            <button
              onClick={() => {
                F('全部');
                P('所有封装');
                Q('');
              }}
            >
              清除筛选
            </button>
          </div>
        )}
      </div>
      <footer>
        <small>共 {rows.length} 款</small>
        <i />
        {current?.name}
        <button className="act" disabled={!current} onClick={() => current && choose(current)}>
          选择芯片
        </button>
      </footer>
    </>
  );
}
export function Sheet({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: React.ReactNode;
}) {
  return createPortal(
    <div ref={exitMotion} className="review">
      <div
        className="shade"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) close();
        }}
      >
        <section className="sheet" role="dialog" aria-label={title}>
          <header>
            <em>
              <Icon n={title === '选择芯片' ? 'cpu' : 'box'} s={22} />
            </em>
            {title}
            <i />
            <button onClick={close} title="关闭">
              <Icon n="x" s={19} />
            </button>
          </header>
          {children}
        </section>
      </div>
    </div>,
    document.getElementById('root')!,
  );
}
