import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const dir = path.join(root, 'packs/st.stm32f1/devices');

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

let changed = 0;
for (const file of await readdir(dir)) {
  if (!file.endsWith('.json')) continue;
  const full = path.join(dir, file);
  const device = JSON.parse(await readFile(full, 'utf8')) as {
    peripherals?: { instance: string; bus?: string }[];
  };
  let dirty = false;
  for (const peripheral of device.peripherals ?? []) {
    const bus = expectedBus(peripheral.instance);
    if (bus && peripheral.bus !== bus) {
      peripheral.bus = bus;
      dirty = true;
    }
  }
  if (dirty) {
    await writeFile(full, `${JSON.stringify(device, null, 2)}\n`, 'utf8');
    changed += 1;
  }
}
console.log(JSON.stringify({ changed }));
