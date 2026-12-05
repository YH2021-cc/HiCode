import { useEffect, useMemo, useState } from 'react';
import type { AppInfo, DeviceSummary } from '../../../shared/types';
import AppLogo from '../components/AppLogo';

interface Props {
  info: AppInfo;
  brand: string | null;
  onBack: () => void;
  onOpen: (device: DeviceSummary) => void;
  onRecent: (path: string) => void;
  onManagePacks: () => void;
}

const COMMON: Record<string, string[]> = {
  F1: ['STM32F103C8T6', 'STM32F103RCT6', 'STM32F103ZET6', 'STM32F103VET6', 'STM32F103T8U6', 'STM32F103C6T6'],
  F4: ['STM32F407ZGT6', 'STM32F429IGT6', 'STM32F401CCU6', 'STM32F405RGT6', 'STM32F407VET6', 'STM32F429ZIT6'],
};

function familyOf(device: DeviceSummary): string {
  return device.family.replace(/^STM32/, '').replace(/xx$/i, '') || device.family;
}

export default function SelectScreen({ info, brand, onOpen, onRecent, onManagePacks }: Props) {
  const availableBrands = info.brands.filter((item) => item.available);
  const availableBrandIds = new Set(availableBrands.map((item) => item.id));
  const configurableDevices = info.devices.filter((device) => availableBrandIds.has(device.packId.split('.')[0] ?? ''));
  const initialBrand = brand && availableBrandIds.has(brand)
    ? brand
    : (availableBrands[0]?.id ?? null);
  const [brandFilter, setBrandFilter] = useState<string | null>(initialBrand);
  const [familyFilter, setFamilyFilter] = useState<string | null>(null);
  const [query, setQuery] = useState('');

  const scoped = useMemo(
    () => (brandFilter ? configurableDevices.filter((device) => device.packId.startsWith(`${brandFilter}.`)) : configurableDevices),
    [configurableDevices, brandFilter],
  );
  const families = useMemo(() => [...new Set(scoped.map(familyOf))].sort(), [scoped]);

  useEffect(() => {
    if (familyFilter && families.includes(familyFilter)) return;
    setFamilyFilter(families[0] ?? null);
  }, [families, familyFilter]);

  const searching = Boolean(query.trim());
  const searchResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return configurableDevices.filter((device) =>
      `${device.name} ${device.family} ${device.core} ${device.packName}`.toLowerCase().includes(q),
    );
  }, [configurableDevices, query]);

  const familyScoped = familyFilter ? scoped.filter((device) => familyOf(device) === familyFilter) : scoped;
  const common = useMemo(() => {
    const names = Object.values(COMMON).flat();
    const preferred = familyScoped
      .filter((device) => names.some((name) => device.name.startsWith(name)))
      .sort((a, b) => names.findIndex((name) => a.name.startsWith(name)) - names.findIndex((name) => b.name.startsWith(name)));
    return (preferred.length > 0 ? preferred : familyScoped).slice(0, 6);
  }, [familyScoped]);
  const visible = searching ? searchResults.slice(0, 24) : common;
  const brandName = info.brands.find((item) => item.id === brandFilter)?.name ?? 'STMicroelectronics';

  return (
    <div className="screen home-screen">
      <header className="home-header">
        <div className="home-brand">
          <AppLogo size={40} />
          <div><strong>HiCode</strong><span>STM32 CUBEMX · STANDARD LIBRARY</span></div>
        </div>
      </header>

      <main className="home-body">
        <section className="home-intro">
          <div>
            <div className="home-eyebrow"><i />标准外设库 · 工程化配置</div>
            <h1>STM32CubeMX 的标准库版本</h1>
            <p>选择 STM32 芯片，配置引脚与外设，生成可直接编译的标准外设库工程。</p>
          </div>
          <div className="home-metrics">
            <div><strong>{configurableDevices.length}</strong><span>可配置芯片</span></div>
            <div><strong>{new Set(configurableDevices.map(familyOf)).size}</strong><span>芯片系列</span></div>
            <div><strong>SPL</strong><span>标准库</span></div>
          </div>
        </section>

        <div className="home-search">
          <svg viewBox="0 0 20 20"><circle cx="8.7" cy="8.7" r="5.2" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="m12.7 12.7 4 4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索全部芯片型号、封装或 Flash 容量…"
          />
          {searching && <span className="home-search-scope">全局搜索 · {searchResults.length} 款</span>}
          <span className="home-kbd"><kbd>Ctrl</kbd><kbd>K</kbd></span>
        </div>

        <div className="home-content">
          <section className="home-selector">
            <div className="home-filter">
              <div className="home-filter-row">
                <span className="home-filter-label">品牌</span>
                <div className="home-chips">
                  {info.brands.map((item) => (
                    <button
                      key={item.id}
                      className={`home-chip-btn ${brandFilter === item.id ? 'on' : ''} ${item.available ? '' : 'muted'}`}
                      disabled={!item.available}
                      onClick={() => { if (!item.available) return; setBrandFilter(item.id); setFamilyFilter(null); }}
                    >
                      <i style={{ background: item.color }} />{item.name}
                      {!item.available && <small className="home-chip-note">暂不支持</small>}
                    </button>
                  ))}
                </div>
              </div>
              <div className="home-filter-row">
                <span className="home-filter-label">系列</span>
                <div className="home-chips">
                  {families.map((family) => (
                    <button key={family} className={`home-series-btn ${familyFilter === family ? 'on' : ''}`} onClick={() => setFamilyFilter(family)}>{family}</button>
                  ))}
                </div>
                <span className="home-result-count">{searching ? '搜索覆盖全部品牌' : `${brandName} · ${familyFilter ?? '—'} · ${familyScoped.length} 款`}</span>
              </div>
            </div>

            <div className="home-grid-head">
              <strong>{searching ? '搜索结果' : '常用型号'}</strong>
              <span>{searching ? '来自全部已安装器件包' : '点击卡片进入配置'}</span>
            </div>

            <div className="home-device-grid">
              {visible.map((device) => (
                <button className="home-device" key={device.id} onClick={() => onOpen(device)}>
                  <span className="home-device-art" aria-hidden="true">
                    <svg viewBox="0 0 160 160">
                      <rect x="42" y="42" width="76" height="76" rx="14" fill="none" stroke="currentColor" strokeWidth="2"/>
                      <rect x="56" y="56" width="48" height="48" rx="8" fill="none" stroke="currentColor" strokeWidth="1.4"/>
                      <path d="M34 54H18M34 72H18M34 90H18M34 108H18M126 54h16M126 72h16M126 90h16M126 108h16M54 34V18M72 34V18M90 34V18M108 34V18M54 126v16M72 126v16M90 126v16M108 126v16" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
                      <circle cx="80" cy="80" r="6" fill="currentColor"/>
                      <path d="M116 116h26v26M44 116H18v26" stroke="currentColor" strokeWidth="1.2"/>
                    </svg>
                  </span>
                  <div className="home-device-top">
                    <div><strong>{device.name}</strong><span>{device.core} · {device.flashKB} KB Flash</span></div>
                  </div>
                  <div className="home-device-specs">
                    <div><span>封装</span><b>{device.packages[0] ?? '—'}</b></div>
                    <div><span>Flash</span><b>{device.flashKB} KB</b></div>
                    <div><span>RAM</span><b>{device.ramKB} KB</b></div>
                  </div>
                  <div className="home-device-foot"><span>{device.family}</span></div>
                </button>
              ))}
            </div>
            {visible.length === 0 && (
              <div className="home-empty">
                <strong>{searching ? '没有匹配的芯片' : '该系列暂无常用型号'}</strong>
                <span>可以搜索全部芯片，或打开包管理器安装器件包。</span>
                <button className="btn primary" onClick={onManagePacks}>打开包管理器</button>
              </div>
            )}
          </section>

          <aside className="home-rail">
            <div className="home-side-card">
              <div className="home-side-title">当前品牌 <span>{brandName}</span></div>
              <div className="home-side-focus">
                <AppLogo size={44} />
                <div><strong>{brandName}</strong><small>{scoped.length} 款可用芯片</small></div>
              </div>
              <div className="home-side-row"><span>系列</span><b>{families.join(' / ') || '—'}</b></div>
              <div className="home-side-row"><span>常用型号</span><b>{common.length} 款</b></div>
            </div>
            <div className="home-side-card home-recent-card">
              <div className="home-side-title">最近项目 <span>{info.recents.length}</span></div>
              {info.recents.length === 0 && <p className="home-side-empty">还没有项目，选择芯片开始创建。</p>}
              <div className="home-recent-list">
                {info.recents.slice(0, 8).map((item) => (
                  <button className="home-recent-large" key={item.path} onClick={() => onRecent(item.path)}>
                    <span className="home-recent-mark"><svg viewBox="0 0 20 20"><path d="M3.2 6.5A2.5 2.5 0 0 1 5.7 4h3l1.5 2h4.1a2.5 2.5 0 0 1 2.5 2.5v5a2.5 2.5 0 0 1-2.5 2.5H5.7a2.5 2.5 0 0 1-2.5-2.5z" fill="none" stroke="currentColor" strokeWidth="1.4"/></svg></span>
                    <span className="home-recent-body"><b>{item.name}</b><small>{item.deviceId.split('/')[1] ?? item.deviceId}</small></span>
                    <span className="home-recent-side"><em>{new Date(item.modified).toLocaleDateString()}</em></span>
                  </button>
                ))}
              </div>
            </div>
          </aside>
        </div>
      </main>
    </div>
  );
}
