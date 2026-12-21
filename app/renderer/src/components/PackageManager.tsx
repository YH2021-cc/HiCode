import { exitMotion } from '../transitions';
import { Sheet, Search, Seg } from './LibraryControls';
import Dropdown from './Dropdown';
import { Icon } from './PackageDrawing';
import { useEffect, useState } from 'react';
import type { AppInfo, FirmwareCatalog, FirmwareEntry } from '../../../shared/types';
import { MIDDLEWARE_CATALOG, availableMiddleware } from '../middleware';

interface Props {
  info: AppInfo;
  onClose: () => void;
  onInstalled: (info: AppInfo) => void;
  onToast: (toast: { message: string; bad?: boolean }) => void;
}

export default function PackageManager({ info, onClose, onInstalled, onToast }: Props) {
  const [kind, setKind] = useState<'firmware' | 'middleware'>('firmware');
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
    window.mgcode
      .getInstalledMiddleware()
      .then(setMiddlewareInstalled)
      .catch(() => undefined);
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
        T('已安装');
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
        T('已安装');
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
  const [q, Q] = useState(''),
    [status, T] = useState('全部'),
    [sel, S] = useState('');
  const mw = kind === 'middleware';
  const rows = (
    mw
      ? MIDDLEWARE_CATALOG.map((m) => ({
          id: m.id,
          name: m.name,
          version: m.version,
          caption: m.category,
          installed: !!middlewareInstalled[m.id],
          disabled: !availableMiddleware(m.id),
        }))
      : all.map((f) => ({
          id: f.id,
          name: f.name.replace(/\s*\([\d.]+\)$/, ''),
          version: f.version,
          caption: 'STMicroelectronics',
          installed: !!f.installed,
          disabled: false,
        }))
  ).filter(
    (x) =>
      (status === '全部' || (status === '已安装') === x.installed) &&
      [x.name, x.id, x.caption, x.version].join(' ').toLowerCase().includes(q.trim().toLowerCase()),
  );
  const cur = rows.find((x) => !x.disabled && x.id === sel) ?? rows.find(x => !x.disabled) ?? rows[0],
    fw = all.find((x) => x.id === cur?.id),
    mid = MIDDLEWARE_CATALOG.find((x) => x.id === cur?.id);
  return (
    <>
      <Sheet title="固件包管理器" close={onClose}>
        <div className="actions">
          <Seg
            list={['固件包', '中间件']}
            val={mw ? '中间件' : '固件包'}
            set={(x) => {
              setKind(x === '中间件' ? 'middleware' : 'firmware');
              Q('');
              T('全部');
            }}
          />
          <Search val={q} set={Q} hint="搜索名称或版本" />
          <Dropdown
            value={status}
            options={['全部', '已安装', '未安装'].map((value) => ({ value, label: value }))}
            onChange={T}
          />
        </div>
        <div className="catalog">
          <div className="rows">
            {rows.map((x) => (
              <button key={x.id} disabled={x.disabled} className={'packline ' + (x === cur ? 'chosen' : '')} onClick={() => S(x.id)}>
                <em>{mw ? x.caption[0] : x.id.split('.')[2]?.slice(0, 2).toUpperCase()}</em>
                <div>
                  <b>{x.name}</b>
                  <small>
                    {x.caption}　{mw ? x.version : 'v' + x.version}
                  </small>
                </div>
                <i />
                {x.disabled ? <small>暂未开放</small> : x.installed ? (
                  <span className="ok">已安装</span>
                ) : (
                  <small>{all.find((f) => f.id === x.id)?.unsupported ? '暂不支持' : '可安装'}</small>
                )}
                <Icon n="right" />
              </button>
            ))}
            {!rows.length && <div className="nothing">没有匹配的软件包</div>}
          </div>
          {cur && (
            <aside>
              <Icon n="box" s={26} />
              <h3>{cur.name}</h3>
              <small>软件包标识</small>
              <p>{cur.id}</p>
              <small>版本</small>
              <p>{mw ? cur.version : 'v' + cur.version}</p>
              <small>安装位置</small>
              <p>{fw?.path || packageDir + '/' + (mw ? 'middleware/' : '') + cur.id}</p>
              {cur.disabled ? <small>此中间件暂未开放，已安装的文件将保留。</small> : busyId ? (
                <p>
                  {progressText} {progress}%
                  <span className="pack-progress"><i style={{width: Math.max(0,Math.min(100,progress))+'%'}} /></span>
                </p>
              ) : fw?.unsupported && !fw.installed ? (
                <small>当前版本暂不支持此系列。</small>
              ) : (
                <div className="packbuttons">
                  {fw && !fw.installed && (
                    <>
                      <button className="act" onClick={() => download(fw)}>
                        下载
                      </button>
                      <button onClick={() => importFirmware(fw)}>导入 ZIP</button>
                    </>
                  )}
                  {mid && (
                    <button className="act" onClick={() => downloadMiddleware(mid)}>
                      {cur.installed ? '重新下载' : '下载'}
                    </button>
                  )}
                  {cur.installed && (
                    <button onClick={() => (fw ? uninstallFirmware(fw) : mid && uninstallMiddleware(mid))}>
                      删除
                    </button>
                  )}
                </div>
              )}
            </aside>
          )}
        </div>
        <footer>
          <Icon n="folder" />
          <b>packages</b>
          <small>随软件安装目录</small>
          <i />
          <button className="act" onClick={openDir}>
            打开目录
          </button>
        </footer>
      </Sheet>
      {downloadError && (
        <div ref={exitMotion} className="modal-backdrop pack-error-backdrop" onMouseDown={() => setDownloadError(null)}>
          <div className="modal pack-error-modal" onMouseDown={(event) => event.stopPropagation()}>
            <div className="pack-error-icon">!</div>
            <h3>固件包下载失败</h3>
            <p className="pack-error-sub">
              {downloadError.firmware.name} · v{downloadError.firmware.version}
            </p>
            <div className="pack-error-reason">
              <b>失败原因</b>
              <span>{downloadError.reason}</span>
            </div>
            <div className="pack-error-help">
              <b>解决办法</b>
              <span>打开 ST 官方页面下载 ZIP，然后点击下方“导入本地 ZIP”完成安装。</span>
            </div>
            <div className="pack-error-actions">
              <button className="btn" onClick={() => setDownloadError(null)}>
                关闭
              </button>
              <button
                className="btn"
                onClick={() => {
                  void window.mgcode.openExternal(downloadError.firmware.url);
                }}
              >
                打开 ST 下载页
              </button>
              <button
                className="btn primary"
                onClick={() => {
                  const fw = downloadError.firmware;
                  setDownloadError(null);
                  void importFirmware(fw);
                }}
              >
                导入本地 ZIP
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
