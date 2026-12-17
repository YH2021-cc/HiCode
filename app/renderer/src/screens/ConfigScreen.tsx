import { useEffect, useRef, useState } from 'react';
import type {
  ClockOverrides,
  GenerateResult,
  DmaRow,
  GuiState,
  NvicEntry,
  ProjectPatch,
  RccConfig,
} from '../../../shared/types';
import PinoutTab from '../components/PinoutTab';
import ProjectManager from '../components/ProjectManager';
import F0Clock from '../components/F0Clock';
import F4Clock from '../components/F4Clock';
import F1Clock from '../components/F1Clock';
import ClockConfig from '../components/ClockConfig';
import {Icon} from '../components/PackageDrawing';
import AppLogo from '../components/AppLogo';

type Tab = 'pinout' | 'clock' | 'project';
type Toast = (toast: { message: string; bad?: boolean }) => void;

interface Props {
  state: GuiState;
  onBack: () => void;
  onState: (state: GuiState) => void;
  onToast: Toast;
  onManagePacks: () => void;
}

export default function ConfigScreen({ state, onBack, onState, onToast, onManagePacks }: Props) {
  const [tab, setTab] = useState<Tab>('pinout');
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState<string | null>(null);
  const [generated, setGenerated] = useState<GenerateResult | null>(null);
  const [generateProgress, setGenerateProgress] = useState<{ percent: number; label: string } | null>(null);
  const latestState = useRef(state);

  useEffect(() => {
    if (!generated) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        setGenerated(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [generated]);

  useEffect(() => {
    latestState.current = state;
  }, [state]);

  useEffect(() => window.mgcode.onGenerateProgress((next) => setGenerateProgress(next)), []);

  const errors = state.diagnostics.filter((d) => d.severity === 'error').length;

  const reportError = (error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes('冲突')) {
      setConflict(message);
    } else {
      onToast({ message, bad: true });
    }
  };

  const applyOptimistic = (updater: (draft: GuiState) => void) => {
    const base = latestState.current;
    const draft: GuiState = {
      ...base,
      pins: base.pins.map((pin) => ({ ...pin })),
      peripherals: base.peripherals.map((peripheral) => ({
        ...peripheral,
        params: { ...peripheral.params },
        constants: [...peripheral.constants],
        dma: [...peripheral.dma],
        irqs: [...peripheral.irqs],
      })),
      objectConfigs: Object.fromEntries(
        Object.entries(base.objectConfigs).map(([key, value]) => [
          key,
          { ...value, params: { ...(value.params ?? {}) } },
        ]),
      ),
      nvic: { ...base.nvic, core: [...base.nvic.core] },
    };
    updater(draft);
    latestState.current = draft;
    onState(draft);
  };

  const assign = async (pin: string, signal: string | null) => {
    if (busy) return;
    try {
      onState(await window.mgcode.assign(pin, signal));
    } catch (error) {
      reportError(error);
    }
  };

  const assignMany = async (entries: { pin: string; signal: string | null }[]) => {
    if (busy) return;
    try {
      onState(await window.mgcode.assignMany(entries));
    } catch (error) {
      reportError(error);
    }
  };

  const setPeripheral = async (    instance: string,
    mode: string | null,
    params?: Record<string, unknown>,
  ) => {
    if (busy) return;
    try {
      onState(await window.mgcode.setPeripheral(instance, mode, params));
    } catch (error) {
      reportError(error);
    }
  };

  const setLabel = async (pin: string, label: string) => {
    if (busy) return;
    applyOptimistic((draft) => {
      const target = draft.pins.find((item) => item.name === pin);
      if (target) target.label = label;
    });
    try {
      onState(await window.mgcode.setLabel(pin, label));
    } catch (error) {
      reportError(error);
    }
  };

  const setPinAttrs = async (
    pin: string,
    patch: {
      init?: 'low' | 'high';
      pull?: 'none' | 'up' | 'down';
      speed?: 'low' | 'medium' | 'high' | 'veryhigh';
      otype?: 'pushpull' | 'opendrain';
      extiLine?: number;
      extiMode?: 'interrupt' | 'event';
      extiEdge?: 'rising' | 'falling' | 'both';
    },
  ) => {
    if (busy) return;
    applyOptimistic((draft) => {
      const target = draft.pins.find((item) => item.name === pin);
      if (target) Object.assign(target, patch);
    });
    try {
      onState(await window.mgcode.setPinAttrs(pin, patch));
    } catch (error) {
      reportError(error);
    }
  };

  const setPeripheralConfig = async (
    instance: string,
    patch: {
      constants?: { name: string; value: string }[];
      nvic?: { enabled: boolean; preempt: number; sub: number };
      dma?: DmaRow[];
      irqs?: { name: string; irq: string; enabled: boolean; preempt: number; sub: number }[];
    },
  ) => {
    if (busy) return;
    applyOptimistic((draft) => {
      const peripheral = draft.peripherals.find((item) => item.instance === instance);
      if (!peripheral) return;
      if (patch.constants) peripheral.constants = patch.constants;
      if (patch.dma) peripheral.dma = patch.dma;
      if (patch.irqs) peripheral.irqs = patch.irqs;
      if (patch.nvic) peripheral.nvic = patch.nvic;
    });
    try {
      onState(await window.mgcode.setPeripheralConfig(instance, patch));
    } catch (error) {
      reportError(error);
    }
  };

  const setNvic = async (patch: { priorityGroup?: number; core?: NvicEntry[] }) => {
    if (busy) return;
    applyOptimistic((draft) => {
      if (patch.priorityGroup !== undefined) draft.nvic.priorityGroup = patch.priorityGroup;
      if (patch.core) draft.nvic.core = patch.core;
    });
    try {
      onState(await window.mgcode.setNvic(patch));
    } catch (error) {
      reportError(error);
    }
  };

  const generate = async () => {
    if (busy) return;
    const startedAt = Date.now();
    setBusy(true);
    setGenerateProgress({ percent: 1, label: '准备生成工程' });
    try {
      const result = await window.mgcode.generate();
      if (result.ok) {
        const remaining = 650 - (Date.now() - startedAt);
        if (remaining > 0) await new Promise((resolve) => window.setTimeout(resolve, remaining));
        setGenerated(result);
        try {
          onState(await window.mgcode.refreshState());
        } catch {
          // 生成已完成；刷新预览失败不覆盖成功结果。
        }
      } else onToast({ message: `生成失败：${result.error}`, bad: true });
    } finally {
      setBusy(false);
      setGenerateProgress(null);
    }
  };

  const update = async (patch: ProjectPatch) => {
    try {
      onState(await window.mgcode.updateProject(patch));
      onToast({ message: '工程设置已更新' });
    } catch (error) {
      reportError(error);
    }
  };

  const setRcc = async (patch: Partial<RccConfig>) => {
    try {
      onState(await window.mgcode.setRcc(patch));
    } catch (error) {
      reportError(error);
    }
  };

  const setClock = async (overrides: ClockOverrides) => {
    try {
      onState(await window.mgcode.setClock(overrides));
    } catch (error) {
      reportError(error);
    }
  };

  const setSys = async (patch: Partial<import('../../../shared/types').SysConfig>) => {
    try {
      onState(await window.mgcode.setSys(patch));
    } catch (error) {
      reportError(error);
    }
  };

  const setHse = async (freqHz: number) => {
    try {
      onState(await window.mgcode.setHseFrequency(freqHz));
    } catch (error) {
      reportError(error);
    }
  };

  return (
    <div className={`screen config-screen ${tab === 'project' ? 'project-mode' : ''}`}>
        <header className="config-header">
          <div className="config-logo"><AppLogo size={33} />HiCode</div>
          <button className="config-back" onClick={onBack} title="返回选择">
            <svg viewBox="0 0 20 20"><path d="M3.5 9.2 10 3.6l6.5 5.6v7.1a.8.8 0 0 1-.8.8h-3.2v-4.7H7.5v4.7H4.3a.8.8 0 0 1-.8-.8z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"/></svg>
            {state.project.deviceName} <Icon n="down" s={14}/>
          </button>
          <nav className="config-tabs">
            <button className={`config-tab ${tab === 'pinout' ? 'active' : ''}`} onClick={() => setTab('pinout')}>
              <svg viewBox="0 0 20 20"><rect x="5" y="5" width="10" height="10" rx="2.2" fill="none" stroke="currentColor" strokeWidth="1.5"/><path d="M7.5 2v2.2M12.5 2v2.2M7.5 15.8V18M12.5 15.8V18M2 7.5h2.2M2 12.5h2.2M15.8 7.5H18M15.8 12.5H18" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/></svg>
              芯片配置
            </button>
            <button className={`config-tab ${tab === 'clock' ? 'active' : ''}`} onClick={() => setTab('clock')}>
              <svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="7.2" fill="none" stroke="currentColor" strokeWidth="1.5"/><path d="M10 5.8v4.6l3.1 1.9" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/></svg>
              时钟配置
            </button>
            <button className={`config-tab ${tab === 'project' ? 'active' : ''}`} onClick={() => setTab('project')}>
              <svg viewBox="0 0 20 20"><path d="M3.2 6.5A2.5 2.5 0 0 1 5.7 4h3l1.5 2h4.1a2.5 2.5 0 0 1 2.5 2.5v5a2.5 2.5 0 0 1-2.5 2.5H5.7a2.5 2.5 0 0 1-2.5-2.5z" fill="none" stroke="currentColor" strokeWidth="1.5"/><path d="M7.2 10.5h5.6M10 7.7v5.6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round"/></svg>
              代码生成
            </button>
          </nav>
          <div className="project-actions">
          <button onClick={onBack} title="首页"><Icon n="home"/></button>
          <button onClick={onManagePacks} title="器件包管理"><Icon n="box"/></button>
          <button onClick={()=>setTab('project')} title={state.project.name}><Icon n="folder"/><span>{state.project.name}</span></button>
          </div>
        </header>
  

      <div className={`config-body ${tab === 'project' ? 'project-body' : ''}`}>
        {tab === 'pinout' && (
          <PinoutTab
            state={state}
            busy={busy}
            undo={state.canUndoPin ? ()=>void window.mgcode.undoPin().then(onState).catch(reportError) : undefined}
            onAssign={assign}
            onAssignMany={assignMany}
            onLabel={setLabel}
            onPinConfig={setPinAttrs}
            onPeripheral={setPeripheral}
            onConfig={setPeripheralConfig}
            onNvic={setNvic}
            onSys={setSys}
            onRcc={setRcc}
            onMiddleware={(patch) => update({ middleware: patch })}
            onManagePacks={onManagePacks}
          />
        )}

        {tab === 'clock' && (state.project.family.startsWith('STM32F1') || state.project.pack.startsWith('st.stm32f1') ?
          <F1Clock key={state.project.deviceId} state={state} onClock={setClock} onRcc={setRcc} onPeripheral={setPeripheral} onHse={setHse} /> :
          state.project.family.startsWith('STM32F4') ?
          <F4Clock key={state.project.deviceId} state={state} onClock={setClock} onRcc={setRcc} onPeripheral={setPeripheral} onHse={setHse} /> :
          state.project.family.startsWith('STM32F0') ?
          <F0Clock key={state.project.deviceId} state={state} onClock={setClock} onRcc={setRcc} onPeripheral={setPeripheral} onHse={setHse} /> :
          <ClockConfig state={state} onRcc={setRcc} onClock={setClock} onHse={setHse} />
        )}

        {tab === 'project' && (
          <ProjectManager
            state={state}
            busy={busy}
            onUpdate={update}
            onGenerate={generate}
            progress={generateProgress}
            onClose={() => setTab('pinout')}
          />
        )}
      </div>

      <footer className="workspace-status">
        <Icon n={state.diagnostics.some(d=>d.severity==='error')?'wave':'ok'} s={15}/>
        {state.diagnostics.filter(d=>d.severity==='error').length? <span title={state.diagnostics.filter(d=>d.severity==='error').map(d=>d.message).join('\n')}>存在配置错误</span>:'配置有效'}
        <i/>{state.project.packageName}<i/>{state.project.family}<i/><Icon n="clock" s={14}/> HCLK {+(state.clock.hclk/1e6).toFixed(4)} MHz
        <span className="grow"/>已分配　{state.pins.filter(p=>p.signal).length} / {state.pins.length}
        <progress max={state.pins.length||1} value={state.pins.filter(p=>p.signal).length}/><i/>STM32 SPL
      </footer>
      {generateProgress && (() => {
        const percent = Math.max(1, Math.min(100, generateProgress.percent));
        const stages = [
          { label: '准备工程', at: 1 },
          { label: '分析外设与引脚', at: 25 },
          { label: '生成源码与头文件', at: 45 },
          { label: '写入工程文件', at: 80 },
        ];
        const active = stages.reduce((index, stage, i) => (percent >= stage.at ? i : index), 0);
        return (
          <div className="modal-backdrop gen-modal-backdrop">
            <div className="gen-modal gen-progress-modal" role="dialog" aria-modal="true" aria-label="正在生成代码">
              <div className="gen-modal-icon generating">⟳</div>
              <h3>正在生成代码</h3>
              <p className="gen-modal-desc">正在写入 Core / Drivers / CMakeLists.txt<br />请勿关闭窗口</p>
              <div className="gen-modal-bar-row"><span>生成进度</span><b>{percent}%</b></div>
              <div className="gen-modal-track"><div className="gen-modal-fill" style={{ width: `${percent}%` }} /></div>
              <div className="gen-modal-stages">
                {stages.map((stage, i) => (
                  <div className={`gen-modal-stage ${i < active ? 'done' : i === active ? 'now' : ''}`} key={stage.label}>
                    <span className="gen-modal-dot">{i < active ? '✓' : i === active ? '●' : ''}</span>
                    <span>{stage.label}</span>
                    <small>{i < active ? '完成' : i === active ? `${percent}%` : '等待'}</small>
                  </div>
                ))}
              </div>
              <div className="gen-modal-current">正在生成：{generateProgress.label}</div>
            </div>
          </div>
        );
      })()}

      {generated && (() => {
        const out = (generated.outDir ?? '').replace(/[\\/]+$/, '');
        const open = async (relative: string) => {
          if (!out) return;
          const result = await window.mgcode.openPath(`${out}/${relative}`);
          if (!result.ok) onToast({ message: result.message ?? '打开失败', bad: true });
        };
        const projectFile = state.project.toolchain === 'mdk' ? 'Project.uvprojx' : 'CMakeLists.txt';
        return (
          <div className="modal-backdrop gen-modal-backdrop">
            <div className="gen-modal gen-result-modal" role="dialog" aria-modal="true" aria-label="代码生成完成">
              <div className="gen-modal-icon success">✓</div>
              <h3>代码生成完成</h3>
              <p className="gen-modal-desc">已成功生成应用文件与工程配置。</p>
              <div className="gen-modal-summary">
                <div><small>应用文件</small><b>{generated.appFiles ?? 0} 个</b></div>
                <div><small>厂商依赖</small><b>{generated.vendorFiles ?? 0} 个</b></div>
              </div>
              <code className="gen-modal-path">{out || '未返回输出目录'}</code>
              <div className="gen-modal-actions">
                <button className="btn primary" disabled={!out} onClick={() => open(projectFile)}>打开项目</button>
                <div className="gen-modal-actions-row">
                  <button className="btn" disabled={!out} onClick={() => open('')}>打开文件夹</button>
                  <button className="btn ghost" onClick={() => setGenerated(null)}>关闭</button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {conflict && (
        <div className="modal-backdrop">
          <div className="conflict-dialog">
            <h3>配置冲突</h3>
            <p>{conflict}</p>
            <div className="form-actions">
              <button className="btn primary" onClick={() => setConflict(null)}>
                知道了
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
