import { useEffect, useState } from 'react';
import type { AppInfo, FirmwareCatalog, FirmwareEntry } from '../../../shared/types';
import { MIDDLEWARE_CATALOG } from '../middleware';

interface Props {
  info: AppInfo;
  onClose: () => void;
  onInstalled: (info: AppInfo) => void;
  onToast: (toast: { message: string; bad?: boolean }) => void;
}

export default function PackageManager({ info, onClose, onInstalled, onToast }: Props) {
  const [kind, setKind] = useState<'firmware' | 'middleware'>('firmware');
  const [middlewareCategory, setMiddlewareCategory] = useState('FreeRTOS');
  const [middlewareTab, setMiddlewareTab] = useState<'all' | 'installed' | 'available'>('all');
  const [tab, setTab] = useState<'installed' | 'available'>('available');
  const [brand, setBrand] = useState('st');
  const [catalog, setCatalog] = useState<FirmwareCatalog | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [progress, setProgress] = useState(0);
  const [progressText, setProgressText] = useState('');
  const [packageDir, setPackageDir] = useState(info.packageDir ?? '');
  const [middlewareInstalled, setMiddlewareInstalled] = useState<Record<string, boolean>>({});
  const [downloadError, setDownloadError] = useState<{ firmware: FirmwareEntry; reason: string } | null>(null);

  const refresh = () => {
    window.mgcode
      .getFirmwareCatalog()
      .then(setCatalog)
      .catch(() => setCatalog(null));
  };

  useEffect(refresh, []);
  useEffect(() => {
    window.mgcode.getInstalledMiddleware().then(setMiddlewareInstalled).catch(() => undefined);
  }, []);
  useEffect(() => {
    if (info.packageDir) setPackageDir(info.packageDir);
  }, [info.packageDir]);
  useEffect(() => {
    return window.mgcode.onFirmwareProgress((event) => {
      if (event.id !== busyId) return;
      if (event.percent !== undefined) setProgress(event.percent);
      setProgressText(event.message ?? '');
    });
  }, [busyId]);

  const all = catalog?.brands.flatMap((item) => item.firmwares) ?? [];
  const brandFirmwares = catalog?.brands.find((item) => item.id === brand)?.firmwares ?? [];
  const installed = all.filter((item) => item.installed);
  const available = all.filter((item) => !item.installed);
  const brandInstalled = brandFirmwares.filter((item) => item.installed);
  const brandAvailable = brandFirmwares.filter((item) => !item.installed);
  const list = tab === 'installed' ? brandInstalled : brandAvailable;

  const openDir = async () => {
    await window.mgcode.openPackageDir();
  };

  const download = async (firmware: FirmwareEntry) => {
    if (busyId) return;
    if (/\.html?(?:$|\?)/i.test(firmware.url)) {
      await window.mgcode.openExternal(firmware.url);
      onToast({ message: '已打开 ST 官网，请下载 ZIP 后点击“导入 ZIP”。' });
      return;
    }
    setBusyId(firmware.id);
    setProgress(0);
    setProgressText('准备下载…');
    try {
      const result = await window.mgcode.downloadFirmware(firmware, packageDir);
      if (result.ok) {
        if (result.info) onInstalled(result.info);
        onToast({ message: result.message });
        setTab('installed');
        refresh();
      } else {
        setDownloadError({ firmware, reason: result.message });
      }
    } catch (error) {
      setDownloadError({ firmware, reason: error instanceof Error ? error.message : String(error) });
    } finally {
      setBusyId(null);
      setProgress(0);
      setProgressText('');
    }
  };

  const importFirmware = async (firmware: FirmwareEntry) => {
    if (busyId) return;
    setBusyId(firmware.id);
    setProgress(0);
    setProgressText('准备导入…');
    try {
      const result = await window.mgcode.importFirmware(firmware);
      if (!result.ok) {
        setDownloadError({ firmware, reason: result.message });
        return;
      }
      onToast({ message: result.message });
      if (result.ok) {
        if (result.info) onInstalled(result.info);
        setTab('installed');
        refresh();
      }
    } catch (error) {
      onToast({ message: error instanceof Error ? error.message : String(error), bad: true });
    } finally {
      setBusyId(null);
      setProgress(0);
      setProgressText('');
    }
  };

  const downloadMiddleware = async (item: (typeof MIDDLEWARE_CATALOG)[number]) => {
    if (busyId) return;
    setBusyId(item.id);
    setProgress(0);
    setProgressText('准备下载…');
    try {
      const result = await window.mgcode.downloadMiddleware(item);
      if (result.ok) {
        onToast({ message: result.message });
        setMiddlewareInstalled((current) => ({ ...current, [item.id]: true }));
      } else {
        onToast({ message: result.message, bad: true });
      }
    } catch (error) {
      onToast({ message: error instanceof Error ? error.message : String(error), bad: true });
    } finally {
      setBusyId(null);
      setProgress(0);
      setProgressText('');
    }
  };

  const uninstallFirmware = async (firmware: FirmwareEntry) => {
    if (!window.confirm(`确定删除固件包 ${firmware.name}？\n将从 packages 目录移除。`)) return;
    const result = await window.mgcode.uninstallFirmware(firmware.id);
    onToast({ message: result.message, bad: !result.ok });
    if (result.ok) refresh();
  };
  const uninstallMiddleware = async (item: (typeof MIDDLEWARE_CATALOG)[number]) => {
    if (!window.confirm(`确定删除中间件 ${item.name} ${item.version}？\n将从 packages/middleware 移除。`)) return;
    const result = await window.mgcode.uninstallMiddleware(item.id);
    onToast({ message: result.message, bad: !result.ok });
    if (result.ok) setMiddlewareInstalled((current) => ({ ...current, [item.id]: false }));
  };
  const middlewareAll = MIDDLEWARE_CATALOG.filter((item) => item.category === middlewareCategory);
  const middlewareInstalledList = MIDDLEWARE_CATALOG.filter((item) => middlewareInstalled[item.id]);
  const middlewareAvailableList = MIDDLEWARE_CATALOG.filter((item) => !middlewareInstalled[item.id]);
  const middlewareList = middlewareTab === 'installed' ? middlewareInstalledList.filter((item) => item.category === middlewareCategory) : middlewareTab === 'available' ? middlewareAvailableList.filter((item) => item.category === middlewareCategory) : middlewareAll;

  return (
    <div className="modal-backdrop" onMouseDown={onClose}>
      <div className="modal" onMouseDown={(event) => event.stopPropagation()}>
        <header className="modal-head">
          <div>
            <h2>固件包管理器</h2>
            <p>{kind === 'firmware' ? '下载 ST 标准外设库固件包，工程直接使用所选目录中的 SPL' : '选择 FreeRTOS、LVGL、lwIP 等中间件版本并打开官方下载页'}</p>
          </div>
          <button className="icon-btn" onClick={onClose} title="关闭">
            ×
          </button>
        </header>

        <div className="pack-kind-tabs">
          <button className={kind === 'firmware' ? 'active' : ''} onClick={() => setKind('firmware')}>固件包</button>
          <button className={kind === 'middleware' ? 'active' : ''} onClick={() => setKind('middleware')}>中间件</button>
        </div>

        {kind === 'firmware' && <div className="pack-storage">
          <div>
            <span>固件包存储目录</span>
            <code>packages</code>
            <small>随软件安装目录</small>
          </div>
          <div className="pack-storage-actions">
            <button className="btn" onClick={openDir}>
              打开目录
            </button>
          </div>
        </div>
        }

        {kind === 'firmware' && <div className="pack-brands">
          {info.brands.map((item) => (
            <button
              key={item.id}
              className={`pack-brand ${brand === item.id ? 'active' : ''}`}
              onClick={() => setBrand(item.id)}
            >
              <span className="brand-dot" style={{ background: item.color }} />
              {item.name}
              <small>{item.id === 'gd' ? '暂不支持' : ''}</small>
            </button>
          ))}
        </div>}

        {kind === 'firmware' && <>
        <div className="modal-tabs">
          <button className={tab === 'installed' ? 'active' : ''} onClick={() => setTab('installed')}>
            已下载（{brandInstalled.length}）
          </button>
          <button className={tab === 'available' ? 'active' : ''} onClick={() => setTab('available')}>
            可下载（{brandAvailable.length}）
          </button>
        </div>

        <div className="pack-list">
          {list.map((firmware) => (
            <div className="pack-card" key={firmware.id}>
              <div className="pack-icon">SPL</div>
              <div className="pack-body">
                <div className="pack-title">
                  <strong>{firmware.name}</strong>
                  <span className="badge device">固件包</span>
                  {firmware.unsupported && <span className="badge">暂不支持</span>}
                  <span className="pack-version">v{firmware.version}</span>
                </div>
                <div className="pack-id">{firmware.id}</div>
                <div className="pack-desc">
                  {firmware.description ?? `${firmware.family} Standard Peripheral Library`}
                </div>
                <div className="pack-meta">
                  <span>{firmware.size ?? '—'}</span>
                  <span>{firmware.path ?? ''}</span>
                </div>
              </div>
              <div className="pack-action">
                {firmware.installed ? (
                  <button className="btn danger" onClick={() => uninstallFirmware(firmware)}>删除</button>
                ) : busyId === firmware.id ? (
                  <div className="progress">
                    <i style={{ width: `${progress}%` }} />
                    <span>{progressText || `${progress}%`}</span>
                  </div>
                ) : firmware.unsupported ? (
                  <button className="btn" disabled>暂不支持</button>
                ) : (
                  <div className="pack-install-actions">
                    <button className="btn primary" onClick={() => download(firmware)}>下载</button>
                    <button className="btn" onClick={() => importFirmware(firmware)}>导入 ZIP</button>
                  </div>
                )}
              </div>
            </div>
          ))}
          {list.length === 0 && (
            <div className="empty-small">
              {tab === 'installed' ? '该品牌还没有下载固件包' : '该品牌暂未上架固件包'}
            </div>
          )}
          {!catalog && <div className="empty-small">无法读取固件包目录</div>}
        </div>
        </>}

        {kind === 'middleware' && (
          <div className="middleware-pane">
            <div className="middleware-path"><span>下载目录</span><code>packages\middleware</code><small>固定随软件安装目录，不受固件包目录设置影响</small></div>
            <div className="modal-tabs middleware-tabs">
              <button className={middlewareTab === 'all' ? 'active' : ''} onClick={() => setMiddlewareTab('all')}>全部（{MIDDLEWARE_CATALOG.length}）</button>
              <button className={middlewareTab === 'installed' ? 'active' : ''} onClick={() => setMiddlewareTab('installed')}>已下载（{middlewareInstalledList.length}）</button>
              <button className={middlewareTab === 'available' ? 'active' : ''} onClick={() => setMiddlewareTab('available')}>可下载（{middlewareAvailableList.length}）</button>
            </div>
            <div className="middleware-cats">
              {['FreeRTOS', 'LVGL', 'lwIP', 'FatFs', 'mbedTLS'].map((item) => (
                <button key={item} className={middlewareCategory === item ? 'active' : ''} onClick={() => setMiddlewareCategory(item)}>{item}</button>
              ))}
            </div>
            <div className="pack-list">
              {middlewareList.map((item) => (
                <div className="pack-card" key={item.id}>
                  <div className="pack-icon">{item.category === 'FreeRTOS' ? 'RTOS' : item.category === 'LVGL' ? 'GUI' : 'LIB'}</div>
                  <div className="pack-body">
                    <div className="pack-title">
                      <strong>{item.name}</strong>
                      {item.cmsis && <span className="badge">CMSIS-RTOS</span>}
                      <span className="pack-version">{item.version}</span>
                    </div>
                    <div className="pack-desc">{item.description}</div>
                    <div className="pack-meta"><span>{item.category}</span><span>{item.id}</span></div>
                  </div>
                  <div className="pack-action middleware-action">
                    {busyId === item.id ? (
                      <div className="progress">
                        <i style={{ width: `${progress}%` }} />
                        <span>{progressText || `${progress}%`}</span>
                      </div>
                    ) : (
                      <div className="mw-card-actions">
                        <button className="btn primary" onClick={() => downloadMiddleware(item)}>{middlewareInstalled[item.id] ? '重新下载' : '下载'}</button>
                        {middlewareInstalled[item.id] && <button className="btn danger" onClick={() => uninstallMiddleware(item)}>删除</button>}
                      </div>
                    )}
                  </div>
                </div>
              ))}
              {middlewareList.length === 0 && <div className="empty-small">{middlewareTab === 'installed' ? '该分类还没有已下载的中间件' : '该分类暂无可下载的中间件'}</div>}
            </div>
          </div>
        )}
      </div>
      {downloadError && (
        <div className="modal-backdrop pack-error-backdrop" onMouseDown={() => setDownloadError(null)}>
          <div className="modal pack-error-modal" onMouseDown={(event) => event.stopPropagation()}>
            <div className="pack-error-icon">!</div>
            <h3>固件包下载失败</h3>
            <p className="pack-error-sub">{downloadError.firmware.name} · v{downloadError.firmware.version}</p>
            <div className="pack-error-reason"><b>失败原因</b><span>{downloadError.reason}</span></div>
            <div className="pack-error-help"><b>解决办法</b><span>打开 ST 官方页面下载 ZIP，然后点击下方“导入本地 ZIP”完成安装。</span></div>
            <div className="pack-error-actions">
              <button className="btn" onClick={() => setDownloadError(null)}>关闭</button>
              <button className="btn" onClick={() => { void window.mgcode.openExternal(downloadError.firmware.url); }}>打开 ST 下载页</button>
              <button className="btn primary" onClick={() => { const fw = downloadError.firmware; setDownloadError(null); void importFirmware(fw); }}>导入本地 ZIP</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
