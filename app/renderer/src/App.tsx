import { useEffect, useState } from 'react';
import type { AppInfo, DeviceSummary, GuiState, UpdateCheckResult } from '../../shared/types';
import Splash from './screens/Splash';
import StartScreen from './screens/StartScreen';
import SelectScreen from './screens/SelectScreen';
import ConfigScreen from './screens/ConfigScreen';
import PackageManager from './components/PackageManager';
import WindowControls from './components/WindowControls';

type Screen = 'splash' | 'start' | 'select' | 'config';
type Theme = 'a' | 'b' | 'c';

function initialTheme(): Theme {
  const q = new URLSearchParams(window.location.search).get('theme');
  if (q === 'a' || q === 'b' || q === 'c') return q;
  const saved = window.localStorage.getItem('mgcode.theme.v2');
  if (saved === 'a' || saved === 'b' || saved === 'c') return saved;
  return 'b';
}

export default function App() {
  const [screen, setScreen] = useState<Screen>('splash');
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [brand, setBrand] = useState<string | null>(null);
  const [state, setState] = useState<GuiState | null>(null);
  const [pmOpen, setPmOpen] = useState(false);
  const [toast, setToast] = useState<{ message: string; bad?: boolean } | null>(null);
  const [updatePrompt, setUpdatePrompt] = useState<UpdateCheckResult | null>(null);
  const [updateNotice, setUpdateNotice] = useState<{ level: 'info' | 'error'; title: string; message: string } | null>(null);
  const [updating, setUpdating] = useState(false);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    window.localStorage.setItem('mgcode.theme.v2', theme);
  }, [theme]);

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
            if (result.ok && result.available) setUpdatePrompt(result);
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

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const checkUpdates = async () => {
    try {
      const result = await window.mgcode.checkForUpdates();
      setUpdateNotice(null);
      if (result.ok && result.available) {
        setUpdatePrompt(result);
      } else if (result.ok) {
        setUpdateNotice({ level: 'info', title: '软件更新', message: `当前已是最新版本（v${result.currentVersion}）` });
      } else {
        setUpdateNotice({ level: 'error', title: '网络错误', message: result.message ?? '无法连接更新服务器' });
      }
    } catch (error) {
      setToast({ message: error instanceof Error ? error.message : String(error), bad: true });
    }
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

  const applyUpdate = async () => {
    if (!updatePrompt?.assetUrl || updating) return;
    setUpdateNotice(null);
    setUpdating(true);
    try {
      const result = await window.mgcode.installUpdate(updatePrompt.assetUrl, updatePrompt.latestVersion ?? '', updatePrompt.assetSha256);
      if (!result.ok) {
        setUpdating(false);
        setToast({ message: result.message ?? '更新失败', bad: true });
      }
    } catch (error) {
      setUpdating(false);
      setToast({ message: error instanceof Error ? error.message : String(error), bad: true });
    }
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
        />
      )}

      {screen === 'select' && (
        <SelectScreen
          info={info}
          brand={brand}
          onBack={() => {
            setBrand(null);
            setScreen('start');
          }}
          onOpen={openDevice}
          onRecent={openRecent}
          onManagePacks={() => setPmOpen(true)}
        />
      )}

      {screen === 'config' && state && (
        <ConfigScreen
          state={state}
          onBack={() => setScreen('select')}
          onState={setState}
          onToast={setToast}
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
        <div className={`update-dialog update-notice ${updateNotice.level === 'error' ? 'update-notice-error' : ''}`} role="dialog" aria-modal="true">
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
        <div className="update-dialog" role="dialog" aria-modal="true">
          <div className="update-dialog-head">
            <span className="update-dialog-icon">↑</span>
            <div><b>发现新版本 v{updatePrompt.latestVersion}</b><small>当前版本 v{updatePrompt.currentVersion}</small></div>
            <button className="update-dialog-close" title="关闭" onClick={() => setUpdatePrompt(null)} disabled={updating}>×</button>
          </div>
          {updatePrompt.notes && <p className="update-dialog-notes">{updatePrompt.notes.slice(0, 360)}</p>}
          <div className="update-dialog-actions">
            <button className="btn" onClick={() => setUpdatePrompt(null)} disabled={updating}>取消</button>
            <button className="btn primary" onClick={() => void applyUpdate()} disabled={updating}>{updating ? '正在更新…' : '确定更新'}</button>
          </div>
        </div>
      )}
      <WindowControls version={info.version} theme={theme} onTheme={setTheme} onPackages={() => setPmOpen(true)} onCheckUpdate={() => void checkUpdates()} showPackages={screen !== 'config'} />
      {toast && <div className={`toast ${toast.bad ? 'bad' : ''}`}>{toast.message}</div>}
    </div>
  );
}
