import type { Props } from './ClockDiagram';
import './F1Rcc.css';
export default function F4Rcc({ state, onRcc }: Pick<Props, 'state' | 'onRcc'>) {
  const { rcc: r, pins, objectConfigs } = state;
  const rtc = objectConfigs.RTC;
  const needsLse = (rtc?.mode && (rtc.params?.clockSource ?? 'lse') === 'lse') || r.mco === 'lse';
  const pin = (signal: string) => pins.find((p) => p.candidates.includes(signal));
  const mco = pin('RCC_MCO_1'),
    mco2 = pin('RCC_MCO_2');
  return (
    <div className="f1-rcc" style={{ height: 'auto' }}>
      <h3>
        Mode <span>模式</span>
      </h3>
      <section>
        <label className="rcc-field">
          High Speed Clock (HSE)
          <select
            value={r.hse}
            onChange={(e) => void onRcc({ hse: e.target.value === 'bypass' ? 'bypass' : 'on' })}
          >
            <option value="bypass">BYPASS Clock Source</option>
            <option value="on">Crystal/Ceramic Resonator</option>
          </select>
        </label>
        <label className="rcc-field">
          Low Speed Clock (LSE)
          <select
            value={r.lse || needsLse ? (r.lseBypass ? 'bypass' : 'on') : 'off'}
            onChange={(e) =>
              void onRcc({ lse: e.target.value !== 'off', lseBypass: e.target.value === 'bypass' })
            }
          >
            <option value="off" disabled={!!needsLse}>
              Disable
            </option>
            <option value="bypass">BYPASS Clock Source</option>
            <option value="on">Crystal/Ceramic Resonator</option>
          </select>
        </label>
        {mco && (
          <label className="rcc-field">
            Master Clock Output 1 · {mco.name}
            <input
              type="checkbox"
              checked={r.mco !== 'none'}
              onChange={(e) => void onRcc({ mco: e.target.checked ? 'hsi' : 'none' })}
            />
          </label>
        )}
        {mco2 && (
          <label className="rcc-field">
            Master Clock Output 2 · {mco2.name}
            <input
              type="checkbox"
              disabled={!!mco2.signal && mco2.signal !== 'RCC_MCO_2' && (!r.mco2 || r.mco2 === 'none')}
              checked={!!r.mco2 && r.mco2 !== 'none'}
              onChange={(e) => void onRcc({ mco2: e.target.checked ? 'sysclk' : 'none' })}
            />
          </label>
        )}
        <label className="rcc-field">
          Clock Security System (CSS)
          <input type="checkbox" checked={r.css} onChange={(e) => void onRcc({ css: e.target.checked })} />
        </label>
      </section>
      <p>在时钟树中选择输出源和分频。{mco2 && 'MCO2 与 I2S_CKIN 共用 PC9。'}</p>
    </div>
  );
}
