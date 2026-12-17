import {Icon} from './PackageDrawing';
import { useEffect, useMemo, useState } from 'react';
import type { GuiState, PreviewFile, ProjectPatch } from '../../../shared/types';
import Dropdown from './Dropdown';
import AppLogo from './AppLogo';
import hljs from 'highlight.js/lib/core';
import c from 'highlight.js/lib/languages/c';
hljs.registerLanguage('c',c);

interface Props {
  state: GuiState;
  busy: boolean;
  onUpdate: (patch: ProjectPatch) => Promise<void>;
  onGenerate: () => void;
  onClose: () => void;
  progress?: { percent: number; label: string } | null;
}

type Section = 'preview' | 'project' | 'codegen' | 'structure';
type ToolchainView = 'cmake' | 'mdk';
type Badge = 'user' | 'gen' | 'cfg' | 'sdk';

interface TreeNode {
  name: string;
  path: string;
  type: 'file' | 'folder';
  badge?: Badge;
  children: TreeNode[];
}

const BADGE_LABEL: Record<Badge, string> = { user: 'USER', gen: 'GEN', cfg: 'CFG', sdk: 'SDK' };

function dirOf(file: string): string {
  const index = Math.max(file.lastIndexOf('\\'), file.lastIndexOf('/'));
  return index > 0 ? file.slice(0, index) : file;
}

function projectLocation(file: string, name: string): string {
  const dir = dirOf(file);
  const slash = Math.max(dir.lastIndexOf('\\'), dir.lastIndexOf('/'));
  const base = slash >= 0 ? dir.slice(slash + 1) : dir;
  return base.toLowerCase() === name.toLowerCase() ? dirOf(dir) : dir;
}

function badgeFor(path: string): Badge {
  if (/^(Drivers\/|startup_)/.test(path)) return 'sdk';
  if (/^Core\/(Inc|Src)\/(main\.(c|h))$/.test(path)) return 'user';
  if (/^(cmake\/|CMakeLists\.txt|.+\.ld$|MDK-ARM\/|Project\.uvprojx|Project\.uvoptx)/.test(path)) return 'cfg';
  return 'gen';
}

function buildTree(paths: string[]): TreeNode[] {
  const root: TreeNode = { name: '', path: '', type: 'folder', children: [] };
  const find = (parent: TreeNode, name: string, path: string): TreeNode => {
    const existing = parent.children.find((child) => child.name === name);
    if (existing) return existing;
    const node: TreeNode = { name, path, type: 'folder', children: [] };
    parent.children.push(node);
    return node;
  };
  for (const raw of paths) {
    const clean = raw.replaceAll('\\', '/').replace(/^\.\//, '');
    if (!clean) continue;
    const parts = clean.split('/').filter(Boolean);
    let current = root;
    for (let i = 0; i < parts.length; i += 1) {
      const isFile = i === parts.length - 1 && !clean.endsWith('/');
      if (isFile) {
        if (!current.children.some((child) => child.name === parts[i])) {
          current.children.push({
            name: parts[i]!,
            path: clean,
            type: 'file',
            badge: badgeFor(clean),
            children: [],
          });
        }
      } else {
        current = find(current, parts[i]!, parts.slice(0, i + 1).join('/'));
      }
    }
  }
  const rank = (name: string) => (name === 'Core' ? 0 : name === 'Drivers' ? 1 : name === 'Middlewares' ? 2 : name === 'cmake' ? 3 : name === 'build' ? 5 : 4);
  const sort = (node: TreeNode) => {
    node.children.sort((a, b) => {
      const ra = rank(a.name);
      const rb = rank(b.name);
      if (ra !== rb) return ra - rb;
      if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    node.children.forEach(sort);
  };
  sort(root);
  return root.children;
}

function collectFolders(nodes: TreeNode[], out: string[] = []): string[] {
  for (const node of nodes) {
    if (node.type === 'folder') {
      out.push(node.path);
      collectFolders(node.children, out);
    }
  }
  return out;
}

function TreeView({
  nodes,
  expanded,
  toggle,
  selected,
  onSelect,
}: {
  nodes: TreeNode[];
  expanded: Set<string>;
  toggle: (path: string) => void;
  selected: string;
  onSelect: (path: string) => void;
}) {
  return (
    <>
      {nodes.map((node) => {
        const open = expanded.has(node.path);
        return (
          <div key={node.path}>
            <div
              className={`ps-node ${node.type === 'folder' ? 'folder' : 'file'} ${open ? '' : 'closed'}`}
              onClick={() => node.type === 'folder' ? toggle(node.path) : onSelect(node.path)}
              data-selected={selected === node.path ? 'true' : 'false'}
            >
              <span className={`ps-caret ${node.type}`}>{node.type === 'folder' ? '⌄' : ''}</span>
              <span className={`ps-ico ${node.type}`}>
                {node.type === 'folder' ? (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 7a2 2 0 012-2h5l2 2h7a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2z"/></svg>
                ) : (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6"/></svg>
                )}
              </span>
              <span className="ps-name">{node.name}</span>
              {node.badge && <span className={`ps-badge ${node.badge}`}>{BADGE_LABEL[node.badge]}</span>}
            </div>
            {node.type === 'folder' && open && (
              <div className="ps-children">
                <TreeView nodes={node.children} expanded={expanded} toggle={toggle} selected={selected} onSelect={onSelect} />
              </div>
            )}
          </div>
        );
      })}
    </>
  );
}

export default function ProjectManager({ state, busy, onUpdate, onGenerate, onClose, progress }: Props) {
  const [section, setSection] = useState<Section>('preview');
  const [name, setName] = useState(state.project.name);
  const [heapSize, setHeapSize] = useState(state.project.heapSize);
  const [stackSize, setStackSize] = useState(state.project.stackSize);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [previewFiles, setPreviewFiles] = useState<PreviewFile[] | null>(null);
  const [previewContent, setPreviewContent] = useState<Record<string, string>>({});
  const [previewBusy, setPreviewBusy] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [previewNonce, setPreviewNonce] = useState(0);
  const [selectedFile, setSelectedFile] = useState('Core/Src/main.c');
  const structureMode = state.project.structure ?? 'legacy';
  const setStructureMode = (mode: 'legacy' | 'current') => { void onUpdate({ structure: mode }); };

  useEffect(() => {
    setName(state.project.name);
    setHeapSize(state.project.heapSize);
    setStackSize(state.project.stackSize);
  }, [state.project.name, state.project.heapSize, state.project.stackSize]);

  useEffect(() => {
    if (section !== 'structure' && section!=='preview') return;
    let cancelled = false;
    setPreviewBusy(true);
    setPreviewError('');
    setPreviewContent({});
    window.mgcode.previewProjectFiles()
      .then((result) => {
        if (cancelled) return;
        if (result.ok) {
          setPreviewFiles(result.files);
        } else {
          setPreviewFiles([]);
          setPreviewError(result.error ?? '无法读取当前配置');
        }
      })
      .catch((error) => {
        if (cancelled) return;
        setPreviewFiles([]);
        setPreviewError(error instanceof Error ? error.message : String(error));
      })
      .finally(() => {
        if (!cancelled) setPreviewBusy(false);
      });
    return () => { cancelled = true; };
  }, [section, state, previewNonce]);

  const toolchainView: ToolchainView = state.project.toolchain === 'mdk' ? 'mdk' : 'cmake';
  const family = state.project.family.startsWith('STM32F1') ? 'F1' : state.project.family.startsWith('STM32F0') ? 'F0' : 'F4';
  const familyName = family === 'F1' ? 'STM32F10x' : family === 'F0' ? 'STM32F0xx' : 'STM32F4xx';
  const driverName = family === 'F1' ? 'STM32F10x_StdPeriph_Driver' : family === 'F0' ? 'STM32F0xx_StdPeriph_Driver' : 'STM32F4xx_StdPeriph_Driver';
  const deviceHeader = family === 'F1' ? 'stm32f10x.h' : family === 'F0' ? 'stm32f0xx.h' : 'stm32f4xx.h';
  const systemHeader = family === 'F1' ? 'system_stm32f10x.h' : family === 'F0' ? 'system_stm32f0xx.h' : 'system_stm32f4xx.h';
  const gpioHeader = family === 'F1' ? 'stm32f10x_gpio.h' : family === 'F0' ? 'stm32f0xx_gpio.h' : 'stm32f4xx_gpio.h';
  const rccHeader = family === 'F1' ? 'stm32f10x_rcc.h' : family === 'F0' ? 'stm32f0xx_rcc.h' : 'stm32f4xx_rcc.h';
  const gpioSource = family === 'F1' ? 'stm32f10x_gpio.c' : family === 'F0' ? 'stm32f0xx_gpio.c' : 'stm32f4xx_gpio.c';
  const rccSource = family === 'F1' ? 'stm32f10x_rcc.c' : family === 'F0' ? 'stm32f0xx_rcc.c' : 'stm32f4xx_rcc.c';
  const coreHeader = family === 'F1' ? 'core_cm3.h' : family === 'F0' ? 'core_cm0.h' : 'core_cm4.h';
  const library = family === 'F1'
    ? 'STM32F1 StdPeriph V3.6.1'
    : family === 'F0'
      ? 'STM32F0 StdPeriph V1.6.0'
      : 'STM32F4 StdPeriph V1.9.0';
  const copyMode = state.project.sdkMode === 'reference'
    ? 'reference'
    : state.project.sdkCopyAll ? 'all' : 'necessary';
  const flags = state.project.codegenFlags;
  const hasMiddleware = Boolean(state.project.middlewareConfig.freertos.enabled || state.project.middlewareConfig.lvgl.enabled);

  const previewPaths = useMemo(() => {
    const sourcePaths = previewFiles !== null ? previewFiles.map((file) => file.path) : state.files.map((file) => file.path);
    const rawFiles = sourcePaths
      .map((file) => file.replaceAll('\\', '/'))
      .filter((path) => structureMode === 'current' || !/^(App|BSP)\//.test(path))
      .filter((path) => structureMode === 'current' || !/^Middlewares\//.test(path) || (hasMiddleware && (state.project.middlewareConfig.freertos.enabled ? /^Middlewares\/FreeRTOS\//.test(path) : state.project.middlewareConfig.lvgl.enabled ? /^Middlewares\/LVGL\//.test(path) : false)))
      .filter((path) => toolchainView === 'mdk'
        ? !/^(cmake\/|CMakeLists\.txt$|.+\.ld$|build\/.+\.(elf|bin|map)$)/.test(path)
        : !/^(Project\.uv(projx|optx)$|build\/.+\.(axf|hex)$)/.test(path));
    const files = toolchainView === 'cmake'
      ? rawFiles.map((path) => (/^startup_.*\.s$/.test(path) ? `Core/Startup/${path.split('/').pop()}` : path))
      : rawFiles;
    const has = (path: string) => files.some((file) => file === path);
    const canonical: string[] = [
      'Core/Inc/main.h',
      'Core/Src/main.c',
      `Drivers/CMSIS/Device/ST/${familyName}/Include/`,
      'Drivers/CMSIS/Include/',
      `Drivers/${driverName}/inc/`,
      `Drivers/${driverName}/src/`,
      `Drivers/CMSIS/Include/${coreHeader}`,
      `Drivers/CMSIS/Device/ST/${familyName}/Include/${deviceHeader}`,
      `Drivers/CMSIS/Device/ST/${familyName}/Include/${systemHeader}`,
      `Drivers/${driverName}/inc/${gpioHeader}`,
      `Drivers/${driverName}/inc/${rccHeader}`,
      `Drivers/${driverName}/src/${gpioSource}`,
      `Drivers/${driverName}/src/${rccSource}`,
      `Drivers/${driverName}/src/misc.c`,
    ];
    if (toolchainView === 'cmake') {
      canonical.push('Core/Startup/', 'cmake/arm-none-eabi.cmake', 'CMakeLists.txt', `${state.project.deviceName}_FLASH.ld`, 'build/');
    } else {
      canonical.push('MDK-ARM/', 'MDK-ARM/Project.uvprojx', 'MDK-ARM/Project.uvoptx', 'build/');
    }
    const startup = files.find((file) => /startup_.*\.s$/.test(file))
      ?? (family === 'F1' ? 'Core/Startup/startup_stm32f10x_md.s' : family === 'F0' ? 'Core/Startup/startup_stm32f0xx.s' : 'Core/Startup/startup_stm32f40_41xxx.s');
    canonical.push(startup);
    if (structureMode === 'current') {
      canonical.push('App/', 'BSP/', 'BSP/Board/', 'Interfaces/', 'Components/', 'Middlewares/');
    } else if (hasMiddleware) {
      canonical.push('Middlewares/');
    }
    if (state.project.middlewareConfig.freertos.enabled) {
      canonical.push('Middlewares/FreeRTOS/', 'Middlewares/FreeRTOS/README.md');
    }
    if (state.project.middlewareConfig.lvgl.enabled) {
      canonical.push('Middlewares/LVGL/', 'Middlewares/LVGL/lvgl.h');
    }
    return [...files, ...canonical.filter((path) => !has(path.replace(/\/$/, '')))];
  }, [previewFiles, state.files, state.project.deviceName, toolchainView, family, state.project.middlewareConfig, structureMode, hasMiddleware]);

  const tree = useMemo(() => buildTree(previewPaths), [previewPaths]);

  useEffect(() => {
    if (expanded.size > 0) return;
    setExpanded(new Set([
      'Core', 'Core/Inc', 'Core/Src', 'Core/Startup',
      'Drivers', 'Drivers/CMSIS', 'Drivers/CMSIS/Device', 'Drivers/CMSIS/Device/ST', `Drivers/CMSIS/Device/ST/${familyName}`,
    ]));
  }, [tree, family]);

  const toggle = (path: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  };

  const expandAll = () => setExpanded(new Set(collectFolders(tree)));
  const collapseAll = () => setExpanded(new Set());

  const selectedGenerated = useMemo(() => {
    const normalized = selectedFile.replaceAll('\\', '/');
    return previewFiles?.find((file) => file.path === normalized)?.content
      ?? state.files.find((file) => file.path.replaceAll('\\', '/') === normalized)?.content;
  }, [previewFiles, state.files, selectedFile]);

  useEffect(() => {
    if (selectedGenerated !== undefined) return;
    if (previewContent[selectedFile] !== undefined) return;
    let cancelled = false;
    window.mgcode.readPreviewFile(selectedFile)
      .then((result) => {
        if (cancelled) return;
        setPreviewContent((current) => ({
          ...current,
          [selectedFile]: result.ok && result.content !== undefined ? result.content : (result.error ?? '暂时无法读取该文件内容，生成代码后可查看。'),
        }));
      })
      .catch((error) => {
        if (cancelled) return;
        setPreviewContent((current) => ({ ...current, [selectedFile]: error instanceof Error ? error.message : String(error) }));
      });
    return () => { cancelled = true; };
  }, [selectedFile, selectedGenerated, previewContent]);

  const selectedContent = selectedGenerated
    ?? previewContent[selectedFile]
    ?? (previewBusy ? '正在分析当前配置…' : '该文件属于 SDK 或尚未生成，生成代码后可查看。');

  const highlighted = useMemo(()=>/\.[ch]$/i.test(selectedFile)&&selectedContent.length<350000
    ? hljs.highlight(selectedContent,{language:'c'}).value : null,[selectedContent,selectedFile]);
  const [copied,setCopied]=useState('');
  useEffect(()=>{if(!copied)return;const t=setTimeout(()=>setCopied(''),1500);return ()=>clearTimeout(t)},[copied]);
  const updateCopyMode = (mode: 'all' | 'necessary' | 'reference') => {
    if (mode === 'reference') {
      void onUpdate({ sdkMode: 'reference' });
    } else {
      void onUpdate({ sdkMode: 'copy', sdkCopyAll: mode === 'all' });
    }
  };

  const sourcePane = (<div className="pm-code-preview"><div className="pm-code-head"><span><Icon n="code"/>{selectedFile}</span><button className="btn" onClick={()=>void navigator.clipboard.writeText(selectedContent).then(()=>setCopied('已复制'),()=>setCopied('复制失败'))}><Icon n="copy"/>{copied||'复制'}</button></div>
            <pre key={selectedFile}><span className="line-number" aria-hidden="true">{selectedContent.split('\n').map((_,i)=>i+1).join('\n')}</span>{highlighted!==null?<code dangerouslySetInnerHTML={{__html:highlighted}}/>:<code>{selectedContent}</code>}</pre></div>)
  if(section==='preview')return <div className="ref-ui generate-ui">
  <aside><div className="bar"><h3>工程设置</h3></div><div className="scroll details">
  <label className="field">工程名称<input value={name} onChange={e=>setName(e.target.value)} onBlur={()=>name!==state.project.name&&onUpdate({name})}/></label>
  <label className="field">工具链<select value={state.project.toolchain} onChange={e=>onUpdate({toolchain:e.target.value as 'mdk'|'cmake-gcc'})}><option value="mdk">Keil MDK</option><option value="cmake-gcc">CMake + GCC</option></select></label>
  <h4>文件预览</h4>{previewPaths.filter(path=>/\.c$/i.test(path)&&!path.startsWith('Drivers/')&&!path.startsWith('Middlewares/')).sort((a,b)=>Number(b.endsWith('/main.c'))-Number(a.endsWith('/main.c'))).map(path=><button key={path} title={path} className={'dev '+(path===selectedFile?'on':'')} onClick={()=>setSelectedFile(path)}><Icon n="file"/>{path.split('/').pop()}</button>)}
  <hr/><button className="dev" onClick={()=>setSection('structure')}><Icon n="folder"/>完整工程结构</button>
  <button className="dev" onClick={()=>setSection('project')}><Icon n="sliders"/>工程信息与生成选项</button>
  </div></aside>
  <article>{previewError&&<p>{previewError}</p>}{sourcePane}</article>
  <aside><div className="bar"><h3>生成概览</h3></div><div className="scroll details"><h2>{state.project.deviceName}</h2><p>{state.project.packageName}　·　{state.project.family}</p><hr/>
  {Object.entries({'驱动库':'标准外设库 SPL','主频':+(state.clock.hclk/1e6).toFixed(3)+' MHz','已启用外设':state.peripherals.filter(p=>p.active).length,'已分配引脚':state.pins.filter(p=>p.signal).length}).map(([k,v])=><div className="dev" key={k}>{k}<span className="grow"/><b>{v}</b></div>)}<hr/>
  <p>{state.project.path}</p><button className="primary" onClick={onGenerate} disabled={busy}><Icon n="code"/>{busy?'处理中…':'生成工程'}</button></div></aside>
  </div>
  return (
    <div className="pm-screen">
      <aside className="pm-side">
        <div className="pm-heading">工程设置</div><div className="pm-brand"><AppLogo size={30} /><b>HiCode</b></div>
        <div className="pm-device">
          <b>{state.project.deviceName}</b>
          <small>{state.project.family} · {state.project.packageName}</small>
          <span>工程管理</span>
        </div>
        <nav className="pm-nav"><button onClick={()=>setSection('preview')}><Icon n="code"/>返回代码预览</button>
          <button className={section === 'project' ? 'on' : ''} onClick={() => setSection('project')}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 00.34 1.88l.06.06a2 2 0 11-2.83 2.83l-.06-.06A1.7 1.7 0 0015 19.4a1.7 1.7 0 00-1 .34l-.06.06a2 2 0 11-4 0l-.06-.06A1.7 1.7 0 009 19.4a1.7 1.7 0 00-1.88.34l-.06.06a2 2 0 11-2.83-2.83l.06-.06A1.7 1.7 0 004.6 15a1.7 1.7 0 00-.34-1l-.06-.06a2 2 0 110-4l.06-.06A1.7 1.7 0 004.6 9a1.7 1.7 0 00.34-1.88l-.06-.06a2 2 0 112.83-2.83l.06.06A1.7 1.7 0 009 4.6a1.7 1.7 0 001-.34l.06-.06a2 2 0 114 0l.06.06A1.7 1.7 0 0015 4.6a1.7 1.7 0 001.88-.34l.06-.06a2 2 0 112.83 2.83l-.06.06A1.7 1.7 0 0019.4 9c.15.35.4.68.74.94l.06.06a2 2 0 110 4l-.06.06c-.34.26-.59.59-.74.94z"/></svg>
            <b>1</b> 工程信息
          </button>
          <button className={section === 'codegen' ? 'on' : ''} onClick={() => setSection('codegen')}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M8 6l-5 6 5 6M16 6l5 6-5 6"/></svg>
            <b>2</b> 生成选项
          </button>
          <button className={section === 'structure' ? 'on' : ''} onClick={() => setSection('structure')}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 7h6v5H3zM15 3h6v5h-6zM15 16h6v5h-6z"/><path d="M9 9.5h3v9h3"/></svg>
            <b>3</b> 工程结构与代码
          </button>
        </nav>
        <div className="pm-overview"><strong>生成概览</strong><b>{state.project.deviceName}</b><span>{state.project.packageName} · {state.project.toolchain==='mdk'?'Keil MDK':'CMake + GCC'}</span><span>HCLK　{+(state.clock.hclk/1e6).toFixed(3)} MHz</span><span>已启用外设　{state.peripherals.filter(p=>p.active).length}</span><span>已分配引脚　{state.pins.filter(p=>p.signal).length}</span></div>
        <div className="pm-side-foot">代码生成设置会同时影响<br/>CMake 与 Keil MDK 工程。</div>
      </aside>

      <main className="pm-main">
        <header className="pm-top">
          <div>
            <h1>代码生成</h1>
            <p>{state.project.deviceName} · {state.project.packageName} · CMake / MDK</p>
          </div>
          <div className="pm-actions">
            <button className="btn primary" onClick={onGenerate} disabled={busy}>{busy ? '处理中…' : '生成代码'}</button>
          </div>
        </header>


      <div className="project-content">
        {section === 'project' && (
          <section className="panel-card">
            <h2>工程信息</h2>
            <label className="field"><span>Project Name</span>
              <input value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name !== state.project.name && onUpdate({ name })} />
            </label>
            <div className="field"><span>Project Location</span>
              <div className="location-row">
                <input value={projectLocation(state.project.path, state.project.name)} readOnly className="readonly" />
                <button className="btn" onClick={async () => { const dir = await window.mgcode.chooseDirectory(); if (dir) await onUpdate({ projectDir: dir }); }}>Browse</button>
              </div>
            </div>
            <div className="field-row">
              <label className="field grow"><span>Toolchain / IDE</span>
                <Dropdown value={state.project.toolchain} options={[{ value: 'cmake-gcc', label: 'CMake + GCC' }, { value: 'mdk', label: 'MDK-ARM' }]} onChange={(value) => onUpdate({ toolchain: value as 'cmake-gcc' | 'mdk' })} />
              </label>
              <label className="check-inline"><input type="checkbox" checked={state.project.generateUnderRoot} onChange={(e) => onUpdate({ generateUnderRoot: e.target.checked })} /><span>Generate Under Root</span></label>
            </div>
            <fieldset className="settings-group">
              <legend>Linker Settings</legend>
              <div className="field-row">
                <label className="field grow"><span>Minimum Heap Size</span><input value={heapSize} onChange={(e) => setHeapSize(e.target.value)} onBlur={() => heapSize !== state.project.heapSize && onUpdate({ heapSize })} /></label>
                <label className="field grow"><span>Minimum Stack Size</span><input value={stackSize} onChange={(e) => setStackSize(e.target.value)} onBlur={() => stackSize !== state.project.stackSize && onUpdate({ stackSize })} /></label>
              </div>
            </fieldset>
            <div className="field"><span>Standard Peripheral Library</span>
              <div className="sdk-summary"><b>{library}</b><small>来自器件包 {state.project.pack.split('@')[0]}</small><span>{family}xx</span></div>
            </div>
            <div className="field"><span>RTOS</span>
              <Dropdown
                value={state.project.rtosMode}
                options={[
                  { value: 'none', label: '不使用 RTOS' },
                  { value: 'cmsis-rtos-v2', label: 'FreeRTOS + CMSIS-RTOS v2' },
                ]}
                onChange={(value) => onUpdate({ rtosMode: value as 'none' | 'freertos' | 'cmsis-rtos-v2' })}
              />
            </div>
            <p className="hint">标准库由器件包提供。F0 芯片显示 STM32F0xx，F1 芯片显示 STM32F1xx，F4 芯片显示 STM32F4xx。RTOS 需先在包管理器下载 FreeRTOS LTS；CMSIS-RTOS 仅在 FreeRTOS 封装模式下可用。</p>
          </section>
        )}

        {section === 'codegen' && (
          <section className="panel-card">
            <h2>Library Copy Mode</h2>
            <p className="hint">选择标准库文件复制到工程的方式。</p>
            <div className="pm-options">
              {[
                ['all', 'Copy all used libraries into the project folder', '将库文件完整拷贝到工程文件夹里，便于离线分发和版本锁定。'],
                ['necessary', 'Copy only the necessary library files', '仅拷贝工程实际用到的库文件，减少工程体积。'],
                ['reference', 'Add necessary library files as reference in the toolchain project configuration', '不拷贝源码，仅在 IDE 配置中以引用连接的方式关联本地固件包。'],
              ].map(([value, label, desc]) => (
                <button key={value} className={`pm-option ${copyMode === value ? 'on' : ''}`} onClick={() => updateCopyMode(value as 'all' | 'necessary' | 'reference')}>
                  <span className="pm-radio" /><span><b>{label}</b><small>{desc}</small></span>
                </button>
              ))}
            </div>
            <div className="pm-divider" />
            <h2>Generated Files</h2>
            <div className="pm-checks">
              {([
                ['peripheralPair', "Generate peripheral initialization as a pair of '.c/.h' files per peripheral", '当前生成器固定按外设生成成对 .c/.h 文件。'],
                ['backupGenerated', 'Backup previously generated files when re-generating', '重新生成代码时，自动备份旧版本的生成文件。'],
                ['keepUserCode', 'Keep User Code when re-generating', '重新生成代码时，保留用户编写的自定义代码。'],
                ['deleteUnused', 'Delete previously generated files when not re-generated', '自动删除不再需要的旧生成文件。'],
              ] as const).map(([key, label, desc]) => (
                <label className="pm-check" key={key}>
                  <input type="checkbox" checked={key === 'peripheralPair' ? true : flags[key]} disabled={key === 'peripheralPair'} onChange={(e) => onUpdate({ codegenFlags: { [key]: e.target.checked } })} />
                  <span><b>{label}</b><small>{desc}</small></span>
                </label>
              ))}
            </div>
          </section>
        )}

        {section === 'structure' && (
          <section className="panel-card">
            <h2>工程结构预览</h2>
            <p className="hint">选择结构 1 或结构 2，预览目录与构建系统接入方式。此页面只读，不会写入文件。</p>
            <div className="pm-structure-modes">
              <button className={structureMode === 'legacy' ? 'on' : ''} onClick={() => setStructureMode('legacy')}>
                <span className="pm-structure-radio" />
                <span><b>结构 1 · 旧版</b><small>Middlewares 仅在开启库时生成，不使用 User 目录</small></span>
              </button>
              <button className={structureMode === 'current' ? 'on' : ''} onClick={() => setStructureMode('current')}>
                <span className="pm-structure-radio" />
                <span><b>结构 2 · 当前</b><small>App / BSP / Middlewares 始终生成，可为空目录</small></span>
              </button>
            </div>
            <div className="pm-structure-head">
              <span className="pm-toolchain-label">{toolchainView === 'cmake' ? 'CMake + GCC' : 'MDK-ARM · ARMCC'} · {structureMode === 'legacy' ? '结构 1' : '结构 2'}</span>
              <div className="pm-structure-tools">
                <button className="btn" onClick={expandAll}>全部展开</button>
                <button className="btn" onClick={collapseAll}>全部折叠</button>
                <button className="btn" onClick={() => setPreviewNonce((value) => value + 1)} disabled={previewBusy}>{previewBusy ? '分析中…' : '刷新'}</button>
              </div>
            </div>
            <div className="pm-tree-meta">
              <span>{toolchainView === 'cmake' ? 'CMake + GCC' : 'Keil MDK'} · 当前配置预览{previewBusy ? ' · 正在分析' : ''}</span>
              <button className="btn pm-preview-refresh" onClick={() => setPreviewNonce((value) => value + 1)} disabled={previewBusy}>{previewBusy ? '刷新中…' : '刷新'}</button>
              <code>{state.project.path ? dirOf(state.project.path) : 'workspace'}</code>
            </div>
            {previewError && <p className="hint">预览失败：{previewError}</p>}
            <div className="pm-preview-layout"><div className="pm-tree"><TreeView nodes={tree} expanded={expanded} toggle={toggle} selected={selectedFile} onSelect={setSelectedFile} /></div>{sourcePane}</div>
            <div className="pm-legend">
              <span><i className="g" />生成文件</span>
              <span><i className="c" />工程配置</span>
              <span><i className="s" />SDK / 库文件</span>
              <span><i className="u" />用户代码保护区</span>
            </div>
            <p className="hint">结构 1：Middlewares 仅在启用 FreeRTOS / LVGL 时生成，并直接使用 Middlewares/FreeRTOS、Middlewares/LVGL；结构 2：App / BSP / Middlewares 始终生成，即使为空目录。CMake 与 Keil MDK 共用 Core / Drivers。</p>
          </section>
        )}
      </div>
      </main>
    </div>
  );
}