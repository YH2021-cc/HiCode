import { useState, type ReactNode } from 'react';
import type { GuiState, RccConfig } from '../../../shared/types';
import { f1Profile } from '../../../../src/solver/f1Profile';
import './F1Rcc.css';

type Props = { state: GuiState; onRcc: (patch: Partial<RccConfig>) => Promise<void> };
const modes = { off: 'Disabled', bypass: 'BYPASS Clock Source', on: 'Crystal/Ceramic Resonator' };
const tabs = ['Parameter Settings', 'NVIC Settings', 'GPIO Settings'];

export function F1Rcc(props: Props) {
  const [tab, setTab] = useState(0);
  return f1RccView(props,tab,setTab);
}

export function f1RccView({ state, onRcc }: Props,tab:number,setTab:(value:number)=>void) {
  const { rcc: r, clock, nvic, pins, project, objectConfigs } = state;
  const { value, cl } = f1Profile(project.deviceName);
  const rtc = objectConfigs.RTC;
  const rtcSource = rtc?.mode ? (rtc.params?.clockSource ?? 'lse') : '';
  const hasLse = pins.some((p) => p.candidates.includes('RCC_OSC32_IN'));
  const lse = hasLse && (r.lse || rtcSource === 'lse');
  const group = nvic.priorityGroup;
  const latency = clock.flashLatency;
  const prefetchLocked = clock.ahbDiv !== 1;
  const lines = ['OSC_IN', 'OSC_OUT', 'OSC32_IN', 'OSC32_OUT', 'MCO'].filter((k) =>
    k === 'MCO' ? r.mco !== 'none' : k.startsWith('OSC32') ? lse : r.hse !== 'off',
  );
  const row = (name: string, field: ReactNode, hint?: string) => (
    <label className="rcc-field">
      <span>
        {name}
        {hint && <small>{hint}</small>}
      </span>
      {field}
    </label>
  );
  const select = (
    v: string,
    options: Record<string, string>,
    save: (v: string) => void,
    disabled = false,
    noOff = false,
  ) => (
    <select value={v} disabled={disabled} onChange={(e) => save(e.target.value)}>
      {Object.entries(options).map(([key, label]) => (
        <option key={key} value={key} disabled={key === 'off' && noOff}>
          {label}
        </option>
      ))}
    </select>
  );
  const toggle = (checked: boolean, save: (v: boolean) => void, disabled = false) => (
    <select value={checked ? '1' : '0'} disabled={disabled} onChange={(e) => save(e.target.value === '1')}>
      <option value="0">Disabled</option>
      <option value="1">Enabled</option>
    </select>
  );
  const number = (
    key: 'hseTimeoutMs' | 'lseTimeoutMs' | 'hsiTrim' | 'vdd' | 'irqPreempt' | 'irqSub',
    fallback: number,
    min: number,
    max: number,
    disabled = false,
  ) => {
    const current = Math.min(r[key] ?? fallback, max);
    return (
      <input
        type="number"
        key={key + current}
        min={min}
        max={max}
        step={key === 'vdd' ? 0.001 : 1}
        required
        defaultValue={current}
        disabled={disabled || min === max}
        title={min + ' – ' + max}
        onKeyDown={(e) => {
          if (e.key === 'Escape') e.currentTarget.value = String(current);
          if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
        }}
        onBlur={(e) => {
          const el = e.currentTarget;
          if (!el.checkValidity()) {
            el.value = String(current);
            return;
          }
          if (el.valueAsNumber !== current) void onRcc({ [key]: el.valueAsNumber });
        }}
      />
    );
  };
  return (
    <div className="f1-rcc">
      <h3>Clock Sources &amp; Outputs</h3>
      <section>
        {row(
          'High Speed Clock (HSE)',
          select(r.hse, modes, (hse) => void onRcc({ hse: hse as RccConfig['hse'] }), false, rtcSource === 'hse'),
          rtcSource === 'hse'
            ? 'RTC 正在使用 HSE / 128'
            : r.hse !== 'off'
              ? '禁用时系统时钟将切换至 HSI'
              : undefined,
        )}
        {row(
          'Low Speed Clock (LSE)',
          select(
            !lse ? 'off' : r.lseBypass ? 'bypass' : 'on',
            modes,
            (v) => void onRcc({ lse: v !== 'off', lseBypass: v === 'bypass' }),
            !hasLse && !r.lse,
            rtcSource === 'lse' && hasLse,
          ),
          !hasLse ? '当前封装没有 OSC32 引脚' : rtcSource === 'lse' ? 'RTC 正在使用 LSE' : undefined,
        )}
        {row(
          'Master Clock Output',
          toggle(r.mco !== 'none', (v) => void onRcc({ mco: v ? 'hsi' : 'none' })),
          r.mco !== 'none' ? 'PA8 · 输出源在时钟树中选择' : undefined,
        )}
        {row(
          'Clock Security System (CSS)',
          toggle(r.css, (v) => void onRcc({ css: v }), r.hse === 'off'),
        )}
      </section>
      <h3>Configuration</h3>
      <nav>
        {tabs.map((t, i) => (
          <button key={t} type="button" aria-pressed={tab === i} onClick={() => setTab(i)}>
            {t}
          </button>
        ))}
      </nav>
      {tab === 0 && (
        <section>
          <details open>
            <summary>RCC Parameters</summary>
            {row('HSE Startup Timeout (ms)', number('hseTimeoutMs', 100, 1, 4294967295))}
            {row('LSE Startup Timeout (ms)', number('lseTimeoutMs', 5000, 1, 4294967295))}
            {row('HSI Calibration Value', number('hsiTrim', 16, 0, 31))}
          </details>
          <details open>
            <summary>System Parameters</summary>
            {row('VDD voltage (V)', number('vdd', 3.3, 2, 3.6))}
            {row(
              'Flash Latency (WS)',
              <output>
                {latency} WS ({latency + 1} CPU cycle{latency ? 's' : ''})
              </output>,
            )}
            {cl && row('Instruction Cache', <output>Not supported on F1</output>)}
            {!value &&
              row(
                'Prefetch Buffer',
                select(
                  prefetchLocked || r.prefetch !== false ? '1' : '0',
                  { '1': 'Enabled', '0': 'Disabled' },
                  (v) => void onRcc({ prefetch: v === '1' }),
                  prefetchLocked,
                ),
                prefetchLocked ? 'AHB 分频不为 1 时必须启用' : undefined,
              )}
            {cl && row('Data Cache', <output>Not supported on F1</output>)}
          </details>
          <details open>
            <summary>SPL Extensions</summary>

            {row(
              'Low Speed Internal (LSI)',
              toggle(!!r.lsi, (v) => void onRcc({ lsi: v })),
              '单独启动 LSI，RTC 和 IWDG 仍按需启动',
            )}
          </details>
        </section>
      )}
      {tab === 1 && (
        <section>
          <div className="rcc-strip">NVIC Interrupt Table · Priority Group {group}</div>
          {row(
            'RCC global interrupt',
            toggle(!!r.irqEnabled, (v) => void onRcc({ irqEnabled: v })),
          )}
          {row('Preemption Priority', number('irqPreempt', 0, 0, 2 ** group - 1, !r.irqEnabled))}
          {row('Sub Priority', number('irqSub', 0, 0, 2 ** (4 - group) - 1, !r.irqEnabled))}
        </section>
      )}
      {tab === 2 && (
        <section>
          <div className="rcc-strip">GPIO Settings · {lines.length}</div>
          {lines.map((k) => {
            const signal = 'RCC_' + k;
            const pin = pins.find((p) => p.signal === signal) ?? pins.find((p) => p.candidates.includes(signal));
            const conflict = pin?.signal && pin.signal !== signal;
            return (
              <div className="rcc-pin" key={k}>
                <b>{pin?.name ?? k}</b>
                <span>{signal}</span>
                <span className={conflict ? 'rcc-conflict' : ''}>
                  {conflict ? 'In use · ' + pin.signal : k === 'MCO' ? 'Alternate Function' : 'System'}
                </span>
              </div>
            );
          })}
          {!lines.length && <p>No GPIO pins in use.</p>}
          {r.mco !== 'none' && (
            <>
              {row(
                'GPIO mode',
                select(
                  r.mcoOpenDrain ? 'od' : 'pp',
                  { pp: 'Alternate Function Push Pull', od: 'Alternate Function Open Drain' },
                  (v) => void onRcc({ mcoOpenDrain: v === 'od' }),
                ),
              )}
              {row(
                'Maximum output speed',
                select(
                  String(r.mcoSpeed ?? 50),
                  { '2': 'Low · 2 MHz', '10': 'Medium · 10 MHz', '50': 'High · 50 MHz' },
                  (v) => void onRcc({ mcoSpeed: Number(v) as RccConfig['mcoSpeed'] }),
                ),
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
}
