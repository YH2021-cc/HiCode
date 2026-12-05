import { describe, expect, it } from 'vitest';
import { loadProjectFile, resolveProject } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';

async function base() {
  const project = await loadProjectFile('workspace/STM32F407ZGTx/stm32f407zgtx.mgproj');
  project.device = {
    id: 'st.stm32f4/STM32F407ZGTx',
    package: 'LQFP144',
    pack: 'st.stm32f4@0.2.0',
  };
  project.toolchain = {
    id: 'cmake-gcc',
    compiler: 'gcc',
    generateUnderRoot: false,
    heapSize: '0x200',
    stackSize: '0x400',
  };
  return project;
}

function source(files: { path: string; content: string }[], path: string) {
  return files.find((file) => file.path === path)?.content ?? '';
}

describe('STM32F4 SPI/I2C/USART 字段生成', () => {
  it('SPI 生成 TI Mode、NSS Output、CRC、16 位和 LSB', async () => {
    const project = await base();
    project.pins = {
      PA5: { signal: 'SPI1_SCK' },
      PA6: { signal: 'SPI1_MISO' },
      PA7: { signal: 'SPI1_MOSI' },
      PA4: { signal: 'SPI1_NSS' },
    };
    project.peripherals = {
      SPI1: {
        mode: 'Enabled',
        params: {
          tiMode: true,
          ssOutput: true,
          crc: true,
          crcPolynomial: 7,
          dataSize: '16',
          firstBit: 'lsb',
          nss: 'hardware',
          cpol: 'high',
          cpha: '2edge',
        },
      },
    };
    const resolved = await resolveProject(project);
    expect(resolved.diagnostics.filter((item) => item.severity === 'error')).toEqual([]);
    const text = source(renderProject(resolved), 'Core/Src/stl_spi.c');
    expect(text).toContain('SPI_TIModeCmd(SPI1, ENABLE)');
    expect(text).toContain('SPI_SSOutputCmd(SPI1, ENABLE)');
    expect(text).toContain('SPI_CalculateCRC(SPI1, ENABLE)');
    expect(text).toContain('SPI_DataSize_16b');
    expect(text).toContain('SPI_FirstBit_LSB');
    expect(text).toContain('SPI_CPOL_High');
    expect(text).toContain('SPI_CPHA_2Edge');
  });

  it('I2C 生成 OAR2、General Call、模拟/数字滤波', async () => {
    const project = await base();
    project.pins = {
      PB6: { signal: 'I2C1_SCL' },
      PB7: { signal: 'I2C1_SDA' },
    };
    project.peripherals = {
      I2C1: {
        mode: 'Enabled',
        params: {
          dualAddress: true,
          ownAddress2: 0x22,
          generalCall: true,
          analogFilter: true,
          digitalFilter: 5,
          clockSpeed: 400000,
        },
      },
    };
    const resolved = await resolveProject(project);
    expect(resolved.diagnostics.filter((item) => item.severity === 'error')).toEqual([]);
    const text = source(renderProject(resolved), 'Core/Src/stl_i2c.c');
    expect(text).toContain('I2C_DualAddressCmd(I2C1, ENABLE)');
    expect(text).toContain('I2C_OwnAddress2Config(I2C1, 34U)');
    expect(text).toContain('I2C_GeneralCallCmd(I2C1, ENABLE)');
    expect(text).toContain('I2C_AnalogFilterCmd(I2C1, ENABLE)');
    expect(text).toContain('I2C_DigitalFilterConfig(I2C1, 5U)');
  });

  it('USART 生成 8 倍过采样和 One Bit Sampling', async () => {
    const project = await base();
    project.pins = {
      PA9: { signal: 'USART1_TX' },
      PA10: { signal: 'USART1_RX' },
    };
    project.peripherals = {
      USART1: {
        mode: 'Asynchronous',
        params: { overSampling: '8', oneBitMethod: true, wordLength: '9b', parity: 'even' },
      },
    };
    const resolved = await resolveProject(project);
    expect(resolved.diagnostics.filter((item) => item.severity === 'error')).toEqual([]);
    const text = source(renderProject(resolved), 'Core/Src/stl_uart.c');
    expect(text).toContain('USART_OverSampling8Cmd(USART1, ENABLE)');
    expect(text).toContain('USART_OneBitMethodCmd(USART1, ENABLE)');
    expect(text).toContain('USART_WordLength_9b');
    expect(text).toContain('USART_Parity_Even');
  });
});
