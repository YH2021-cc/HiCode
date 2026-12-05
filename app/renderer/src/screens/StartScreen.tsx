import type { AppInfo } from '../../../shared/types';

interface Props {
  info: AppInfo;
  onBrowse: () => void;
  onBrand: (id: string) => void;
  onRecent: (path: string) => void;
}

export default function StartScreen({ info, onBrowse, onBrand, onRecent }: Props) {
  return (
    <div className="screen start-screen">
      <header className="landing-header">
        <div className="brand-lg">
          Hi<span>Code</span>
        </div>
      </header>

      <main className="landing-body">
        <section className="hero">
          <span className="eyebrow">STM32 · 标准外设库 · 可视化配置</span>
          <h1>
            STM32CubeMX 的标准库版本
            <br />
            从选型到可编译工程
          </h1>
          <p>面向 STM32，配置引脚和时钟，一键生成自带标准外设库的完整工程。</p>
          <div className="hero-actions">
            <button className="btn primary lg" onClick={onBrowse}>
              选择 STM32
            </button>
          </div>

          <div className="brand-grid">
            {info.brands.map((brand) => (
              <button
                key={brand.id}
                data-brand={brand.id}
                className={`brand-card ${brand.available ? '' : 'muted'}`}
                onClick={() => onBrand(brand.id)}
              >
                <span className="brand-dot" style={{ background: brand.color }} />
                <strong>{brand.name}</strong>
                <small>{brand.subtitle}</small>
                <em>{brand.available ? '已安装器件包' : '未安装器件包'}</em>
              </button>
            ))}
          </div>
        </section>

        <aside className="recent-panel">
          <div className="panel-head">
            <h2>最近项目</h2>
            <span>{info.recents.length}</span>
          </div>
          <div className="recent-list">
            {info.recents.length === 0 && (
              <div className="empty-small">
                还没有项目
                <br />
                选择 STM32 开始创建
              </div>
            )}
            {info.recents.map((item) => (
              <button className="recent-item" key={item.path} onClick={() => onRecent(item.path)}>
                <strong>{item.name}</strong>
                <span>{item.deviceId.split('/')[1] ?? item.deviceId}</span>
                <em>{new Date(item.modified).toLocaleDateString()}</em>
              </button>
            ))}
          </div>
        </aside>
      </main>
    </div>
  );
}
