import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const repo = 'D:/EmbeddedTool/MGCode';
const outRoot = 'E:/test/f103zet6-matrix';
const sdk = `${repo}/packages/st.spl.f1`;
const base = {
  schema: 'mgcode.project/v1',
  device: { id: 'st.stm32f1/STM32F103ZETx', package: 'LQFP144', pack: 'st.stm32f1@0.1.0' },
  sdk: { adapter: 'st-spl-f1', path: sdk, mode: 'copy' },
  toolchain: { id: 'cmake-gcc', compiler: 'gcc', generateUnderRoot: false, heapSize: '0x200', stackSize: '0x400' },
  clocks: { sources: { HSE: { enabled: true, freq: 8000000 } }, targets: { SYSCLK: 72000000 } },
  pins: {}, peripherals: {},
};
const uart = { baudRate: 115200, wordLength: '8b', parity: 'none', stopBits: '1', flowControl: 'none', dataDirection: 'rx_tx' };
const nvic = { enabled: true, preempt: 1, sub: 0 };
const dma = (request, channel, direction = 'p2m') => [{ request, stream: channel, direction, priority: 'low' }];

const cases = [
  { name: 'gpio_poll', pins: { PB0: { signal: 'GPIO_Output', label: 'LED0' } }, peripherals: {} },
  { name: 'usart_poll', pins: { PA9: { signal: 'USART1_TX' }, PA10: { signal: 'USART1_RX' } }, peripherals: { USART1: { mode: 'Asynchronous', params: uart } } },
  { name: 'usart_irq', pins: { PA9: { signal: 'USART1_TX' }, PA10: { signal: 'USART1_RX' } }, peripherals: { USART1: { mode: 'Asynchronous', params: uart, nvic } } },
  { name: 'usart_dma', pins: { PA9: { signal: 'USART1_TX' }, PA10: { signal: 'USART1_RX' } }, peripherals: { USART1: { mode: 'Asynchronous', params: uart, dma: dma('USART1_RX', 'DMA1 Channel5') } } },
  { name: 'tim_poll', pins: { PA0: { signal: 'TIM2_CH1' } }, peripherals: { TIM2: { mode: 'Enabled', params: { prescaler: 71, counterPeriod: 999, ch1Mode: 'pwm', ch1Pulse: 500 } } } },
  { name: 'tim_irq', pins: { PA0: { signal: 'TIM2_CH1' } }, peripherals: { TIM2: { mode: 'Enabled', params: { prescaler: 71, counterPeriod: 999, ch1Mode: 'pwm', ch1Pulse: 500 }, nvic } } },
  { name: 'tim_dma', pins: { PA0: { signal: 'TIM2_CH1' } }, peripherals: { TIM2: { mode: 'Enabled', params: { prescaler: 71, counterPeriod: 999, ch1Mode: 'pwm', ch1Pulse: 500 }, dma: dma('TIM2_CH1', 'DMA1 Channel5', 'm2p') } } },
  { name: 'adc_poll', pins: { PA0: { signal: 'ADC1_IN0' } }, peripherals: { ADC1: { mode: 'Enabled', params: { scan: false, continuous: false, nbrOfConversion: 1, dataAlign: 'right', channels: [{ channel: '0', samplingTime: '56' }] } } } },
  { name: 'adc_irq', pins: { PA0: { signal: 'ADC1_IN0' } }, peripherals: { ADC1: { mode: 'Enabled', params: { scan: false, continuous: false, nbrOfConversion: 1, dataAlign: 'right', channels: [{ channel: '0', samplingTime: '56' }] }, nvic } } },
  { name: 'adc_dma', pins: { PA0: { signal: 'ADC1_IN0' } }, peripherals: { ADC1: { mode: 'Enabled', params: { scan: false, continuous: false, nbrOfConversion: 1, dataAlign: 'right', channels: [{ channel: '0', samplingTime: '56' }] }, dma: dma('ADC1', 'DMA1 Channel1') } } },
  { name: 'dac_poll', pins: { PA4: { signal: 'DAC_OUT1' } }, peripherals: { DAC: { mode: 'Enabled', params: { out1: true, out1Buffer: true, out1Trigger: 'none', out1Wave: 'none' } } } },
  { name: 'dac_dma', pins: { PA4: { signal: 'DAC_OUT1' } }, peripherals: { DAC: { mode: 'Enabled', params: { out1: true, out1Buffer: true, out1Trigger: 'none', out1Wave: 'none' }, dma: dma('DAC1', 'DMA1 Channel3', 'm2p') } } },
  { name: 'spi_poll', pins: { PA5: { signal: 'SPI1_SCK' }, PA6: { signal: 'SPI1_MISO' }, PA7: { signal: 'SPI1_MOSI' } }, peripherals: { SPI1: { mode: 'Enabled', params: { direction: 'full', mode: 'master', dataSize: '8', cpol: 'low', cpha: '1edge', nss: 'software', prescaler: 2, firstBit: 'msb' } } } },
  { name: 'spi_irq', pins: { PA5: { signal: 'SPI1_SCK' }, PA6: { signal: 'SPI1_MISO' }, PA7: { signal: 'SPI1_MOSI' } }, peripherals: { SPI1: { mode: 'Enabled', params: { direction: 'full', mode: 'master', dataSize: '8', cpol: 'low', cpha: '1edge', nss: 'software', prescaler: 2, firstBit: 'msb' }, nvic } } },
  { name: 'spi_dma', pins: { PA5: { signal: 'SPI1_SCK' }, PA6: { signal: 'SPI1_MISO' }, PA7: { signal: 'SPI1_MOSI' } }, peripherals: { SPI1: { mode: 'Enabled', params: { direction: 'full', mode: 'master', dataSize: '8', cpol: 'low', cpha: '1edge', nss: 'software', prescaler: 2, firstBit: 'msb' }, dma: dma('SPI1_RX', 'DMA1 Channel2') } } },
  { name: 'i2c_poll', pins: { PB6: { signal: 'I2C1_SCL' }, PB7: { signal: 'I2C1_SDA' } }, peripherals: { I2C1: { mode: 'Enabled', params: { clockSpeed: 100000, dutyCycle: '2', ownAddress1: 0, ack: true, addressingMode: '7' } } } },
  { name: 'i2c_irq', pins: { PB6: { signal: 'I2C1_SCL' }, PB7: { signal: 'I2C1_SDA' } }, peripherals: { I2C1: { mode: 'Enabled', params: { clockSpeed: 100000, dutyCycle: '2', ownAddress1: 0, ack: true, addressingMode: '7' }, nvic } } },
  { name: 'i2c_dma', pins: { PB6: { signal: 'I2C1_SCL' }, PB7: { signal: 'I2C1_SDA' } }, peripherals: { I2C1: { mode: 'Enabled', params: { clockSpeed: 100000, dutyCycle: '2', ownAddress1: 0, ack: true, addressingMode: '7' }, dma: dma('I2C1_RX', 'DMA1 Channel7') } } },
  { name: 'can_poll', pins: { PA11: { signal: 'CAN_RX' }, PA12: { signal: 'CAN_TX' } }, peripherals: { CAN1: { mode: 'Enabled', params: { prescaler: 42, bs1: 1, bs2: 1, sjw: 1, nart: true, filterEnabled: true, filterBank: 0, filterMode: 'mask', filterScale: '32', filterId: 0, filterMask: 0 } } } },
  { name: 'can_irq', pins: { PA11: { signal: 'CAN_RX' }, PA12: { signal: 'CAN_TX' } }, peripherals: { CAN1: { mode: 'Enabled', params: { prescaler: 42, bs1: 1, bs2: 1, sjw: 1, nart: true, filterEnabled: true, filterBank: 0, filterMode: 'mask', filterScale: '32', filterId: 0, filterMask: 0 }, nvic } } },
  { name: 'sdio_poll', pins: { PC8: { signal: 'SDIO_D0' }, PC9: { signal: 'SDIO_D1' }, PC10: { signal: 'SDIO_D2' }, PC11: { signal: 'SDIO_D3' }, PC12: { signal: 'SDIO_CK' }, PD2: { signal: 'SDIO_CMD' } }, peripherals: { SDIO: { mode: 'Enabled', params: { clockEdge: 'rising', busWidth: '4', clockDiv: 0 } } } },
  { name: 'sdio_irq', pins: { PC8: { signal: 'SDIO_D0' }, PC9: { signal: 'SDIO_D1' }, PC10: { signal: 'SDIO_D2' }, PC11: { signal: 'SDIO_D3' }, PC12: { signal: 'SDIO_CK' }, PD2: { signal: 'SDIO_CMD' } }, peripherals: { SDIO: { mode: 'Enabled', params: { clockEdge: 'rising', busWidth: '4', clockDiv: 0 }, nvic } } },
  { name: 'sdio_dma', pins: { PC8: { signal: 'SDIO_D0' }, PC9: { signal: 'SDIO_D1' }, PC10: { signal: 'SDIO_D2' }, PC11: { signal: 'SDIO_D3' }, PC12: { signal: 'SDIO_CK' }, PD2: { signal: 'SDIO_CMD' } }, peripherals: { SDIO: { mode: 'Enabled', params: { clockEdge: 'rising', busWidth: '4', clockDiv: 0 }, dma: dma('SDIO_RX', 'DMA2 Channel4') } } },
  { name: 'rtc_alarm', pins: {}, peripherals: { RTC: { mode: 'Enabled', params: { clockSource: 'lse', asyncPrescaler: 127, syncPrescaler: 255, alarmAEnable: true, alarmAHour: 1, alarmAMinute: 2, alarmASecond: 3 }, nvic } } },
  { name: 'wdg', pins: {}, peripherals: { IWDG: { mode: 'Enabled', params: { prescaler: '4', reload: 4095 } }, WWDG: { mode: 'Enabled', params: { prescaler: '1', window: 80, counter: 127, ewi: true } } } },
  { name: 'crc', pins: {}, peripherals: { CRC: { mode: 'Enabled', params: {} } } },
  { name: 'exti', pins: { PB0: { signal: 'GPIO_Input', extiLine: 0, extiMode: 'interrupt', extiEdge: 'rising' } }, peripherals: {} },
  { name: 'fsmc', pins: { PD7: { signal: 'FSMC_NE1' }, PD5: { signal: 'FSMC_NWE' }, PD4: { signal: 'FSMC_NOE' }, PD14: { signal: 'FSMC_D0' }, PD15: { signal: 'FSMC_D1' } }, peripherals: { FSMC_NOR1: { mode: 'Enabled', params: { memoryType: 'sram', dataWidth: '16', asyncWait: true, writeBurst: true } } } },
];

mkdirSync(outRoot, { recursive: true });
const results = [];
for (const c of cases) {
  const dir = path.join(outRoot, c.name);
  mkdirSync(dir, { recursive: true });
  const project = { ...base, name: `f103ze_${c.name}`, pins: c.pins, peripherals: c.peripherals, codegen: { outputDir: 'generated', generateProject: true } };
  const projectPath = path.join(dir, `${c.name}.mgproj`);
  writeFileSync(projectPath, JSON.stringify(project, null, 2));
  const gen = spawnSync(process.execPath, [path.join(repo, 'node_modules/tsx/dist/cli.mjs'), 'src/cli.ts', 'gen', '-p', projectPath, '--packs', 'packs', '-o', dir], { cwd: repo, encoding: 'utf8' });
  const record = { name: c.name, gen: gen.status === 0, genError: gen.status === 0 ? '' : (gen.stderr || '').trim().slice(-500) };
  if (record.gen) {
    const build = spawnSync(process.execPath, [path.join(repo, 'node_modules/tsx/dist/cli.mjs'), 'src/cli.ts', 'build', '-p', projectPath, '--packs', 'packs', '-o', dir], { cwd: repo, encoding: 'utf8' });
    record.build = build.status === 0;
    record.buildOutput = (build.stdout || '').trim().split('\n').slice(-3).join(' | ').slice(-500);
    const read = (p) => (existsSync(path.join(dir, p)) ? readFileSync(path.join(dir, p), 'utf8') : '');
    const all = ['Core/Src/main.c', 'Core/Src/mg_uart.c', 'Core/Src/mg_tim.c', 'Core/Src/mg_adc.c', 'Core/Src/mg_dac.c', 'Core/Src/mg_spi.c', 'Core/Src/mg_i2c.c', 'Core/Src/mg_can.c', 'Core/Src/mg_sdio.c', 'Core/Src/mg_rtc.c', 'Core/Src/mg_fsmc.c', 'Core/Src/mg_exti.c', 'Core/Src/mg_gpio.c', 'Core/Src/mg_dma.c', 'Core/Src/stm32f10x_it.c'].map(read).join('\n');
    record.hasIrqHandler = /_IRQHandler\s*\(/.test(all);
    record.hasItConfig = /_ITConfig\s*\(/.test(all);
    record.hasDma = /(^|[^A-Za-z0-9_])DMA_Init\s*\(/.test(all);
    record.gpioFile = existsSync(path.join(dir, 'Core/Src/mg_gpio.c'));
    record.irqFiles = ['mg_uart.c', 'mg_tim.c', 'mg_adc.c', 'mg_spi.c', 'mg_i2c.c', 'mg_can.c', 'mg_sdio.c', 'mg_rtc.c', 'mg_exti.c'].filter((f) => /_IRQHandler\s*\(/.test(read(`Core/Src/${f}`)));
  }
  results.push(record);
}
writeFileSync(path.join(outRoot, 'report.json'), JSON.stringify(results, null, 2));
for (const r of results) console.log(`${r.name}: gen=${r.gen} build=${r.build ?? '-'} irq=${r.hasIrqHandler ?? '-'} it=${r.hasItConfig ?? '-'} dma=${r.hasDma ?? '-'} gpioFile=${r.gpioFile ?? '-'} ${r.genError || ''}`);
