import type { ClockOverrides, GuiState, RccConfig } from '../../../shared/types';

interface Props {
  state: GuiState;
  onRcc: (patch: Partial<RccConfig>) => Promise<void>;
  onClock: (overrides: ClockOverrides) => Promise<void>;
  onHse: (freqHz: number) => Promise<void>;
}

const MHz = (hz: number) => `${(hz / 1_000_000).toFixed(2)} MHz`;

export default function ClockSvg({ state, onRcc, onClock, onHse }: Props) {
  const c = state.clock;
  const o = state.clockOverrides;
  const source = String(o.source ?? c.source ?? 'HSE');
  const hse = c.source === 'HSE' ? c.inputHz : 8_000_000;
  const adcDiv = Number(o.adcDiv ?? 2);
  const usbDiv = Number(o.usbDiv ?? 1.5);
  const has = (name: string) => state.peripherals.some((p) => p.instance === name && p.active);
  const adcOn = state.peripherals.some((p) => /^ADC\d+$/.test(p.instance) && p.active);
  const sdioOn = has('SDIO');
  const fsmcOn = has('FSMC');
  const spi2 = has('SPI2');
  const spi3 = has('SPI3');
  const sys = c.sysclk;
  const hclk = c.hclk;
  const pclk1 = c.pclk1;
  const pclk2 = c.pclk2;
  const tim1 = c.apb1Div > 1 ? pclk1 * 2 : pclk1;
  const tim2 = c.apb2Div > 1 ? pclk2 * 2 : pclk2;
  const rtc = state.rcc.lse ? 32_768 : 40_000;
  const mco =
    state.rcc.mco === 'none' ? 0 :
    state.rcc.mco === 'pll' ? sys / 2 :
    state.rcc.mco === 'hse' ? hse : 8_000_000;

  const Card = ({
    x, y, w = 100, h = 40, label, value, off = false,
  }: { x: number; y: number; w?: number; h?: number; label: string; value?: string; off?: boolean }) => (
    <g className={off ? 'off' : ''}>
      <rect x={x} y={y} width={w} height={h} rx="9" className="card" />
      <text x={x + 10} y={y + 15} className="lbl">{label}</text>
      {value && <text x={x + 10} y={y + 31} className="val">{value}</text>}
    </g>
  );

  return (
    <svg className="clock-svg" viewBox="0 0 1442 960" width="1442" height="960">
      <defs>
        <filter id="cardShadow" x="-30%" y="-30%" width="160%" height="180%">
          <feDropShadow dx="0" dy="4" stdDeviation="6" floodColor="#2d4778" floodOpacity="0.12" />
        </filter>
      </defs>

      <g className="wires">
        <path d="M110 110 H170" />
        <path d="M170 110 V150 H280" />
        <path d="M280 110 H340" />
        <path d="M340 150 H420" />
        <path d="M110 180 H170 V220 H420" />
        <path d="M170 340 H280" />
        <path d="M280 340 H420" />
        <path d="M110 580 H170" />
        <path d="M170 580 H280" />
        <path d="M280 590 H340" />
        <path d="M480 580 H540 V340" />
        <path d="M470 350 H540" />
        <path d="M540 340 H620" />
        <path d="M680 340 H740" />
        <path d="M800 340 H860" />
        <path d="M860 260 H1000" />
        <path d="M860 300 H1000" />
        <path d="M860 340 H1000" />
        <path d="M860 380 H1000" />
        <path d="M860 420 H1000" />
        <path d="M860 460 H1000" />
        <path d="M860 500 H1000" />
        <path d="M800 540 H1000" />
        <path d="M800 580 H1000" />
        <path d="M860 620 H1000" />
        <path d="M860 660 H1000" />
        <path d="M110 800 H280" />
        <path d="M330 810 H420" />
        <path d="M540 580 H550 V340" />
        <path d="M540 800 H1000 V260" />
      </g>

      <text x="190" y="80" className="zone">RTC Clock Mux</text>
      <text x="235" y="535" className="zone">PLL Source Mux</text>
      <text x="370" y="290" className="zone">System Clock Mux</text>
      <text x="1018" y="245" className="zone">PERIPHERAL CLOCKS</text>

      <Card x={10} y={90} label="LSE" value="32.768 kHz" />
      <Card x={10} y={160} label="LSI" value="40 kHz" />
      <Card x={10} y={320} label="HSI RC" value="8 MHz" />
      <foreignObject x={10} y={560} width="100" height="40">
        <div className="hse-input">
          <span>HSE</span>
          <input
            type="number" min={4} max={16} step={0.1} value={hse / 1_000_000}
            onChange={(e) => {
              const v = Number(e.target.value);
              if (Number.isFinite(v) && v >= 4 && v <= 16) void onHse(Math.round(v * 1_000_000));
            }}
          />
          <small>MHz</small>
        </div>
      </foreignObject>
      <Card x={10} y={780} label="MCO" value={mco ? MHz(mco) : 'Disable'} />

      <Card x={170} y={95} label="LSE" />
      <Card x={170} y={325} label="HSI RC" />
      <Card x={170} y={565} label="HSE" />
      <Card x={280} y={70} w={80} h={35} label="HSE / 128" />

      <polygon points="340,70 340,130 400,100" className="mux" />
      <foreignObject x="335" y="62" width="70" height="26">
        <select className="s" value={state.rcc.lse ? 'LSE' : 'LSI'} onChange={(e) => onRcc({ lse: e.target.value === 'LSE' })}>
          <option value="HSE">HSE / 128</option>
          <option value="LSE">LSE</option>
          <option value="LSI">LSI</option>
        </select>
      </foreignObject>
      <text x="345" y="105" className="mux-txt">LSE</text>
      <text x="345" y="125" className="mux-txt">LSI</text>

      <Card x={420} y={130} w={60} label="40" />
      <text x="490" y="145" className="out-lbl">To RTC</text>
      <text x="490" y="165" className="out-val">{rtc / 1000} kHz</text>
      <Card x={420} y={190} w={60} label="40" off={!has('IWDG')} />
      <text x="490" y="205" className="out-lbl">To IWDG</text>
      <text x="490" y="225" className="out-val">40 kHz</text>
      <Card x={420} y={250} w={60} label="8" />
      <text x="490" y="265" className="out-lbl">FLITFCLK</text>
      <text x="490" y="285" className="out-val">8 MHz</text>

      <polygon points="280,540 280,640 330,590" className="mux" />
      <foreignObject x="235" y="542" width="75" height="26">
        <select className="s" value={source} onChange={(e) => onClock({ ...o, source: e.target.value as 'HSE' | 'HSI' })}>
          <option value="HSE">HSE</option>
          <option value="HSI">HSI / 2</option>
        </select>
      </foreignObject>
      <text x="240" y="608" className="mux-txt">HSE / 1</text>

      <g>
        <rect x="340" y="545" width="140" height="70" rx="9" className="card" />
        <text x="350" y="565" className="lbl">PLL</text>
        <foreignObject x="350" y="575" width="48" height="28">
          <input
            className="num" type="number" min={2} max={16} step={0.5} value={c.pllN}
            onChange={(e) => onClock({ ...o, source: source as 'HSE' | 'HSI', n: Number(e.target.value) })}
          />
        </foreignObject>
        <foreignObject x="405" y="575" width="64" height="28">
          <select className="s" value={String(c.pllN)} onChange={(e) => onClock({ ...o, n: Number(e.target.value) })}>
            {[4, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16].map((n) => <option key={n} value={n}>×{n}</option>)}
          </select>
        </foreignObject>
        <text x="350" y="540" className="zone">*PLLMul</text>
      </g>
      <text x="495" y="562" className="out-lbl">PLL_IN</text>
      <text x="545" y="562" className="out-val">{MHz(c.inputHz)}</text>
      <text x="495" y="590" className="out-lbl">PLLCLK</text>
      <text x="545" y="590" className="out-val">{MHz(sys)}</text>

      <polygon points="420,300 420,400 470,350" className="mux" />
      <text x="385" y="315" className="mux-txt">HSI</text>
      <text x="385" y="340" className="mux-txt">HSE</text>
      <text x="385" y="365" className="mux-txt">PLLCLK</text>

      <foreignObject x="542" y="322" width="56" height="30">
        <select className="s" value={String(o.ahbDiv ?? c.ahbDiv)} onChange={(e) => onClock({ ...o, ahbDiv: Number(e.target.value) })}>
          {[1, 2, 4, 8, 16].map((n) => <option key={n} value={n}>/{n}</option>)}
        </select>
      </foreignObject>
      <text x="495" y="330" className="out-lbl">SYSCLK</text>
      <text x="495" y="352" className="out-val">{MHz(sys)}</text>
      <text x="610" y="330" className="out-lbl">HCLK</text>
      <text x="610" y="352" className="out-val">{MHz(hclk)}</text>

      <foreignObject x="622" y="322" width="56" height="30">
        <select className="s" value={String(o.apb1Div ?? c.apb1Div)} onChange={(e) => onClock({ ...o, apb1Div: Number(e.target.value) })}>
          {[1, 2, 4, 8, 16].map((n) => <option key={n} value={n}>/{n}</option>)}
        </select>
      </foreignObject>
      <text x="690" y="325" className="out-lbl">PCLK1</text>
      <text x="690" y="345" className="out-val">{MHz(pclk1)}</text>
      <Card x={740} y={320} w={55} label="X2" />
      <text x="805" y="325" className="out-lbl">APB1 Timer</text>
      <text x="805" y="345" className="out-val">{MHz(tim1)}</text>

      <foreignObject x="622" y="462" width="56" height="30">
        <select className="s" value={String(o.apb2Div ?? c.apb2Div)} onChange={(e) => onClock({ ...o, apb2Div: Number(e.target.value) })}>
          {[1, 2, 4, 8, 16].map((n) => <option key={n} value={n}>/{n}</option>)}
        </select>
      </foreignObject>
      <text x="690" y="465" className="out-lbl">PCLK2</text>
      <text x="690" y="485" className="out-val">{MHz(pclk2)}</text>
      <Card x={740} y={460} w={55} label="X1" />
      <text x="805" y="465" className="out-lbl">APB2 Timer</text>
      <text x="805" y="485" className="out-val">{MHz(tim2)}</text>

      <foreignObject x="742" y="522" width="56" height="30">
        <select className="s" value={String(adcDiv)} onChange={(e) => onClock({ ...o, adcDiv: Number(e.target.value) as 2 | 4 | 6 | 8 })}>
          {[2, 4, 6, 8].map((n) => <option key={n} value={n}>/{n}</option>)}
        </select>
      </foreignObject>
      <text x="805" y="525" className="out-lbl">ADC</text>
      <text x="805" y="545" className="out-val">{MHz(pclk2 / adcDiv)}</text>

      <foreignObject x="482" y="562" width="56" height="30">
        <select className="s" value={String(usbDiv)} onChange={(e) => onClock({ ...o, usbDiv: Number(e.target.value) as 1 | 1.5 })}>
          <option value="1.5">/1.5</option>
          <option value="1">/1</option>
        </select>
      </foreignObject>
      <text x="550" y="565" className="out-lbl">USB</text>
      <text x="550" y="585" className="out-val">{c.usbHz ? '48 MHz' : 'not 48 MHz'}</text>

      <Card x={1000} y={250} w={150} label="HCLK" value={MHz(hclk)} />
      <Card x={1000} y={300} w={150} label="Cortex timer" value={MHz(hclk)} />
      <Card x={1000} y={350} w={150} label="FCLK" value={MHz(hclk)} />
      <Card x={1000} y={400} w={150} label="APB1 peripheral" value={MHz(pclk1)} />
      <Card x={1000} y={450} w={150} label="APB2 peripheral" value={MHz(pclk2)} />
      <Card x={1000} y={500} w={150} label="ADC1 / ADC2" value={MHz(pclk2 / adcDiv)} off={!adcOn} />
      <Card x={1000} y={540} w={150} label="SDIO" value={MHz(hclk / 2)} off={!sdioOn} />
      <Card x={1000} y={580} w={150} label="FSMC" value={MHz(hclk)} off={!fsmcOn} />
      <Card x={1000} y={620} w={150} label="I2S2" value="8 MHz" off={!spi2} />
      <Card x={1000} y={660} w={150} label="I2S3" value="8 MHz" off={!spi3} />

      <polygon points="280,760 280,860 330,810" className="mux" />
      <foreignObject x="235" y="762" width="75" height="26">
        <select className="s" value={state.rcc.mco} onChange={(e) => onRcc({ mco: e.target.value as RccConfig['mco'] })}>
          <option value="none">Disable</option>
          <option value="hsi">HSI</option>
          <option value="hse">HSE</option>
          <option value="pll">PLL / 2</option>
        </select>
      </foreignObject>
      <text x="240" y="750" className="zone">MCO source Mux</text>
      <Card x={420} y={780} w={70} label={mco ? MHz(mco) : 'OFF'} />
      <text x="500" y="785" className="out-lbl">MCO</text>
      <text x="500" y="805" className="out-val">{mco ? MHz(mco) : 'Disabled'}</text>
    </svg>
  );
}
