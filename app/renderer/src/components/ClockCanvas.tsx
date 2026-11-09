import type { CSSProperties } from 'react';
import type { ClockOverrides, GuiState, RccConfig } from '../../../shared/types';
import Dropdown from './Dropdown';

interface Props {
  state: GuiState;
  onRcc: (patch: Partial<RccConfig>) => Promise<void>;
  onClock: (overrides: ClockOverrides) => Promise<void>;
  onHse: (freqHz: number) => Promise<void>;
}

const mhz = (hz: number | null) =>
  hz === null ? 'N/A' : `${(hz / 1_000_000).toFixed(hz % 1_000_000 === 0 ? 0 : 2)} MHz`;
const khz = (hz: number) => `${(hz / 1_000).toFixed(2)} kHz`;

export default function ClockCanvas({ state, onRcc, onClock, onHse }: Props) {
  const clock = state.clock;
  const limits = state.clockLimits;
  const overrides = state.clockOverrides;
  const source = String(overrides.source ?? clock.source ?? 'HSE');
  const hse = clock.source === 'HSE' ? clock.inputHz : 8_000_000;
  const hsi = 8_000_000;
  const lsi = 40_000;
  const lse = 32_768;
  const sysclk = clock.sysclk;
  const hclk = clock.hclk;
  const timers1 = clock.apb1Div > 1 ? clock.pclk1 * 2 : clock.pclk1;
  const timers2 = clock.apb2Div > 1 ? clock.pclk2 * 2 : clock.pclk2;
  const rtcHz = state.rcc.lse ? lse : lsi;
  const adcDiv = Number(overrides.adcDiv ?? 2);
  const usbDiv = Number(overrides.usbDiv ?? 1.5);
  const has = (instance: string) =>
    state.peripherals.some((peripheral) => peripheral.instance === instance && peripheral.active);
  const rtcEnabled = has('RTC');
  const iwdgEnabled = has('IWDG');
  const adcEnabled = state.peripherals.some(
    (peripheral) => /^ADC\d+$/.test(peripheral.instance) && peripheral.active,
  );
  const sdioEnabled = has('SDIO');
  const fsmcEnabled = has('FSMC');
  const usbEnabled = state.peripherals.some(
    (peripheral) => /^USB/.test(peripheral.instance) && peripheral.active,
  );
  const style = (left: number, top: number, width = 110): CSSProperties => ({
    left,
    top,
    width,
  });

  return (
    <div className="clock-canvas2">
      <svg className="clock-wires" viewBox="0 0 1100 720" aria-hidden="true">
        <path d="M124 78 H150 V100 H170" />
        <path d="M124 115 V78 H150" />
        <path d="M124 78 H150 V196 H260" />
        <path d="M124 238 H230 V300" />
        <path d="M124 458 H185 V340 H230" />
        <path d="M124 458 H150 V250 H520" />
        <path d="M300 340 H330" />
        <path d="M470 340 H500 V260 H520" />
        <path d="M590 260 H620" />
        <path d="M740 260 H760" />
        <path d="M870 260 H880" />
        <path d="M760 260 V340" />
        <path d="M760 260 V440" />
        <path d="M880 340 H1000" />
        <path d="M880 340 V380 H1000" />
        <path d="M880 440 H1000" />
        <path d="M880 440 V480 H1000" />
        <path d="M880 440 V520 H1000" />
        <path d="M880 260 V580 H1000" />
        <path d="M880 260 V632 H1000" />
        <path d="M124 238 H1000 V64 H1008" />
        <path d="M124 238 H1000 V114 H1008" />
        <path d="M1070 260 H1008 V682" />
        <path d="M1070 260 H1008 V682" />
        <path d="M470 340 H480 V400 H500" />
        <path d="M620 400 H650 V260" />
        <path d="M590 260 V640 H400" />
        <path d="M330 640 H360" />
        <path d="M300 340 H330" />
      </svg>

      <div className="clock-zone-label" style={{ left: 20, top: 16 }}>Oscillators</div>
      <div className="clock-zone-label" style={{ left: 170, top: 16 }}>RTC Clock Mux</div>
      <div className="clock-zone-label" style={{ left: 300, top: 270 }}>PLL Source Mux</div>
      <div className="clock-zone-label" style={{ left: 500, top: 200 }}>System Clock Mux</div>
      <div className="clock-zone-label" style={{ left: 750, top: 200 }}>Bus Prescalers</div>
      <div className="clock-zone-label" style={{ left: 980, top: 200 }}>Peripheral Clocks</div>

      <div className="clock-node2 input" style={style(20, 50, 104)}>
        <span>LSE</span><strong>{khz(lse)}</strong><small>32.768 kHz</small>
      </div>
      <div className="clock-node2 input" style={style(20, 196, 104)}>
        <span>HSI RC</span><strong>{mhz(hsi)}</strong><small>Internal</small>
      </div>
      <div
        className={`clock-node2 input ${source === 'HSE' ? 'selected' : ''}`}
        style={style(20, 430, 104)}
        onClick={() => onClock({ ...overrides, source: 'HSE' })}
      >
        <span>HSE</span>
        <input
          className="clock-hse-input"
          type="number"
          min={4}
          max={16}
          step={0.1}
          value={hse / 1_000_000}
          onClick={(event) => event.stopPropagation()}
          onChange={(event) => {
            const mhzValue = Number(event.target.value);
            if (Number.isFinite(mhzValue) && mhzValue >= 4 && mhzValue <= 16) {
              void onHse(Math.round(mhzValue * 1_000_000));
            }
          }}
        />
        <small>4–16 MHz</small>
      </div>
      <div className="clock-mini-label" style={{ left: 126, top: 34 }}>HSE / 128</div>
      <div className="clock-node2 prescaler" style={style(20, 520, 104)}>
        <span>HSE Divider</span>
        <Dropdown
          value={String(overrides.xtpre ?? 1)}
          options={[
            { value: '1', label: '/ 1' },
            { value: '2', label: '/ 2' },
          ]}
          onChange={(value) => onClock({ ...overrides, xtpre: Number(value) as 1 | 2 })}
        />
      </div>

      <div className={`clock-mux2 ${rtcEnabled ? '' : 'disabled'}`} style={style(170, 72, 34)}>
        <span className={`mux-dot ${state.rcc.lse ? 'active' : ''}`} />
        <span className="mux-dot" />
        <span className="mux-dot" />
      </div>
      <div className={`clock-node2 output ${rtcEnabled ? '' : 'disabled'}`} style={style(260, 76, 130)}>
        <span>To RTC</span><strong>{khz(rtcHz)}</strong>
      </div>
      <div className={`clock-node2 output ${iwdgEnabled ? '' : 'disabled'}`} style={style(260, 160, 130)}>
        <span>To IWDG</span><strong>40 kHz</strong>
      </div>
      <div className="clock-node2 output" style={style(380, 160, 130)}>
        <span>To FLITFCLK</span><strong>{mhz(hsi)}</strong>
      </div>

      <div className="clock-mux2 pll" style={style(230, 296, 50)}>
        <span className="mux-dot active" />
        <span className="mux-dot" />
      </div>
      <div className="clock-node2 pll-block" style={style(330, 286, 150)}>
        <span>PLL</span>
        <div className="clock-inline">
          <Dropdown
            value={source}
            options={[
              { value: 'HSE', label: 'HSE' },
              { value: 'HSI', label: 'HSI / 2' },
            ]}
            onChange={(value) => onClock({ ...overrides, source: value as 'HSE' | 'HSI' })}
          />
          <span>×</span>
          <input
            type="number"
            min={2}
            max={16}
            step={0.5}
            value={clock.pllN}
            onChange={(event) =>
              onClock({
                ...overrides,
                source: source as 'HSE' | 'HSI',
                n: Number(event.target.value),
              })
            }
          />
        </div>
        <small>PLLCLK {mhz(sysclk)}</small>
      </div>

      <div className="clock-mux2" style={style(500, 236, 40)}>
        <span className={`mux-dot ${source === 'HSI' ? 'active' : ''}`} />
        <span className={`mux-dot ${source === 'HSE' ? 'active' : ''}`} />
        <span className="mux-dot active" />
      </div>
      <div className="clock-node2" style={style(620, 244, 120)}>
        <span>SYSCLK</span><strong>{mhz(sysclk)}</strong>
        <small>max {mhz(limits.sysclk)}</small>
      </div>

      <div className="clock-node2 prescaler" style={style(760, 232, 110)}>
        <span>AHB Prescaler</span>
        <Dropdown
          value={String(overrides.ahbDiv ?? clock.ahbDiv)}
          options={[1, 2, 4, 8, 16, 64, 128, 256, 512].map((value) => ({
            value: String(value),
            label: `/ ${value}`,
          }))}
          onChange={(value) => onClock({ ...overrides, ahbDiv: Number(value) })}
        />
        <small>HCLK {mhz(hclk)}</small>
      </div>

      <div className="clock-node2 prescaler" style={style(760, 322, 110)}>
        <span>APB1 Prescaler</span>
        <Dropdown
          value={String(overrides.apb1Div ?? clock.apb1Div)}
          options={[1, 2, 4, 8, 16].map((value) => ({
            value: String(value),
            label: `/ ${value}`,
          }))}
          onChange={(value) => onClock({ ...overrides, apb1Div: Number(value) })}
        />
        <small>PCLK1 {mhz(clock.pclk1)} / max {mhz(limits.pclk1)}</small>
      </div>
      <div className="clock-node2 prescaler" style={style(760, 422, 110)}>
        <span>APB2 Prescaler</span>
        <Dropdown
          value={String(overrides.apb2Div ?? clock.apb2Div)}
          options={[1, 2, 4, 8, 16].map((value) => ({
            value: String(value),
            label: `/ ${value}`,
          }))}
          onChange={(value) => onClock({ ...overrides, apb2Div: Number(value) })}
        />
        <small>PCLK2 {mhz(clock.pclk2)} / max {mhz(limits.pclk2)}</small>
      </div>

      <div className="clock-output2" style={style(900, 244, 170)}>
        <span>HCLK to AHB / core / DMA</span><strong>{mhz(hclk)}</strong>
      </div>
      <div className="clock-output2" style={style(1008, 322, 128)}>
        <span>APB1 peripheral</span><strong>{mhz(clock.pclk1)}</strong>
      </div>
      <div className="clock-output2" style={style(1008, 372, 128)}>
        <span>APB1 timer</span><strong>{mhz(timers1)}</strong>
      </div>
      <div className="clock-output2" style={style(1008, 422, 128)}>
        <span>APB2 peripheral</span><strong>{mhz(clock.pclk2)}</strong>
      </div>
      <div className="clock-output2" style={style(1008, 472, 128)}>
        <span>APB2 timer</span><strong>{mhz(timers2)}</strong>
      </div>
      <div className={`clock-output2 ${adcEnabled ? '' : 'disabled'}`} style={style(1008, 522, 128)}>
        <span>ADC</span><strong>{mhz(clock.pclk2 / adcDiv)}</strong>
      </div>
      <div className={`clock-output2 ${sdioEnabled ? '' : 'disabled'}`} style={style(1008, 582, 128)}>
        <span>SDIO</span><strong>{mhz(hclk / 2)}</strong>
      </div>
      <div className={`clock-output2 ${fsmcEnabled ? '' : 'disabled'}`} style={style(1008, 632, 128)}>
        <span>FSMC</span><strong>{mhz(hclk)}</strong>
      </div>
      <div className={`clock-output2 ${has('SPI2') ? '' : 'disabled'}`} style={style(1008, 40, 128)}>
        <span>I2S2</span><strong>8 MHz</strong>
      </div>
      <div className={`clock-output2 ${has('SPI3') ? '' : 'disabled'}`} style={style(1008, 90, 128)}>
        <span>I2S3</span><strong>8 MHz</strong>
      </div>
      <div className="clock-output2" style={style(1008, 682, 128)}>
        <span>Cortex / FCLK</span><strong>{mhz(hclk)}</strong>
      </div>
      <div className={`clock-node2 prescaler ${adcEnabled ? '' : 'disabled'}`} style={style(760, 510, 110)}>
        <span>ADC Prescaler</span>
        <Dropdown
          value={String(adcDiv)}
          options={[2, 4, 6, 8].map((value) => ({ value: String(value), label: `/ ${value}` }))}
          onChange={(value) => onClock({ ...overrides, adcDiv: Number(value) as 2 | 4 | 6 | 8 })}
        />
        <small>ADC {mhz(clock.pclk2 / adcDiv)}</small>
      </div>

      <div className={`clock-node2 prescaler ${usbEnabled ? '' : 'disabled'}`} style={style(500, 386, 120)}>
        <span>USB Prescaler</span>
        <Dropdown
          value={String(usbDiv)}
          options={[
            { value: '1.5', label: '/ 1.5' },
            { value: '1', label: '/ 1' },
          ]}
          onChange={(value) => onClock({ ...overrides, usbDiv: Number(value) as 1 | 1.5 })}
        />
        <strong>{clock.usbHz ? '48 MHz' : 'not 48 MHz'}</strong>
      </div>

      <div className="clock-mux2 mco" style={style(230, 600, 50)}>
        <span className="mux-dot active" />
      </div>
      <div className="clock-node2" style={style(330, 596, 180)}>
        <span>MCO Source</span>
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

      <div className="clock-node2 rcc-row" style={style(20, 620, 190)}>
        <span>HSE Mode</span>
        <Dropdown
          value={state.rcc.hse}
          options={[
            { value: 'on', label: 'Crystal / Oscillator' },
            { value: 'bypass', label: 'Bypass' },
          ]}
          onChange={(value) => onRcc({ hse: value as 'on' | 'bypass' })}
        />
        <label className="clock-check">
          <input
            type="checkbox"
            checked={state.rcc.lse}
            onChange={(event) => onRcc({ lse: event.target.checked })}
          />
          LSE
        </label>
        <label className="clock-check">
          <input
            type="checkbox"
            checked={state.rcc.css}
            onChange={(event) => onRcc({ css: event.target.checked })}
          />
          CSS
        </label>
      </div>
    </div>
  );
}
