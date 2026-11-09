import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { loadPack } from '../src/core/pack.js';
import { resolveProject } from '../src/core/resolve.js';
import { buildModel } from '../src/codegen/generate.js';

const root = process.cwd();
const pack = await loadPack(path.join(root, 'packs/st.stm32f1'));
const sdk = path.join(root, 'packages/st.spl.f1');
const missing: { device: string; handler: string; startup: string }[] = [];
let checked = 0;

const expectedFor = (instance: string, deviceId: string, deviceFlashKb: number): string[] => {
  const chip = deviceId.split('/')[1] ?? '';
  if (/^USART\d+$|^UART\d+$/.test(instance)) return [`${instance}_IRQHandler`];
  if (/^TIM\d+$/.test(instance)) {
    if (chip.startsWith('STM32F100')) {
      if (instance === 'TIM1') return ['TIM1_UP_TIM16_IRQHandler'];
      if (instance === 'TIM6') return ['TIM6_DAC_IRQHandler'];
      if (instance === 'TIM15') return ['TIM1_BRK_TIM15_IRQHandler'];
      if (instance === 'TIM16') return ['TIM1_UP_TIM16_IRQHandler'];
      if (instance === 'TIM17') return ['TIM1_TRG_COM_TIM17_IRQHandler'];
    } else if (!/^STM32F10[57]/.test(chip) && deviceFlashKb > 512) {
      if (instance === 'TIM1') return ['TIM1_UP_TIM10_IRQHandler'];
      if (instance === 'TIM8') return ['TIM8_UP_TIM13_IRQHandler'];
      if (instance === 'TIM9') return ['TIM1_BRK_TIM9_IRQHandler'];
      if (instance === 'TIM10') return ['TIM1_UP_TIM10_IRQHandler'];
      if (instance === 'TIM11') return ['TIM1_TRG_COM_TIM11_IRQHandler'];
      if (instance === 'TIM12') return ['TIM8_BRK_TIM12_IRQHandler'];
      if (instance === 'TIM13') return ['TIM8_UP_TIM13_IRQHandler'];
      if (instance === 'TIM14') return ['TIM8_TRG_COM_TIM14_IRQHandler'];
    }
    if (instance === 'TIM1') return ['TIM1_UP_IRQHandler'];
    if (instance === 'TIM8') return ['TIM8_UP_IRQHandler'];
    return [`${instance}_IRQHandler`];
  }
  if (instance === 'ADC1' || instance === 'ADC2')
    return [chip.startsWith('STM32F100') ? 'ADC1_IRQHandler' : 'ADC1_2_IRQHandler'];
  if (instance === 'ADC3') return ['ADC3_IRQHandler'];
  if (/^SPI\d+$/.test(instance)) return [`${instance}_IRQHandler`];
  if (/^I2C\d+$/.test(instance)) return [`${instance}_EV_IRQHandler`, `${instance}_ER_IRQHandler`];
  if (/^CAN\d+$/.test(instance)) return [`${instance}_RX0_IRQHandler`, `${instance}_RX1_IRQHandler`];
  if (instance === 'SDIO') return ['SDIO_IRQHandler'];
  if (instance === 'RTC') return ['RTCAlarm_IRQHandler'];
  return [];
};

for (const device of [...pack.devices.values()].sort((a, b) => a.id.localeCompare(b.id))) {
  const project = {
    schema: 'mgcode.project/v1',
    name: 'audit',
    device: {
      id: device.id,
      package: device.packages[0]!.name,
      pack: `st.stm32f1@${pack.manifest.version}`,
    },
    sdk: { adapter: 'st-spl-f1', path: sdk, mode: 'reference' },
    toolchain: {
      id: 'cmake-gcc',
      compiler: 'gcc',
      generateUnderRoot: false,
      heapSize: '0x200',
      stackSize: '0x400',
    },
    clocks: { sources: { HSE: { enabled: true, freq: 8_000_000 } }, targets: { SYSCLK: 72_000_000 } },
    pins: {},
    peripherals: {},
    codegen: { outputDir: 'out', generateProject: true },
  } as any;
  let startupFile: string;
  try {
    const resolved = await resolveProject(project, { packsRoot: path.join(root, 'packs') });
    startupFile = buildModel(resolved).startupFile;
  } catch {
    continue;
  }
  const startupPath = path.join(
    sdk,
    'Libraries/CMSIS/Device/ST/STM32F10x/Source/Templates/arm',
    startupFile,
  );
  const text = await readFile(startupPath, 'utf8');
  const labels = new Set(
    [...text.matchAll(/\b([A-Za-z0-9_]+_IRQHandler)\b/g)].map((m) => m[1]!),
  );
  for (const peripheral of device.peripherals) {
    for (const handler of expectedFor(peripheral.instance, device.id, Math.floor(device.memory.flash / 1024))) {
      checked += 1;
      if (!labels.has(handler)) {
        missing.push({ device: device.id, handler, startup: startupFile });
      }
    }
  }
}

console.log(JSON.stringify({ checked, missing: missing.length, failures: missing }, null, 2));
