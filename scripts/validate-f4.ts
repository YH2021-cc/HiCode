import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { loadPack } from '../src/core/pack.js';
import { resolveProject } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';
import { planSdkFiles } from '../src/codegen/sdk.js';
import { writeFiles } from '../src/codegen/writer.js';
import { buildProject } from '../src/toolchain/build.js';
import type { ProjectFile } from '../src/core/types.js';

const root = process.cwd();
const packDir = path.join(root, 'packs/st.stm32f4');
const pack = await loadPack(packDir);
const base = path.join(root, '.tmp-f4-validation');
await rm(base, { recursive: true, force: true });
await mkdir(base, { recursive: true });

const uartMode = process.env.F1_UART_MODE ?? 'Asynchronous';
const uartModeParams: Record<string, Record<string, unknown>> = {
  Asynchronous: {},
  'Single Wire (Half-Duplex)': {},
  'Multiprocessor Communication': { address: 1, wakeUp: 'address' },
  IrDA: { irdaMode: 'normal' },
  LIN: { linBreak: '10b' },
  SmartCard: { guardTime: 0, prescaler: 0, smartcardNack: 'disable' },
};
const uartExtra = uartModeParams[uartMode] ?? {};

const failures: { device: string; reason: string }[] = [];
let built = 0;
for (const device of [...pack.devices.values()].sort((a, b) => a.id.localeCompare(b.id))) {
  const dir = path.join(base, device.id.split('/')[1]!);
  const projectFile = path.join(dir, `${device.id.split('/')[1]}.mgproj`);
  const usart = device.peripherals.find((p) => p.instance === 'USART1');
  const timer =
    device.peripherals.find((p) => p.instance === 'TIM2') ??
    device.peripherals.find((p) => /^TIM\d+$/.test(p.instance) && p.instance !== 'TIM6' && p.instance !== 'TIM7');
  if (!usart || !timer) {
    failures.push({
      device: device.id,
      reason: `缺少外设 ${!usart ? 'USART1 ' : ''}${!timer ? 'TIM' : ''}`.trim(),
    });
    continue;
  }
  const timerInstance = timer.instance;
  const project: ProjectFile = {
    schema: 'mgcode.project/v1',
    name: `f4-${device.id.split('/')[1]}`,
    device: {
      id: device.id,
      package: device.packages[0]!.name,
      pack: `st.stm32f4@${pack.manifest.version}`,
    },
    sdk: {
      adapter: 'st-spl-f4',
      path: path.join(root, 'packages/st.spl.f4'),
      mode: 'copy',
    },
    toolchain: {
      id: 'cmake-gcc',
      compiler: 'gcc',
      generateUnderRoot: false,
      heapSize: '0x200',
      stackSize: '0x400',
    },
    clocks: {
      sources: { HSE: { enabled: true, freq: 8_000_000 } },
      targets: { SYSCLK: Math.min(72_000_000, device.core.maxClockHz) },
    },
    pins: {},
    peripherals: {
      USART1: {
        mode: uartMode,
        params: {
          baudRate: 115200,
          wordLength: '8b',
          parity: 'none',
          stopBits: '1',
          flowControl: 'none',
          dataDirection: 'rx_tx',
          ...uartExtra,
        },
        dma: [
          { request: 'USART1_RX', stream: 'DMA2 Stream2', direction: 'p2m', priority: 'low' },
        ],
      },
      [timerInstance]: {
        mode: 'Enabled',
        params: {
          prescaler: 0,
          counterPeriod: 999,
          clockMode: 'up',
          clockDivision: '1',
          ch1Mode: 'pwm',
          ch1Pulse: 500,
        },
        nvic: { enabled: true, preempt: 0, sub: 0 },
        ...(timerInstance === 'TIM2'
          ? { dma: [{ request: 'TIM2_UP', stream: 'DMA1 Stream1', direction: 'm2p', priority: 'low' }] }
          : {}),
      },
      ...(device.peripherals.some((p) => p.instance === 'ADC1')
        ? {
            ADC1: {
              mode: 'Enabled',
              params: {
                scan: false,
                continuous: false,
                nbrOfConversion: 1,
                dataAlign: 'right',
                channels: [{ channel: '0', samplingTime: '3' }],
                injectedCount: 2,
                injectedChannel1: '0',
                injectedChannel2: '1',
                analogWatchdog: true,
                watchdogLow: 100,
                watchdogHigh: 4000,
                extTrigger: 't1cc1',
              },
              nvic: { enabled: true, preempt: 0, sub: 0 },
              dma: [
                { request: 'ADC1', stream: 'DMA2 Stream0', direction: 'p2m', priority: 'low' },
              ],
            },
          }
        : {}),
      ...(device.peripherals.some((p) => p.instance === 'SPI1')
        ? {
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
                crcPolynomial: 7,
              },
              nvic: { enabled: true, preempt: 0, sub: 0 },
            },
          }
        : {}),
      ...(device.peripherals.some((p) => p.instance === 'I2C1')
        ? {
            I2C1: {
              mode: 'Enabled',
              params: {
                clockSpeed: 100000,
                dutyCycle: '2',
                ownAddress1: 0,
                ack: true,
                addressingMode: '7',
              },
              dma: [
                { request: 'I2C1_TX', stream: 'DMA1 Stream6', direction: 'm2p', priority: 'low' },
              ],
              nvic: { enabled: true, preempt: 0, sub: 0 },
            },
          }
        : {}),
      ...(device.peripherals.some((p) => p.instance === 'DAC')
        ? {
            DAC: {
              mode: 'Enabled',
              params: {
                out1: true,
                out1Buffer: true,
                out1Trigger: 't3trgo',
                out1Wave: 'none',
                out1Amplitude: '4095',
              },
              dma: [
                { request: 'DAC1', stream: 'DMA1 Stream5', direction: 'm2p', priority: 'low' },
              ],
            },
          }
        : {}),
      ...(device.peripherals.some((p) => p.instance === 'CAN' || p.instance === 'CAN1')
        ? {
            CAN: {
              mode: 'Enabled',
              params: {
                prescaler: 36,
                sjw: 1,
                bs1: 1,
                bs2: 1,
                nart: true,
                filters: [
                  { bank: 0, mode: 'mask', scale: '32', id: 0x123, mask: 0x7ff, fifo: 'fifo0' },
                  { bank: 1, mode: 'mask', scale: '32', id: 0x456, mask: 0x7ff, fifo: 'fifo1' },
                ],
              },
              nvic: { enabled: true, preempt: 0, sub: 0 },
            },
          }
        : {}),
      ...(device.peripherals.some((p) => p.instance === 'SDIO')
        ? {
            SDIO: {
              mode: 'Enabled',
              params: { clockEdge: 'rising', busWidth: '4', clockDiv: 0 },
              dma: [
                { request: 'SDIO_RX', stream: 'DMA2 Stream3', direction: 'p2m', priority: 'low' },
              ],
              nvic: { enabled: true, preempt: 0, sub: 0 },
            },
          }
        : {}),
      ...(device.peripherals.some((p) => p.instance === 'RTC')
        ? {
            RTC: {
              mode: 'Enabled',
              params: { clockSource: 'lse', prescaler: 32767 },
              nvic: { enabled: true, preempt: 0, sub: 0 },
            },
          }
        : {}),
      ...(device.peripherals.some((p) => p.instance === 'FSMC')
        ? {
            FSMC_NOR1: {
              mode: 'Enabled',
              params: { memoryType: 'sram', dataWidth: '16', addressSetup: 15, dataSetup: 255 },
            },
            FSMC_NAND2: { mode: 'Enabled', params: { dataWidth: '8' } },
            FSMC_CF: { mode: 'Enabled', params: {} },
          }
        : {}),
      ...(device.peripherals.some((p) => p.instance === 'IWDG')
        ? { IWDG: { mode: 'Enabled', params: { prescaler: '4', reload: 4095 } } }
        : {}),
      ...(device.peripherals.some((p) => p.instance === 'WWDG')
        ? {
            WWDG: {
              mode: 'Enabled',
              params: { prescaler: '1', window: 80, counter: 127, ewi: true },
            },
          }
        : {}),
      ...(device.peripherals.some((p) => p.instance === 'CRC')
        ? { CRC: { mode: 'Enabled', params: {} } }
        : {}),
    },
    codegen: { outputDir: 'out', generateProject: true },
  };
  try {
    await mkdir(dir, { recursive: true });
    await writeFile(projectFile, JSON.stringify(project, null, 2));
    const resolved = await resolveProject(project, { packsRoot: path.join(root, 'packs') });
    const outDir = path.join(dir, 'out');
    const vendor = await planSdkFiles(resolved);
    await writeFiles(outDir, renderProject(resolved), {
      generatorVersion: '0.1.0',
      deviceId: resolved.device.id,
      vendor,
    });
    const result = await buildProject(dir, outDir);
    if (!result.ok) {
      const errors = (result.buildLog || result.configureLog || '')
        .split(/\r?\n/)
        .filter((line) => /error:|undefined reference|No such file/.test(line))
        .slice(0, 8)
        .join('\n');
      failures.push({
        device: device.id,
        reason: errors || (result.buildLog || result.configureLog || 'build failed').slice(-900),
      });
    } else {
      built += 1;
    }
  } catch (error) {
    failures.push({
      device: device.id,
      reason: error instanceof Error ? error.message : String(error),
    });
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
  if (process.env.F4_LIMIT && failures.length + built >= Number(process.env.F4_LIMIT)) break;
}
await rm(base, { recursive: true, force: true }).catch(() => undefined);
console.log(JSON.stringify({ total: pack.devices.size, built, failed: failures.length, failures }, null, 2));
