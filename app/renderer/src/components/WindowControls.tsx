import { useEffect, useRef, useState } from 'react';

interface Props {
  version: string;
  theme: 'a' | 'b' | 'c';
  onTheme: (theme: 'a' | 'b' | 'c') => void;
  onPackages: () => void;
  onCheckUpdate: () => void;
  availableVersion?: string;
  onUpdateNow?: () => void;
  showPackages?: boolean;
}

const THEMES = [
  { id: 'b', name: '轻瓷白', sub: 'Porcelain', className: 'theme-b' },
  { id: 'a', name: '深空蓝', sub: 'Aurora', className: 'theme-a' },
  { id: 'c', name: '石墨', sub: 'Graphite', className: 'theme-c' },
] as const;

export default function WindowControls({ version, theme, onTheme, onPackages, onCheckUpdate, availableVersion, onUpdateNow, showPackages = true }: Props) {
  const [open, setOpen] = useState(false);
  const [updateOpen, setUpdateOpen] = useState(false);
  const [autoCheck, setAutoCheck] = useState(() => window.localStorage.getItem('mgcode.autoUpdate') === '1');
  const menuRef = useRef<HTMLDivElement>(null);
  const updateRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [open]);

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
      <div className="update-control" ref={updateRef}>
        {availableVersion && (
          <button
            className="wc update-available"
            data-tip={`发现新版本 v${availableVersion}，点击开始升级`}
            aria-label={`发现新版本 v${availableVersion}，点击开始升级`}
            onClick={onUpdateNow}
          >
            <svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M10 14.5V4" />
              <path d="m6.2 7.8 3.8-3.8 3.8 3.8" />
              <path d="M4.5 16h11" />
            </svg>
          </button>
        )}
        <button className="wc" data-tip="检查更新" aria-label="检查更新" onClick={() => setUpdateOpen((value) => !value)} aria-expanded={updateOpen}>
          <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="M16 10a6 6 0 1 1-1.8-4.3" />
            <path d="M16 3.8v4.4h-4.4" />
          </svg>
        </button>
        {updateOpen && (
          <div className="update-popover">
            <div className="update-popover-head"><b>软件更新</b><span>当前版本 {version}</span></div>
            <button className="update-check-btn" onClick={() => { setUpdateOpen(false); onCheckUpdate(); }}>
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
      {showPackages && <button className="wc" data-tip="包管理器" aria-label="包管理器" onClick={onPackages}>
        <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M3 6.2 10 2l7 4.2v7.6L10 18l-7-4.2z" />
          <path d="m3 6.2 7 4.2 7-4.2M10 10.4V18" />
        </svg>
      </button>}
      <div className="theme-menu" ref={menuRef}>
        <button className="wc theme-menu-trigger" data-tip="切换主题" aria-label="切换主题" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
          <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5">
            <circle cx="10" cy="10" r="7" />
            <path d="M10 3a3 3 0 0 0 0 6 2 2 0 0 1 0 4 3 3 0 0 0 0 4" />
            <circle cx="7" cy="7" r=".8" fill="currentColor" stroke="none" />
            <circle cx="13" cy="10" r=".8" fill="currentColor" stroke="none" />
            <circle cx="8" cy="13.5" r=".8" fill="currentColor" stroke="none" />
          </svg>
        </button>
        {open && (
          <div className="theme-popover">
            <div className="theme-popover-title"><b>界面主题</b><span>选择工作台配色</span></div>
            {THEMES.map((item) => (
              <button
                key={item.id}
                className={`theme-card ${item.className} ${theme === item.id ? 'on' : ''}`}
                onClick={() => { onTheme(item.id); setOpen(false); }}
              >
                <span className="theme-preview">
                  <span className="theme-preview-top" />
                  <span className="theme-preview-body"><i /><i /><i /></span>
                </span>
                <span className="theme-card-text"><b>{item.name}</b><small>{item.sub}</small></span>
                {theme === item.id && <span className="theme-check">✓</span>}
              </button>
            ))}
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
