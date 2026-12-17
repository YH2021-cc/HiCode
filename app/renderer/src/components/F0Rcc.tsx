import type { Props } from './ClockDiagram';
import { f0Branches } from '../../../../src/solver/f0Profile';
import type { RccConfig } from '../../../shared/types';
import './F1Rcc.css';

export default function F0Rcc({ state, onRcc }: Pick<Props, 'state' | 'onRcc'>) {
  const { rcc: r, objectConfigs: cfg, pins } = state;
  const f = f0Branches(
    state.project.deviceName,
    state.clockOverrides,
    { ...r, lse: false },
    cfg.RTC?.params?.clockSource,
    (id) => !!cfg[id]?.mode,
  );
  const hasLse = pins.some((p) => p.candidates.includes('RCC_OSC32_IN'));
  const mco = pins.find((p) => p.signal === 'RCC_MCO') ?? pins.find((p) => p.candidates.includes('RCC_MCO'));
  const modes = (disabled: boolean) => (
    <>
      <option value="off" disabled={disabled}>
        Disabled
      </option>
      <option value="bypass">BYPASS Clock Source</option>
      <option value="on">Crystal/Ceramic Resonator</option>
    </>
  );
  return (
    <div className="f1-rcc" style={{ height: 'auto' }}>
      <h3>Clock Sources &amp; Outputs</h3>
      <section>
        <label className="rcc-field">
          <span>
            High Speed Clock (HSE)<small>禁用时系统切换到 HSI</small>
          </span>
          <select value={r.hse} onChange={(e) => void onRcc({ hse: e.target.value as RccConfig['hse'] })}>
            {modes(f.rtc && f.rtcSrc === 'hse')}
          </select>
        </label>
        {hasLse && (
          <label className="rcc-field">
            <span>Low Speed Clock (LSE){f.lse && <small>当前时钟路径需要 LSE</small>}</span>
            <select
              value={r.lse || f.lse ? (r.lseBypass ? 'bypass' : 'on') : 'off'}
              onChange={(e) =>
                void onRcc({ lse: e.target.value !== 'off', lseBypass: e.target.value === 'bypass' })
              }
            >
              {modes(f.lse)}
            </select>
          </label>
        )}
        {mco && (
          <label className="rcc-field">
            <span>
              Master Clock Output · {mco.name}
              <small>输出源和分频在时钟树中选择</small>
            </span>
            <select
              value={r.mco !== 'none' ? '1' : '0'}
              onChange={(e) => void onRcc({ mco: e.target.value === '1' ? 'hsi' : 'none' })}
            >
              <option value="0">Disabled</option>
              <option value="1">Enabled</option>
            </select>
          </label>
        )}
        <label className="rcc-field">
          Clock Security System (CSS)
          <select
            value={r.css ? '1' : '0'}
            disabled={r.hse === 'off'}
            onChange={(e) => void onRcc({ css: e.target.value === '1' })}
          >
            <option value="0">Disabled</option>
            <option value="1">Enabled</option>
          </select>
        </label>
      </section>
    </div>
  );
}
