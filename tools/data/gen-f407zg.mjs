// 一次性数据生成脚本：由 STM32F407VGT6（LQFP100）扩展出 STM32F407ZGT6（LQFP144）
// 说明：S0 阶段仍为 partial 封装数据（无物理引脚号）；正式数据应由导入流水线生成。
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const root = process.cwd();
const srcFile = join(root, 'packs/st.stm32f4/devices/STM32F407VGT6.json');
const outFile = join(root, 'packs/st.stm32f4/devices/STM32F407ZGT6.json');

const src = JSON.parse(await readFile(srcFile, 'utf8'));
const dev = structuredClone(src);

dev.id = 'st.stm32f4/STM32F407ZGT6';
dev.series = 'STM32F407';
dev.coverage = 'partial';

const pkg = dev.packages[0];
pkg.name = 'LQFP144';
pkg.pinCount = 144;
pkg.note = 'S0 验证用部分封装数据：GPIOA-G + PH0/1，无物理引脚号；完整 LQFP144 数据待补';

const pin = (name, mux = [], caps = ['ft']) => {
  const [, portWithP, index] = /^(P[A-Z])(\d+)$/.exec(name) ?? [];
  return { name, type: 'io', port: portWithP?.slice(1), index: Number(index), caps, mux };
};

const F = [
  pin('PF0', [{ signal: 'I2C2_SDA', af: 'AF4' }, { signal: 'FSMC_A0', af: 'AF12' }]),
  pin('PF1', [{ signal: 'I2C2_SCL', af: 'AF4' }, { signal: 'FSMC_A1', af: 'AF12' }]),
  pin('PF2', [{ signal: 'FSMC_A2', af: 'AF12' }]),
  pin('PF3', [{ signal: 'ADC3_IN9', af: 'analog' }, { signal: 'FSMC_A3', af: 'AF12' }], ['analog']),
  pin('PF4', [{ signal: 'ADC3_IN14', af: 'analog' }, { signal: 'FSMC_A4', af: 'AF12' }], ['analog']),
  pin('PF5', [{ signal: 'ADC3_IN15', af: 'analog' }, { signal: 'FSMC_A5', af: 'AF12' }], ['analog']),
  pin('PF6', [{ signal: 'ADC3_IN4', af: 'analog' }, { signal: 'FSMC_NIORD', af: 'AF12' }], ['analog']),
  pin('PF7', [{ signal: 'ADC3_IN5', af: 'analog' }, { signal: 'FSMC_NREG', af: 'AF12' }], ['analog']),
  pin('PF8', [{ signal: 'ADC3_IN6', af: 'analog' }, { signal: 'FSMC_NIOWR', af: 'AF12' }], ['analog']),
  pin('PF9', [{ signal: 'ADC3_IN7', af: 'analog' }, { signal: 'FSMC_CD', af: 'AF12' }], ['analog']),
  pin('PF10', [{ signal: 'ADC3_IN8', af: 'analog' }, { signal: 'FSMC_INTR', af: 'AF12' }], ['analog']),
  pin('PF11', [{ signal: 'FSMC_SDNRAS', af: 'AF12' }]),
  pin('PF12', [{ signal: 'FSMC_A6', af: 'AF12' }]),
  pin('PF13', [{ signal: 'FSMC_A7', af: 'AF12' }]),
  pin('PF14', [{ signal: 'FSMC_A8', af: 'AF12' }]),
  pin('PF15', [{ signal: 'FSMC_A9', af: 'AF12' }]),
];

const G = [
  pin('PG0', [{ signal: 'FSMC_A10', af: 'AF12' }]),
  pin('PG1', [{ signal: 'FSMC_A11', af: 'AF12' }]),
  pin('PG2', [{ signal: 'FSMC_A12', af: 'AF12' }]),
  pin('PG3', [{ signal: 'FSMC_A13', af: 'AF12' }]),
  pin('PG4', [{ signal: 'FSMC_A14', af: 'AF12' }]),
  pin('PG5', [{ signal: 'FSMC_A15', af: 'AF12' }]),
  pin('PG6', [{ signal: 'FSMC_INT2', af: 'AF12' }]),
  pin('PG7', [{ signal: 'FSMC_INT3', af: 'AF12' }]),
  pin('PG8', [{ signal: 'ETH_PPS_OUT', af: 'AF11' }]),
  pin('PG9', [{ signal: 'USART6_RX', af: 'AF8' }]),
  pin('PG10', [{ signal: 'FSMC_NE3', af: 'AF12' }]),
  pin('PG11', [{ signal: 'ETH_TX_EN', af: 'AF11' }]),
  pin('PG12', [{ signal: 'FSMC_NE4', af: 'AF12' }]),
  pin('PG13', [{ signal: 'ETH_TXD0', af: 'AF11' }]),
  pin('PG14', [{ signal: 'USART6_TX', af: 'AF8' }, { signal: 'ETH_TXD1', af: 'AF11' }]),
  pin('PG15', [{ signal: 'FSMC_SDNCAS', af: 'AF12' }]),
];

const keep = new Set(['PH0', 'PH1', 'NRST', 'BOOT0', 'VBAT', 'VDDA', 'VSSA', 'VDD', 'VSS']);
pkg.pins = [
  ...pkg.pins.filter((p) => !keep.has(p.name)),
  ...F,
  ...G,
  ...pkg.pins.filter((p) => keep.has(p.name)),
];

dev.peripherals.push(
  { instance: 'GPIOF', ip: 'gpio-f4', base: '0x40021400', bus: 'AHB1', clockGate: 'RCC_AHB1ENR_GPIOFEN' },
  { instance: 'GPIOG', ip: 'gpio-f4', base: '0x40021800', bus: 'AHB1', clockGate: 'RCC_AHB1ENR_GPIOGEN' },
  { instance: 'ADC3', ip: 'adc-f4', base: '0x40012200', bus: 'APB2', irq: ['ADC_IRQn'], clockGate: 'RCC_APB2ENR_ADC3EN' },
);

await writeFile(outFile, `${JSON.stringify(dev, null, 2)}\n`, 'utf8');
console.log(`wrote ${outFile}: ${pkg.pins.length} pins`);
