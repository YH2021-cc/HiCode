import { useEffect, useMemo, useState } from 'react';
import type { ClockOverrides, GuiState, RccConfig } from '../../../shared/types';
import Dropdown from './Dropdown';
import ClockTreeView from './ClockTreeView';
import PeripheralClocks from './PeripheralClocks';

interface Props {
  state: GuiState;
  onRcc: (patch: Partial<RccConfig>) => Promise<void>;
  onClock: (overrides: ClockOverrides) => Promise<void>;
  onHse: (freqHz: number) => Promise<void>;
}

const MHz = (hz: number) => `${(hz / 1_000_000).toFixed(hz % 1_000_000 === 0 ? 0 : 2)} MHz`;
const KHZ = (hz: number) => `${(hz / 1_000).toFixed(2)} kHz`;

export default function ClockConfig({ state, onRcc, onClock, onHse }: Props) {
  const clock = state.clock;
  const limits = state.clockLimits;
  const o = state.clockOverrides;
  const isConnectivity = /^STM32F10[57]/.test(state.project.deviceName);
  const isF0 = state.project.family.startsWith('STM32F0');
  const hasHsi48 = isF0 && /^STM32F0(71|72|78|91|98)/.test(state.project.deviceName);
  const hasUsb = state.peripherals.some((item) => item.instance === 'USB' || item.instance === 'USB_OTG_FS');
  const usbSource = String(o.usbSource ?? 'pll');
  const source = String(o.source ?? clock.source ?? 'HSE');
  const xtpre = Number(o.xtpre ?? clock.xtpre ?? 1);
  const rawHse = source === 'HSE' ? clock.inputHz * xtpre : 8_000_000;
  const [hseText, setHseText] = useState((rawHse / 1_000_000).toFixed(2));
  const [clockView, setClockView] = useState<'tree' | 'peripheral'>('tree');
  useEffect(() => setHseText((rawHse / 1_000_000).toFixed(2)), [rawHse]);

  const pllInput = source === 'HSI' ? 4_000_000 : rawHse / xtpre;
  const mulOptions = useMemo(() => {
    const values = Array.from({ length: 15 }, (_, i) => i + 2).filter((n) => pllInput * n <= limits.sysclk + 1);
    if (!values.includes(Math.round(clock.pllN))) values.push(Math.round(clock.pllN));
    return [...new Set(values)].sort((a, b) => a - b);
  }, [pllInput, limits.sysclk, clock.pllN]);
  const ahbOptions = [1, 2, 4, 8, 16, 64, 128, 256, 512].filter((d) => clock.sysclk / d <= limits.hclk + 1);
  const apb1Options = [1, 2, 4, 8, 16].filter((d) => clock.hclk / d <= limits.pclk1 + 1);
  const apb2Options = [1, 2, 4, 8, 16].filter((d) => clock.hclk / d <= limits.pclk2 + 1);

  const set = (patch: ClockOverrides) => onClock({ ...o, ...patch });
  const numOptions = (values: number[]) => values.map((value) => ({ value: String(value), label: `/ ${value}` }));
  const defaultAdcDiv = state.project.family.startsWith('STM32F1') ? 6 : 4;
  const adcHz = clock.pclk2 / Number(o.adcDiv ?? defaultAdcDiv);
  const adcMax = state.project.family.startsWith('STM32F1') || isF0 ? 14_000_000 : 36_000_000;
  const lsiLabel = state.project.family.startsWith('STM32F4') ? '32 kHz' : '40 kHz';
  const rtcParams = (state.objectConfigs?.RTC?.params ?? {}) as Record<string, unknown>;
  const rtcSource = String(rtcParams.clockSource ?? (state.rcc.lse ? 'lse' : 'lsi'));
  const rtcHz = rtcSource === 'lse' ? 32_768 : rtcSource === 'hse' ? 8_000_000 / 128 : (state.project.family.startsWith('STM32F4') ? 32_000 : 40_000);
  const adcOk = adcHz <= adcMax;
  const maxReached = clock.sysclk >= limits.sysclk;
  const pll3Used = (o.i2s2Source ?? 'sysclk') === 'pll3' || (o.i2s3Source ?? 'sysclk') === 'pll3';
  const pll3VcoValid = !pll3Used || Boolean(clock.pll3 && clock.pll3.vcoHz >= 100_000_000 && clock.pll3.vcoHz <= 432_000_000);
  const pll3Valid = source === 'HSE' || !pll3Used;
  const ok = clock.sysclk <= limits.deviceMax && clock.hclk <= limits.hclk && clock.pclk1 <= limits.pclk1 && clock.pclk2 <= limits.pclk2 && adcOk && pll3Valid && pll3VcoValid && (!hasUsb || !clock.usbHz || clock.usbHz === 48_000_000);

  return (
    <div className="clock-v2-page">
      <section className="clock-v2-summary">
        {[
          ['SYSCLK', clock.sysclk, maxReached ? 'MAX' : 'OK', 'clock', '◷'],
          ['HCLK', clock.hclk, 'OK', 'core', '▣'],
          ['PCLK1', clock.pclk1, 'OK', 'bus', '＋'],
          ['PCLK2', clock.pclk2, 'OK', 'bus', '＋'],
          ...(hasUsb ? [['USB', clock.usbHz ?? 0, clock.usbHz ? 'OK' : 'N/A', 'usb', '⌁'] as const] : []),
        ].map(([label, value, state, icon, glyph]) => (
          <div className="clock-sum-card" key={String(label)}>
            <span className={'clock-sum-icon ' + icon}>{glyph}</span>
            <div className="clock-sum-text"><small>{label}</small><strong>{value ? MHz(Number(value)) : '未锁定'}</strong></div>
            <span className={'clock-sum-state ' + (state === 'MAX' ? 'max' : '')}>{state}</span>
          </div>
        ))}
      </section>

      <div className="clock-v2-tabs">
        <button className={clockView === 'tree' ? 'on' : ''} onClick={() => setClockView('tree')}>时钟树</button>
        <button className={clockView === 'peripheral' ? 'on' : ''} onClick={() => setClockView('peripheral')}>外设时钟</button>
      </div>
      {clockView === 'peripheral' ? <PeripheralClocks state={state} /> : (
      <div className="clock-v2-main tree-mode">
        <aside className="clock-v2-left">
          <div className="clock-v2-pane-head"><strong>时钟源与 PLL</strong><span>{state.project.deviceName}</span></div>
          <div className="clock-v2-sources">
            <button className={'clock-v2-source ' + (source === 'HSE' ? 'on' : '')} onClick={() => void set({ source: 'HSE' })}><span className="clock-v2-source-icon">∿</span><div><b>HSE</b><small>外部晶振 · {MHz(clock.inputHz)}</small></div><span className="clock-v2-source-state">{source === 'HSE' ? 'ON' : 'OFF'}</span></button>
            <button className={'clock-v2-source ' + (source === 'HSI' ? 'on' : '')} onClick={() => void set({ source: 'HSI' })}><span className="clock-v2-source-icon">◌</span><div><b>HSI</b><small>内部 RC · 8 MHz</small></div><span className="clock-v2-source-state">{source === 'HSI' ? 'ON' : 'OFF'}</span></button>
            {hasHsi48 && <button className={'clock-v2-source ' + (source === 'HSI48' ? 'on' : '')} onClick={() => void set({ source: 'HSI48' })}><span className="clock-v2-source-icon">◈</span><div><b>HSI48</b><small>内部 48 MHz</small></div><span className="clock-v2-source-state">{source === 'HSI48' ? 'ON' : 'OFF'}</span></button>}
            <button className={'clock-v2-source ' + (state.rcc.lse ? 'on' : '')} onClick={() => void onRcc({ lse: !state.rcc.lse })}><span className="clock-v2-source-icon">◷</span><div><b>LSE</b><small>RTC 晶振 · 32.768 kHz</small></div><span className="clock-v2-source-state muted">{state.rcc.lse ? 'ON' : 'OFF'}</span></button>
            <button className={'clock-v2-source ' + (state.rcc.lsi || rtcSource === 'lsi' ? 'on' : '')} onClick={() => void onRcc({ lsi: !state.rcc.lsi })}><span className="clock-v2-source-icon">◍</span><div><b>LSI</b><small>内部 RC · {lsiLabel}</small></div><span className="clock-v2-source-state muted">{state.rcc.lsi || rtcSource === 'lsi' ? 'ON' : 'OFF'}</span></button>
          </div>

          <div className="clock-v2-group"><div className="clock-v2-title">PLL Configuration</div>
            <label className="clock-v2-field"><span>Source</span><Dropdown value={source} options={[{ value: 'HSE', label: 'HSE' }, { value: 'HSI', label: 'HSI / 2' }, ...(hasHsi48 ? [{ value: 'HSI48', label: 'HSI48' }] : [])]} onChange={(value) => set({ source: value as 'HSE' | 'HSI', ...(value === 'HSI' ? { i2s2Source: 'sysclk' as const, i2s3Source: 'sysclk' as const } : {}) })} /></label>
            <label className="clock-v2-field"><span>HSE divider</span><Dropdown value={String(xtpre)} options={isF0 ? [{ value: '1', label: '/ 1' }] : [{ value: '1', label: '/ 1' }, { value: '2', label: '/ 2' }]} disabled={source !== 'HSE'} onChange={(value) => set({ xtpre: Number(value) as 1 | 2 })} /></label>
            <label className="clock-v2-field"><span>PLL multiplier</span><Dropdown value={String(clock.pllN)} options={mulOptions.map((value) => ({ value: String(value), label: '× ' + value }))} onChange={(value) => set({ n: Number(value) })} /></label>
            <label className="clock-v2-field"><span>HSE input</span><span className="clock-v2-input"><input value={hseText} onChange={(event) => setHseText(event.target.value)} onBlur={() => { const value = Number(hseText); if (Number.isFinite(value) && value >= 4 && value <= 16) void onHse(Math.round(value * 1_000_000)); else setHseText((rawHse / 1_000_000).toFixed(2)); }} /><small>MHz</small></span></label>
          </div>

          {isConnectivity && (
            <div className="clock-v2-group">
              <div className="clock-v2-title">PLL3 / I2S Clock</div>
              <label className="clock-v2-field">
                <span>PREDIV2</span>
                <Dropdown
                  value={String(o.pll3Prediv2 ?? clock.pll3?.prediv2 ?? 1)}
                  options={Array.from({ length: 16 }, (_, i) => ({ value: String(i + 1), label: `/ ${i + 1}` }))}
                  onChange={(value) => set({ pll3Prediv2: Number(value) })}
                />
              </label>
              <label className="clock-v2-field">
                <span>PLL3 multiplier</span>
                <Dropdown
                  value={String(o.pll3Mul ?? clock.pll3?.mul ?? 16)}
                  options={[8, 9, 10, 11, 12, 13, 14, 16, 20].map((value) => ({ value: String(value), label: `× ${value}` }))}
                  onChange={(value) => set({ pll3Mul: Number(value) })}
                />
              </label>
              <label className="clock-v2-field">
                <span>I2S2 source</span>
                <Dropdown
                  value={o.i2s2Source ?? clock.i2s2Source ?? 'sysclk'}
                  options={[
                    { value: 'sysclk', label: 'SYSCLK' },
                    { value: 'pll3', label: 'PLL3 VCO × 2' },
                  ]}
                  onChange={(value) => set({ i2s2Source: value as 'sysclk' | 'pll3' })}
                  disabled={source === 'HSI'}
                />
              </label>
              <label className="clock-v2-field">
                <span>I2S3 source</span>
                <Dropdown
                  value={o.i2s3Source ?? clock.i2s3Source ?? 'sysclk'}
                  options={[
                    { value: 'sysclk', label: 'SYSCLK' },
                    { value: 'pll3', label: 'PLL3 VCO × 2' },
                  ]}
                  onChange={(value) => set({ i2s3Source: value as 'sysclk' | 'pll3' })}
                  disabled={source === 'HSI'}
                />
              </label>
              <div className="clock-v2-kv"><span>PLL3 VCO</span><b>{MHz(clock.pll3?.vcoHz ?? 0)}</b></div>
              <div className="clock-v2-kv"><span>I2S2 clock</span><b>{MHz(clock.i2s2Hz ?? clock.sysclk)}</b></div>
              <div className="clock-v2-kv"><span>I2S3 clock</span><b>{MHz(clock.i2s3Hz ?? clock.sysclk)}</b></div>
            </div>
          )}

          <div className="clock-v2-group"><div className="clock-v2-title">Bus Prescalers</div>
            <label className="clock-v2-field"><span>AHB</span><Dropdown value={String(o.ahbDiv ?? clock.ahbDiv)} options={numOptions(ahbOptions)} onChange={(value) => set({ ahbDiv: Number(value) })} /></label>
            <label className="clock-v2-field"><span>XT PRE</span><Dropdown value={String(xtpre)} options={isF0 ? [{ value: '1', label: '/ 1' }] : [{ value: '1', label: '/ 1' }, { value: '2', label: '/ 2' }]} onChange={(value) => set({ xtpre: Number(value) as 1 | 2 })} /></label>
            <label className="clock-v2-field"><span>APB1</span><Dropdown value={String(o.apb1Div ?? clock.apb1Div)} options={numOptions(apb1Options)} onChange={(value) => set({ apb1Div: Number(value) })} /></label>
            <label className="clock-v2-field"><span>APB2</span><Dropdown value="1" options={isF0 ? [{ value: '1', label: '/ 1 (F0 APB2 = HCLK)' }] : numOptions(apb2Options)} disabled={isF0} onChange={(value) => set({ apb2Div: Number(value) })} /></label>
            <label className="clock-v2-field"><span>ADC</span><Dropdown value={String(o.adcDiv ?? defaultAdcDiv)} options={(isF0 ? [2, 4] : [2, 4, 6, 8]).map((value) => ({ value: String(value), label: '/ ' + value }))} onChange={(value) => set({ adcDiv: Number(value) as 2 | 4 | 6 | 8 })} /></label>
            {hasUsb && isF0 && <label className="clock-v2-field"><span>USB source</span><Dropdown value={usbSource} options={hasHsi48 ? [{ value: 'hsi48', label: 'HSI48' }, { value: 'pll', label: 'PLL' }] : [{ value: 'pll', label: 'PLL' }]} onChange={(value) => set({ usbSource: value as 'hsi48' | 'pll' })} /></label>}
            {hasUsb && !isF0 && <label className="clock-v2-field"><span>USB</span><Dropdown value={String(o.usbDiv ?? clock.usbDiv ?? 1.5)} options={[{ value: '1', label: '/ 1' }, { value: '1.5', label: '/ 1.5' }]} onChange={(value) => set({ usbDiv: Number(value) as 1 | 1.5 })} /></label>}
          </div>

          <div className="clock-v2-group">
            <div className="clock-v2-title">RCC Options</div>
            <label className="clock-v2-field">
              <span>Clock Security (CSS)</span>
              <input type="checkbox" checked={Boolean(state.rcc.css)} onChange={(event) => void onRcc({ css: event.target.checked })} />
            </label>
            <label className="clock-v2-field">
              <span>MCO output</span>
              <Dropdown
                value={state.rcc.mco}
                options={[
                  { value: 'none', label: 'Disabled' },
                  { value: 'lse', label: 'LSE' },
                  { value: 'hsi', label: 'HSI' },
                  { value: 'hse', label: 'HSE' },
                  { value: 'pll', label: 'PLL' },
                ]}
                onChange={(value) => void onRcc({ mco: value as RccConfig['mco'] })}
              />
            </label>
            {!isF0 && state.rcc.mco !== 'none' && (
              <label className="clock-v2-field">
                <span>MCO divider</span>
                <Dropdown
                  value={String(state.rcc.mcoDiv ?? 1)}
                  options={[1, 2, 4, 8, 16, 32, 64, 128].map((value) => ({ value: String(value), label: `/ ${value}` }))}
                  onChange={(value) => void onRcc({ mcoDiv: Number(value) })}
                />
              </label>
            )}
          </div>
          <div className="clock-v2-left-foot"><span>约束检查</span><b className={ok ? 'ok' : 'bad'}>{ok ? '● 全部通过' : '● 存在超限'}</b></div>
        </aside>

        <section className="clock-v2-tree clock-v2-tree-new">
          <div className="clock-v2-tree-head"><strong>时钟树</strong><span className="clock-v2-spacer" /><span className="clock-v2-target">目标 SYSCLK <b>{MHz(limits.sysclk)}</b><i className={ok ? 'ok' : 'bad'} /></span><button className="btn" onClick={() => void onClock({})}>自动计算</button></div>
          <ClockTreeView state={state} />
          <div className="clock-v2-tree-foot"><span><b>PLL</b> {ok ? '已锁定' : '需要检查'} · {MHz(clock.sysclk)}</span><span>{ok ? '所有时钟均在规格范围内' : '存在超出芯片上限的时钟'}</span></div>
        </section>

        <aside className="clock-v2-right">
          <div className="clock-v2-pane-head"><strong>时钟输出</strong><span className={'badge ' + (ok ? '' : 'bad')}>{ok ? 'Valid' : 'Invalid'}</span></div>
          <div className="clock-v2-right-body">
            <div className="clock-v2-title">Clock domains</div>
            {[['SYSCLK', clock.sysclk, maxReached ? 'MAX' : 'OK'], ['HCLK', clock.hclk, 'OK'], ['PCLK1', clock.pclk1, 'OK'], ['PCLK2', clock.pclk2, 'OK'], ['USB', clock.usbHz ?? 0, clock.usbHz ? 'OK' : 'N/A'], ['RTC', state.rcc.lse ? 32_768 : 40_000, 'OK']].map(([name, value, state], index) => (
              <div className="clock-v2-out" key={String(name)}><i className={index === 2 ? 'p' : index === 4 ? 'y' : index === 5 ? 'g' : ''} /><span>{name}</span><b>{value ? (Number(value) >= 1_000_000 ? MHz(Number(value)) : KHZ(Number(value))) : '未锁定'}</b><small className={state === 'MAX' ? 'max' : ''}>{state}</small></div>
            ))}
            <div className="clock-v2-title">Constraints</div>
            <div className="clock-v2-kv"><span>SYSCLK ≤ {MHz(limits.sysclk)}</span><b>{clock.sysclk <= limits.sysclk ? 'Pass' : 'Fail'}</b></div>
            <div className="clock-v2-kv"><span>APB1 ≤ {MHz(limits.pclk1)}</span><b>{clock.pclk1 <= limits.pclk1 ? 'Pass' : 'Fail'}</b></div>
            <div className="clock-v2-kv"><span>ADC ≤ {MHz(adcMax)}</span><b>{adcOk ? 'Pass' : 'Fail'}</b></div>
            {hasUsb && <div className="clock-v2-kv"><span>USB = 48 MHz</span><b>{clock.usbHz === 48_000_000 ? 'Pass' : 'Fail'}</b></div>}
            <div className="clock-v2-kv"><span>Flash latency</span><b>{clock.flashLatency} WS</b></div>
            <div className="clock-v2-title">Crystal pins</div>
            <div className="clock-v2-kv"><span>HSE IN / OUT</span><b>{state.pins.find((pin) => pin.signal === 'RCC_OSC_IN')?.name ?? '未分配'} / {state.rcc.hse === 'bypass' ? 'Bypass' : state.pins.find((pin) => pin.signal === 'RCC_OSC_OUT')?.name ?? '未分配'}</b></div>
            <div className="clock-v2-kv"><span>LSE IN / OUT</span><b>{state.rcc.lse ? (state.pins.find((pin) => pin.signal === 'RCC_OSC32_IN')?.name ?? '未分配') + ' / ' + (state.pins.find((pin) => pin.signal === 'RCC_OSC32_OUT')?.name ?? '未分配') : '关闭'}</b></div>
            <div className={'clock-v2-warn ' + (ok ? '' : 'bad')}>{ok ? 'PLL 已锁定，SYSCLK 与各总线时钟均未超过芯片上限。' : '存在超限时钟，请调整 PLL 或分频。'}</div>
          </div>
          <div className="clock-v2-right-foot"><button className="btn" onClick={() => void onClock({})}>恢复默认</button><button className="btn primary" onClick={() => void onClock({ ...o })}>应用时钟</button></div>
        </aside>
      </div>
      )}
      <div className="clock-v2-status"><span><b>●</b> 时钟配置 {ok ? '有效 · PLL 已锁定' : '存在错误'}</span><span>{state.project.deviceName} · {state.project.packageName}</span></div>
    </div>
  );
}

