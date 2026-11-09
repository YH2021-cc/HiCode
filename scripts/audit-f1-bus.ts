import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { loadPack } from '../src/core/pack.js';

const root = process.cwd();
const pack = await loadPack(path.join(root, 'packs/st.stm32f1'));
const rcc = await readFile(
  path.join(root, 'packages/st.spl.f1/Libraries/STM32F10x_StdPeriph_Driver/inc/stm32f10x_rcc.h'),
  'utf8',
);

const expectedBus = (instance: string): string | undefined => {
  if (/^USART/.test(instance)) return instance === 'USART1' ? 'APB2' : 'APB1';
  if (/^UART/.test(instance)) return 'APB1';
  if (/^SPI/.test(instance)) return instance === 'SPI1' ? 'APB2' : 'APB1';
  if (/^TIM/.test(instance)) {
    return /^TIM(1|8|9|10|11|15|16|17)$/.test(instance) ? 'APB2' : 'APB1';
  }
  if (/^ADC/.test(instance)) return 'APB2';
  if (/^I2C/.test(instance)) return 'APB1';
  if (/^CAN/.test(instance)) return 'APB1';
  if (instance === 'DAC') return 'APB1';
  if (instance === 'PWR' || instance === 'BKP') return 'APB1';
  if (instance === 'GPIO' || instance === 'AFIO') return 'APB2';
  if (instance === 'FSMC' || instance === 'SDIO' || instance === 'CRC' || /^DMA/.test(instance))
    return 'AHB1';
  return undefined;
};

const macroFor = (instance: string, bus: string) => {
  if (bus === 'AHB1') return `RCC_AHBPeriph_${instance}`;
  return `RCC_${bus}Periph_${instance}`;
};

const failures: { device: string; instance: string; reason: string }[] = [];
let checked = 0;
for (const device of pack.devices.values()) {
  for (const peripheral of device.peripherals) {
    const bus = expectedBus(peripheral.instance);
    if (!bus) continue;
    checked += 1;
    if (peripheral.bus !== bus) {
      failures.push({
        device: device.id,
        instance: peripheral.instance,
        reason: `总线应为 ${bus}，数据为 ${peripheral.bus}`,
      });
      continue;
    }
    if (
      peripheral.instance !== 'GPIO' &&
      peripheral.instance !== 'PWR' &&
      peripheral.instance !== 'BKP' &&
      peripheral.instance !== 'AFIO' &&
      !rcc.includes(macroFor(peripheral.instance, bus))
    ) {
      failures.push({
        device: device.id,
        instance: peripheral.instance,
        reason: `时钟宏不存在：${macroFor(peripheral.instance, bus)}`,
      });
    }
  }
}
console.log(JSON.stringify({ checked, failures: failures.length, list: failures }, null, 2));
