import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { LvglConfig, LvglDirEntry, LvglDirListResult, LvglOptionValue } from '../../../shared/types';
import { lvglDefaultValue, lvglValueEquals, renderLvglConf } from '../../../shared/lvgl';
import { LVGL_PAGES, LVGL_PROPS, LVGL_TEMPLATES, LVGL_VERSIONS, type LvglPropMeta } from '../lvgl/catalog';
import {
  CARD_DESC,
  dependencyReason,
  enumLabel,
  hardwareReason,
  NUM_SCALE,
  unitOf,
} from '../lvgl/meta';
import Dropdown from './Dropdown';
import HelpTip from './HelpTip';

interface Props {
  config: LvglConfig;
  family?: string;
  onChange: (patch: Partial<LvglConfig>) => void;
}

const PAGE_BY_ID = Object.fromEntries(LVGL_PAGES.map((page) => [page.id, page]));
const DIR_GROUPS = [
  { id: 'core', name: '必需目录', desc: '运行时必需，已自动勾选，不能取消' },
  { id: 'optional', name: '可选内容', desc: '演示、示例和文档，正式工程建议不生成' },
  { id: 'build', name: '构建与测试', desc: '构建脚本与测试代码' },
  { id: 'other', name: '其他目录', desc: '其余随版本附带的目录' },
] as const;

type DirGroup = (typeof DIR_GROUPS)[number]['id'];

function dirGroupOf(entry: LvglDirEntry): DirGroup {
  if (entry.required) return 'core';
  if (/^(demos|examples|docs)$/.test(entry.path)) return 'optional';
  if (/^(tests|env_support|scripts|zephyr)$/.test(entry.path)) return 'build';
  return 'other';
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

function scopeFilter(prop: LvglPropMeta, family: string): boolean {
  return !hardwareReason(prop, family) && prop.s !== 'test';
}

function NumberControl({
  prop,
  value,
  disabled,
  onCommit,
}: {
  prop: LvglPropMeta;
  value: LvglOptionValue;
  disabled: boolean;
  onCommit: (value: number) => void;
}) {
  const scale = NUM_SCALE[prop.n]?.scale ?? 1;
  const unit = NUM_SCALE[prop.n]?.unit ?? unitOf(prop.n);
  const display = (next: LvglOptionValue): string => {
    const num = typeof next === 'number' ? next : Number(next) || 0;
    return String(scale === 1 ? num : num / scale);
  };
  const [draft, setDraft] = useState(() => display(value));
  const [bad, setBad] = useState(false);
  useEffect(() => setDraft(display(value)), [value, scale]);
  const commit = () => {
    const num = Number(draft);
    if (!Number.isFinite(num)) {
      setBad(true);
      setDraft(display(value));
      return;
    }
    setBad(false);
    const next = scale === 1 ? Math.round(num) : Math.round(num * scale);
    if (next !== Number(value)) onCommit(next);
  };
  return (
    <span className={`lvgl-num ${bad ? 'bad' : ''}`}>
      <input
        type="number"
        step={scale === 1 ? 1 : 'any'}
        value={draft}
        disabled={disabled}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') (event.target as HTMLInputElement).blur();
        }}
      />
      {unit && <span className="unit">{unit}</span>}
    </span>
  );
}

function TextControl({
  value,
  disabled,
  onCommit,
}: {
  value: string;
  disabled: boolean;
  onCommit: (value: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <input
      className="lvgl-text"
      value={draft}
      title={value}
      disabled={disabled}
      placeholder="未设置"
      onChange={(event) => {
        setDraft(event.target.value);
        onCommit(event.target.value);
      }}
    />
  );
}

function PropRow({
  prop,
  values,
  family,
  options,
  onSet,
}: {
  prop: LvglPropMeta;
  values: Record<string, LvglOptionValue>;
  family: string;
  options: Record<string, LvglOptionValue>;
  onSet: (name: string, value: LvglOptionValue) => void;
}) {
  const value = values[prop.n] ?? lvglDefaultValue(prop);
  const hard = hardwareReason(prop, family);
  const dep = dependencyReason(prop, values);
  const disabled = Boolean(hard || dep);
  const modified = options[prop.n] !== undefined && !lvglValueEquals(value, lvglDefaultValue(prop));

  let control: ReactNode;
  if (prop.t === 'bool') {
    control = (
      <label className="lvgl-switch">
        <input
          type="checkbox"
          checked={value === true}
          disabled={disabled}
          onChange={(event) => onSet(prop.n, event.target.checked)}
        />
        <i />
        <span>{value === true ? '启用' : '关闭'}</span>
      </label>
    );
  } else if (prop.t === 'num') {
    control = (
      <NumberControl
        prop={prop}
        value={value}
        disabled={disabled}
        onCommit={(next) => onSet(prop.n, next)}
      />
    );
  } else if (prop.t === 'enum') {
    const optionsList = (prop.o ?? []).map((item) => ({
      value: item,
      label: enumLabel(prop.n, item),
    }));
    control = (
      <Dropdown
        size="sm"
        value={String(value)}
        options={optionsList}
        disabled={disabled}
        onChange={(next) => onSet(prop.n, next)}
      />
    );
  } else {
    control = (
      <TextControl
        value={String(value)}
        disabled={disabled}
        onCommit={(next) => onSet(prop.n, next)}
      />
    );
  }

  return (
    <div
      className={`lvgl-row ${disabled ? 'disabled' : ''} ${modified ? 'modified' : ''}`}
      data-macro={prop.n}
    >
      <div className="lvgl-label">
        <HelpTip label={prop.n} tip={prop.tip + (dep ? `（${dep}）` : '')} />
      </div>
      <div className="lvgl-control">{control}</div>
      {hard && <div className="lvgl-row-reason">◇ {hard}</div>}
    </div>
  );
}

function PropCard({
  card,
  props,
  values,
  family,
  options,
  onSet,
}: {
  card: string;
  props: LvglPropMeta[];
  values: Record<string, LvglOptionValue>;
  family: string;
  options: Record<string, LvglOptionValue>;
  onSet: (name: string, value: LvglOptionValue) => void;
}) {
  const blocked = props.map((prop) => hardwareReason(prop, family)).filter(Boolean) as string[];
  const allBlocked = blocked.length === props.length && props.length > 0;
  return (
    <section className="lvgl-card">
      <h3>
        <span className="dot" />
        <HelpTip label={card} tip={CARD_DESC[card] ?? `${card}相关参数`} />
        <span className="count">{props.length}</span>
      </h3>
      {allBlocked && <div className="lvgl-card-reason">{blocked[0]}</div>}
      <div className="lvgl-rows">
        {props.map((prop) => (
          <PropRow
            key={prop.n}
            prop={prop}
            values={values}
            family={family}
            options={options}
            onSet={onSet}
          />
        ))}
      </div>
    </section>
  );
}

export default function LvglPanel({ config, family = '', onChange }: Props) {
  const version = config.version || 'v8.4.0';
  const props = LVGL_PROPS[version] ?? [];
  const options = config.options ?? {};
  const familyName = family || 'STM32';
  const pageOrder = useMemo(() => {
    const counts = new Map<string, number>();
    for (const prop of props) counts.set(prop.p, (counts.get(prop.p) ?? 0) + 1);
    return LVGL_PAGES.filter((page) => page.special || (counts.get(page.id) ?? 0) > 0).map((page) => ({
      ...page,
      count: counts.get(page.id) ?? 0,
    }));
  }, [props]);

  const [installed, setInstalled] = useState<Record<string, boolean> | null>(null);
  const [page, setPage] = useState('basic');
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<'all' | 'mcu'>('all');
  const [dirsResult, setDirsResult] = useState<LvglDirListResult | null>(null);
  const [dirsLoading, setDirsLoading] = useState(false);
  const [drawer, setDrawer] = useState({ open: false, onlyModified: false, hideComments: false });
  const [focusMacro, setFocusMacro] = useState<string | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || /input|textarea/i.test((document.activeElement as HTMLElement | null)?.tagName ?? '')) return;
      event.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    window.mgcode
      .getInstalledMiddleware()
      .then((map) => setInstalled(map))
      .catch(() => setInstalled({}));
  }, []);

  useEffect(() => {
    if (page !== 'dirs') return;
    let cancelled = false;
    setDirsLoading(true);
    setDirsResult(null);
    window.mgcode
      .getLvglDirs(version)
      .then((result) => {
        if (!cancelled) setDirsResult(result);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setDirsResult({ ok: false, dirs: [], error: error instanceof Error ? error.message : String(error) });
        }
      })
      .finally(() => {
        if (!cancelled) setDirsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [version, page]);

  useEffect(() => {
    if (!PAGE_BY_ID[page] || (!PAGE_BY_ID[page]!.special && !pageOrder.some((entry) => entry.id === page))) {
      setPage(pageOrder[0]?.id ?? 'basic');
    }
  }, [page, pageOrder]);

  useEffect(() => {
    if (!focusMacro) return;
    const target = bodyRef.current?.querySelector<HTMLElement>(`[data-macro="${CSS.escape(focusMacro)}"]`);
    if (target) {
      target.scrollIntoView({ block: 'center' });
      target.classList.add('flash');
      window.setTimeout(() => target.classList.remove('flash'), 900);
    }
    setFocusMacro(null);
  }, [focusMacro, page, query]);

  const defaults = useMemo(() => {
    const map: Record<string, LvglOptionValue> = {};
    for (const prop of props) {
      let value = lvglDefaultValue(prop);
      // 文件系统默认关闭：即使模板里是 1 也按关闭处理
      if (prop.n === 'LV_USE_FILESYSTEM' || prop.n.startsWith('LV_USE_FS_')) value = false;
      map[prop.n] = value;
    }
    return map;
  }, [props]);

  const values = useMemo(() => ({ ...defaults, ...options }), [defaults, options]);
  const modifiedCount = useMemo(
    () => props.filter((prop) => options[prop.n] !== undefined && !lvglValueEquals(values[prop.n]!, lvglDefaultValue(prop))).length,
    [options, props, values],
  );

  const installedVersions = useMemo(() => {
    if (!installed) return [];
    return LVGL_VERSIONS.filter((item) => installed[`lvgl-${item.replace(/^v/, '')}`])
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  }, [installed]);

  const versionOptions = useMemo(
    () => installedVersions.map((item) => ({
      value: item,
      label: `LVGL ${item}`,
      description: '已安装',
    })),
    [installedVersions],
  );

  const setOption = (name: string, value: LvglOptionValue) => {
    const next = { ...options };
    const def = defaults[name];
    if (def !== undefined && lvglValueEquals(value, def)) delete next[name];
    else next[name] = value;
    onChange({ options: next });
  };

  const switchVersion = (nextVersion: string) => {
    if (nextVersion === version) return;
    const nextProps = LVGL_PROPS[nextVersion] ?? [];
    const valid = new Set(nextProps.map((prop) => prop.n));
    const kept: Record<string, LvglOptionValue> = {};
    for (const [key, value] of Object.entries(options)) if (valid.has(key)) kept[key] = value;
    onChange({ version: nextVersion, options: kept, dirs: [] });
    setQuery('');
    setPage((current) => (PAGE_BY_ID[current] && (PAGE_BY_ID[current]!.special || nextProps.some((prop) => prop.p === current)) ? current : 'basic'));
  };

  useEffect(() => {
    if (!installed || installedVersions.length === 0) return;
    if (installedVersions.includes(version)) return;
    const next = installedVersions[0]!;
    const nextProps = LVGL_PROPS[next] ?? [];
    const valid = new Set(nextProps.map((prop) => prop.n));
    const kept: Record<string, LvglOptionValue> = {};
    for (const [key, value] of Object.entries(options)) if (valid.has(key)) kept[key] = value;
    onChange({ version: next, options: kept, dirs: [] });
  }, [installed, installedVersions, version]);

  const startDirs = dirsResult?.dirs ?? [];
  const requiredDirs = startDirs.filter((entry) => entry.required);
  const optionalDirs = startDirs.filter((entry) => !entry.required);
  const selectedDirs = Array.isArray(config.dirs) ? config.dirs : [];
  const selectedSet = new Set(selectedDirs.filter((dir) => optionalDirs.some((entry) => entry.path === dir)));
  const chosenDirs = [...requiredDirs, ...optionalDirs.filter((entry) => selectedSet.has(entry.path))];
  const chosenBytes = chosenDirs.reduce((sum, entry) => sum + entry.sizeBytes, 0);

  const applyDirPreset = (mode: 'min' | 'recommend' | 'full') => {
    if (mode === 'full') onChange({ dirs: optionalDirs.map((entry) => entry.path) });
    else onChange({ dirs: [] });
  };

  const toggleDir = (path: string, checked: boolean) => {
    const next = new Set(selectedSet);
    if (checked) next.add(path);
    else next.delete(path);
    onChange({ dirs: [...next] });
  };

  const pageMeta = PAGE_BY_ID[page];
  const isDirs = page === 'dirs';
  const pageProps = props.filter((prop) => prop.p === page);
  const visibleProps = scope === 'mcu' ? pageProps.filter((prop) => scopeFilter(prop, familyName)) : pageProps;
  const lowerQuery = query.trim().toLowerCase();
  const searchHits = lowerQuery
    ? props.filter(
        (prop) =>
          prop.n.toLowerCase().includes(lowerQuery) ||
          prop.tip.toLowerCase().includes(lowerQuery) ||
          prop.c.toLowerCase().includes(lowerQuery),
      )
    : [];

  const pageCount = pageProps.length;
  const searchGroups = useMemo(() => {
    const groups = new Map<string, LvglPropMeta[]>();
    for (const prop of searchHits) {
      const list = groups.get(prop.p) ?? [];
      list.push(prop);
      groups.set(prop.p, list);
    }
    return [...groups.entries()];
  }, [searchHits]);

  const cards = useMemo(() => {
    const byCard = new Map<string, LvglPropMeta[]>();
    for (const prop of visibleProps) {
      const list = byCard.get(prop.c) ?? [];
      list.push(prop);
      byCard.set(prop.c, list);
    }
    const entries = [...byCard.entries()];
    const left: Array<[string, LvglPropMeta[]]> = [];
    const right: Array<[string, LvglPropMeta[]]> = [];
    let leftHeight = 0;
    let rightHeight = 0;
    for (const entry of entries) {
      const height = entry[1].length + 3;
      if (leftHeight <= rightHeight) {
        left.push(entry);
        leftHeight += height;
      } else {
        right.push(entry);
        rightHeight += height;
      }
    }
    return { left, right };
  }, [visibleProps]);

  const fsProps = props.filter((prop) => prop.n === 'LV_USE_FILESYSTEM' || prop.n.startsWith('LV_USE_FS_'));
  const fsEnabled = fsProps.filter((prop) => values[prop.n] === true).length;
  const fsChip =
    page === 'fs'
      ? fsEnabled > 0
        ? `已启用 ${fsEnabled} 个后端`
        : '全部后端默认关闭'
      : '';

  const template = LVGL_TEMPLATES[version] ?? '';
  const confText = useMemo(
    () => (template ? renderLvglConf(template, options) : ''),
    [template, options],
  );
  const confLines = useMemo(() => confText.split('\n'), [confText]);
  const drawerLines = useMemo(() => {
    const out: Array<{ kind: 'define' | 'comment' | 'directive' | 'plain'; text: string; name?: string; modified?: boolean; tip?: string }> = [];
    for (const line of confLines) {
      const match = line.match(/^(\s*#\s*define\s+)([A-Za-z_][A-Za-z0-9_]*)(\s+)(.*)$/);
      const trimmed = line.trim();
      if (match) {
        const name = match[2]!;
        const prop = props.find((item) => item.n === name);
        const modified = options[name] !== undefined;
        if (drawer.onlyModified && !modified) continue;
        out.push({ kind: 'define', text: line, name, modified, ...(prop ? { tip: prop.tip } : {}) });
        continue;
      }
      if (drawer.onlyModified) continue;
      if (drawer.hideComments && (trimmed === '' || trimmed.startsWith('/*') || trimmed.startsWith('*') || trimmed.startsWith('*/') || trimmed.startsWith('//'))) continue;
      const kind: 'comment' | 'directive' | 'plain' =
        trimmed === '' || trimmed.startsWith('/*') || trimmed.startsWith('*') || trimmed.startsWith('*/') || trimmed.startsWith('//')
          ? 'comment'
          : /^#\s*(if|ifdef|ifndef|elif|else|endif|undef|include)/.test(trimmed)
            ? 'directive'
            : 'plain';
      out.push({ kind, text: line });
    }
    return out;
  }, [confLines, drawer.hideComments, drawer.onlyModified, options, props]);

  return (
    <div className="lvgl-config">
      <div className="lvgl-top">
        <div className="lvgl-card-lite slim">
          <label className="lvgl-enable">
            <input
              type="checkbox"
              checked={config.enabled}
              onChange={(event) => onChange({ enabled: event.target.checked })}
            />
            <i />
            <span>{config.enabled ? '已启用' : '已停用'}</span>
          </label>
          <span className="lvgl-slim-note">{installed === null ? '检测安装…' : config.enabled ? '运行中' : '未启用'}</span>
        </div>

        <div className="lvgl-card-lite slim lvgl-version">
          <span className="lvgl-slim-label">版本</span>
          <Dropdown
            size="sm"
            value={version}
            options={versionOptions}
            onChange={switchVersion}
          />
          <span className={`lvgl-pill ${installed === null ? '' : installedVersions.includes(version) ? 'ok' : 'warn'}`}>
            {installed === null ? '检测中…' : installedVersions.includes(version) ? '已安装' : '切换中…'}
          </span>
        </div>

        <div className="lvgl-top-hint">
          <span>属性按已安装版本动态生成</span>
          <span className="lvgl-dot" />
          <span>
            <b>{props.length}</b> 项 · <b>{pageOrder.filter((entry) => !entry.special).length}</b> 个页面
          </span>
          <span className="lvgl-dot" />
          <span>写入 lv_conf.h</span>
          <span className="lvgl-pill muted">{familyName}</span>
        </div>
      </div>

      <div className="lvgl-main">
        <nav className="lvgl-nav">
          {(() => {
            const groups: Array<{ name: string; items: typeof pageOrder }> = [];
            for (const entry of pageOrder) {
              let group = groups.find((item) => item.name === entry.group);
              if (!group) {
                group = { name: entry.group, items: [] };
                groups.push(group);
              }
              group.items.push(entry);
            }
            return groups.map((group, index) => (
              <div key={group.name} className="lvgl-nav-group">
                <div className="lvgl-nav-title">{group.name}</div>
                {group.items.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className={`lvgl-nav-item ${page === entry.id ? 'on' : ''} ${entry.special ? 'special' : ''}`}
                    onClick={() => {
                      setPage(entry.id);
                      setQuery('');
                      if (bodyRef.current) bodyRef.current.scrollTop = 0;
                    }}
                  >
                    <span className="name">{entry.name}</span>
                    <span className="count">{entry.special ? '→' : entry.count}</span>
                  </button>
                ))}
                {index < groups.length - 1 && <div className="lvgl-nav-sep" />}
              </div>
            ));
          })()}
        </nav>

        <section className="lvgl-content">
          <header className="lvgl-page-head">
            <div className="lvgl-page-title-row">
              <span className="lvgl-page-title">{pageMeta?.name ?? '基础与内存'}</span>
              {isDirs ? (
                <>
                  <span className="lvgl-pill info">LVGL {version}</span>
                  <span className="lvgl-pill muted">仅复制勾选目录</span>
                </>
              ) : query.trim() ? (
                <>
                  <span className="lvgl-pill info">全版本 {props.length} 项</span>
                  <span className="lvgl-pill muted">搜索中</span>
                </>
              ) : (
                <>
                  <span className="lvgl-pill info">{pageCount} 项</span>
                  <span className="lvgl-pill muted">{version.replace(/^v/, 'v')} 模板</span>
                  {fsChip && <span className={`lvgl-pill ${fsEnabled ? 'ok' : 'muted'}`}>{fsChip}</span>}
                </>
              )}
            </div>
            <p className="lvgl-page-desc">{pageMeta?.desc}</p>
            <div className="lvgl-toolbar">
              {isDirs ? (
                <>
                  <div className="lvgl-seg">
                    <button type="button" className={!selectedDirs.length ? 'on' : ''} onClick={() => applyDirPreset('recommend')}>推荐</button>
                    <button type="button" className={optionalDirs.length > 0 && selectedDirs.length === optionalDirs.length ? 'on' : ''} onClick={() => applyDirPreset('full')}>完整</button>
                  </div>
                  <span className="lvgl-hint-text">按已安装包枚举，只有勾选的目录会复制</span>
                  <div className="lvgl-toolbar-right">
                    <button type="button" className="link-btn" onClick={() => onChange({ dirs: optionalDirs.map((entry) => entry.path) })}>全选可用</button>
                    <button type="button" className="link-btn" onClick={() => onChange({ dirs: [] })}>全部清空</button>
                  </div>
                </>
              ) : (
                <>
                  <label className="lvgl-search">
                    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                      <circle cx="11" cy="11" r="7" />
                      <path d="m20 20-3.5-3.5" />
                    </svg>
                    <input
                      ref={searchRef}
                      value={query}
                      placeholder="搜索参数名或中文说明，例如 内存、DMA2D、LV_LOG"
                      onChange={(event) => setQuery(event.target.value)}
                    />
                    <span className="lvgl-kbd">/</span>
                  </label>
                  <div className="lvgl-seg">
                    <button type="button" className={scope === 'all' ? 'on' : ''} onClick={() => setScope('all')}>全部</button>
                    <button type="button" className={scope === 'mcu' ? 'on' : ''} onClick={() => setScope('mcu')}>仅本芯片可用</button>
                  </div>
                  <div className="lvgl-toolbar-right">
                    <button
                      type="button"
                      className="link-btn"
                      onClick={() => {
                        const next = { ...options };
                        for (const prop of pageProps) delete next[prop.n];
                        onChange({ options: next });
                      }}
                    >
                      恢复本页默认
                    </button>
                  </div>
                </>
              )}
            </div>
          </header>

          <div className={`lvgl-page-body ${isDirs ? 'dir-mode' : ''}`} ref={bodyRef}>
            {isDirs ? (
              <div className="lvgl-dir-layout">
                <div className="lvgl-dir-tree">
                  <div className="lvgl-dir-toolbar">
                    <span className="lvgl-hint-text">
                      目录来源 <b>{`packages/middleware/lvgl-${version.replace(/^v/, '')}`}</b>
                    </span>
                    <span className="lvgl-pill muted">{startDirs.length + (dirsResult?.rootFiles?.length ?? 0)} 项</span>
                    {dirsResult?.error && <span className="lvgl-pill warn">{dirsResult.error}</span>}
                  </div>
                  {dirsLoading && <div className="lvgl-empty">正在读取已安装的 LVGL 目录…</div>}
                  {!dirsLoading && dirsResult && !dirsResult.ok && (
                    <div className="lvgl-empty">{dirsResult.error ?? '未找到该版本的目录'}</div>
                  )}
                  {!dirsLoading && dirsResult?.ok && (
                    <>
                      <div className="lvgl-dir-required">
                        <div className="lvgl-dir-required-head">
                          <span className="lvgl-req-title">必需目录</span>
                          <span className="lvgl-hint-text">运行时必需，已自动勾选，不能取消</span>
                          <span className="lvgl-dir-count">
                            {requiredDirs.length} 个 · {formatBytes(requiredDirs.reduce((sum, entry) => sum + entry.sizeBytes, 0))}
                          </span>
                        </div>
                        <div className="lvgl-req-chips">
                          {requiredDirs.map((entry) => (
                            <span key={entry.path} className="lvgl-req-chip" title={entry.desc}>
                              <i>✓</i>
                              {entry.path}
                            </span>
                          ))}
                          {(dirsResult.rootFiles?.length ?? 0) > 0 && (
                            <span className="lvgl-req-chip files" title="包根目录下的 lvgl.h、lv_version.h 等文件随工程一起复制">
                              <i>✓</i>
                              根目录 {dirsResult.rootFiles!.length} 个文件
                            </span>
                          )}
                        </div>
                      </div>
                      {DIR_GROUPS.filter((group) => group.id !== 'core').map((group) => {
                        const items = optionalDirs.filter((entry) => dirGroupOf(entry) === group.id);
                        if (!items.length) return null;
                        const selected = items.filter((entry) => selectedSet.has(entry.path)).length;
                        return (
                          <div key={group.id} className="lvgl-dir-group">
                            <div className="lvgl-dir-group-head">
                              <span>{group.name}</span>
                              <span className="lvgl-hint-text">{group.desc}</span>
                              <span className="lvgl-dir-count">{selected} / {items.length}</span>
                            </div>
                            {items.map((entry) => (
                              <label key={entry.path} className="lvgl-dir-row">
                                <input
                                  type="checkbox"
                                  checked={selectedSet.has(entry.path)}
                                  onChange={(event) => toggleDir(entry.path, event.target.checked)}
                                />
                                <span className="path" title={entry.desc}>{entry.path}</span>
                                <span className="size">{formatBytes(entry.sizeBytes)}</span>
                                <span className="flags">
                                  {entry.tag && <span className={`lvgl-dir-flag ${entry.tag === '仅测试' ? 'test' : 'host'}`}>{entry.tag}</span>}
                                </span>
                              </label>
                            ))}
                          </div>
                        );
                      })}
                    </>
                  )}
                </div>

                <aside className="lvgl-dir-side">
                  <div className="lvgl-side-card">
                    <div className="lvgl-side-title">生成摘要</div>
                    <div className="lvgl-big-num">
                      {chosenDirs.length}
                      <small>/ {startDirs.length} 个目录{dirsResult?.rootFiles?.length ? ` + ${dirsResult.rootFiles.length} 文件` : ''}</small>
                    </div>
                    <div className="lvgl-side-kv"><span>复制体积</span><b>{formatBytes(chosenBytes)}</b></div>
                    <div className="lvgl-side-kv"><span>目标芯片</span><b>{familyName}</b></div>
                    <div className="lvgl-side-kv"><span>生成到</span><b>Middlewares/LVGL</b></div>
                    <div className="lvgl-side-kv"><span>根目录文件</span><b>{dirsResult?.rootFiles?.length ?? 0} 个（始终复制）</b></div>
                    <div className="lvgl-side-note">生成时只复制勾选的目录；未勾选的源码不会出现在工程里，也不会参与编译。最终生成在「代码生成」界面执行。</div>
                  </div>
                </aside>
              </div>
            ) : query.trim() ? (
              <div className="lvgl-search-results">
                <p className="lvgl-search-summary">
                  在 {version} 的 <b>{props.length}</b> 项参数中找到 <b>{searchHits.length}</b> 项
                </p>
                {searchGroups.map(([groupId, items]) => (
                  <div key={groupId} className="lvgl-result-group">
                    <div className="lvgl-result-head">
                      {PAGE_BY_ID[groupId]?.name ?? groupId}
                      <span>{items.length} 项命中</span>
                    </div>
                    {items.slice(0, 30).map((prop) => (
                      <div key={prop.n} className="lvgl-result-row">
                        <span className="macro">{prop.n}</span>
                        <span className="desc" title={prop.tip}>{prop.tip}</span>
                        <button
                          type="button"
                          className="go"
                          onClick={() => {
                            setPage(prop.p);
                            setQuery('');
                            setFocusMacro(prop.n);
                          }}
                        >
                          定位
                        </button>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            ) : (
              <div className="lvgl-cards">
                <div className="lvgl-cards-col">
                  {cards.left.map(([card, items]) => (
                    <PropCard
                      key={card}
                      card={card}
                      props={items}
                      values={values}
                      family={familyName}
                      options={options}
                      onSet={setOption}
                    />
                  ))}
                </div>
                <div className="lvgl-cards-col">
                  {cards.right.map(([card, items]) => (
                    <PropCard
                      key={card}
                      card={card}
                      props={items}
                      values={values}
                      family={familyName}
                      options={options}
                      onSet={setOption}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>

          <footer className="lvgl-foot">
            <div className="lvgl-foot-stats">
              {isDirs ? (
                <>
                  <span><b>{chosenDirs.length}</b> 个目录</span>
                  <span className="lvgl-dot" />
                  <span>预计 <b>{formatBytes(chosenBytes)}</b></span>
                  <span className="lvgl-dot" />
                  <span>只复制勾选内容</span>
                </>
              ) : (
                <>
                  <span>{version}</span>
                  <span className="lvgl-dot" />
                  <span>共 <b>{props.length}</b> 项，本页 <b>{pageCount}</b> 项</span>
                  <span className="lvgl-dot" />
                  <span>已修改 <b>{modifiedCount}</b> 项</span>
                  <span className="lvgl-dot" />
                  <span>配置自动保存，生成在「代码生成」界面执行</span>
                </>
              )}
            </div>
            <div className="lvgl-foot-actions">
              {isDirs ? (
                <button type="button" className="btn" onClick={() => applyDirPreset('recommend')}>恢复推荐</button>
              ) : (
                <>
                  <button type="button" className="btn" onClick={() => onChange({ options: {} })}>全部恢复默认</button>
                  <button type="button" className="btn primary" onClick={() => setDrawer((current) => ({ ...current, open: true }))}>
                    查看 lv_conf.h
                  </button>
                </>
              )}
            </div>
          </footer>
        </section>
      </div>

      {drawer.open && (
        <div
          className="lvgl-drawer-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setDrawer((current) => ({ ...current, open: false }));
          }}
        >
          <aside className="lvgl-drawer">
            <header className="lvgl-drawer-head">
              <div>
                <strong>lv_conf.h</strong>
                <span className="lvgl-pill info">{version}</span>
                <span className="lvgl-hint-text">
                  基于 lv_conf_template.h · {props.length} 项可配置 · {modifiedCount} 项已修改
                </span>
              </div>
              <button type="button" className="icon-btn" onClick={() => setDrawer((current) => ({ ...current, open: false }))}>×</button>
            </header>
            <div className="lvgl-drawer-toolbar">
              <div className="lvgl-seg">
                <button
                  type="button"
                  className={!drawer.onlyModified ? 'on' : ''}
                  onClick={() => setDrawer((current) => ({ ...current, onlyModified: false }))}
                >
                  全部
                </button>
                <button
                  type="button"
                  className={drawer.onlyModified ? 'on' : ''}
                  onClick={() => setDrawer((current) => ({ ...current, onlyModified: true }))}
                >
                  仅已修改
                </button>
              </div>
              <label className="lvgl-check">
                <input
                  type="checkbox"
                  checked={drawer.hideComments}
                  onChange={(event) => setDrawer((current) => ({ ...current, hideComments: event.target.checked }))}
                />
                隐藏注释
              </label>
              <span className="lvgl-hint-text">{drawerLines.length} 行</span>
              <div className="lvgl-toolbar-right">
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => {
                    if (navigator.clipboard?.writeText) void navigator.clipboard.writeText(confText);
                  }}
                >
                  复制全文
                </button>
              </div>
            </div>
            <div className="lvgl-drawer-body">
              {drawerLines.length === 0 && <div className="lvgl-empty">没有可显示的内容</div>}
              {drawerLines.map((line, index) => (
                <div
                  key={index}
                  className={`lvgl-conf-line ${line.kind} ${line.modified ? 'modified' : ''}`}
                  title={line.tip}
                >
                  {line.text === '' ? '\u00a0' : line.text}
                </div>
              ))}
            </div>
            <footer className="lvgl-drawer-foot">
              <span className="lvgl-hint-text">配置随工程保存，最终在「代码生成」界面生成</span>
              <button type="button" className="btn primary" onClick={() => setDrawer((current) => ({ ...current, open: false }))}>
                完成
              </button>
            </footer>
          </aside>
        </div>
      )}
    </div>
  );
}
