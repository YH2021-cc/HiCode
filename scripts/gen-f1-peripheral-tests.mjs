import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const repo = 'D:/EmbeddedTool/MGCode';
const outRoot = 'E:/test';
const base = {
  schema: 'mgcode.project/v1',
  device: {
    id: 'st.stm32f1/STM32F103ZETx',
    package: 'LQFP144',
    pack: 'st.stm32f1@0.1.0',
  },
  sdk: { adapter: 'st-spl-f1', path: `${repo}/packages/st.spl.f1`, mode: 'copy' },
  toolchain: { id: 'cmake-gcc', compiler: 'gcc', generateUnderRoot: false, heapSize: '0x200', stackSize: '0x400' },
  clocks: { sources: { HSE: { enabled: true, freq: 8000000 } }, targets: { SYSCLK: 72000000 } },
  pins: {},
  peripherals: {},
};

const uartParams = {
  baudRate: 115200,
  wordLength: '8b',
  parity: 'none',
  stopBits: '1',
  flowControl: 'none',
  dataDirection: 'rx_tx',
};

const cases = [
  {
    name: 'gpio',
    pins: { PB0: { signal: 'GPIO_Output', label: 'LED0' } },
    peripherals: {},
    expect: [/GPIO_Init\(GPIOB/, /GPIO_Pin_0/, /Bit_RESET/],
  },
  {
    name: 'usart',
    pins: { PA9: { signal: 'USART1_TX' }, PA10: { signal: 'USART1_RX' } },
    peripherals: { USART1: { mode: 'Asynchronous', params: uartParams }, NVIC: { mode: 'Enabled', params: {} } },
    expect: [/USART1/, /115200/, /USART_WordLength_8b/, /USART_Parity_No/, /USART_StopBits_1/],
  },
  {
    name: 'usart_dma',
    pins: { PA9: { signal: 'USART1_TX' }, PA10: { signal: 'USART1_RX' }, PB0: { signal: 'GPIO_Output', label: 'LED0' } },
    peripherals: {
      USART1: {
        mode: 'Asynchronous',
        params: uartParams,
        dma: [{ request: 'USART1_RX', stream: 'DMA1 Channel5', direction: 'p2m', priority: 'low' }],
      },
    },
    expect: [/USART1/, /DMA1_Channel5/, /DMA_DIR_PeripheralSRC/],
  },
  {
    name: 'tim_pwm',
    pins: { PA0: { signal: 'TIM2_CH1' } },
    peripherals: {
      TIM2: { mode: 'Enabled', params: { prescaler: 71, counterPeriod: 999, ch1Mode: 'pwm', ch1Pulse: 500 } },
    },
    expect: [/TIM2/, /71/, /999/, /TIM_OCMode_PWM1/, /500/],
  },
  {
    name: 'adc',
    pins: { PA0: { signal: 'ADC1_IN0' } },
    peripherals: {
      ADC1: {
        mode: 'Enabled',
        params: {
          scan: false,
          continuous: false,
          nbrOfConversion: 1,
          dataAlign: 'right',
          channels: [{ channel: '0', samplingTime: '56' }],
        },
      },
    },
    expect: [/ADC1/, /ADC_Channel_0/, /ADC_SampleTime_55Cycles5/],
  },
  {
    name: 'dac',
    pins: { PA4: { signal: 'DAC_OUT1' } },
    peripherals: {
      DAC: { mode: 'Enabled', params: { out1: true, out1Buffer: true, out1Trigger: 'none', out1Wave: 'none' } },
    },
    expect: [/DAC_Init/, /DAC_Channel_1/, /DAC_Trigger_None/],
  },
  {
    name: 'spi',
    pins: { PA5: { signal: 'SPI1_SCK' }, PA6: { signal: 'SPI1_MISO' }, PA7: { signal: 'SPI1_MOSI' } },
    peripherals: {
      SPI1: {
        mode: 'Enabled',
        params: {
          direction: 'full',
          mode: 'master',
          dataSize: '8',
          cpol: 'low',
          cpha: '1edge',
          nss: 'software',
          prescaler: 2,
          firstBit: 'msb',
        },
      },
    },
    expect: [/SPI1/, /SPI_Mode_Master/, /SPI_DataSize_8b/, /SPI_CPOL_Low/, /SPI_CPHA_1Edge/, /SPI_BaudRatePrescaler_2/, /SPI_NSS_Soft/, /SPI_FirstBit_MSB/],
  },
  {
    name: 'i2c',
    pins: { PB6: { signal: 'I2C1_SCL' }, PB7: { signal: 'I2C1_SDA' } },
    peripherals: {
      I2C1: { mode: 'Enabled', params: { clockSpeed: 100000, dutyCycle: '2', ownAddress1: 0, ack: true, addressingMode: '7' } },
    },
    expect: [/I2C1/, /100000/, /I2C_DutyCycle_2/, /I2C_AcknowledgedAddress_7bit/, /I2C_Mode_I2C/],
  },
  {
    name: 'can',
    pins: { PA11: { signal: 'CAN_RX' }, PA12: { signal: 'CAN_TX' } },
    peripherals: {
      CAN1: {
        mode: 'Enabled',
        params: { prescaler: 42, bs1: 1, bs2: 1, sjw: 1, nart: true, filterEnabled: true, filterBank: 0, filterMode: 'mask', filterScale: '32', filterId: 0, filterMask: 0 },
      },
    },
    expect: [/CAN1/, /42/, /CAN_FilterMode_IdMask/, /CAN_SJW_1tq/, /CAN_BS1_1tq/],
  },
  {
    name: 'rtc',
    pins: {},
    peripherals: { RTC: { mode: 'Enabled', params: { clockSource: 'lse', asyncPrescaler: 127, syncPrescaler: 255 } } },
    expect: [/RTC/, /RTC_ReadBackupRegister|RTC_SetPrescaler/],
  },
  {
    name: 'iwdg_wwdg',
    pins: {},
    peripherals: {
      IWDG: { mode: 'Enabled', params: { prescaler: '4', reload: 4095 } },
      WWDG: { mode: 'Enabled', params: { prescaler: '1', window: 80, counter: 127, ewi: true } },
    },
    expect: [/IWDG/, /IWDG_Prescaler_4/, /IWDG_WriteAccess_Enable/, /WWDG/, /WWDG_Prescaler_1/, /WWDG_SetWindowValue\(80U\)/],
  },
  {
    name: 'crc',
    pins: {},
    peripherals: { CRC: { mode: 'Enabled', params: {} } },
    expect: [/CRC/],
  },
  {
    name: 'exti',
    pins: { PB0: { signal: 'GPIO_Input', extiLine: 0, extiMode: 'interrupt', extiEdge: 'rising' } },
    peripherals: {},
    expect: [/EXTI0_IRQHandler/, /EXTI_Trigger_Rising/],
  },
  {
    name: 'sdio',
    pins: { PC8: { signal: 'SDIO_D0' }, PC9: { signal: 'SDIO_D1' }, PC10: { signal: 'SDIO_D2' }, PC11: { signal: 'SDIO_D3' }, PC12: { signal: 'SDIO_CK' }, PD2: { signal: 'SDIO_CMD' } },
    peripherals: { SDIO: { mode: 'Enabled', params: { clockEdge: 'rising', busWidth: '4', clockDiv: 0 } } },
    expect: [/SDIO/, /SDIO_BusWide_4b/, /SDIO_ClockEdge_Rising/],
  },
  {
    name: 'fsmc',
    pins: { PD7: { signal: 'FSMC_NE1' }, PD5: { signal: 'FSMC_NWE' }, PD4: { signal: 'FSMC_NOE' }, PD14: { signal: 'FSMC_D0' }, PD15: { signal: 'FSMC_D1' } },
    peripherals: { FSMC_NOR1: { mode: 'Enabled', params: { memoryType: 'sram', dataWidth: '16', asyncWait: true, writeBurst: true } } },
    expect: [/FSMC_NORSRAMInit/, /FSMC_MemoryType_SRAM/, /FSMC_MemoryDataWidth_16b/, /FSMC_WriteBurst_Enable/],
  },
];

mkdirSync(outRoot, { recursive: true });
const results = [];
for (const c of cases) {
  const dir = path.join(outRoot, c.name);
  mkdirSync(dir, { recursive: true });
  const project = {
    ...base,
    name: `f103ze_${c.name}`,
    pins: c.pins,
    peripherals: c.peripherals,
    codegen: { outputDir: 'generated', generateProject: true },
  };
  const projectPath = path.join(dir, `${c.name}.mgproj`);
  writeFileSync(projectPath, JSON.stringify(project, null, 2));
  const r = spawnSync(process.execPath, [path.join(repo, 'node_modules/tsx/dist/cli.mjs'), 'src/cli.ts', 'gen', '-p', projectPath, '--packs', 'packs', '-o', dir], { cwd: repo, encoding: 'utf8' });
  const ok = r.status === 0;
  results.push({ name: c.name, gen: ok, stderr: (r.stderr || '').trim().slice(-300) });
  if (!ok) continue;
  const readGenerated = (p) => existsSync(path.join(dir, p)) ? readFileSync(path.join(dir, p), 'utf8') : '';
  const main = readGenerated('Core/Src/main.c');
  const all = ['Core/Src/main.c', 'Core/Src/mg_uart.c', 'Core/Src/mg_tim.c', 'Core/Src/mg_adc.c', 'Core/Src/mg_dac.c', 'Core/Src/mg_spi.c', 'Core/Src/mg_i2c.c', 'Core/Src/mg_can.c', 'Core/Src/mg_rtc.c', 'Core/Src/mg_wdg.c', 'Core/Src/mg_crc.c', 'Core/Src/mg_sdio.c', 'Core/Src/stm32f10x_it.c', 'Core/Src/mg_fsmc.c', 'Core/Src/mg_exti.c', 'Core/Src/mg_gpio.c', 'Core/Src/mg_dma.c'].map(readGenerated).join('\n');
  const verify = c.expect.map((re) => ({ pattern: String(re), ok: re.test(all) }));
  results[results.length - 1].verify = verify;
  results[results.length - 1].pass = verify.every((v) => v.ok);
}
writeFileSync(path.join(outRoot, 'report.json'), JSON.stringify(results, null, 2));
console.log(JSON.stringify(results, null, 2));
