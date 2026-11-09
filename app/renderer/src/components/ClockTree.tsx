import type { ClockOverrides, GuiState, RccConfig } from '../../../shared/types';
import Dropdown from './Dropdown';

interface Props {
  state: GuiState;
  onRcc: (patch: Partial<RccConfig>) => Promise<void>;
  onClock: (overrides: ClockOverrides) => Promise<void>;
}

const MHz = (hz: number) => `${(hz / 1_000_000).toFixed(hz % 1_000_000 === 0 ? 0 : 2)} MHz`;
const kHz = (hz: number) => `${(hz / 1_000).toFixed(2)} kHz`;

export default function ClockTree({ state, onRcc, onClock }: Props) {
  const clock = state.clock;
  const source = String(state.clockOverrides.source ?? clock.source ?? 'HSE');
  const hseHz = clock.source === 'HSE' ? clock.inputHz : 8_000_000;
  const hsiHz = 8_000_000;
  const pllInput = source === 'HSE' ? hseHz : hsiHz / 2;
  const pllMultiplier = clock.pllN;
  const timers1 = clock.apb1Div > 1 ? clock.pclk1 * 2 : clock.pclk1;
  const timers2 = clock.apb2Div > 1 ? clock.pclk2 * 2 : clock.pclk2;
  const overrides = state.clockOverrides;

  return (
    <div className="clock-tree-wrap">
      <div className="clock-tree">
        <div className="clock-column">
          <div className="clock-column-title">Oscillators</div>
          <button
            className={`clock-node source ${source === 'HSE' ? 'active' : ''}`}
            onClick={() => onClock({ ...overrides, source: 'HSE' })}
          >
            <span>HSE</span>
            <strong>{MHz(hseHz)}</strong>
            <small>Input frequency</small>
          </button>
          <button
            className={`clock-node source ${source === 'HSI' ? 'active' : ''}`}
            onClick={() => onClock({ ...overrides, source: 'HSI' })}
          >
            <span>HSI RC</span>
            <strong>{MHz(hsiHz)}</strong>
            <small>Internal oscillator</small>
          </button>
          <div className="clock-node muted">
            <span>LSE</span>
            <strong>32.768 kHz</strong>
            <small>RTC / IWDG</small>
          </div>
        </div>

        <div className="clock-column">
          <div className="clock-column-title">PLL</div>
          <div className="clock-node">
            <span>PLL Source</span>
            <Dropdown
              value={source}
              options={[
                { value: 'HSE', label: 'HSE' },
                { value: 'HSI', label: 'HSI / 2' },
              ]}
              onChange={(value) => onClock({ ...overrides, source: value as 'HSE' | 'HSI' })}
            />
            <small>Input {MHz(pllInput)}</small>
          </div>
          <div className="clock-node active">
            <span>PLL × {pllMultiplier}</span>
            <input
              type="number"
              min={2}
              max={16}
              step={0.5}
              value={pllMultiplier}
              onChange={(event) =>
                onClock({
                  ...overrides,
                  source: source as 'HSE' | 'HSI',
                  n: Number(event.target.value),
                })
              }
            />
            <small>PLLCLK {MHz(clock.sysclk)}</small>
          </div>
          <label className="clock-check">
            <input
              type="checkbox"
              checked={state.rcc.css}
              onChange={(event) => onRcc({ css: event.target.checked })}
            />
            Enable CSS
          </label>
        </div>

        <div className="clock-column">
          <div className="clock-column-title">System Clock</div>
          <div className="clock-node active">
            <span>SYSCLK</span>
            <strong>{MHz(clock.sysclk)}</strong>
            <small>max {MHz(state.clockLimits.sysclk)}</small>
          </div>
          <div className="clock-node">
            <span>AHB Prescaler</span>
            <Dropdown
              value={String(overrides.ahbDiv ?? clock.ahbDiv)}
              options={[1, 2, 4, 8, 16, 64, 128, 256, 512].map((value) => ({
                value: String(value),
                label: `/ ${value}`,
              }))}
              onChange={(value) => onClock({ ...overrides, ahbDiv: Number(value) })}
            />
            <small>HCLK {MHz(clock.hclk)}</small>
          </div>
        </div>

        <div className="clock-column">
          <div className="clock-column-title">Peripheral Clocks</div>
          <div className="clock-bus-row">
            <div className="clock-node">
              <span>APB1 Prescaler</span>
              <Dropdown
                value={String(overrides.apb1Div ?? clock.apb1Div)}
                options={[1, 2, 4, 8, 16].map((value) => ({
                  value: String(value),
                  label: `/ ${value}`,
                }))}
                onChange={(value) => onClock({ ...overrides, apb1Div: Number(value) })}
              />
              <small>PCLK1 {MHz(clock.pclk1)} / max {MHz(state.clockLimits.pclk1)}</small>
            </div>
            <div className="clock-outputs">
              <div className="clock-out">APB1 peripheral {MHz(clock.pclk1)}</div>
              <div className="clock-out">APB1 timer {MHz(timers1)}</div>
            </div>
          </div>
          <div className="clock-bus-row">
            <div className="clock-node">
              <span>APB2 Prescaler</span>
              <Dropdown
                value={String(overrides.apb2Div ?? clock.apb2Div)}
                options={[1, 2, 4, 8, 16].map((value) => ({
                  value: String(value),
                  label: `/ ${value}`,
                }))}
                onChange={(value) => onClock({ ...overrides, apb2Div: Number(value) })}
              />
              <small>PCLK2 {MHz(clock.pclk2)} / max {MHz(state.clockLimits.pclk2)}</small>
            </div>
            <div className="clock-outputs">
              <div className="clock-out">APB2 peripheral {MHz(clock.pclk2)}</div>
              <div className="clock-out">APB2 timer {MHz(timers2)}</div>
              <div className="clock-out">ADC {MHz(clock.pclk2 / 2)}</div>
            </div>
          </div>
          <div className="clock-bus-row">
            <div className="clock-node">
              <span>USB</span>
              <strong>{clock.usbHz ? MHz(clock.usbHz) : 'N/A'}</strong>
              <small>48 MHz required</small>
            </div>
            <div className="clock-node">
              <span>SDIO</span>
              <strong>{MHz(clock.hclk / 2)}</strong>
              <small>HCLK / 2</small>
            </div>
          </div>
        </div>
      </div>

      <div className="clock-rcc-row">
        <div className="clock-node">
          <span>HSE Mode</span>
          <Dropdown
            value={state.rcc.hse}
            options={[
              { value: 'on', label: 'Crystal / Oscillator' },
              { value: 'bypass', label: 'Bypass' },
            ]}
            onChange={(value) => onRcc({ hse: value as 'on' | 'bypass' })}
          />
        </div>
        <label className="clock-check">
          <input
            type="checkbox"
            checked={state.rcc.lse}
            onChange={(event) => onRcc({ lse: event.target.checked })}
          />
          LSE
        </label>
        <div className="clock-node">
          <span>MCO</span>
          <Dropdown
            value={state.rcc.mco}
            options={[
              { value: 'none', label: 'Disable' },
              { value: 'hsi', label: 'HSI' },
              { value: 'hse', label: 'HSE' },
              { value: 'pll', label: 'PLL / 2' },
            ]}
            onChange={(value) => onRcc({ mco: value as RccConfig['mco'] })}
          />
        </div>
        <button className="btn" onClick={() => onClock({})}>
          Reset to Auto
        </button>
      </div>
      <div className="clock-note">
        LSE: 32.768 kHz · HSE input: {kHz(hseHz)} · Flash latency: {clock.flashLatency} WS
      </div>
    </div>
  );
}
