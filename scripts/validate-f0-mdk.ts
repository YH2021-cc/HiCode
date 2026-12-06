import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { buildProject } from '../src/toolchain/build.js';
import { loadPack } from '../src/core/pack.js';
import { resolveProject } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';
import { planSdkFiles } from '../src/codegen/sdk.js';
import { writeFiles } from '../src/codegen/writer.js';
import { injectTestDmaBuffers } from './test-dma-buffers.js';

import type { ProjectFile } from '../src/core/types.js';

const root = process.cwd();
const pack = await loadPack(path.join(root, 'packs/st.stm32f0'));
const base = path.join(root, '.tmp-f0-mdk-validation');
await rm(base, { recursive: true, force: true });
await mkdir(base, { recursive: true });

type PinMap = Record<string, { signal: string }>;

function pickSignals(device: any, signals: string[], used: Set<string>): PinMap | null {
  const result: PinMap = {};
  const picked = new Set<string>();
  for (const signal of signals) {
    const pin = device.packages[0].pins.find(
      (candidate: any) =>
        !used.has(candidate.name) &&
        !picked.has(candidate.name) &&
        candidate.mux?.some((mux: any) => mux.signal === signal),
    );
    if (!pin) return null;
    picked.add(pin.name);
    result[pin.name] = { signal };
  }
  for (const name of picked) used.add(name);
  return result;
}

const failures: { device: string; reason: string }[] = [];
let built = 0;

for (const device of [...pack.devices.values()].sort((a, b) => a.id.localeCompare(b.id))) {
  const chip = device.id.split('/')[1]!;
  if (process.env.F0_DEVICE && chip !== process.env.F0_DEVICE) continue;
  const dir = path.join(base, chip);
  const have = (name: string) => device.peripherals.some((p) => p.instance === name);
  const used = new Set<string>();
  const pins: PinMap = {};
  const peripherals: ProjectFile['peripherals'] = {};

  const addPins = (signals: string[]) => {
    const picked = pickSignals(device, signals, used);
    if (!picked) return false;
    Object.assign(pins, picked);
    return true;
  };

  const uartName =
    ['USART1', 'USART2', 'USART3', 'UART4', 'UART5'].find(
      (name) =>
        have(name) &&
        device.packages[0].pins.some((pin: any) => pin.mux?.some((mux: any) => mux.signal === `${name}_TX`)) &&
        device.packages[0].pins.some((pin: any) => pin.mux?.some((mux: any) => mux.signal === `${name}_RX`)),
    ) ?? null;

  if (uartName && addPins([`${uartName}_TX`, `${uartName}_RX`])) {
    peripherals[uartName] = {
      mode: 'Asynchronous',
      params: {
        baudRate: 115200,
        wordLength: '8b',
        parity: 'none',
        stopBits: '1',
        flowControl: 'none',
        dataDirection: 'rx_tx',
      },
      nvic: { enabled: true, preempt: 0, sub: 0 },
      dma: [{ request: `${uartName}_RX`, stream: 'DMA1 Channel5', direction: 'p2m', priority: 'low', mode: 'normal', periphInc: false, memInc: true, periphDataWidth: 'byte', memDataWidth: 'byte' }],
    } as any;
  }

  if (process.env.F0_TWO_UART === '1') {
    const second = ['USART2', 'USART3', 'USART4'].find(
      (name) =>
        name !== uartName &&
        have(name) &&
        device.packages[0].pins.some((pin: any) => pin.mux?.some((mux: any) => mux.signal === `${name}_TX`)) &&
        device.packages[0].pins.some((pin: any) => pin.mux?.some((mux: any) => mux.signal === `${name}_RX`)) &&
        addPins([`${name}_TX`, `${name}_RX`]),
    );
    if (second) {
      peripherals[second] = {
        mode: 'Asynchronous',
        params: { baudRate: 9600, wordLength: '8b', parity: 'none', stopBits: '1', flowControl: 'none', dataDirection: 'rx_tx' },
        nvic: { enabled: true, preempt: 0, sub: 0 },
      } as any;
    }
  }

  const timer = ['TIM1', 'TIM3', 'TIM2', 'TIM14', 'TIM16', 'TIM17'].find(
    (name) => have(name) && device.packages[0].pins.some((pin: any) => pin.mux?.some((mux: any) => mux.signal === `${name}_CH1`)),
  );
  if (timer && addPins([`${timer}_CH1`])) {
    peripherals[timer] = {
      mode: 'Enabled',
      params: {
        prescaler: 0,
        counterPeriod: 999,
        clockMode: 'up',
        clockDivision: '1',
        clockSource: 'internal',
        ch1Mode: 'pwm',
        ch1Pulse: 500,
      },
      nvic: { enabled: true, preempt: 0, sub: 0 },
    } as any;
  }

  const spi = ['SPI1', 'SPI2'].find(
    (name) =>
      have(name) &&
      ['SCK', 'MISO', 'MOSI'].every((signal) =>
        device.packages[0].pins.some((pin: any) => pin.mux?.some((mux: any) => mux.signal === `${name}_${signal}`)),
      ),
  );
  if (spi && addPins([`${spi}_SCK`, `${spi}_MISO`, `${spi}_MOSI`])) {
    peripherals[spi] = {
      mode: 'Enabled',
      params: {
        direction: 'full',
        mode: 'master',
        dataSize: '8',
        cpol: 'low',
        cpha: '1edge',
        nss: 'software',
        baudRatePrescaler: '2',
        firstBit: 'msb',
        crcPolynomial: 7,
      },
      nvic: { enabled: true, preempt: 0, sub: 0 },
      dma: [{ request: `${spi}_TX`, stream: 'DMA1 Channel3', direction: 'm2p', priority: 'low', mode: 'normal', periphInc: false, memInc: true, periphDataWidth: 'byte', memDataWidth: 'byte', ...(spi === 'SPI1' ? { remap: 'DMA1_CH3_SPI1_TX' } : {}) }],
    } as any;
  }

  const i2c = ['I2C1', 'I2C2'].find(
    (name) =>
      have(name) &&
      ['SCL', 'SDA'].every((signal) =>
        device.packages[0].pins.some((pin: any) => pin.mux?.some((mux: any) => mux.signal === `${name}_${signal}`)),
      ),
  );
  if (i2c && addPins([`${i2c}_SCL`, `${i2c}_SDA`])) {
    peripherals[i2c] = {
      mode: 'Enabled',
      params: {
        clockSpeed: 100000,
        dutyCycle: '2',
        ownAddress1: 0,
        ack: true,
        addressingMode: '7',
      },
      nvic: { enabled: true, preempt: 0, sub: 0 },
    } as any;
  }

  const adc = have('ADC') ? 'ADC' : have('ADC1') ? 'ADC1' : null;
  if (adc) {
    const signal = adc === 'ADC' ? 'ADC_IN1' : 'ADC1_IN1';
    if (addPins([signal])) {
      peripherals[adc] = {
        mode: 'Enabled',
        params: {
          scan: false,
          continuous: false,
          nbrOfConversion: 1,
          dataAlign: 'right',
          channels: [{ channel: '1', samplingTime: '6' }],
          analogWatchdog: true,
          watchdogMode: 'single',
          watchdogChannel: '1',
          watchdogLow: 100,
          watchdogHigh: 4000,
        },
        nvic: { enabled: true, preempt: 0, sub: 0 },
      } as any;
    }
  }

  const dac = have('DAC') ? 'DAC' : have('DAC1') ? 'DAC1' : null;
  const dacSignal = dac === 'DAC1' ? 'DAC1_OUT1' : 'DAC_OUT1';
  if (dac && device.packages[0].pins.some((pin: any) => pin.mux?.some((mux: any) => mux.signal === dacSignal)) && addPins([dacSignal])) {
    peripherals[dac] = {
      mode: 'Enabled',
      params: { out1: true, out1Buffer: true, out1Trigger: 't15trgo', out1Wave: 'none' },
    } as any;
  }

  const can = have('CAN') ? 'CAN' : have('CAN1') ? 'CAN1' : null;
  if (!process.env.F0_USB && can && device.packages[0].pins.some((pin: any) => pin.mux?.some((mux: any) => mux.signal === 'CAN_RX')) && device.packages[0].pins.some((pin: any) => pin.mux?.some((mux: any) => mux.signal === 'CAN_TX')) && addPins(['CAN_RX', 'CAN_TX'])) {
    peripherals[can] = {
      mode: 'Enabled',
      params: {
        prescaler: 16, bs1: 1, bs2: 1, sjw: 1, nart: true, operatingMode: 'normal',
        filters: [{ bank: 0, mode: 'mask', scale: '32', id: 0x123, mask: 0x7ff, fifo: 'fifo0' }],
      },
      nvic: { enabled: true, preempt: 0, sub: 0 },
    } as any;
  }

  const i2s = ['I2S1', 'I2S2'].find(
    (name) =>
      have(name) &&
      ['WS', 'CK', 'SD'].every((signal) =>
        device.packages[0].pins.some((pin: any) => pin.mux?.some((mux: any) => mux.signal === `${name}_${signal}`)),
      ) &&
      addPins([`${name}_WS`, `${name}_CK`, `${name}_SD`]),
  );
  if (i2s) {
    peripherals[i2s] = {
      mode: 'Enabled',
      params: { i2sMode: 'half-tx-master', standard: 'philips', dataFormat: '16-16', mclk: false, audioFreq: 8000, cpol: 'low' },
      nvic: { enabled: true, preempt: 0, sub: 0 },
    } as any;
  }

  if (process.env.F0_USB === '1' && have('USB') && addPins(['USB_DM', 'USB_DP'])) {
    peripherals.USB = {
      mode: 'Enabled',
      params: { usbClass: 'hid', vid: '0x0483', pid: '0x5710', manufacturer: 'MGCode', product: 'MGCode HID', maxPower: 100 },
    } as any;
  }

  if (
    have('TSC') &&
    addPins(['TSC_G1_IO1', 'TSC_G1_IO2', 'TSC_G1_IO3', 'TSC_G1_IO4'])
  ) {
    peripherals.TSC = {
      mode: 'Enabled',
      params: { ctph: 8, ctpl: 8, ssd: 0, pgpsc: 1, mcv: 0, interrupt: true },
    } as any;
  }

  if (have('HDMI_CEC') && addPins(['CEC'])) {
    peripherals.HDMI_CEC = {
      mode: 'Enabled',
      params: { ownAddress: 0, listen: false, signalFreeTime: 'standard', tolerance: 'standard', interrupt: true },
    } as any;
  }

  if (have('COMP1') && addPins(['COMP1_OUT', 'COMP1_INP'])) {
    peripherals.COMP1 = {
      mode: 'Enabled',
      params: { inverting: 'io', output: 'none', polarity: 'notinverted', hysteresis: 'medium', speed: 'medium' },
    } as any;
  }

  if (have('RTC')) peripherals.RTC = { mode: 'Enabled', params: { clockSource: 'lsi', prescaler: 32767 } } as any;
  if (have('IWDG')) peripherals.IWDG = { mode: 'Enabled', params: { prescaler: '4', reload: 4095 } } as any;
  if (have('WWDG')) peripherals.WWDG = { mode: 'Enabled', params: { prescaler: '1', window: 80, counter: 127 } } as any;
  if (have('CRC')) peripherals.CRC = { mode: 'Enabled', params: {} } as any;

  const project: ProjectFile = {
    schema: 'mgcode.project/v1',
    name: `f0-mdk-${chip}`,
    device: {
      id: device.id,
      package: device.packages[0]!.name,
      pack: `st.stm32f0@${pack.manifest.version}`,
    },
    sdk: {
      adapter: 'st-spl-f0',
      path: path.join(root, 'packages/st.spl.f0'),
      mode: 'copy',
    },
    toolchain: {
      id: process.env.F0_TOOLCHAIN === 'cmake' ? 'cmake-gcc' : 'mdk',
      compiler: process.env.F0_TOOLCHAIN === 'cmake' ? 'gcc' : 'armcc',
      generateUnderRoot: false,
      heapSize: '0x200',
      stackSize: '0x400',
    },
    clocks: {
      sources: { HSE: { enabled: true, freq: 8_000_000 } },
      targets: { SYSCLK: Math.min(48_000_000, device.core.maxClockHz) },
      ...(process.env.F0_CLOCK_SOURCE
        ? { overrides: { source: process.env.F0_CLOCK_SOURCE as 'HSE' | 'HSI' | 'HSI48' } }
        : {}),
    },
    pins,
    peripherals,
    ...(process.env.F0_FREERTOS === '1'
      ? {
          middleware: {
            rtos: 'cmsis-rtos-v2',
            freertos: {
              enabled: true,
              tickSource: process.env.F0_FREERTOS_TICK ?? 'systick',
              cmsisV2: true,
              tasks: [{ 'Task Name': 'defaultTask', Priority: 'osPriorityNormal', 'Stack Size (Words)': '128', 'Entry Function': 'StartDefaultTask' }],
              queues: [{ 'Queue Name': 'queue0', 'Queue Size': '8', 'Item Size': 'uint8_t' }],
              timers: [{ 'Timer Name': 'timer0', Callback: 'TimerCallback', Type: 'one-shot' }],
              binarySemaphores: [{ 'Semaphore Name': 'binary0' }],
              countingSemaphores: [{ 'Semaphore Name': 'counting0', 'Max Count': '8', 'Initial Count': '0' }],
              mutexes: [{ 'Mutex Name': 'mutex0' }],
              recursiveMutexes: [{ 'Mutex Name': 'recursive0' }],
              events: [{ 'Event flags Name': 'event0' }],
            },
          },
        }
      : {}),
    codegen: { outputDir: 'out', generateProject: true, structure: process.env.F0_STRUCTURE === 'current' ? 'current' : 'legacy' },
  } as ProjectFile;

  let cleanupTestDma: (() => Promise<void>) | null = null;
  try {
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, `${project.name}.mgproj`), JSON.stringify(project, null, 2));
    const resolved = await resolveProject(project, { packsRoot: path.join(root, 'packs') });
    const outDir = path.join(dir, 'out');
    const vendor = await planSdkFiles(resolved);
    await writeFiles(outDir, renderProject(resolved), {
      generatorVersion: '0.1.0',
      deviceId: resolved.device.id,
      vendor,
    });
    cleanupTestDma = await injectTestDmaBuffers(outDir);
    if (process.env.F0_FREERTOS === '1') {
      await cp(
        path.join(root, 'packages/middleware/freertos-202406-05-cmsis-v2'),
        path.join(outDir, 'Middlewares/FreeRTOS'),
        { recursive: true },
      );
    }
    if (process.env.F0_TOOLCHAIN === 'cmake') {
      const result = await buildProject(dir, outDir);
      if (!result.ok) {
        failures.push({ device: device.id, reason: `${result.configureLog}\n${result.buildLog}`.slice(-1600) });
      } else {
        built += 1;
      }
      continue;
    }
    const logPath = path.join(dir, 'uv4.log');
    const code = await new Promise<number>((resolve) => {
      execFile(
        'F:\\KEIL\\UV4\\UV4.exe',
        ['-b', path.join(outDir, 'MDK-ARM', 'Project.uvprojx'), '-j0', '-o', logPath],
        { env: { ...process.env, __COMPAT_LAYER: 'RunAsInvoker' }, windowsHide: false },
        (error) => resolve(error ? Number((error as NodeJS.ErrnoException).code ?? 1) : 0),
      );
    });
    let log = '';
    try {
      log = await readFile(logPath, 'utf8');
    } catch {
      // UV4 did not produce a log; fall back to exit code.
    }
    if (!log.includes('0 Error(s)')) {
      const errors = log
        .split(/\r?\n/)
        .filter((line) => /error:|Error\(s\)/.test(line))
        .slice(0, 12)
        .join('\n');
      failures.push({ device: device.id, reason: errors || log.slice(-1200) || `UV4 exit ${code}` });
    } else {
      built += 1;
    }
  } catch (error) {
    failures.push({ device: device.id, reason: error instanceof Error ? error.message : String(error) });
  } finally {
    await cleanupTestDma?.();
    if (!process.env.F0_KEEP) await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

if (!process.env.F0_KEEP) await rm(base, { recursive: true, force: true }).catch(() => undefined);
console.log(JSON.stringify({ total: pack.devices.size, built, failed: failures.length, failures }, null, 2));


