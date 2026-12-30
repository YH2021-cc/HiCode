import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { repoRoot } from '../src/core/paths.js';
import { loadProjectFile, resolveProject } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';

const baseFile = join(repoRoot, 'workspace', 'STM32F103C8Tx', 'STM32F103C8Tx.mgproj');

async function generate(mutate: (project: any) => void): Promise<Map<string, string>> {
  const project = await loadProjectFile(baseFile);
  mutate(project);
  const resolved = await resolveProject(project);
  expect(resolved.diagnostics.filter((item) => item.severity === 'error')).toEqual([]);
  return new Map(renderProject(resolved).map((file) => [file.path, file.content]));
}

describe('STM32F1 SDIO / FSMC 生成', () => {
  it('F103ZE SDIO 4-bit 生成 SDIO 初始化、GPIO 和 DMA 配置', async () => {
    const files = await generate((project) => {
      project.device.id = 'st.stm32f1/STM32F103ZETx';
      project.device.package = 'LQFP144';
      project.pins = {
        PC8: { signal: 'SDIO_D0' },
        PC9: { signal: 'SDIO_D1' },
        PC10: { signal: 'SDIO_D2' },
        PC11: { signal: 'SDIO_D3' },
        PC12: { signal: 'SDIO_CK' },
        PD2: { signal: 'SDIO_CMD' },
      };
      project.peripherals = { SDIO: { mode: 'SD 4 bits Wide bus', params: {} } };
    });
    const source = files.get('Core/Src/stl_sdio.c') ?? '';
    expect(source).toContain('SDIO_Init');
    expect(source).toContain('sdio.SDIO_BusWide = SDIO_BusWide_4b');
    const clocks = files.get('Core/Src/stl_system_config.c') ?? '';
    expect(clocks).toContain('RCC_APB2Periph_GPIOC');
    expect(clocks).toContain('RCC_APB2Periph_GPIOD');
  });

  it('F1 独立 I2S2 生成', async () => {
    const files = await generate((project) => {
      project.device.id = 'st.stm32f1/STM32F103ZETx';
      project.device.package = 'LQFP144';
      project.pins = {
        PB12: { signal: 'I2S2_WS' },
        PB13: { signal: 'I2S2_CK' },
        PB15: { signal: 'I2S2_SD' },
      };
      project.peripherals = {
        I2S2: {
          mode: 'Enabled',
          params: { i2sMode: 'master-tx', standard: 'philips', dataFormat: '16', audioFreq: 8000 },
        },
      };
    });
    const source = files.get('Core/Src/stl_spi.c') ?? '';
    expect(source).toContain('void STL_I2S2_Init');
    expect(source).toContain('I2S_Mode_MasterTx');
    expect(files.get('Core/Inc/stl_spi.h')).toContain('STL_I2S2_Init');
  });

  it('F1 I2S 用户常量与 DMA 中断生成', async () => {
    const files = await generate((project) => {
      project.device.id = 'st.stm32f1/STM32F103ZETx';
      project.device.package = 'LQFP144';
      project.pins = {
        PB12: { signal: 'I2S2_WS' },
        PB13: { signal: 'I2S2_CK' },
        PB15: { signal: 'I2S2_SD' },
      };
      project.peripherals = {
        I2S2: {
          mode: 'Enabled',
          params: { i2sMode: 'half-tx-master', standard: 'philips', dataFormat: '16-16', audioFreq: 8000 },
          constants: [{ name: 'I2S_BUFFER_SIZE', value: '64' }],
          dma: [{ request: 'SPI2_TX', stream: 'DMA1 Channel5', direction: 'm2p', priority: 'low', irqTc: true }],
          irqs: [
            { name: 'SPI2 global interrupt', irq: 'SPI2_IRQn', enabled: true, preempt: 1, sub: 0 },
            { name: 'DMA1 Channel5 interrupt', irq: 'DMA1_Channel5_IRQn', enabled: true, preempt: 2, sub: 0 },
          ],
        },
      };
    });
    expect(files.get('Core/Inc/stl_spi.h')).toContain('#define I2S_BUFFER_SIZE 64');
    const source = files.get('Core/Src/stl_spi.c') ?? '';
    expect(source).toContain('nvic.NVIC_IRQChannel = SPI2_IRQn');
    expect(source).toContain('nvic.NVIC_IRQChannel = DMA1_Channel5_IRQn');
    expect(source).toContain('SPI_I2S_DMAReq_Tx');
  });

  it('F1 I2S 接收模式使用 RX DMA', async () => {
    const files = await generate((project) => {
      project.device.id = 'st.stm32f1/STM32F103ZETx';
      project.device.package = 'LQFP144';
      project.pins = {
        PB12: { signal: 'I2S2_WS' },
        PB13: { signal: 'I2S2_CK' },
        PB15: { signal: 'I2S2_SD' },
      };
      project.peripherals = {
        I2S2: {
          mode: 'Enabled',
          params: { i2sMode: 'half-rx-master', standard: 'philips', dataFormat: '16-16', audioFreq: 8000 },
          dma: [{ request: 'SPI2_RX', stream: 'DMA1 Channel4', direction: 'p2m', priority: 'low', irqTc: true }],
          irqs: [
            { name: 'SPI2 global interrupt', irq: 'SPI2_IRQn', enabled: true, preempt: 1, sub: 0 },
            { name: 'DMA1 channel4 global interrupt', irq: 'DMA1_Channel4_IRQn', enabled: true, preempt: 2, sub: 0 },
          ],
        },
      };
    });
    const source = files.get('Core/Src/stl_spi.c') ?? '';
    expect(source).toContain('I2S_Mode_MasterRx');
    expect(source).toContain('SPI_I2S_DMAReq_Rx');
    expect(source).not.toContain('SPI_I2S_DMAReq_Tx');
    expect(source).toContain('nvic.NVIC_IRQChannel = DMA1_Channel4_IRQn');
  });

  it('F1 I2C 双地址生成', async () => {
    const files = await generate((project) => {
      project.pins = {
        PB6: { signal: 'I2C1_SCL' },
        PB7: { signal: 'I2C1_SDA' },
      };
      project.peripherals = {
        I2C1: { mode: 'Enabled', params: { dualAddress: true, ownAddress2: 0x22 } },
      };
    });
    const source = files.get('Core/Src/stl_i2c.c') ?? '';
    expect(source).toContain('I2C_DualAddressCmd(I2C1, ENABLE)');
    expect(source).toContain('I2C_OwnAddress2Config(I2C1, 68U)');
  });

  it('F1 I2C SMBus 与时钟延展生成', async () => {
    const files = await generate((project) => {
      project.pins = {
        PB6: { signal: 'I2C1_SCL' },
        PB7: { signal: 'I2C1_SDA' },
      };
      project.peripherals = {
        I2C1: {
          mode: 'Enabled',
          params: {
            mode: 'smbus-two-wire',
            smbusDeviceAddress: 0x61,
            packetErrorCheck: true,
            noStretch: true,
          },
        },
      };
    });
    const source = files.get('Core/Src/stl_i2c.c') ?? '';
    expect(source).toContain('I2C_Mode_SMBusDevice');
    expect(source).not.toContain('I2C_SMBusAlertConfig(');
    expect(source).not.toContain('I2C_TransmitPEC(I2C1, ENABLE)');
    expect(source).toContain('I2C_CalculatePEC(I2C1, ENABLE)');
    expect(source).toContain('I2C_PECPositionConfig(I2C1, I2C_PECPosition_Next)');
    expect(source).not.toContain('I2C_StretchClockCmd(I2C1');

  });

  it('F1 SPI2 I2S Master 生成 I2S 初始化', async () => {
    const files = await generate((project) => {
      project.device.id = 'st.stm32f1/STM32F103ZETx';
      project.device.package = 'LQFP144';
      project.pins = {
        PB12: { signal: 'I2S2_WS' },
        PB13: { signal: 'I2S2_CK' },
        PB15: { signal: 'I2S2_SD' },
      };
      project.peripherals = {
        SPI2: {
          mode: 'Enabled',
          params: { spiMode: 'i2s-master', i2sStandard: 'philips', i2sDataFormat: '16', i2sAudioFreq: 8000 },
        },
      };
    });
    const source = files.get('Core/Src/stl_spi.c') ?? '';
    expect(source).toContain('I2S_Mode_MasterTx');
    expect(source).toContain('I2S_Standard_Phillips');
    expect(source).toContain('I2S_Init(SPI2, &i2s)');
  });

  it('F1 SPI/I2C DMA 数据宽度受限', async () => {
    const spi = await generate((project) => {
      project.pins = {
        PA5: { signal: 'SPI1_SCK' },
        PA6: { signal: 'SPI1_MISO' },
        PA7: { signal: 'SPI1_MOSI' },
      };
      project.peripherals = {
        SPI1: {
          mode: 'Enabled',
          params: { dataSize: '16' },
          dma: [{ request: 'SPI1_TX', stream: 'DMA1 Channel3', direction: 'm2p', periphDataWidth: 'word', memDataWidth: 'word' }],
        },
      };
    });
    expect(spi.get('Core/Src/stl_spi.c')).toContain('DMA_PeripheralDataSize_HalfWord');
    expect(spi.get('Core/Src/stl_spi.c')).toContain('DMA_MemoryDataSize_HalfWord');

    const i2c = await generate((project) => {
      project.pins = {
        PB6: { signal: 'I2C1_SCL' },
        PB7: { signal: 'I2C1_SDA' },
      };
      project.peripherals = {
        I2C1: {
          mode: 'Enabled',
          params: {},
          dma: [{ request: 'I2C1_TX', stream: 'DMA1 Channel6', direction: 'm2p', periphDataWidth: 'word', memDataWidth: 'word' }],
        },
      };
    });
    expect(i2c.get('Core/Src/stl_i2c.c')).toContain('DMA_PeripheralDataSize_Byte');
    expect(i2c.get('Core/Src/stl_i2c.c')).toContain('DMA_MemoryDataSize_Byte');
  });

  it('F1 SPI 和 I2C 默认生成可覆盖的对齐 DMA 缓冲区', async () => {
    const files = await generate((project) => {
      project.pins = {
        PA5: { signal: 'SPI1_SCK' },
        PA6: { signal: 'SPI1_MISO' },
        PA7: { signal: 'SPI1_MOSI' },
        PB6: { signal: 'I2C1_SCL' },
        PB7: { signal: 'I2C1_SDA' },
      };
      project.peripherals = {
        SPI1: { mode: 'Enabled', params: {}, dma: [{ request: 'SPI1_TX', stream: 'DMA1 Channel3', direction: 'm2p' }] },
        I2C1: { mode: 'Enabled', params: {}, dma: [{ request: 'I2C1_TX', stream: 'DMA1 Channel6', direction: 'm2p' }] },
      };
    });
    const spi = files.get('Core/Src/stl_spi.c') ?? '';
    const i2c = files.get('Core/Src/stl_i2c.c') ?? '';
    expect(spi).toContain('uint8_t STL_SPI1_DMA_BUFFER[16] __attribute__((weak, aligned(4)))');
    expect(i2c).toContain('uint8_t STL_I2C1_DMA_BUFFER[16] __attribute__((weak, aligned(4)))');
  });

  it('F1 USART 收发 DMA 使用独立缓冲区并保留传输数量', async () => {
    const files = await generate((project) => {
      project.pins = { PA9: { signal: 'USART1_TX' }, PA10: { signal: 'USART1_RX' } };
      project.peripherals = {
        USART1: {
          mode: 'Asynchronous', params: { dataDirection: 'rx_tx' },
          dma: [
            { request: 'USART1_RX', stream: 'DMA1 Channel5', direction: 'p2m', bufferSize: 23 },
            { request: 'USART1_TX', stream: 'DMA1 Channel4', direction: 'm2p', bufferSize: 47 },
          ],
        },
      };
    });
    const uart = files.get('Core/Src/stl_uart.c') ?? '';
    for (const [symbol, count] of [['STL_USART1_DMA_BUFFER', 23], ['STL_USART1_DMA_BUFFER_1', 47]]) {
      expect(uart).toContain(`uint8_t ${symbol}[${count}] __attribute__((weak, aligned(4)))`);
      expect(uart).toContain(`dma.DMA_MemoryBaseAddr = (uint32_t)(${symbol});`);
      expect(uart).toContain(`dma.DMA_BufferSize = ${count}U;`);
    }
  });

  it('定时器通道全部 disable 时不生成 OC 初始化', async () => {
    const files = await generate((project) => {
      project.device.id = 'st.stm32f1/STM32F103RCTx';
      project.device.package = 'LQFP64';
      project.pins = {
        PC6: { signal: 'TIM3_CH1' },
        PC7: { signal: 'TIM3_CH2' },
      };
      project.peripherals = {
        TIM3: { mode: 'Enabled', params: {}, dma: [{ request: 'TIM3_CH3', stream: 'DMA1 Channel2', direction: 'p2m' }] },
      };
    });
    const source = files.get('Core/Src/stl_tim.c') ?? '';
    expect(source).not.toContain('TIM_OC1Init');
    expect(source).not.toContain('TIM_OC2Init');
  });

  it('F103ZE FSMC NOR/SRAM 生成 GPIO、时序和使能代码', async () => {
    const files = await generate((project) => {
      project.device.id = 'st.stm32f1/STM32F103ZETx';
      project.device.package = 'LQFP144';
      project.pins = {
        PD0: { signal: 'FSMC_D2' },
        PD1: { signal: 'FSMC_D3' },
        PD4: { signal: 'FSMC_NOE' },
        PD5: { signal: 'FSMC_NWE' },
        PD7: { signal: 'FSMC_NE1' },
      };
      project.peripherals = {
        FSMC_NOR1: {
          mode: 'Enabled',
          params: { memoryType: 'sram', chipSelect: 'NE1', dataWidth: '16' },
        },
      };
    });
    const source = files.get('Core/Src/stl_fsmc.c') ?? '';
    expect(source).toContain('FSMC_NORSRAMInit');
    expect(source).toContain('FSMC_NORSRAMCmd(FSMC_Bank1_NORSRAM1, ENABLE)');
    const clocks = files.get('Core/Src/stl_system_config.c') ?? '';
    expect(clocks).toContain('RCC_AHBPeriph_FSMC');
    expect(source).toContain('FSMC_DataAddressMux_Disable');
  });
});
