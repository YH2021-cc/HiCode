import { exitMotion } from '../transitions';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { optionTip } from '../propertyTips';

export interface DropdownOption {
  value: string;
  label: string;
  description?: string;
}

interface Props {
  value: string;
  options: DropdownOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  size?: 'sm' | 'md';
  context?: string;
}

export default function Dropdown({ value, options, onChange, disabled, size = 'md', context = '' }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [autoContext, setAutoContext] = useState('');
  const activeContext = context || autoContext;
  const [pos, setPos] = useState({ left: 0, top: 0, width: 0, maxHeight: 320 });
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuRef = useCallback((node: HTMLDivElement | null) => {
    menu.current = node;
    const exit = exitMotion(node);
    return () => { exit?.(); menu.current = null; };
  }, []);
  const searchable = options.length > 12;
  const described = options.some((option) => Boolean(option.description ?? optionTip(option.label, activeContext)));

  const filtered = useMemo(() => {
    if (!query.trim()) return options;
    const q = query.trim().toLowerCase();
    return options.filter((option) => {
      const text = `${option.label} ${option.description ?? optionTip(option.label, activeContext)}`.toLowerCase();
      return text.includes(q);
    });
  }, [options, query, activeContext]);

  const toggle = () => {
    if (disabled) return;
    if (!open && trigger.current) {
      const row = trigger.current.closest('.watchdog-row, .dma-settings-row, .dma-field');
      const label =
        row?.querySelector('.uart-label, .dma-field-label, .dma-settings-row > span, .dma-check > span')?.textContent?.trim() ?? '';
      setAutoContext(label);
      const rect = trigger.current.getBoundingClientRect();
      const width = Math.max(rect.width, described ? 360 : size === 'sm' ? 90 : 180);
      setPos({
        left: Math.min(rect.left, window.innerWidth - width - 8),
        top: rect.bottom + 4,
        width,
        maxHeight: 320,
      });
      setQuery('');
    }
    setOpen((v) => !v);
  };

  useLayoutEffect(() => {
    if (!open || !menu.current || !trigger.current) return;
    const rect = trigger.current.getBoundingClientRect();
    const itemHeight = size === 'sm' ? 30 : described ? 46 : 40;
    const estimated = Math.min(
      320,
      12 + (searchable ? 40 : 0) + Math.max(filtered.length, 1) * itemHeight,
    );
    const natural = Math.max(estimated, menu.current.scrollHeight || 0);
    const width = Math.max(rect.width, described ? 360 : size === 'sm' ? 90 : 180);
    const below = window.innerHeight - rect.bottom - 8;
    const above = rect.top - 8;
    const openUp = below < Math.min(natural, 300) && above > below;
    const available = Math.max(80, openUp ? above : below);
    const height = Math.min(natural, available, 320);
    menu.current.dataset.up = String(openUp);
    const top = openUp
      ? Math.max(8, rect.top - height - 4)
      : Math.min(rect.bottom + 4, window.innerHeight - height - 8);
    setPos({
      left: Math.min(Math.max(8, rect.left), window.innerWidth - width - 8),
      top,
      width,
      maxHeight: height,
    });
  }, [open, filtered.length, size, searchable]);

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (root.current?.contains(target) || menu.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    const onScroll = (event: Event) => {
      if (menu.current?.contains(event.target as Node)) return;
      setOpen(false);
    };
    const onResize = () => setOpen(false);
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open]);

  useEffect(() => {
    if (!open || !menu.current) return;
    const active = menu.current.querySelector('.dropdown-item.active');
    active?.scrollIntoView({ block: 'nearest' });
  }, [open]);

  const current = options.find((option) => option.value === value) ?? options[0];

  return (
    <div className={`dropdown ${size} ${disabled ? 'disabled' : ''}`} ref={root}>
      <button
        type="button"
        ref={trigger}
        className={`dropdown-trigger ${open ? 'open' : ''}`}
        disabled={disabled}
        aria-expanded={open}
        onKeyDown={event => {
          if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
          event.preventDefault();
          if (!open) toggle();
          requestAnimationFrame(() => {
            const list = menu.current;
            (list?.querySelector<HTMLButtonElement>('.dropdown-item.active') ??
              list?.querySelector<HTMLButtonElement>('.dropdown-item'))?.focus();
          });
        }}
        onClick={toggle}
      >
        <span>{current?.label ?? value}</span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>

      {open &&
        createPortal(
          <div
            ref={menuRef}
            onKeyDown={event => {
              if (event.key === 'Escape') trigger.current?.focus();
              if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
              const items = Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('.dropdown-item') ?? []);
              if (!items.length) return;
              event.preventDefault();
              const idx = items.indexOf(document.activeElement as HTMLButtonElement);
              const next = event.key === 'ArrowDown' ? idx + 1 : (idx < 0 ? items.length : idx) - 1;
              items[(next + items.length) % items.length]?.focus();
            }}
            className={`dropdown-menu portal ${size}`}
            style={{ left: pos.left, top: pos.top, width: pos.width, maxHeight: pos.maxHeight }}
          >
            {searchable && (
              <input
                className="dropdown-search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索…"
                autoFocus
              />
            )}
            <div className="dropdown-list">
              {filtered.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className={`dropdown-item ${option.value === value ? 'active' : ''}`}
                  onClick={() => {
                    trigger.current?.focus({preventScroll:true});
                    onChange(option.value);
                    setOpen(false);
                  }}
                >
                  <span className="dd-label">{option.label}</span>
                  {pos.width >= 300 && (option.description ?? optionTip(option.label, activeContext)) && (
                    <small className="dd-desc">{option.description ?? optionTip(option.label, activeContext)}</small>
                  )}
                </button>
              ))}
              {filtered.length === 0 && <p className="dropdown-empty">无匹配项</p>}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
