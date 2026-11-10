import { useEffect, useState } from 'react';
import type { AppInfo, DeviceSummary, GuiState } from '../../shared/types';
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

      <WindowControls version={info.version} theme={theme} onTheme={setTheme} onPackages={() => setPmOpen(true)} showPackages={screen !== 'config'} />
      {toast && <div className={`toast ${toast.bad ? 'bad' : ''}`}>{toast.message}</div>}
    </div>
  );
}
