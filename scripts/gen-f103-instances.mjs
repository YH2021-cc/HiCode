import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const repo = 'D:/EmbeddedTool/MGCode';
const outRoot = 'E:/test/f103zet6-instances';
const base = {
  schema: 'mgcode.project/v1',
  device: { id: 'st.stm32f1/STM32F103ZETx', package: 'LQFP144', pack: 'st.stm32f1@0.1.0' },
  sdk: { adapter: 'st-spl-f1', path: `${repo}/packages/st.spl.f1`, mode: 'copy' },
  toolchain: { id: 'cmake-gcc', compiler: 'gcc', generateUnderRoot: false, heapSize: '0x200', stackSize: '0x400' },
  clocks: { sources: { HSE: { enabled: true, freq: 8000000 } }, targets: { SYSCLK: 72000000 } },
  pins: {}, peripherals: {},
};
const uart = { baudRate: 115200, wordLength: '8b', parity: 'none', stopBits: '1', flowControl: 'none', dataDirection: 'rx_tx' };
const spi = { direction: 'full', mode: 'master', dataSize: '8', cpol: 'low', cpha: '1edge', nss: 'software', prescaler: 4, firstBit: 'msb' };
const i2c = { clockSpeed: 100000, dutyCycle: '2', ownAddress1: 0, ack: true, addressingMode: '7' };
const cases = [
  ['usart1', { PA9: { signal: 'USART1_TX' }, PA10: { signal: 'USART1_RX' } }, { USART1: { mode: 'Asynchronous', params: uart } }],
  ['usart2', { PA2: { signal: 'USART2_TX' }, PA3: { signal: 'USART2_RX' } }, { USART2: { mode: 'Asynchronous', params: uart } }],
  ['usart3', { PB10: { signal: 'USART3_TX' }, PB11: { signal: 'USART3_RX' } }, { USART3: { mode: 'Asynchronous', params: uart } }],
  ['uart4', { PC10: { signal: 'UART4_TX' }, PC11: { signal: 'UART4_RX' } }, { UART4: { mode: 'Asynchronous', params: uart } }],
  ['uart5', { PC12: { signal: 'UART5_TX' }, PD2: { signal: 'UART5_RX' } }, { UART5: { mode: 'Asynchronous', params: uart } }],
  ['multi_usart', { PA9: { signal: 'USART1_TX' }, PA10: { signal: 'USART1_RX' }, PA2: { signal: 'USART2_TX' }, PA3: { signal: 'USART2_RX' }, PB10: { signal: 'USART3_TX' }, PB11: { signal: 'USART3_RX' }, PC10: { signal: 'UART4_TX' }, PC11: { signal: 'UART4_RX' }, PC12: { signal: 'UART5_TX' }, PD2: { signal: 'UART5_RX' } }, { USART1: { mode: 'Asynchronous', params: uart }, USART2: { mode: 'Asynchronous', params: uart }, USART3: { mode: 'Asynchronous', params: uart }, UART4: { mode: 'Asynchronous', params: uart }, UART5: { mode: 'Asynchronous', params: uart } }],
  ['spi1', { PA5: { signal: 'SPI1_SCK' }, PA6: { signal: 'SPI1_MISO' }, PA7: { signal: 'SPI1_MOSI' } }, { SPI1: { mode: 'Enabled', params: spi } }],
  ['spi2', { PB13: { signal: 'SPI2_SCK' }, PB14: { signal: 'SPI2_MISO' }, PB15: { signal: 'SPI2_MOSI' } }, { SPI2: { mode: 'Enabled', params: spi } }],
  ['spi3', { PB3: { signal: 'SPI3_SCK' }, PB4: { signal: 'SPI3_MISO' }, PB5: { signal: 'SPI3_MOSI' } }, { SPI3: { mode: 'Enabled', params: spi } }],
  ['i2c1', { PB6: { signal: 'I2C1_SCL' }, PB7: { signal: 'I2C1_SDA' } }, { I2C1: { mode: 'Enabled', params: i2c } }],
  ['i2c2', { PB10: { signal: 'I2C2_SCL' }, PB11: { signal: 'I2C2_SDA' } }, { I2C2: { mode: 'Enabled', params: i2c } }],
  ['adc1', { PA0: { signal: 'ADC1_IN0' } }, { ADC1: { mode: 'Enabled', params: { scan: false, continuous: false, nbrOfConversion: 1, dataAlign: 'right', channels: [{ channel: '0', samplingTime: '56' }] } } }],
  ['adc2', { PA1: { signal: 'ADC2_IN1' } }, { ADC2: { mode: 'Enabled', params: { scan: false, continuous: false, nbrOfConversion: 1, dataAlign: 'right', channels: [{ channel: '1', samplingTime: '56' }] } } }],
  ['adc3', { PF6: { signal: 'ADC3_IN4' } }, { ADC3: { mode: 'Enabled', params: { scan: false, continuous: false, nbrOfConversion: 1, dataAlign: 'right', channels: [{ channel: '4', samplingTime: '56' }] } } }],
  ['tim1', { PA8: { signal: 'TIM1_CH1' } }, { TIM1: { mode: 'Enabled', params: { prescaler: 71, counterPeriod: 999, ch1Mode: 'pwm', ch1Pulse: 500 } } }],
  ['tim3', { PA6: { signal: 'TIM3_CH1' } }, { TIM3: { mode: 'Enabled', params: { prescaler: 71, counterPeriod: 999, ch1Mode: 'pwm', ch1Pulse: 500 } } }],
  ['tim4', { PB6: { signal: 'TIM4_CH1' } }, { TIM4: { mode: 'Enabled', params: { prescaler: 71, counterPeriod: 999, ch1Mode: 'pwm', ch1Pulse: 500 } } }],
  ['tim8', { PC6: { signal: 'TIM8_CH1' } }, { TIM8: { mode: 'Enabled', params: { prescaler: 71, counterPeriod: 999, ch1Mode: 'pwm', ch1Pulse: 500 } } }],
  ['can1', { PA11: { signal: 'CAN_RX' }, PA12: { signal: 'CAN_TX' } }, { CAN1: { mode: 'Enabled', params: { prescaler: 42, bs1: 1, bs2: 1, sjw: 1, nart: true, filterEnabled: true, filterBank: 0, filterMode: 'mask', filterScale: '32', filterId: 0, filterMask: 0 } } }],
];
mkdirSync(outRoot, { recursive: true });
const results = [];
for (const [name, pins, peripherals] of cases) {
  const dir = path.join(outRoot, name);
  mkdirSync(dir, { recursive: true });
  const project = { ...base, name: `f103ze_${name}`, pins, peripherals, codegen: { outputDir: 'generated', generateProject: true } };
  const projectPath = path.join(dir, `${name}.mgproj`);
  writeFileSync(projectPath, JSON.stringify(project, null, 2));
  const gen = spawnSync(process.execPath, [path.join(repo, 'node_modules/tsx/dist/cli.mjs'), 'src/cli.ts', 'gen', '-p', projectPath, '--packs', 'packs', '-o', dir], { cwd: repo, encoding: 'utf8' });
  const rec = { name, gen: gen.status === 0, error: gen.status === 0 ? '' : (gen.stderr || '').trim().slice(-400) };
  if (rec.gen) {
    const build = spawnSync(process.execPath, [path.join(repo, 'node_modules/tsx/dist/cli.mjs'), 'src/cli.ts', 'build', '-p', projectPath, '--packs', 'packs', '-o', dir], { cwd: repo, encoding: 'utf8' });
    rec.build = build.status === 0;
    rec.buildError = build.status === 0 ? '' : (build.stdout || '').trim().split('\n').slice(-4).join(' | ').slice(-500);
    const src = ['Core/Src/mg_uart.c','Core/Src/mg_spi.c','Core/Src/mg_i2c.c','Core/Src/mg_adc.c','Core/Src/mg_tim.c','Core/Src/mg_can.c'].map((p) => existsSync(path.join(dir,p)) ? readFileSync(path.join(dir,p),'utf8') : '').join('\n');
    rec.handlers = (src.match(/_IRQHandler\s*\(/g) || []).length;
    rec.initFns = (src.match(/void MG_[A-Z0-9_]+_Init/g) || []).length;
  }
  results.push(rec);
  console.log(`${name}: gen=${rec.gen} build=${rec.build ?? '-'} initFns=${rec.initFns ?? '-'} handlers=${rec.handlers ?? '-'} ${rec.error || rec.buildError || ''}`);
}
writeFileSync(path.join(outRoot, 'report.json'), JSON.stringify(results, null, 2));
