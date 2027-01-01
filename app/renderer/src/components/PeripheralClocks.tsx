import { f0Branches,f0Usb } from '../../../../src/solver/f0Profile';
import { f4Clocks } from '../../../../src/solver/f4Profile';
import { Fragment, useMemo, useState } from 'react';
import type { GuiPeripheral, GuiState } from '../../../shared/types';

const mhz = (hz: number) => `${(hz / 1_000_000).toFixed(hz % 1_000_000 === 0 ? 0 : 2)} MHz`;

type Bus = 'AHB' | 'APB1' | 'APB2' | 'AHB1' | 'AHB2';
interface Row {
  name: string;
  bus: Bus;
  source: string;
  divider: string;
  hz: number;
  gate: string;
  state: string;
}

const isTimer = (name: string) => /^TIM\d+$/.test(name);

function busOf(name: string, isF1: boolean, isF0: boolean): Bus {
  if (/^GPIO|^DMA|^CRC|^RNG|^HASH|^CRYP|^FSMC|^ETH|^DCMI|^SDIO|^USB|^GPIO/.test(name)) {
    if (isF1 || isF0) return 'AHB';
    if (/^GPIO|^DMA|^CRC|^RNG|^HASH|^CRYP|^FSMC/.test(name)) return 'AHB1';
    return 'AHB2';
  }
  if (!isF1 && !isF0 && /^(USART6|SPI[456]|SAI1|LTDC|SDIO)$/.test(name)) return 'APB2';
  if (/^USART1$|^SPI1$|^TIM(1|8|9|10|11)$|^ADC/.test(name)) return 'APB2';
  return 'APB1';
}

function clockOf(peripheral: GuiPeripheral, state: GuiState, isF1: boolean, isF0: boolean): Omit<Row, 'name' | 'bus' | 'gate' | 'state'> {
  const clock = state.clock;
  const name = peripheral.instance;
  if (isF0) {
    const o = state.clockOverrides;
    const f = f0Branches(
      state.project.deviceName,
      o,
      state.rcc,
      state.objectConfigs.RTC?.params?.clockSource,
      (id) => !!state.objectConfigs[id]?.mode,
    );
    const serial = f.serial.find((u) => u.name === name);
    if (serial)
      return {
        source: serial.source.toUpperCase(),
        divider: '/ 1',
        hz: { pclk: clock.pclk1, hsi: 8e6, lse: 32768, sysclk: clock.sysclk }[serial.source],
      };
    if (name === 'USB')
      return {
        source: f0Usb(o).toUpperCase(),
        divider: '/ 1',
        hz: f0Usb(o) === 'pll' ? clock.inputHz * clock.pllN : 48e6,
      };
    if (name === 'I2C1')
      return {
        source: o.i2c1Source === 'sysclk' ? 'SYSCLK' : 'HSI',
        divider: '/ 1',
        hz: o.i2c1Source === 'sysclk' ? clock.sysclk : 8e6,
      };
    if (name === 'RTC')
      return {
        source: f.rtcSrc.toUpperCase(),
        divider: f.rtcSrc === 'hse' ? '/ 32' : '/ 1',
        hz: f.rtcSrc === 'lse' ? 32768 : f.rtcSrc === 'lsi' ? 40000 : (clock.hseHz ?? 8e6) / 32,
      };
    if (name.endsWith('CEC'))
      return {
        source: o.cecSource === 'lse' ? 'LSE' : 'HSI',
        divider: o.cecSource === 'lse' ? '/ 1' : '/ 244',
        hz: o.cecSource === 'lse' ? 32768 : 8e6 / 244,
      };
    if (name.startsWith('ADC'))
      return o.adcSource === 'pclk'
        ? { source: 'PCLK', divider: '/ ' + clock.adcDiv, hz: clock.pclk1 / (clock.adcDiv ?? 4) }
        : { source: 'HSI14', divider: '/ 1', hz: 14e6 };
    if (name.startsWith('I2S')) return { source: 'SYSCLK', divider: '/ 1', hz: clock.sysclk };
    if (name === 'WWDG') return { source: 'PCLK', divider: '/ 4096', hz: clock.pclk1 / 4096 };
    if (name !== 'IWDG' && busOf(name, false, true) !== 'AHB') {
      const twice = isTimer(name) && clock.apb1Div > 1;
      return { source: twice ? 'PCLK × 2' : 'PCLK', divider: '/ 1', hz: clock.pclk1 * (twice ? 2 : 1) };
    }
  }
  if (state.project.family.startsWith('STM32F4')) {
    const f=f4Clocks(state.project.deviceName,state.clockOverrides,state.rcc,clock.inputHz/clock.pllM,
      id=>!!state.objectConfigs[id]?.mode,state.objectConfigs.SAI1?.params, state.objectConfigs.LTDC?.params);
    if(name==='RTC'){
      const source=String(state.objectConfigs.RTC?.params?.clockSource??'lse').toUpperCase();
      return { source, divider:source==='HSE'?'/ '+f.rtcDiv:'/ 1',hz:source==='HSE'?(clock.hseHz??8e6)/f.rtcDiv:source==='LSI'?32000:32768 };
    }
    if (/^I2S[23]$/.test(name)) return {source:f.i2sSource==='external'?'I2S_CKIN':'PLLI2S',divider:'/ '+(f.i2sSource==='external'?1:f.i2sR),hz:f.i2sHz};
    if (/^USB|^SDIO$|^RNG$/.test(name)) return {source:'PLL VCO',divider:'/ '+clock.pllQ,hz:clock.inputHz*clock.pllN/clock.pllM/clock.pllQ};
    if (name==='LTDC') return {source:'PLLSAI R',divider:'/ '+f.lcdDiv,hz:f.lcdHz};
    if (name==='SAI1') return {source:f.saiSource.toUpperCase(),divider:'/ '+(f.saiSource==='external'?1:f.saiSource==='plli2s'?f.i2sQ*f.i2sDiv:f.saiQ*f.saiDiv),hz:f.saiHz[f.saiSource]};
    if (name==='WWDG') return {source:'PCLK1',divider:'/ 4096',hz:clock.pclk1/4096};
  }
  if (isF1 && name === 'RTC') {
    const source = String(state.objectConfigs.RTC?.params?.clockSource ?? 'lse').toUpperCase();
    return { source, divider: source === 'HSE' ? '/ 128' : '/ 1', hz: source === 'HSE' ? (clock.hseHz ?? 8e6)/128 : source === 'LSI' ? 40000 : 32768 };
  }
  if (isF1 && /^USB/.test(name)) return {source:'PLLCLK', divider:'/ '+clock.usbDiv, hz:clock.inputHz*clock.pllN/(clock.usbDiv ?? 1.5)};
  if (isF1 && /^I2S[23]$/.test(name)) {
    const source = name === 'I2S2' ? clock.i2s2Source : clock.i2s3Source;
    return {source:source === 'pll3' ? 'PLL3 VCO' : 'SYSCLK', divider:'/ 1', hz:(name === 'I2S2' ? clock.i2s2Hz : clock.i2s3Hz) ?? clock.sysclk};
  }
  if (isF1 && name === 'WWDG') return {source:'PCLK1',divider:'/ 4096',hz:clock.pclk1/4096};
  if (/^RTC$/.test(name)) return { source: state.rcc.lse ? 'LSE' : 'LSI', divider: '/ 1', hz: state.rcc.lse ? 32_768 : (isF1 || isF0 ? 40_000 : 32_000) };
  if (/^IWDG$|^WWDG$/.test(name)) return { source: 'LSI', divider: '/ 1', hz: isF1 || isF0 ? 40_000 : 32_000 };
  if (/^USB/.test(name)) return { source: isF0 ? 'HSI48 / PLL' : 'PLLQ', divider: '/ 1', hz: clock.usbHz ?? 0 };
  if (/^ADC/.test(name)) return { source: 'PCLK2', divider: `/ ${Number(state.clockOverrides.adcDiv ?? (isF1 ? 6 : 4))}`, hz: clock.pclk2 / Number(state.clockOverrides.adcDiv ?? (isF1 ? 6 : 4)) };
  if (/^DAC$/.test(name)) return { source: 'PCLK1', divider: '/ 1', hz: clock.pclk1 };
  const bus = busOf(name, isF1, isF0);
  if (bus === 'APB1') {
    const timer = isTimer(name);
    return { source: timer && clock.apb1Div > 1 ? 'PCLK1 × 2' : 'PCLK1', divider: '/ 1', hz: timer && clock.apb1Div > 1 ? clock.pclk1 * 2 : clock.pclk1 };
  }
  if (bus === 'APB2') {
    const timer = isTimer(name);
    return { source: timer && clock.apb2Div > 1 ? 'PCLK2 × 2' : 'PCLK2', divider: '/ 1', hz: timer && clock.apb2Div > 1 ? clock.pclk2 * 2 : clock.pclk2 };
  }
  return { source: 'HCLK', divider: '/ 1', hz: clock.hclk };
}

function gateOf(name: string, bus: Bus, isF1: boolean, isF0: boolean): string {
  const suffix = name.match(/\d+$/)?.[0] ?? '';
  const base = name.replace(/\d+$/, '');
  if (isF1) {
    if (name.startsWith('GPIO')) return `RCC_APB2ENR_IOP${name.slice(-1)}EN`;
    if (bus === 'AHB') return `RCC_AHBENR_${base}${suffix}EN`;
    if (bus === 'APB2') return `RCC_APB2ENR_${base}${suffix}EN`;
    return `RCC_APB1ENR_${base}${suffix}EN`;
  }
  if (isF0) {
    if (bus === 'AHB') return `RCC_AHBPeriph_${name}`;
    if (bus === 'APB2') return `RCC_APB2Periph_${name}`;
    return `RCC_APB1Periph_${name}`;
  }
  if (bus === 'APB1') return `RCC_APB1ENR_${name.replace(/\d+$/, '')}${name.match(/\d+$/)?.[0] ?? ''}EN`;
  if (bus === 'APB2') return `RCC_APB2ENR_${name.replace(/\d+$/, '')}${name.match(/\d+$/)?.[0] ?? ''}EN`;
  if (bus === 'AHB2') return `RCC_AHB2ENR_${name.replace(/\d+$/, '')}EN`;
  return `RCC_AHB1ENR_${name.replace(/\d+$/, '')}EN`;
}

const BUS_ORDER: Bus[] = ['AHB1', 'AHB2', 'AHB', 'APB2', 'APB1'];

export default function PeripheralClocks({ state }: { state: GuiState }) {
  const [query, setQuery] = useState('');
  const [onlyEnabled, setOnlyEnabled] = useState(true);
  const isF1 = state.project.family.startsWith('STM32F1');
  const isF0 = state.project.family.startsWith('STM32F0');
  const rows = useMemo(() => {
    return state.peripherals
      .filter((peripheral) => !onlyEnabled || peripheral.active)
      .map((peripheral) => {
        const bus = busOf(peripheral.instance, isF1, isF0);
        const clock = clockOf(peripheral, state, isF1, isF0);
        return { ...clock, name: peripheral.instance, bus, gate: gateOf(peripheral.instance, bus, isF1, isF0), state: peripheral.active ? (clock.hz > 0 ? 'OK' : '—') : 'OFF' };
      })
      .filter((row) => !query || `${row.name} ${row.bus} ${row.source} ${row.gate}`.toLowerCase().includes(query.toLowerCase()))
      .sort((a, b) => BUS_ORDER.indexOf(a.bus) - BUS_ORDER.indexOf(b.bus) || a.name.localeCompare(b.name, undefined, { numeric: true }));
  }, [state.peripherals, state.clock, state.objectConfigs, state.rcc.lse, state.clockOverrides.adcDiv, onlyEnabled, query, isF1, isF0]);

  const groups = BUS_ORDER.map((bus) => ({ bus, rows: rows.filter((row) => row.bus === bus) })).filter((group) => group.rows.length > 0);

  return (
    <div className="clock-peripheral-page">
      <div className="clock-peripheral-toolbar">
        <div className="clock-peripheral-search"><span>⌕</span><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索外设 / 总线 / 时钟源" /></div>
        <span className="clock-peripheral-count">已开启 {rows.length} 个</span>
        <label className="clock-peripheral-switch"><input type="checkbox" checked={onlyEnabled} onChange={(event) => setOnlyEnabled(event.target.checked)} /><i />仅显示已开启</label>
      </div>
      <div className="clock-peripheral-scroll">
        <table className="clock-peripheral-table">
          <thead><tr><th>外设</th><th>总线</th><th>时钟源</th><th>分频</th><th>频率</th><th>使能位</th><th>状态</th></tr></thead>
          <tbody>
            {groups.map((group) => (
              <Fragment key={group.bus}>
                <tr className="clock-peripheral-group" key={`g-${group.bus}`}><td colSpan={7}>{group.bus} · {group.bus === 'APB1' ? mhz(state.clock.pclk1) : group.bus === 'APB2' ? mhz(isF0 ? state.clock.pclk1 : state.clock.pclk2) : mhz(state.clock.hclk)}</td></tr>
                {group.rows.map((row) => (
                  <tr key={row.name}>
                    <td><b>{row.name}</b></td><td className="mono">{row.bus}</td><td>{row.source}</td><td>{row.divider}</td><td className="freq">{mhz(row.hz)}</td><td className="mono gate">{row.gate}</td><td className="ok">{row.state}</td>
                  </tr>
                ))}
              </Fragment>
            ))}
            {rows.length === 0 && <tr><td colSpan={7} className="clock-peripheral-empty">当前没有开启的外设。</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
