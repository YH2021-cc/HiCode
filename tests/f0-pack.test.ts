import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { repoRoot } from '../src/core/paths.js';

const device = JSON.parse(
  readFileSync(join(repoRoot, 'packs', 'st.stm32f0', 'devices', 'STM32F072CBTx.json'), 'utf8'),
) as any;
const pin = (name: string) => device.packages[0].pins.find((item: any) => item.name === name);
const signal = (pinName: string, signalName: string) =>
  pin(pinName)?.mux.find((item: any) => item.signal === signalName);

describe('STM32F0 器件包官方元数据', () => {
  it('引脚复用号来自 STM32CubeMX 数据库', () => {
    expect(signal('PA9', 'USART1_TX')?.af).toBe('1');
    expect(signal('PB6', 'I2C1_SCL')?.af).toBe('1');
    expect(signal('PA5', 'SPI1_SCK')?.af).toBe('0');
    expect(signal('PA8', 'TIM1_CH1')?.af).toBe('2');
    expect(signal('PB13', 'I2C2_SCL')?.af).toBe('5');
  });

  it('IRQ 与 DMA 元数据覆盖 F0 共享向量和通道', () => {
    expect(device.core.nvicPrioBits).toBe(2);
    expect(device.peripherals.find((item: any) => item.instance === 'TIM1')?.irq).toEqual(
      expect.arrayContaining(['TIM1_BRK_UP_TRG_COM_IRQn', 'TIM1_CC_IRQn']),
    );
    expect(device.peripherals.find((item: any) => item.instance === 'SPI1')?.dma).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ request: 'SPI1_RX', stream: 'DMA1 Channel2', channel: 2 }),
      ]),
    );
    expect(device.peripherals.find((item: any) => item.instance === 'I2C1')?.base).toBe('0x40005400');
    expect(device.peripherals.find((item: any) => item.instance === 'TIM1')?.bus).toBe('APB2');
  });
});
