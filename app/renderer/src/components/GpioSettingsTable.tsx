import { exitMotion } from '../transitions';
import { useEffect, useState } from 'react';
import type { GuiPin } from '../../../shared/types';
import Dropdown from './Dropdown';

interface Props {
  pins: GuiPin[];
  family: string;
  onPinConfig: (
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
  ) => void;
  onLabel: (pin: string, label: string) => void;
}

const SPEEDS_F4 = [
  { value: 'low', label: 'Low (2 MHz)' },
  { value: 'medium', label: 'Medium (25 MHz)' },
  { value: 'high', label: 'High (50 MHz)' },
  { value: 'veryhigh', label: 'Very High (100 MHz)' },
];

const SPEEDS_F1 = [
  { value: 'low', label: 'Low (2 MHz)' },
  { value: 'medium', label: 'Medium (10 MHz)' },
  { value: 'high', label: 'High (50 MHz)' },
];

const speedOptions = (family: string) =>
  family.startsWith('STM32F1') || family.startsWith('STM32F0') ? SPEEDS_F1 : SPEEDS_F4;

const PULLS = [
  { value: 'none', label: 'No pull-up and no pull-down' },
  { value: 'up', label: 'Pull-up' },
  { value: 'down', label: 'Pull-down' },
];

const GROUPS = [
  { value: 'group', label: 'Group By Peripherals' },
  { value: 'expand', label: 'Expand Peripherals' },
  { value: 'all', label: 'Show All' },
];

const speedLabel = (value: string | undefined, family: string) => {
  const fallback = family.startsWith('STM32F1') || family.startsWith('STM32F0') ? 'high' : 'veryhigh';
  return speedOptions(family).find((speed) => speed.value === (value ?? fallback))?.label ??
    speedOptions(family)[speedOptions(family).length - 1]!.label;
};

const pullLabel = (value?: string) =>
  PULLS.find((pull) => pull.value === (value ?? 'none'))?.label ??
  'No pull-up and no pull-down';

const modeLabel = (pin: GuiPin) => {
  if (pin.extiLine) {
    const edge =
      pin.extiEdge === 'falling'
        ? 'Falling'
        : pin.extiEdge === 'both'
          ? 'Rising/Falling'
          : 'Rising';
    return `${pin.extiMode === 'event' ? 'External Event' : 'External Interrupt'} Mode with ${edge} edge trigger detection`;
  }
  if (pin.mode === 'af') {
    const af = pin.af ? ` · ${pin.af}` : '';
    return pin.otype === 'opendrain'
      ? `Alternate Function Open Drain${af}`
      : `Alternate Function Push Pull${af}`;
  }
  if (pin.mode === 'gpio-out') {
    return pin.otype === 'opendrain' ? 'Output Open Drain' : 'Output Push Pull';
  }
  if (pin.mode === 'gpio-in') return 'Input';
  if (pin.mode === 'analog') return 'Analog';
  return 'Reset_State';
};

const levelLabel = (pin: GuiPin) =>
  pin.mode === 'gpio-out' ? (pin.init === 'low' ? 'Low' : 'High') : 'n/a';

const groupName = (pin: GuiPin) => {
  if (!pin.signal) return 'Unassigned';
  if (pin.signal.startsWith('GPIO_')) return 'GPIO';
  return pin.signal.split('_')[0] ?? 'Other';
};

export default function GpioSettingsTable({ pins, family, onPinConfig, onLabel }: Props) {
  const [selectedName, setSelectedName] = useState<string | null>(null);
  const [groupMode, setGroupMode] = useState('group');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const selected = pins.find((pin) => pin.name === selectedName) ?? null;

  const grouped = new Map<string, GuiPin[]>();
  for (const pin of pins) {
    const key = groupName(pin);
    grouped.set(key, [...(grouped.get(key) ?? []), pin]);
  }
  const groups = [...grouped.entries()].map(([name, items]) => ({ name, items }));

  useEffect(() => {
    if (expanded.size > 0) return;
    setExpanded(new Set(groups.map((group) => group.name)));
  }, [pins.length]);

  const renderRow = (pin: GuiPin) => (
    <div className="gpio-row gpio-row-8" key={pin.name} onClick={() => setSelectedName(pin.name)}>
      <span>{pin.name}</span>
      <span>{pin.signal ?? 'Reset_State'}</span>
      <span>{levelLabel(pin)}</span>
      <span>{modeLabel(pin)}</span>
      <span>{pin.mode === 'analog' ? 'n/a' : pullLabel(pin.pull)}</span>
      <span>{pin.mode === 'analog' ? 'n/a' : speedLabel(pin.speed, family)}</span>
      <span>{pin.label ?? ''}</span>
      <span className="gpio-modified">{pin.signal ? '☑' : ''}</span>
    </div>
  );

  return (
    <>
      <div className="gpio-toolbar">
        <Dropdown value={groupMode} options={GROUPS} onChange={setGroupMode} />
        <span className="hint">{pins.length} pins</span>
      </div>

      <div className="gpio-table wide">
        <div className="gpio-head gpio-head-8">
          <span>Pin Name</span>
          <span>Signal on Pin</span>
          <span>GPIO output level</span>
          <span>GPIO mode</span>
          <span>GPIO Pull-up/Pull-down</span>
          <span>Maximum output speed</span>
          <span>User Label</span>
          <span>Modified</span>
        </div>

        {groupMode === 'all' ? (
          pins.map(renderRow)
        ) : (
          groups.map((group) => {
            const open = groupMode === 'expand' || expanded.has(group.name);
            return (
              <div className="gpio-group" key={group.name}>
                <button
                  className="gpio-group-head"
                  onClick={() => {
                    setExpanded((prev) => {
                      const next = new Set(prev);
                      if (next.has(group.name)) next.delete(group.name);
                      else next.add(group.name);
                      return next;
                    });
                  }}
                >
                  <span className={`caret ${open ? 'open' : ''}`}>›</span>
                  {group.name}
                  <span className="tree-count">{group.items.length}</span>
                </button>
                {open && group.items.map(renderRow)}
              </div>
            );
          })
        )}
      </div>

      {selected && (
        <div ref={exitMotion} className="pin-dialog-overlay">
          <div className="pin-dialog">
            <header className="pin-dialog-head">
              <strong>{selected.name}</strong>
              <button className="icon-btn" onClick={() => setSelectedName(null)} title="关闭">
                <svg width="14" height="14" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </header>

            <div className="pin-dialog-body">
              <div className="uart-row">
                <span className="uart-label">GPIO output level</span>
                <div className="uart-control">
                  {selected.mode === 'gpio-out' ? (
                    <Dropdown
                      value={selected.init ?? 'high'}
                      options={[
                        { value: 'high', label: 'High' },
                        { value: 'low', label: 'Low' },
                      ]}
                      context="gpio-level"
                      onChange={(value) =>
                        onPinConfig(selected.name, { init: value as 'high' | 'low' })
                      }
                    />
                  ) : (
                    <span className="hint">n/a</span>
                  )}
                </div>
              </div>

              <div className="uart-row">
                <span className="uart-label">GPIO mode</span>
                <div className="uart-control">
                  {selected.extiLine ? (
                    <Dropdown
                      value={`${selected.extiMode ?? 'interrupt'}:${selected.extiEdge ?? 'rising'}`}
                      options={[
                        { value: 'interrupt:rising', label: 'External Interrupt Mode with Rising edge trigger detection' },
                        { value: 'interrupt:falling', label: 'External Interrupt Mode with Falling edge trigger detection' },
                        { value: 'interrupt:both', label: 'External Interrupt Mode with Rising/Falling edge trigger detection' },
                        { value: 'event:rising', label: 'External Event Mode with Rising edge trigger detection' },
                        { value: 'event:falling', label: 'External Event Mode with Falling edge trigger detection' },
                        { value: 'event:both', label: 'External Event Mode with Rising/Falling edge trigger detection' },
                      ]}
                      onChange={(value) => {
                        const [extiMode, extiEdge] = value.split(':');
                        onPinConfig(selected.name, {
                          extiMode: extiMode as 'interrupt' | 'event',
                          extiEdge: extiEdge as 'rising' | 'falling' | 'both',
                        });
                      }}
                    />
                  ) : selected.mode === 'af' ? (
                    <Dropdown
                      value={selected.otype ?? 'pushpull'}
                      options={[
                        { value: 'pushpull', label: 'Alternate Function Push Pull' },
                        { value: 'opendrain', label: 'Alternate Function Open Drain' },
                      ]}
                      onChange={(value) =>
                        onPinConfig(selected.name, { otype: value as 'pushpull' | 'opendrain' })
                      }
                    />
                  ) : selected.mode === 'gpio-out' ? (
                    <Dropdown
                      value={selected.otype ?? 'pushpull'}
                      options={[
                        { value: 'pushpull', label: 'Output Push Pull' },
                        { value: 'opendrain', label: 'Output Open Drain' },
                      ]}
                      onChange={(value) =>
                        onPinConfig(selected.name, { otype: value as 'pushpull' | 'opendrain' })
                      }
                    />
                  ) : (
                    <span className="hint">{modeLabel(selected)}</span>
                  )}
                </div>
              </div>

              <div className="uart-row">
                <span className="uart-label">5V Tolerant</span>
                <div className="uart-control">
                  <span className="hint">{selected.ft === true ? 'Yes' : selected.ft === false ? 'No' : 'Unknown'}</span>
                </div>
              </div>

              {selected.mode !== 'analog' && <div className="uart-row">
                <span className="uart-label">GPIO Pull-up/Pull-down</span>
                <div className="uart-control">
                  <Dropdown
                    value={selected.pull ?? 'none'}
                    options={PULLS}
                    onChange={(value) =>
                      onPinConfig(selected.name, { pull: value as 'none' | 'up' | 'down' })
                    }
                  />
                </div>
              </div>}

              {selected.mode !== 'analog' && <div className="uart-row">
                <span className="uart-label">Maximum output speed</span>
                <div className="uart-control">
                  <Dropdown
                    value={selected.speed ?? (family.startsWith('STM32F1') || family.startsWith('STM32F0') ? 'high' : 'veryhigh')}
                    options={speedOptions(family)}
                    context="gpio-speed"
                    onChange={(value) =>
                      onPinConfig(selected.name, {
                        speed: value as 'low' | 'medium' | 'high' | 'veryhigh',
                      })
                    }
                  />
                </div>
              </div>}

              <div className="uart-row">
                <span className="uart-label">User Label</span>
                <div className="uart-control">
                  <input
                    type="text"
                    key={selected.name}
                    defaultValue={selected.label ?? ''}
                    onBlur={(e) => onLabel(selected.name, e.target.value.trim())}
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
