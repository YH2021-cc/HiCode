import { exitMotion } from '../transitions';
import { useEffect, useRef, useState } from 'react';

interface Props {
  checking?: boolean;
  version: string;
  onPackages: () => void;
  onCheckUpdate: () => void;
  availableVersion?: string;
  onUpdateNow?: () => void;
  onHome?: () => void;
}

export default function WindowControls({ checking, version, onPackages, onCheckUpdate, availableVersion, onUpdateNow, onHome }: Props) {
  const [updateOpen, setUpdateOpen] = useState(false);
  const [autoCheck, setAutoCheck] = useState(() => window.localStorage.getItem('mgcode.autoUpdate') === '1');
  const updateRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!updateOpen) return;
    const close = (event: MouseEvent) => {
      if (!updateRef.current?.contains(event.target as Node)) setUpdateOpen(false);
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [updateOpen]);

  const toggleAutoCheck = (next: boolean) => {
    setAutoCheck(next);
    window.localStorage.setItem('mgcode.autoUpdate', next ? '1' : '0');
  };

  return (
    <div className="window-controls">
      {onHome && <button className="wc" data-tip="返回主页" aria-label="返回主页" onClick={onHome}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2 11 10.6 3.6a2 2 0 0 1 2.8 0L22 11M5 9v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V9M10 16h4" />
        </svg>
      </button>}
      <button className="wc" data-tip="固件包管理器" aria-label="固件包管理器" onClick={onPackages}>
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3 7h18v3H3zM4 10v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-9M3 7l3-4h12l3 4M10 14h4" />
        </svg>
      </button>
      <div className="update-control" ref={updateRef}>
        {availableVersion && (
          <button
            className="wc update-available"
            data-tip={`发现新版本 v${availableVersion}，点击开始升级`}
            aria-label={`发现新版本 v${availableVersion}，点击开始升级`}
            onClick={onUpdateNow}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 3v12m-5-5 5 5 5-5M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" />
            </svg>
          </button>
        )}
        <button className="wc" aria-busy={checking} data-tip="检查更新" aria-label="检查更新" onClick={() => setUpdateOpen((value) => !value)} aria-expanded={updateOpen}>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M21 4v6h-6M3 20v-6h6M21 10A9.2 9.2 0 0 0 4 8m-1 6a9.2 9.2 0 0 0 17 2" />
          </svg>
        </button>
        {updateOpen && (
          <div ref={exitMotion} className="update-popover">
            <div className="update-popover-head"><b>软件更新</b><span>当前版本 {version}</span></div>
            <button className="update-check-btn" disabled={checking} onClick={() => { setUpdateOpen(false); onCheckUpdate(); }}>
              <span>检查更新</span><small>连接 GitHub 检查新版本</small>
            </button>
            <div className="update-auto-row">
              <span><b>自动检查更新</b><small>每次启动且未打开旧工程时检查</small></span>
              <button
                type="button"
                role="switch"
                aria-checked={autoCheck}
                aria-label="自动检查更新"
                className={`update-switch ${autoCheck ? 'on' : ''}`}
                onClick={() => toggleAutoCheck(!autoCheck)}
              >
                <i />
              </button>
            </div>
          </div>
        )}
      </div>
      <span className="wc-sep" />
      <button className="wc" data-tip="最小化" aria-label="最小化" onClick={() => window.mgcode.windowControl('minimize')}>
        <svg viewBox="0 0 24 24" width="12" height="12" stroke="currentColor" strokeWidth="2">
          <path d="M5 12h14" />
        </svg>
      </button>
      <button className="wc" data-tip="最大化 / 还原" aria-label="最大化 / 还原" onClick={() => window.mgcode.windowControl('maximize')}>
        <svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" strokeWidth="2">
          <rect x="5" y="5" width="14" height="14" rx="1" />
        </svg>
      </button>
      <button className="wc close" data-tip="关闭" aria-label="关闭" onClick={() => window.mgcode.windowControl('close')}>
        <svg viewBox="0 0 24 24" width="12" height="12" stroke="currentColor" strokeWidth="2">
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      </button>
    </div>
  );
}
