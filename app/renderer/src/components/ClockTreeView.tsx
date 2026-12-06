import { useState } from 'react';
import type { CSSProperties, WheelEvent } from 'react';
import type { GuiState } from '../../../shared/types';

const mhz = (hz: number | null | undefined) =>
  hz ? `${(hz / 1_000_000).toFixed(hz % 1_000_000 === 0 ? 0 : 2)} MHz` : '—';

export default function ClockTreeView({ state }: { state: GuiState }) {
  const [zoom, setZoom] = useState(1);
  const clock = state.clock;
  const handleWheel = (event: WheelEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    const factor = event.deltaY < 0 ? 1.1 : 0.9;
    setZoom((current) => Math.min(2.5, Math.max(0.45, Number((current * factor).toFixed(2)))));
  };
  const source = String(state.clockOverrides.source ?? clock.source ?? 'HSE');
  const isF1 = state.project.family.startsWith('STM32F1');
  const isF0 = state.project.family.startsWith('STM32F0');
  const legacyBus = isF1 || isF0;
  const hasUsb = state.peripherals.some((item) => /^USB/.test(item.instance) && item.active);
  const adcDiv = Number(state.clockOverrides.adcDiv ?? (isF1 || isF0 ? 4 : 4));
  const adcHz = clock.pclk2 / adcDiv;
  const pllLocked = clock.sysclk > 0;

  return (
    <div
      className="clock-tree-canvas"
      style={{ zoom: 0.78 * zoom } as CSSProperties}
      onWheel={handleWheel}
      onDoubleClick={() => setZoom(1)}
      title={`滚轮缩放时钟树 · ${Math.round(zoom * 100)}%`}
    >
      <div className="clock-tree-grid" />
      <svg className="clock-tree-wires" viewBox="0 0 1240 520" width="1240" height="520" aria-hidden="true">
        <path d="M166 97 H205 V164 H240" />
        <path d="M166 187 H205 V164" />
        <text x="211" y="156">/M</text>
        <path d="M378 164 H455 V99 H500" />
        <text x="405" y="156">×N /P</text>
        <path d="M569 126 V183" />
        <text x="575" y="158">/AHB</text>
        <path d="M638 210 H690 V297 H738" />
        <path d="M690 210 V407 H738" />
        <text x="650" y="204">/APB1</text>
        <text x="650" y="300">/APB2</text>
        <path d="M638 210 H920 V97 H960" />
        {!legacyBus && <path d="M920 210 V187 H960" />}
        <text x="850" y="88">AHB</text>
        <path d="M876 297 H960" />
        <text x="900" y="290">APB1</text>
        <path d="M876 407 H960" />
        <text x="900" y="400">APB2</text>
        {hasUsb && <path className="dash" d="M309 210 V487 H738" />}
        {hasUsb && <text x="320" y="480">PLLQ</text>}
        <path className="dash" d="M876 407 H930 V487 H960" />
        <text x="900" y="480">/4</text>
      </svg>

      <div className="clock-tree-node blue" style={{ left: 28, top: 70 }}><b>HSE</b><small>外部晶振</small><span>{mhz(clock.inputHz)}</span></div>
      <div className="clock-tree-node" style={{ left: 28, top: 160 }}><b>HSI</b><small>内部 RC</small><span>8 MHz</span></div>
      <div className="clock-tree-node gray" style={{ left: 28, top: 282 }}><b>LSE</b><small>RTC 晶振</small><span>{state.rcc.lse ? '32.768 kHz' : 'OFF'}</span></div>
      <div className="clock-tree-node gray" style={{ left: 28, top: 372 }}><b>LSI</b><small>内部低速</small><span>{isF1 || isF0 ? '40 kHz' : '32 kHz'}</span></div>

      <div className="clock-tree-node orange" style={{ left: 240, top: 118, height: 92 }}><b>PLL</b><small>M / N / P / Q</small><span>{pllLocked ? 'LOCK' : 'OFF'}</span><small>{source} × {Math.round(clock.pllN || 1)}</small></div>
      <div className="clock-tree-node green" style={{ left: 500, top: 72 }}><b>SYSCLK</b><small>系统时钟</small><span>{mhz(clock.sysclk)}</span><em>MAX</em></div>
      <div className="clock-tree-node blue" style={{ left: 500, top: 183 }}><b>HCLK</b><small>AHB 总线</small><span>{mhz(clock.hclk)}</span></div>
      <div className="clock-tree-node" style={{ left: 738, top: 270 }}><b>PCLK1</b><small>APB1 外设</small><span>{mhz(clock.pclk1)}</span></div>
      <div className="clock-tree-node" style={{ left: 738, top: 380 }}><b>PCLK2</b><small>APB2 外设</small><span>{mhz(clock.pclk2)}</span></div>

      <div className="clock-tree-node gray" style={{ left: 960, top: 70, width: 150 }}><b>{legacyBus ? 'AHB' : 'AHB1'}</b><small>{isF1 ? 'GPIO / DMA / SRAM' : 'GPIO / DMA / SRAM'}</small><span>{mhz(clock.hclk)}</span></div>
      {!legacyBus && <div className="clock-tree-node gray" style={{ left: 960, top: 160, width: 150 }}><b>AHB2</b><small>DCMI / USB / RNG</small><span>{mhz(clock.hclk)}</span></div>}
      <div className="clock-tree-node gray" style={{ left: 960, top: 270, width: 150 }}><b>APB1</b><small>USART2 / I2C / CAN</small><span>{mhz(clock.pclk1)}</span></div>
      <div className="clock-tree-node gray" style={{ left: 960, top: 380, width: 150 }}><b>APB2</b><small>USART1 / SPI1 / ADC</small><span>{mhz(clock.pclk2)}</span></div>
      {hasUsb && <div className="clock-tree-node blue" style={{ left: 738, top: 460, width: 150 }}><b>USB</b><small>PLLQ / 48 MHz</small><span>{mhz(clock.usbHz)}</span></div>}
      <div className="clock-tree-node" style={{ left: 960, top: 460, width: 150 }}><b>ADC</b><small>PCLK2 / {adcDiv}</small><span>{mhz(adcHz)}</span></div>
    </div>
  );
}
