import { PackageDrawing, Icon } from '../components/PackageDrawing';
import { useEffect, useMemo, useState } from 'react';
import type { AppInfo, DeviceSummary } from '../../../shared/types';
import AppLogo from '../components/AppLogo';

interface Props {
  info: AppInfo;
  brand: string | null;
  picker?: boolean;
  resume?: () => void;
  onOpen: (device: DeviceSummary) => void;
  onRecent: (path: string) => void;
  onManagePacks: () => void;
}

export default function SelectScreen({
  info,
  brand,
  onOpen,
  onRecent,
  onManagePacks,
  picker,
  resume,
}: Props) {
  const [show, setShow] = useState(!!picker);
  const [query, setQuery] = useState('');
  const [family, setFamily] = useState('全部');
  const [vendor, setVendor] = useState(brand ?? '');
  const available = useMemo(
    () => info.devices.filter((d) => info.brands.some((b) => b.available && d.packId.startsWith(b.id + '.'))),
    [info],
  );
  const scoped = available.filter((d) => !vendor || d.packId.startsWith(vendor + '.'));
  const series = (d: DeviceSummary) => d.family.replace(/^STM32/, '').replace(/xx$/i, '');
  const matches = scoped.filter(
    (d) =>
      (family === '全部' || series(d) === family) &&
      [d.name, d.id, d.family, d.core, d.packName, d.flashKB + ' KB', ...d.packages]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const cards = ['F072CB', 'F103C8', 'F407VE', 'F429ZI']
    .map((n) => available.find((d) => d.name.startsWith('STM32' + n + 'T')))
    .filter((d): d is DeviceSummary => !!d);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShow(true);
      }
      if (e.key === 'Escape') setShow(false);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  useEffect(() => {
    if (show) document.querySelector<HTMLInputElement>('.device-search input')?.focus();
  }, [show]);
  return (
    <div className="screen ref-ui landing-ui">
      <div className="landing-bar">
        <AppLogo />
        <strong>HiCode</strong>
        {resume && (
          <button onClick={resume}>
            <Icon n="cpu" />
            返回当前工程
          </button>
        )}
      </div>
      <div className="home scroll">
        <div className="homebody">
          <div className="hero">
            <div>
              <b>HiCode　 /　 STM32</b>
              <h1>新建工程</h1>
              <p>从芯片选型、引脚和时钟配置，到生成标准库工程。</p>
              <button className="primary" onClick={() => setShow(true)}>
                <Icon n="plus" />
                选择芯片
              </button>
            </div>
            <div className="mini">
              <PackageDrawing
                mini
                pins={Array.from({ length: 48 }, () => ({ name: '' }))}
                device="STM32F072CBTx"
                core="Cortex-M0"
                pkg="LQFP48"
              />
            </div>
          </div>
          <div className="row">
            <h2>常用芯片</h2>
            <span className="grow" />
            <button onClick={onManagePacks}>
              <Icon n="box" />
              器件包管理
            </button>
          </div>
          <div className="cards">
            {cards.map((d) => (
              <button key={d.id} onClick={() => onOpen(d)}>
                <div className="square">
                  <Icon n="cpu" s={24} />
                </div>
                <h3>{d.name}</h3>
                <small>
                  {d.packages[0]}　·　{d.flashKB} KB Flash
                </small>
              </button>
            ))}
          </div>
          <h2>最近项目</h2>
          {!info.recents.length && <p>还没有项目，选择芯片开始创建。</p>}
          {info.recents.map((r) => (
            <button className="dev" key={r.path} title={r.path} onClick={() => onRecent(r.path)}>
              <Icon n="folder" />
              <b>{r.name}</b>
              <span className="grow" />
              {r.deviceId.split('/').pop()}
              <small>{new Date(r.modified).toLocaleDateString()}</small>
            </button>
          ))}
        </div>
      </div>
      <div className="mask" style={{ display: show ? 'grid' : 'none' }} onClick={() => setShow(false)}>
        <div className="dialog" role="dialog" aria-label="选择芯片" onClick={(e) => e.stopPropagation()}>
          <button className="close" onClick={() => setShow(false)}>
            <Icon n="x" />
          </button>
          <div className="row">
            <h2>选择芯片</h2>
            <small>{matches.length} 款</small>
          </div>
          <label className="search home-search device-search">
            <Icon n="search" />
            <input
              value={query}
              onChange={(e) => {
                setShow(true);
                setQuery(e.target.value);
              }}
              placeholder="搜索型号、封装或 Flash 容量"
            />
          </label>
          {info.brands.filter((b) => b.available).length > 1 && (
            <label className="field">
              品牌
              <select
                value={vendor}
                onChange={(e) => {
                  setVendor(e.target.value);
                  setFamily('全部');
                }}
              >
                <option value="">全部</option>
                {info.brands.map((b) => (
                  <option key={b.id} disabled={!b.available} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="seg">
            {['全部', ...new Set(scoped.map(series).sort())].map((x) => (
              <button key={x} className={family === x ? 'on' : ''} onClick={() => setFamily(x)}>
                {x}
              </button>
            ))}
          </div>
          <div className="scroll" key={family + query}>
            {show &&
              matches.map((d) => (
                <button key={d.id} className="dev home-device" onClick={() => onOpen(d)}>
                  <Icon n="cpu" s={22} />
                  <div>
                    <b>{d.name}</b>
                    <small>
                      {d.packages[0]}　{d.flashKB} KB Flash　{d.ramKB} KB RAM
                    </small>
                  </div>
                  <Icon n="right" />
                </button>
              ))}
            {!matches.length && <button onClick={onManagePacks}>没有匹配项 · 打开器件包管理器</button>}
          </div>
        </div>
      </div>
    </div>
  );
}
