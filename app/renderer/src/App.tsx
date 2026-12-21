import { exitMotion } from './transitions';
import { useEffect, useState, useCallback, useRef } from 'react';
import type { AppInfo, DeviceSummary, GuiState, UpdateCheckResult, UpdateProgress } from '../../shared/types';
import Splash from './screens/Splash';
import StartScreen from './screens/StartScreen';
import SelectScreen from './screens/SelectScreen';
import ConfigScreen from './screens/ConfigScreen';
import PackageManager from './components/PackageManager';
import WindowControls from './components/WindowControls';

type Screen = 'splash' | 'start' | 'select' | 'config';
export default function App() {
  const [screen, setScreen] = useState<Screen>('splash');
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [brand, setBrand] = useState<string | null>(null);
  const [state, setState] = useState<GuiState | null>(null);
  const [pmOpen, setPmOpen] = useState(false);
  const [checking,setChecking] = useState(false);
  const [toasts, setToasts] = useState<{id:number;message:string;bad?:boolean}[]>([]);
  const nextToast = useRef(0);
  const setToast = useCallback((item: {message:string;bad?:boolean}) => {
    const id = ++nextToast.current;
    setToasts(list => [...list.slice(-3),{...item,id}]);
    window.setTimeout(() => setToasts(list=>list.filter(t=>t.id!==id)),4500);
  },[]);
  const [updatePrompt, setUpdatePrompt] = useState<UpdateCheckResult | null>(null);
  const [availableUpdate, setAvailableUpdate] = useState<UpdateCheckResult | null>(null);
  const [updateNotice, setUpdateNotice] = useState<{ level: 'info' | 'error'; title: string; message: string } | null>(null);
  const [updating, setUpdating] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<UpdateProgress | null>(null);
  const [updateReady, setUpdateReady] = useState(false);

  useEffect(() => {
    return window.mgcode.onUpdateProgress((progress) => setUpdateProgress(progress));
  }, []);

  useEffect(() => {
    let timer = 0;
    window.mgcode
      .info()
      .then(async (data) => {
        setInfo(data);
        const startup = await window.mgcode.takeStartupProject();
        const open = startup ?? new URLSearchParams(window.location.search).get('open');
        if (open) {
          try {
            const next = await window.mgcode.openRecent(open);
            setState(next);
            setScreen('config');
            window.setTimeout(() => window.mgcode.ready(), 120);
            return;
          } catch (error) {
            setToast({ message: error instanceof Error ? error.message : String(error), bad: true });
          }
        }
        if (window.localStorage.getItem('mgcode.autoUpdate') === '1') {
          void window.mgcode.checkForUpdates().then((result) => {
            if (result.ok && result.available) {
              setUpdateReady(false);
              setUpdateProgress(null);
              setAvailableUpdate(result);
              setUpdatePrompt(result);
            }
          }).catch(() => undefined);
        }
        timer = window.setTimeout(() => {
          setScreen('select');
          setBrand('st');
          window.setTimeout(() => window.mgcode.ready(), 120);
        }, 1300);
      })
      .catch((error: unknown) => setToast({ message: String(error), bad: true }));
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    return window.mgcode.onOpenProject(async (projectPath) => {
      try {
        const next = await window.mgcode.openRecent(projectPath);
        setState(next);
        setScreen('config');
      } catch (error) {
        setToast({ message: error instanceof Error ? error.message : String(error), bad: true });
      }
    });
  }, []);

  const checkUpdates = async () => {
    if (checking) return;
    setChecking(true);
    try {
      const result = await window.mgcode.checkForUpdates();
      setUpdateNotice(null);
      setUpdateReady(false);
      setUpdateProgress(null);
      if (result.ok && result.available) {
        setAvailableUpdate(result);
        setUpdatePrompt(result);
      } else if (result.ok) {
        setAvailableUpdate(null);
        setUpdateNotice({ level: 'info', title: '软件更新', message: `当前已是最新版本（v${result.currentVersion}）` });
      } else {
        setUpdateNotice({ level: 'error', title: '网络错误', message: result.message ?? '无法连接更新服务器' });
      }
    } catch (error) {
      setToast({ message: error instanceof Error ? error.message : String(error), bad: true });
    } finally { setChecking(false); }
  };

  const copyUpdateError = async () => {
    const text = updateNotice?.message ?? '';
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setToast({ message: '错误信息已复制' });
    } catch {
      const area = document.querySelector<HTMLTextAreaElement>('.update-error-box textarea');
      if (area) {
        area.focus();
        area.select();
        try {
          document.execCommand('copy');
          setToast({ message: '错误信息已复制' });
          return;
        } catch {
          // fall through to the manual-copy hint
        }
      }
      setToast({ message: '复制失败，请手动选择文本复制', bad: true });
    }
  };

  const applyUpdate = async (target?: UpdateCheckResult) => {
    const prompt = target ?? updatePrompt;
    if (!prompt?.assetUrl || updating) return;
    setUpdateNotice(null);
    setUpdating(true);
    setUpdateReady(false);
    setUpdateProgress({ phase: 'download', percent: 0, message: '准备下载更新包…' });
    try {
      const result = await window.mgcode.installUpdate(prompt.assetUrl, prompt.latestVersion ?? '', prompt.assetSha256, prompt.deletePaths, Boolean(prompt.delta));
      setUpdating(false);
      if (!result.ok) {
        setUpdateProgress(null);
        setUpdatePrompt(null);
        setUpdateNotice({ level: 'error', title: '更新失败', message: result.message ?? '更新失败' });
        return;
      }
      setAvailableUpdate(null);
      setUpdateReady(true);
      setUpdateProgress({ phase: 'ready', percent: 100, message: '更新已下载并解压完成' });
    } catch (error) {
      setUpdating(false);
      setUpdateProgress(null);
      setToast({ message: error instanceof Error ? error.message : String(error), bad: true });
    }
  };

  const finishUpdate = async (defer: boolean) => {
    const result = await window.mgcode.finishUpdate(defer);
    if (!result.ok) {
      setToast({ message: result.message ?? '无法完成更新', bad: true });
      return;
    }
    if (defer) {
      setToast({ message: '已安排：关闭软件后自动完成更新' });
      setAvailableUpdate(null);
      setUpdatePrompt(null);
      setUpdateReady(false);
      setUpdateProgress(null);
    }
  };

  const startAvailableUpdate = () => {
    if (!availableUpdate || updating) return;
    setUpdatePrompt(availableUpdate);
    void applyUpdate(availableUpdate);
  };

  const openBrand = (id: string | null) => {
    setBrand(id);
    setScreen('select');
  };

  const openDevice = async (device: DeviceSummary) => {
    try {
      const next = await window.mgcode.openDevice(device.packId, device.id);
      setState(next);
      setScreen('config');
    } catch (error) {
      setToast({ message: error instanceof Error ? error.message : String(error), bad: true });
    }
  };

  const returnHome = async () => {
    setScreen('select');
    try {
      setInfo(await window.mgcode.info());
    } catch {
      setToast({ message: '刷新最近项目失败', bad: true });
    }
  };

  const removeRecent = async (path: string) => {
    try {
      const recents = await window.mgcode.removeRecent(path);
      setInfo(current => current && { ...current, recents });
      setToast({ message: '已从最近项目移除，工程文件已保留' });
    } catch {
      setToast({ message: '移除最近项目失败', bad: true });
    }
  };

  const openRecent = async (path: string) => {
    try {
      const next = await window.mgcode.openRecent(path);
      setState(next);
      setScreen('config');
    } catch (error) {
      setToast({ message: error instanceof Error ? error.message : String(error), bad: true });
    }
  };

  if (!info || screen === 'splash') {
    return <Splash />;
  }

  return (
    <div className="app-shell">
      {screen === 'start' && (
        <StartScreen
          info={info}
          onBrowse={() => openBrand(null)}
          onBrand={openBrand}
          onRecent={openRecent}
          onRemoveRecent={removeRecent}
        />
      )}

      {screen === 'select' && (
        <SelectScreen
          info={info}
          brand={brand}
          resume={state?()=>setScreen('config'):undefined}
          onOpen={openDevice}
          onRecent={openRecent}
          onRemoveRecent={removeRecent}
          onManagePacks={() => setPmOpen(true)}
        />
      )}

      {screen === 'config' && state && (
        <ConfigScreen
          state={state}
          onState={setState}
          onToast={setToast}
          onManagePacks={() => setPmOpen(true)}
        />
      )}

      {pmOpen && (
        <PackageManager
          info={info}
          onClose={() => setPmOpen(false)}
          onInstalled={(next) => setInfo(next)}
          onToast={setToast}
        />
      )}

      {updateNotice && !updatePrompt && (
        <div ref={exitMotion} className={`update-dialog update-notice ${updateNotice.level === 'error' ? 'update-notice-error' : ''}`} role="dialog" aria-modal="true">
          <div className="update-dialog-head">
            <span className={`update-dialog-icon ${updateNotice.level === 'error' ? 'update-error-icon' : 'update-notice-icon'}`}>{updateNotice.level === 'error' ? '!' : '✓'}</span>
            <div><b>{updateNotice.title}</b><small>{updateNotice.level === 'error' ? '检查更新失败' : updateNotice.message}</small></div>
            <button className="update-dialog-close" title="关闭" onClick={() => setUpdateNotice(null)}>×</button>
          </div>
          {updateNotice.level === 'error' && (
            <div className="update-error-box">
              <textarea readOnly value={updateNotice.message} onFocus={(event) => event.currentTarget.select()} />
              <button className="btn" type="button" onClick={() => void copyUpdateError()}>复制错误信息</button>
            </div>
          )}
          <div className="update-dialog-actions">
            <button className="btn primary" onClick={() => setUpdateNotice(null)}>确定</button>
          </div>
        </div>
      )}
      {updatePrompt && (
        <div ref={exitMotion} className="update-dialog prompt" role="dialog" aria-modal="true">
          <div className="update-dialog-head">
            <span className="update-dialog-icon">{updateReady ? '✓' : '↑'}</span>
            <div>
              <b>{updateReady ? '更新已准备好' : `发现新版本 v${updatePrompt.latestVersion}`}</b>
              <small>
                {updateReady
                  ? '是否立即重启以完成更新？稍后会在关闭软件后自动完成。'
                  : `当前版本 v${updatePrompt.currentVersion}`}
              </small>
            </div>
            <button
              className="update-dialog-close"
              title="关闭"
              onClick={() => {
                if (updating) return;
                if (updateReady) {
                  void finishUpdate(true);
                  return;
                }
                setUpdatePrompt(null);
                setUpdateReady(false);
                setUpdateProgress(null);
              }}
              disabled={updating}
            >
              ×
            </button>
          </div>
          {!updating && !updateReady && updatePrompt.notes && <p className="update-dialog-notes">{updatePrompt.notes.slice(0, 360)}</p>}
          {(updating || updateReady) && (
            <div className="update-progress">
              <div className="update-progress-head">
                <span>{updateProgress?.message ?? '正在准备更新…'}</span>
                <b>{updateProgress?.percent ?? 0}%</b>
              </div>
              <div className="update-progress-track">
                <i style={{ width: `${Math.max(0, Math.min(100, updateProgress?.percent ?? 0))}%` }} />
              </div>
            </div>
          )}
          <div className="update-dialog-actions">
            {updateReady ? (
              <>
                <button className="btn" onClick={() => void finishUpdate(true)}>稍后</button>
                <button className="btn primary" onClick={() => void finishUpdate(false)}>立即重启</button>
              </>
            ) : (
              <>
                <button className="btn" onClick={() => setUpdatePrompt(null)} disabled={updating}>取消</button>
                <button className="btn primary" onClick={() => void applyUpdate()} disabled={updating}>
                  {updating ? '正在更新…' : '确定更新'}
                </button>
              </>
            )}
          </div>
        </div>
      )}
      <WindowControls checking={checking} version={info.version} onPackages={() => setPmOpen(true)} onCheckUpdate={() => void checkUpdates()} availableVersion={availableUpdate?.latestVersion} onUpdateNow={startAvailableUpdate} onHome={screen === 'config' ? returnHome : undefined} />
      <div className="toast-stack" role="status">{toasts.map(toast =>
        <div key={toast.id} className={`toast ${toast.bad ? 'bad' : ''}`}>{toast.message}</div>)}</div>
    </div>
  );
}
