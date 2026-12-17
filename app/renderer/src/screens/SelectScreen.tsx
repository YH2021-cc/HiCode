import { Sheet, Picker } from '../components/LibraryControls';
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

export default function SelectScreen({ info, brand, onOpen, onRecent, onManagePacks, picker, resume }: Props) {
  const [show, setShow] = useState(!!picker);
  const [vendor, setVendor] = useState(brand ?? '');
  const available = useMemo(
    () => info.devices.filter((d) => info.brands.some((b) => b.available && d.packId.startsWith(b.id + '.'))),
    [info],
  );
  const scoped = available.filter((d) => !vendor || d.packId.startsWith(vendor + '.'));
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
      {show && (
        <Sheet title="选择芯片" close={() => setShow(false)}>
          <Picker items={scoped} choose={onOpen} />
        </Sheet>
      )}
    </div>
  );
}
