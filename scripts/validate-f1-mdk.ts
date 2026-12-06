import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import path from 'node:path';
import { loadPack } from '../src/core/pack.js';
import { resolveProject } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';
import { planSdkFiles } from '../src/codegen/sdk.js';
import { writeFiles } from '../src/codegen/writer.js';
import { injectTestDmaBuffers } from './test-dma-buffers.js';

import type { ProjectFile } from '../src/core/types.js';

const root = process.cwd();
const packDir = path.join(root, 'packs/st.stm32f1');
const pack = await loadPack(packDir);
const base = path.join(root, '.tmp-f1-mdk-validation');
await rm(base, { recursive: true, force: true });
await mkdir(base, { recursive: true });

const uartMode = process.env.F1_UART_MODE ?? 'Asynchronous';
const rtcSource = process.env.F1_RTC_SOURCE ?? 'lse';
const timerMode = process.env.F1_TIMER_MODE ?? 'pwm';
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
  if (process.env.F1_DEVICE && device.id.split('/')[1] !== process.env.F1_DEVICE) continue;
  const dir = path.join(base, device.id.split('/')[1]!);
  const projectFile = path.join(dir, `${device.id.split('/')[1]}.mgproj`);
  const usart = device.peripherals.find((p) => p.instance === 'USART1');
  const timerName = process.env.F1_TIMER_ADV ? 'TIM1' : 'TIM2';
  const timer = device.peripherals.find((p) => p.instance === timerName);
  const adcName = process.env.F1_ADC3 ? 'ADC3' : 'ADC1';
  const adc = device.peripherals.find((p) => p.instance === adcName);
  if (process.env.F1_ADC3 && !adc) continue;
  if (!usart || !timer) {
    if (process.env.F1_TIMER_ADV && !timer) continue;
    failures.push({
      device: device.id,
      reason: `缺少外设 ${!usart ? 'USART1 ' : ''}${!timer ? timerName : ''}`.trim(),
    });
    continue;
  }
  const project: ProjectFile = {
    schema: 'mgcode.project/v1',
    name: `f1-${device.id.split('/')[1]}`,
    device: {
      id: device.id,
      package: device.packages[0]!.name,
      pack: `st.stm32f1@${pack.manifest.version}`,
    },
    sdk: {
      adapter: 'st-spl-f1',
      path: path.join(root, 'packages/st.spl.f1'),
      mode: 'copy',
    },
    toolchain: {
      id: 'mdk',
      compiler: 'armcc',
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
          { request: 'USART1_RX', stream: 'DMA1 Channel5', direction: 'p2m', priority: 'low' },
        ],
      },
      [timer.instance]: {
        mode: 'Enabled',
        params: {
          prescaler: 0,
          counterPeriod: 999,
          clockMode: 'up',
          clockDivision: '1',
          clockSource: process.env.F1_TIMER_CLOCK ?? 'internal',
          encoderMode: process.env.F1_TIMER_ENCODER ? 'ti12' : 'disable',
          triggerSource: process.env.F1_TIMER_CLOCK === 'itr' ? 'itr0' : 'disable',
          triggerOutput: 'update',
          onePulse: false,
          masterSlaveMode: 'disable',
          ...(process.env.F1_TIMER_ENCODER
            ? {
                ch1Mode: 'input',
                ch1InputSelection: 'direct',
                ch2Mode: 'input',
                ch2InputSelection: 'direct',
              }
            : {}),
          ...(process.env.F1_TIMER_ADV
            ? {
                breakEnable: true,
                repetitionCounter: 1,
                ch1Mode: 'pwm',
                ch1Pulse: 500,
                ch1FastMode: true,
                ch1IdleState: 'set',
                ch2Mode: 'pwm',
                ch2IdleState: 'reset',
              }
            : {}),
          ...(timerMode === 'input'
            ? {
                ch1Mode: 'input',
                ch1InputSelection: 'direct',
                ch2Mode: 'input',
                ch2InputSelection: 'indirect',
                ch3Mode: 'input',
                ch3InputSelection: 'direct',
                ch4Mode: 'input',
                ch4InputSelection: 'indirect',
              }
            : {
                ch1Mode: 'pwm',
                ch1Pulse: 500,
                ch1FastMode: true,
                ch2Mode: 'output',
                ch2Compare: 'toggle',
                ch3Mode: 'pwm',
                ch3Compare: 'pwm2',
                ch4Mode: 'output',
                ch4Compare: 'forcedinactive',
              }),
        },
        nvic: { enabled: true, preempt: 0, sub: 0 },
        dma: [{ request: `${timer.instance}_UP`, stream: 'DMA1 Channel2', direction: 'm2p', priority: 'low' }],
      },
      ...(device.peripherals.some((p) => p.instance === 'TIM6')
        ? {
            TIM6: {
              mode: 'Enabled',
              params: { prescaler: 0, counterPeriod: 999 },
            },
          }
        : {}),
      ...(adc
        ? {
            [adcName]: {
              mode: 'Enabled',
              params: {
                scan: false,
                continuous: false,
                nbrOfConversion: 1,
                dataAlign: 'right',
                channels: [{ channel: '0', samplingTime: '3' }],
                discontinuous: true,
                discontinuousCount: 1,
                injectedCount: 2,
                injectedChannel1: '0',
                injectedChannel2: '1',
                injTrigger: adcName === 'ADC3' ? 't8cc2' : 't1cc4',
                analogWatchdog: true,
                watchdogLow: 100,
                watchdogHigh: 4000,
                extTrigger: adcName === 'ADC3' ? 't8cc1' : 't1cc1',
              },
              nvic: { enabled: true, preempt: 0, sub: 0 },
              dma: [
                {
                  request: adcName,
                  stream: adcName === 'ADC3' ? 'DMA2 Channel1' : 'DMA1 Channel1',
                  direction: 'p2m',
                  priority: 'low',
                },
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
                { request: 'I2C1_TX', stream: 'DMA1 Channel6', direction: 'm2p', priority: 'low' },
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
                out2: true,
                out2Buffer: true,
                out2Trigger: 't6trgo',
                out2Wave: 'triangle',
                out2Amplitude: '4095',
              },
              dma: [
                { request: 'DAC1', stream: 'DMA1 Channel3', direction: 'm2p', priority: 'low' },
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
                  { bank: 0, mode: process.env.F1_CAN_LIST ? 'list' : 'mask', scale: process.env.F1_CAN_16 ? '16' : '32', id: 0x123, id2: 0x456, mask: 0x7ff, fifo: 'fifo0' },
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
                { request: 'SDIO_RX', stream: 'DMA2 Channel3', direction: 'p2m', priority: 'low' },
              ],
              nvic: { enabled: true, preempt: 0, sub: 0 },
            },
          }
        : {}),
      ...(device.peripherals.some((p) => p.instance === 'RTC')
        ? {
            RTC: {
              mode: 'Enabled',
              params: {
                clockSource: rtcSource,
                prescaler: 32767,
                alarmAEnable: true,
                alarmValue: 10,
              },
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
    ...(process.env.F1_FREERTOS === '1'
      ? {
          middleware: {
            rtos: 'cmsis-rtos-v2',
            freertos: {
              enabled: true,
              cmsisV2: true,
              tickSource: process.env.F1_FREERTOS_TICK ?? 'systick',
              tickRate: 1000,
            },
          },
        }
      : {}),
    codegen: { outputDir: 'out', generateProject: true, structure: process.env.STRUCTURE === 'current' ? 'current' : 'legacy' },
  };
  let cleanupTestDma: (() => Promise<void>) | null = null;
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
    cleanupTestDma = await injectTestDmaBuffers(outDir);
    if (process.env.F1_FREERTOS === '1') {
      await cp(
        path.join(root, 'packages/middleware/freertos-202406-05-cmsis-v2'),
        path.join(outDir, 'Middlewares/FreeRTOS'),
        { recursive: true },
      );
    }
    const logPath = path.join(dir, 'uv4.log');
    const code = await new Promise<number>((resolve) => {
      execFile(
        'F:\\KEIL\\UV4\\UV4.exe',
        ['-b', path.join(outDir, 'MDK-ARM', 'Project.uvprojx'), '-j0', '-o', logPath],
        { env: { ...process.env, __COMPAT_LAYER: 'RunAsInvoker' } },
        (error) => resolve(error ? Number((error as NodeJS.ErrnoException).code ?? 1) : 0),
      );
    });
    let log = '';
    try { log = await readFile(logPath, 'utf8'); } catch {}
    if (!log.includes('0 Error(s)')) {
      const errors = log.split(/\r?\n/).filter((line) => /error:|Error\(s\)/.test(line)).slice(0, 10).join('\n');
      failures.push({ device: device.id, reason: errors || log.slice(-900) || `UV4 exit ${code}` });
    } else {
      built += 1;
    }
  } catch (error) {
    failures.push({
      device: device.id,
      reason: error instanceof Error ? error.message : String(error),
    });
  } finally {
    await cleanupTestDma?.();
    if (!process.env.F1_KEEP) await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
  if (process.env.F1_LIMIT && failures.length + built >= Number(process.env.F1_LIMIT)) break;
}
if (!process.env.F1_KEEP) await rm(base, { recursive: true, force: true }).catch(() => undefined);
console.log(JSON.stringify({ total: pack.devices.size, built, failed: failures.length, failures }, null, 2));
