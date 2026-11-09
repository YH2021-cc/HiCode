import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { loadPack } from '../src/core/pack.js';

const root = process.cwd();
const pack = await loadPack(path.join(root, 'packs/st.stm32f1'));
const header = await readFile(
  path.join(root, 'packages/st.spl.f1/Libraries/CMSIS/Device/ST/STM32F10x/Include/stm32f10x.h'),
  'utf8',
);
const irqNames = new Set([...header.matchAll(/\b([A-Za-z0-9_]+_IRQn)\b/g)].map((m) => m[1]!));

const expectedFor = (instance: string, chip: string, flashKb: number): string[] => {
  if (/^USART\d+$|^UART\d+$/.test(instance)) return [`${instance}_IRQn`];
  if (/^TIM\d+$/.test(instance)) {
    if (chip.startsWith('STM32F100')) {
      if (instance === 'TIM1') return ['TIM1_UP_TIM16_IRQn'];
      if (instance === 'TIM6') return ['TIM6_DAC_IRQn'];
      if (instance === 'TIM15') return ['TIM1_BRK_TIM15_IRQn'];
      if (instance === 'TIM16') return ['TIM1_UP_TIM16_IRQn'];
      if (instance === 'TIM17') return ['TIM1_TRG_COM_TIM17_IRQn'];
    }
    if (!/^STM32F10[57]/.test(chip) && flashKb > 512) {
      if (instance === 'TIM1') return ['TIM1_UP_TIM10_IRQn'];
      if (instance === 'TIM8') return ['TIM8_UP_TIM13_IRQn'];
      if (instance === 'TIM9') return ['TIM1_BRK_TIM9_IRQn'];
      if (instance === 'TIM10') return ['TIM1_UP_TIM10_IRQn'];
      if (instance === 'TIM11') return ['TIM1_TRG_COM_TIM11_IRQn'];
      if (instance === 'TIM12') return ['TIM8_BRK_TIM12_IRQn'];
      if (instance === 'TIM13') return ['TIM8_UP_TIM13_IRQn'];
      if (instance === 'TIM14') return ['TIM8_TRG_COM_TIM14_IRQn'];
    }
    if (instance === 'TIM1') return ['TIM1_UP_IRQn'];
    if (instance === 'TIM8') return ['TIM8_UP_IRQn'];
    return [`${instance}_IRQn`];
  }
  if (instance === 'ADC1' || instance === 'ADC2')
    return [chip.startsWith('STM32F100') ? 'ADC1_IRQn' : 'ADC1_2_IRQn'];
  if (instance === 'ADC3') return ['ADC3_IRQn'];
  if (/^SPI\d+$/.test(instance)) return [`${instance}_IRQn`];
  if (/^I2C\d+$/.test(instance)) return [`${instance}_EV_IRQn`, `${instance}_ER_IRQn`];
  if (/^CAN\d+$/.test(instance)) return [`${instance}_RX0_IRQn`, `${instance}_RX1_IRQn`];
  if (instance === 'SDIO') return ['SDIO_IRQn'];
  if (instance === 'RTC') return ['RTCAlarm_IRQn'];
  return [];
};

const failures: { device: string; instance: string; irq: string }[] = [];
let checked = 0;
for (const device of pack.devices.values()) {
  const chip = device.id.split('/')[1] ?? '';
  const flashKb = Math.floor(device.memory.flash / 1024);
  for (const peripheral of device.peripherals) {
    for (const irq of expectedFor(peripheral.instance, chip, flashKb)) {
      checked += 1;
      if (!irqNames.has(irq)) {
        failures.push({ device: device.id, instance: peripheral.instance, irq });
      }
    }
  }
}
console.log(JSON.stringify({ checked, failures: failures.length, list: failures }, null, 2));
