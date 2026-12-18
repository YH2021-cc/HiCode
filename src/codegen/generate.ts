import { withMdkMemory } from './mdk-memory.js';
import {prepareDmaInterrupts,dmaInterrupts} from './dmaInterrupts.js';
import {routing,splVector} from '../core/routes.js';
import { extraModules } from './spl-extra.js';
import nunjucks from 'nunjucks';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import type { Dialect, ResolvedPin, ResolvedProject, ResolvedUart } from '../core/types.js';
import { resolveVendorAdapter } from '../vendor/registry.js';
import { getCodegenBackend } from './backends.js';
import { renderUsbDescriptors, renderUsbStatic } from './usb.js';
import './f0.js';
import { f4Clocks } from '../solver/f4Profile.js';
import { renderF4Dma2d, renderF4Ltdc, renderF4Sai } from './f4-special.js';
import { renderF4UsbHs } from './f4-usb-hs.js';
import { renderLvglConf } from '../../app/shared/lvgl.js';

export type Ownership = 'generated' | 'managed' | 'user';

export interface GeneratedFile {
  path: string;
  ownership: Ownership;
  content: string;
}

export interface RenderExtras {
  /** 已安装 LVGL 包中的 lv_conf_template.h 原文 */
  lvglTemplate?: string;
}

export interface GpioModel {
  name: string;
  port: string;
  portName: string;
  index: number;
  pinMacro: string;
  label?: string;
  macro: string;
  initHigh: boolean;
  initLevel: string;
  otypeMacro: string;
  speedMacro: string;
  pullMacro: string;
  input?: boolean;
  pullMode?: string;
}

export interface ExtiLineModel {
  line: number;
  port: string;
  portName: string;
  pinMacro: string;
  pinSource: string;
  pinIndex: number;
  preempt: number;
  sub: number;
  mode: string;
  edge: string;
  group: string;
  irq: string;
  handler: string;
}

export interface ExtiGroupModel {
  name: string;
  irq: string;
  lines: ExtiLineModel[];
}

export interface UartPinModel {
  port: string;
  portName: string;
  index: number;
  pinMacro: string;
  sourceMacro: string;
  afMacro: string;
  signal: string;
  af?: string;
  otypeMacro: string;
  speedMacro: string;
  pullMacro: string;
  input?: boolean;
  otype?: string;
  analog?: boolean;
}

interface AdcModel {
  instance: string;
  params: Record<string, unknown>;
  channels: { channel: string; samplingTime: string }[];
  dma: { request: string; stream: string; direction: string; priority: string; mode?: string; periphInc?: boolean; memInc?: boolean; periphDataWidth?: string; memDataWidth?: string; buffer: string; bufferSize: number }[];
  irqEnabled: boolean;
  dmaIrqEnabled: boolean;
  irqSources?: { source: string; name: string }[];
  ports: string[];
  dmaHandler: string;
  dmaFlag: string;
  irqHandler: string;
  emitHandler: boolean;
  pins: UartPinModel[];
  gpioGroups: { port: string; pins: UartPinModel[] }[];
}

interface DacModel {
  instance: string;
  params: Record<string, unknown>;
  irqSources?: { source: string; name: string }[];
  dma: { request: string; stream: string; direction: string; priority: string; mode?: string; periphInc?: boolean; memInc?: boolean; periphDataWidth?: string; memDataWidth?: string }[];
  irqHandler?: string;
  emitHandler?: boolean;
  pins: UartPinModel[];
  gpioGroups: { port: string; pins: UartPinModel[] }[];
}

interface SpiModel {
  instance: string;
  name?: string;
  params: Record<string, unknown>;
  constants?: { name: string; value: string }[];
  remap?: string;
  ports: string[];
  pins: UartPinModel[];
  irqSources?: { source: string; name: string }[];
  dma: { request: string; stream: string; direction: string; priority: string; mode?: string; periphInc?: boolean; memInc?: boolean; periphDataWidth?: string; memDataWidth?: string }[];
  irqEnabled: boolean;
  dmaIrqEnabled?: boolean;
  dmaIrqHandler?: string;
  dmaIrqFlag?: string;
}

interface I2cModel {
  instance: string;
  params: Record<string, unknown>;
  pins: UartPinModel[];
  gpioGroups: { port: string; pins: UartPinModel[] }[];
  irqSources?: { source: string; name: string }[];
  dma: { request: string; stream: string; direction: string; priority: string; mode?: string; periphInc?: boolean; memInc?: boolean; periphDataWidth?: string; memDataWidth?: string }[];
  irqEnabled: boolean;
}

interface CanModel {
  instance: string;
  params: Record<string, unknown>;
  ports: string[];
  irqSources?: { source: string; name: string }[];
  irqGroups?: { handler: string; sources: string[] }[];
  filters: {
    bank: number;
    mode: string;
    scale: string;
    idHigh: number;
    idLow: number;
    maskHigh: number;
    maskLow: number;
    fifo: string;
  }[];
  irqEnabled: boolean;
  pins: UartPinModel[];
}

interface SdioModel {
  instance: string;
  params: Record<string, unknown>;
  irqSources?: { source: string; name: string }[];
  dma: { request: string; stream: string; direction: string; priority: string; mode?: string; periphInc?: boolean; memInc?: boolean; periphDataWidth?: string; memDataWidth?: string }[];
  irqEnabled: boolean;
  pins: UartPinModel[];
  gpioGroups: { port: string; pins: UartPinModel[] }[];
}

interface RtcModel {
  params: Record<string, unknown>;
  irqEnabled: boolean;
  irqSources: { source: string; irq: string; preempt: number; sub: number }[];
}

interface WdgModel {
  iwdg?: Record<string, unknown>;
  wwdg?: Record<string, unknown>;
}

interface CrcModel {
  params: Record<string, unknown>;
}

interface FsmcModel {
  id: string;
  kind: 'nor' | 'nand' | 'pccard';
  bank: number;
  bankMacro: string;
  params: Record<string, unknown>;
  pins: UartPinModel[];
  gpioGroups: { port: string; pins: UartPinModel[] }[];
}

interface TimerModel {
  handlers?: {handler:string; sources:{instance:string;source:string}[] }[];
  instance: string;
  bus: 'APB1' | 'APB2';
  afMacro: string;
  channels: number;
  enabledChannels: number[];
  needsIc: boolean;
  needsOc: boolean;
  advanced: boolean;
  pins: UartPinModel[];
  ports: string[];
  params: Record<string, unknown>;
  irqSources?: { source: string; name: string }[];
  dma: { request: string; channel: string; channelNumber: number; stream: string; direction: string; priority: string }[];
  irq: string;
  dmaIrq?: string;
  dmaIrqEnabled?: boolean;
  dmaIrqHandler?: string;
  dmaIrqFlag?: string;
  irqEnabled: boolean;
  irqHandler: string;
  emitHandler: boolean;
  clearDacUnderrun?: boolean;
  prescaler: number;
  period: number;
  clockDivision: string;
  counterMode: string;
}

export interface PortGroup {
  port: string;
  portName: string;
  pinMacros: string[];
}

export interface UartModel {
  instance: string;
  /** 函数名前缀：USART1 -> UART1，遵循 STL_<模块><实例>_<动作> 规范 */
  funcPrefix: string;
  bus: string;
  rccFunction: string;
  rccMacro: string;
  pins: UartPinModel[];
  portGroups: PortGroup[];
  baudRate: number;
  wordLengthMacro: string;
  parityMacro: string;
  stopMacro: string;
  flowMacro: string;
  mode: string;
  directionMacro: string;
  overSampling: string;
  oneBitMethod: boolean;
  clockPolarityMacro: string;
  clockPhaseMacro: string;
  lastBitMacro: string;
  address: number;
  wakeUpMacro: string;
  irdaModeMacro: string;
  linBreakMacro: string;
  guardTime: number;
  prescaler: number;
  smartcardNackMacro: string;
  irq: string;
  irqEnabled: boolean;
  dmaIrqEnabled?: boolean;
  dmaIrqHandler?: string;
  dmaIrqFlag?: string;
  irqSources?: { source: string; name: string }[];
  irqGroups?: { register: string; mask: string }[];
  nvic: { enabled: boolean; preempt: number; sub: number };
  irqs: { name: string; irq: string; enabled: boolean; preempt: number; sub: number }[];
  dma: { request: string; stream: string; direction: string; priority: string; mode?: string; periphInc?: boolean; memInc?: boolean; periphDataWidth?: string; memDataWidth?: string }[];
}

export interface ClockModel {
  f4?: ReturnType<typeof f4Clocks>;
  hseHz: number;
  sysSource: string;
  prediv1Source: string;
  pll2Mul: number;
  usePll2: boolean;
  usePll3: boolean;
  tickDiv: number;
  needsHse: boolean;
  source: string;
  inputHz: number;
  sysclk: number;
  hclk: number;
  pclk1: number;
  pclk2: number;
  pllM: number;
  pllN: number;
  pllP: number;
  pllQ: number;
  ahbDiv: number;
  apb1Div: number;
  apb2Div: number;
  flashLatency: number;
  initRequired: boolean;
  xtpre: number;
  adcDiv: number;
  usbDiv: number;
  pll3?: { prediv2: number; mul: number; vcoHz: number; i2sHz: number };
  i2s2Source?: 'sysclk' | 'pll3';
  i2s3Source?: 'sysclk' | 'pll3';
  i2s2Hz?: number;
  i2s3Hz?: number;
}

export interface NvicModel {
  deferred:{irq:string;preempt:number;sub:number}[];
  group: number;
  forceDma: boolean;
  core: { irq: string; enabled: boolean; preempt: number; sub: number }[];
  peripheral: { irq: string; preempt: number; sub: number }[];
}

export interface CodegenModel {
  projectName: string;
  deviceId: string;
  chipName: string;
  mdkDevice: string;
  toolchain: string;
  packageName: string;
  sdkPath: string;
  sdkMode: 'copy' | 'reference';
  clock: ClockModel;
  nvic: NvicModel;
  rcc: {
    hseTimeoutMs: number;
    lseTimeoutMs: number;
    hsiTrim: number;
    vddMv: number;
    prefetch: boolean;
    lseMacro: string;
    irqEnabled: boolean;
    irqPreempt: number;
    irqSub: number;
    mcoSpeed: number;
    mcoOpenDrain: boolean;
    hseMacro: string;
    lsi?: boolean;
    lse: boolean;
    css: boolean;
    mcoMacro?: string;
    mcoDivMacro?: string;
  };
  sys: {
    vectorTable: string;
    vectorOffset: string;
    systick: { enabled: boolean; freq: number; preempt: number; sub: number; delay: boolean; interrupt: boolean };
  };
  pinLabels: { label: string; macro: string; pinMacro: string; portName: string; mode: string }[];
  gpio: GpioModel[];
  gpioPorts: string[];
  debugRemap?: string;
  exti: ExtiLineModel[];
  extiGroups: ExtiGroupModel[];
  led?: GpioModel;
  uarts: UartModel[];
  timers: TimerModel[];
  hasTimerDma: boolean;
  hasTimerDac: boolean;
  adcs: AdcModel[];
  dacs: DacModel[];
  spis: SpiModel[];
  i2cs: I2cModel[];
  cans: CanModel[];
  sdios: SdioModel[];
  dmaControllers: string[];
  dmaEvents: Record<string,string>;
  nvicByInstance: Record<string, { irq: string; preempt: number; sub: number }[]>;
  dmaClockByInstance: Record<string, string[]>;
  rtc?: RtcModel;
  wdg?: WdgModel;
  crc?: CrcModel;
  fsmcs: FsmcModel[];
  useFmc: boolean;
  dcmi: boolean;
  usb?: { instance: string; params: Record<string, unknown> };
  eth?: { params: Record<string, unknown> };
  family: string;
  structure: 'legacy' | 'current';
  startupFile: string;
  deviceDefine: string;
  extras: ReturnType<typeof extraModules>;
  coreSources: string[];
  splSources: string[];
  middleware: { freertos: boolean; cmsisV2: boolean; lvgl: boolean };
  freertosHeap: string;
  freertosUsePackHeap: boolean;
  freertosPort: string;
  linkerFile: string;
  linker: {
    stackTop: string;
    ramK: number;
    flashK: number;
    ccmK: number;
    ccm: boolean;
    heapSize: string;
    stackSize: string;
  };
  d: Dialect;
}

const PULL_MACROS = {
  none: 'GPIO_PuPd_NOPULL',
  up: 'GPIO_PuPd_UP',
  down: 'GPIO_PuPd_DOWN',
} as const;

const SPEED_MACROS = {
  low: 'GPIO_Speed_2MHz',
  medium: 'GPIO_Speed_25MHz',
  high: 'GPIO_Speed_50MHz',
  veryhigh: 'GPIO_Speed_100MHz',
} as const;

const F1_SPEED_MACROS = {
  low: 'GPIO_Speed_2MHz',
  medium: 'GPIO_Speed_10MHz',
  high: 'GPIO_Speed_50MHz',
  veryhigh: 'GPIO_Speed_50MHz',
} as const;

const OTYPE_MACROS = {
  pushpull: 'GPIO_OType_PP',
  opendrain: 'GPIO_OType_OD',
} as const;

export class GenerateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GenerateError';
  }
}

function timerIrqHandler(instance: string, family: string, chip: string, flashBytes: number): string {
  if (family.startsWith('STM32F1')) {
    const flashKb = Math.floor(flashBytes / 1024);
    const xl = !chip.startsWith('STM32F100') && !/^STM32F10[57]/.test(chip) && flashKb > 512;
    if (chip.startsWith('STM32F100')) {
      if (instance === 'TIM1') return 'TIM1_UP_TIM16_IRQHandler';
      if (instance === 'TIM6') return 'TIM6_DAC_IRQHandler';
      if (instance === 'TIM15') return 'TIM1_BRK_TIM15_IRQHandler';
      if (instance === 'TIM16') return 'TIM1_UP_TIM16_IRQHandler';
      if (instance === 'TIM17') return 'TIM1_TRG_COM_TIM17_IRQHandler';
    } else if (xl) {
      if (instance === 'TIM1') return 'TIM1_UP_TIM10_IRQHandler';
      if (instance === 'TIM8') return 'TIM8_UP_TIM13_IRQHandler';
      if (instance === 'TIM9') return 'TIM1_BRK_TIM9_IRQHandler';
      if (instance === 'TIM10') return 'TIM1_UP_TIM10_IRQHandler';
      if (instance === 'TIM11') return 'TIM1_TRG_COM_TIM11_IRQHandler';
      if (instance === 'TIM12') return 'TIM8_BRK_TIM12_IRQHandler';
      if (instance === 'TIM13') return 'TIM8_UP_TIM13_IRQHandler';
      if (instance === 'TIM14') return 'TIM8_TRG_COM_TIM14_IRQHandler';
    }
    if (instance === 'TIM1') return 'TIM1_UP_IRQHandler';
    if (instance === 'TIM8') return 'TIM8_UP_IRQHandler';
    if (instance === 'TIM6') return 'TIM6_IRQHandler';
    return `${instance}_IRQHandler`;
  }
  if (instance === 'TIM1') return 'TIM1_UP_TIM10_IRQHandler';
  if (instance === 'TIM8') return 'TIM8_UP_TIM9_IRQHandler';
  return `${instance}_IRQHandler`;
}

function adcIrqHandler(instance: string, family: string, chip: string): string {
  if (family.startsWith('STM32F1')) {
    if (chip.startsWith('STM32F100') && instance !== 'ADC3') return 'ADC1_IRQHandler';
    return instance === 'ADC3' ? 'ADC3_IRQHandler' : 'ADC1_2_IRQHandler';
  }
  return 'ADC_IRQHandler';
}

function f1HasDma2(chip: string, flashBytes: number): boolean {
  if (/^STM32F10[57]/.test(chip)) return true;
  return flashBytes / 1024 >= 256;
}

export function buildModel(r: ResolvedProject): CodegenModel {
  const rawSdk = r.file.sdk.path ?? process.env.MGCODE_SDK_F4 ?? '';
  const sdkPath = expandEnv(rawSdk).replaceAll('\\', '/');
  if (!sdkPath) {
    throw new GenerateError(
      '未配置标准库路径：请在工程文件 sdk.path 中填写，或设置环境变量 MGCODE_SDK_F4',
    );
  }

  const debugPins = new Set(
    r.pins
      .filter((pin) => ['PA13', 'PA14', 'PA15', 'PB3', 'PB4'].includes(pin.name) && !pin.signal.startsWith('SYS_'))
      .map((pin) => pin.name),
  );
  const debugRemap = r.device.family.startsWith('STM32F1')
    ? debugPins.has('PA13') || debugPins.has('PA14')
      ? 'GPIO_Remap_SWJ_Disable'
      : debugPins.has('PA15') || debugPins.has('PB3') || debugPins.has('PB4')
        ? 'GPIO_Remap_SWJ_JTAGDisable'
        : ''
    : '';

  const gpio: GpioModel[] = r.pins
    .filter((p) => p.signal.startsWith('GPIO_') && !p.extiMode)
    .map((p) => {
      const label = p.label;
      return {
        name: p.name,
        port: p.port,
        portName: `GPIO${p.port}`,
        index: p.index,
        pinMacro: `GPIO_Pin_${p.index}`,
        label,
        macro: `STL_${sanitizeMacro(label ?? p.name)}`,
        initHigh: p.initHigh === true,
        initLevel: p.initHigh === true ? 'Bit_SET' : 'Bit_RESET',
        otypeMacro: OTYPE_MACROS[p.otype ?? 'pushpull'],
        speedMacro: (r.device.family.startsWith('STM32F1') ? F1_SPEED_MACROS : SPEED_MACROS)[p.speed ?? 'high'],
        pullMacro: PULL_MACROS[p.pull ?? 'none'],
        input: p.mode !== 'gpio-out',
        pullMode: p.pull ?? 'none',
        otype: p.otype ?? 'pushpull',
        analog: p.mode === 'analog' || p.signal === 'GPIO_Analog',
      };
    });

  const exti: ExtiLineModel[] = r.pins
    .filter((p) => Boolean(p.extiMode))
    .map((p) => {
      const line = p.extiLine ?? p.index;
      const group = line <= 4 ? `EXTI${line}` : line <= 9 ? 'EXTI9_5' : 'EXTI15_10';
      return {
        line,
        port: p.port,
        portName: `GPIO${p.port}`,
        pinMacro: `GPIO_Pin_${p.index}`,
        pinSource: `GPIO_PinSource${p.index}`,
        pinIndex: p.index,
        preempt: Number(p.extiPreempt) || 0,
        sub: Number(p.extiSub) || 0,
        mode: p.extiMode === 'event' ? 'EXTI_Mode_Event' : 'EXTI_Mode_Interrupt',
        edge: p.extiEdge === 'falling' ? 'EXTI_Trigger_Falling' : p.extiEdge === 'both' ? 'EXTI_Trigger_Rising_Falling' : 'EXTI_Trigger_Rising',
        group,
        irq: `${group}_IRQn`,
        handler: `${group}_IRQHandler`,
      };
    });
  const extiGroups: ExtiGroupModel[] = [...new Set(exti.filter((e) => e.mode === 'EXTI_Mode_Interrupt').map((e) => e.group))].map((name) => ({
    name,
    irq: `${name}_IRQn`,
    lines: exti.filter((e) => e.group === name),
  }));

  const led =
    gpio.find((g) => !g.input && g.label?.toLowerCase().includes('led')) ?? gpio.find((g) => !g.input);

const f1RemapFor = (instance: string, pinNames: string[]): string => {
  const has = (name: string) => pinNames.includes(name);
  if (instance === 'USART1' && has('PB6') && has('PB7')) return 'GPIO_Remap_USART1';
  if (instance === 'USART2' && has('PD5') && has('PD6')) return 'GPIO_Remap_USART2';
  if (instance === 'USART3') {
    if (has('PD8') && has('PD9')) return 'GPIO_FullRemap_USART3';
    if (has('PC10') && has('PC11')) return 'GPIO_PartialRemap_USART3';
  }
  if (instance === 'SPI1' && has('PB3') && has('PB4') && has('PB5')) return 'GPIO_Remap_SPI1';
  if (instance === 'SPI3' && has('PC10') && has('PC11') && has('PC12')) return 'GPIO_Remap_SPI3';
  if (instance === 'I2C1' && has('PB8') && has('PB9')) return 'GPIO_Remap_I2C1';
  if (instance === 'CAN2' && has('PB5') && has('PB6')) return 'GPIO_Remap_CAN2';
  if (instance === 'CAN' || instance === 'CAN1') {
    if (has('PB8') && has('PB9')) return instance === 'CAN' ? 'GPIO_Remap1_CAN1' : 'GPIO_Remap1_CAN1';
    if (has('PD0') && has('PD1')) return instance === 'CAN' ? 'GPIO_Remap2_CAN1' : 'GPIO_Remap2_CAN1';
  }
  return '';
};

  const uarts = r.uarts.map((u) => {
    const cfg = r.file.peripherals?.[u.instance];
    const dmaIrq = cfg?.irqs?.find((entry) => entry.enabled && String(entry.irq).startsWith('DMA'));
    const dmaStream = Array.isArray(cfg?.dma) ? String((cfg.dma[0] as unknown as Record<string, unknown>)?.stream ?? '') : '';
    const dmaChannel = Number(dmaStream.split(' ')[1]?.replace(/Channel|Stream/, '') ?? 0);
    return {
      ...buildUart(u),
      remap: f1RemapFor(u.instance, r.pins.filter((pin) => pin.signal.startsWith(`${u.instance}_`)).map((pin) => pin.name)),
      irqGroups: (() => {
        const map: Record<string, { register: string; mask: string }> = {
          USART_IT_RXNE: { register: 'CR1', mask: 'USART_CR1_RXNEIE' },
          USART_IT_TXE: { register: 'CR1', mask: 'USART_CR1_TXEIE' },
          USART_IT_TC: { register: 'CR1', mask: 'USART_CR1_TCIE' },
          USART_IT_IDLE: { register: 'CR1', mask: 'USART_CR1_IDLEIE' },
          USART_IT_PE: { register: 'CR1', mask: 'USART_CR1_PEIE' },
          USART_IT_LBD: { register: 'CR2', mask: 'USART_CR2_LBDIE' },
          USART_IT_CTS: { register: 'CR3', mask: 'USART_CR3_CTSIE' },
        };
        const grouped = new Map<string, string[]>();
        for (const irq of cfg?.irqs ?? []) {
          if (!irq.enabled || !irq.source) continue;
          const spec = map[irq.source];
          if (!spec) continue;
          const masks = grouped.get(spec.register) ?? [];
          masks.push(spec.mask);
          grouped.set(spec.register, masks);
        }
        if (grouped.size === 0 && cfg?.irqs?.some((entry) => entry.enabled && !entry.source && !entry.irq.startsWith('DMA'))) grouped.set('CR1', ['USART_CR1_RXNEIE']);
        return [...grouped.entries()].map(([register, masks]) => ({ register, mask: [...new Set(masks)].join(' | ') }));
      })(),
      irqSources: (() => {
        const rows = (cfg?.irqs ?? []).filter((entry) => entry.enabled && entry.source && !String(entry.irq).startsWith('DMA')).map((entry) => ({ source: entry.source!, name: entry.name }));
        if (rows.length === 0 && cfg?.irqs?.some((entry) => entry.enabled && !entry.source && !entry.irq.startsWith('DMA'))) rows.push({ source: 'USART_IT_RXNE', name: 'RXNE' });
        return rows;
      })(),
      dmaIrqEnabled: Boolean(dmaIrq),
      dmaIrqHandler: dmaIrq
        ? (!routing(r.device.id)?.vectors[String(dmaIrq.irq)] && (String(dmaIrq.irq) === 'DMA2_Channel4_IRQn' || String(dmaIrq.irq) === 'DMA2_Channel5_IRQn')
            ? 'DMA2_Channel4_5_IRQHandler'
            : String(dmaIrq.irq).replace('_IRQn', '_IRQHandler'))
        : '',
      dmaIrqFlag: (() => { const m = dmaStream.match(/^(DMA\d+) (?:Channel|Stream)(\d+)$/); if (!m) return ''; return r.device.family.startsWith('STM32F1') ? `${m[1]}_IT_TC${m[2]}` : `DMA_IT_TCIF${m[2]}`; })(),
      dma: Array.isArray(cfg?.dma)
        ? (cfg.dma as unknown[]).map((row) => {
            const item = row as Record<string, unknown>;
            return {
              request: String(item.request ?? ''),
              channel: Number(item.channel) || 0,
              stream: String(item.stream ?? ''),
              direction: String(item.direction ?? 'p2m').toLowerCase(),
              priority: String(item.priority ?? 'low'),
              mode: String(item.mode ?? 'normal'),
              periphInc: Boolean(item.periphInc),
              memInc: item.memInc !== false,
              periphDataWidth: String(item.periphDataWidth ?? 'byte'),
              memDataWidth: String(item.memDataWidth ?? 'byte'),
              irqTc: item.irqTc !== false,
              irqHt: Boolean(item.irqHt),
              irqTe: Boolean(item.irqTe),
              useFifo: Boolean(item.useFifo),
              fifoThreshold: String(item.fifoThreshold ?? 'full'),
              periphBurst: String(item.periphBurst ?? 'single'),
              memBurst: String(item.memBurst ?? 'single'),
              buffer: String(item.buffer ?? '0x20000000'),
              buffer2: String(item.buffer2 ?? '0x20001000'),
              bufferSize: Number(item.bufferSize) || undefined,
              doubleBuffer: Boolean(item.doubleBuffer),
            };
          })
        : [],
    };
  });

  const adcs: AdcModel[] = Object.entries(r.file.peripherals ?? {})
    .filter(([instance, cfg]) => /^ADC\d+$/.test(instance) && cfg.mode === 'Enabled')
    .map(([instance, cfg]) => {
      const adcInstances = Object.keys(r.file.peripherals ?? {}).filter((name) =>
        /^ADC\d+$/.test(name),
      );
      const adcDmaStream = Array.isArray(cfg.dma) ? String((cfg.dma[0] as unknown as Record<string, unknown>)?.stream ?? '') : '';
      const adcDmaMatch = adcDmaStream.match(/^(DMA\d+) (Channel|Stream)(\d+)$/);
      const adcDmaController = adcDmaMatch?.[1] ?? '';
      const adcDmaKind = adcDmaMatch?.[2] ?? '';
      const adcDmaChannel = Number(adcDmaMatch?.[3] ?? 0);
      const adcDmaHandler = adcDmaKind === 'Channel'
        ? adcDmaChannel === 1 ? `${adcDmaController}_Channel1_IRQHandler` : adcDmaChannel <= 3 ? `${adcDmaController}_Channel2_3_IRQHandler` : `${adcDmaController}_Channel4_7_IRQHandler`
        : adcDmaKind === 'Stream'
          ? `${adcDmaController}_Stream${adcDmaChannel}_IRQHandler`
          : '';
      const adcDmaFlag = adcDmaKind === 'Channel' ? `${adcDmaController}_IT_TC${adcDmaChannel}` : `DMA_IT_TCIF${adcDmaChannel}`;
      const adcPins = r.pins.filter((pin) => pin.signal.startsWith(`${instance}_IN`));
      return {
        instance,
        params: cfg.params ?? {},
        channels: Array.isArray(cfg.params?.channels)
          ? (cfg.params.channels as { channel: string; samplingTime: string }[])
          : [{ channel: '0', samplingTime: '3' }],
        irqEnabled: Boolean(cfg.irqs?.some((irq) => irq.enabled && !String(irq.irq).startsWith('DMA'))),
        dmaIrqEnabled: Boolean(cfg.irqs?.some((irq) => irq.enabled && String(irq.irq).startsWith('DMA'))),
        irqSources: (() => {
          const rows = (cfg.irqs ?? []).filter((irq) => irq.enabled && irq.source && !String(irq.irq).startsWith('DMA')).map((irq) => ({ source: irq.source!, name: irq.name }));
          if (rows.length === 0 && cfg.irqs?.some((irq) => irq.enabled && !irq.source)) rows.push({ source: 'ADC_IT_EOC', name: 'EOC' });
          return rows;
        })(),
        dmaHandler: adcDmaHandler,
        dmaFlag: adcDmaFlag,
        ports: [...new Set(adcPins.map((pin) => pin.port))],
        irqHandler: adcIrqHandler(instance, r.device.family, r.device.id.split('/')[1] ?? ''),
        emitHandler:
          instance === 'ADC1' ||
          instance === 'ADC3' ||
          (instance === 'ADC2' && !adcInstances.includes('ADC1')),
        pins: adcPins.map(toGpioPin),
        gpioGroups: gpioGroups(adcPins.map(toGpioPin)),
        dma: Array.isArray(cfg.dma)
        ? (cfg.dma as unknown[]).map((row) => {
            const item = row as Record<string, unknown>;
            return {
              request: String(item.request ?? ''),
              channel: Number(item.channel) || 0,
              stream: String(item.stream ?? ''),
              direction: String(item.direction ?? 'p2m').toLowerCase(),
              priority: String(item.priority ?? 'low'),
              mode: String(item.mode ?? 'normal'),
              periphInc: Boolean(item.periphInc),
              memInc: item.memInc !== false,
              periphDataWidth: String(item.periphDataWidth ?? 'halfword'),
              memDataWidth: String(item.memDataWidth ?? 'halfword'),
              irqTc: item.irqTc !== false,
              irqHt: Boolean(item.irqHt),
              irqTe: Boolean(item.irqTe),
              useFifo: Boolean(item.useFifo),
              fifoThreshold: String(item.fifoThreshold ?? 'full'),
              periphBurst: String(item.periphBurst ?? 'single'),
              memBurst: String(item.memBurst ?? 'single'),
              buffer: String(item.buffer ?? '0x20000000'),
              bufferSize: Number(item.bufferSize ?? 16) || 16,
              doubleBuffer: Boolean(item.doubleBuffer),
            };
          })
        : [],
      };
    });

  const dacs: DacModel[] = Object.entries(r.file.peripherals ?? {})
    .filter(([instance, cfg]) => instance === 'DAC' && cfg.mode === 'Enabled')
    .map(([instance, cfg]) => {
      const f100 = (r.device.id.split('/')[1] ?? '').startsWith('STM32F100');
      const f100High = f100 && Number(r.device.memory.flash) / 1024 >= 256;
      const dacRemap = f100High && Boolean(cfg.params?.tim67DacDmaRemap);
      const tim6Enabled = r.file.peripherals?.TIM6?.mode === 'Enabled';
      const irqHandler = 'TIM6_DAC_IRQHandler';
      const irqSources = (cfg.irqs ?? []).filter((irq) => irq.enabled && irq.source && !String(irq.irq).startsWith('DMA')).map((irq) => ({ source: irq.source!, name: irq.name }));
      return {
      instance,
      params: cfg.params ?? {},
      irqSources,
      irqHandler,
      emitHandler: (Boolean(irqHandler) && !(f100 && tim6Enabled)) || (irqSources.length > 0 && !tim6Enabled),
      pins: r.pins.filter((pin) => pin.signal.startsWith('DAC_OUT')).map(toGpioPin),
      gpioGroups: gpioGroups(r.pins.filter((pin) => pin.signal.startsWith('DAC_OUT')).map(toGpioPin)),
      dma: Array.isArray(cfg.dma)
        ? (cfg.dma as unknown[]).map((row) => {
            const item = row as Record<string, unknown>;
            return {
              request: String(item.request ?? ''),
              channel: Number(item.channel) || 0,
              stream: String(item.stream ?? ''),
              direction: String(item.direction ?? 'p2m').toLowerCase(),
              priority: String(item.priority ?? 'low'),
              mode: String(item.mode ?? 'normal'),
              periphInc: Boolean(item.periphInc),
              memInc: item.memInc !== false,
              periphDataWidth: String(item.periphDataWidth ?? 'byte'),
              memDataWidth: String(item.memDataWidth ?? 'byte'),
              irqTc: item.irqTc !== false,
              irqHt: Boolean(item.irqHt),
              irqTe: Boolean(item.irqTe),
              useFifo: Boolean(item.useFifo),
              fifoThreshold: String(item.fifoThreshold ?? 'full'),
              periphBurst: String(item.periphBurst ?? 'single'),
              memBurst: String(item.memBurst ?? 'single'),
              buffer: String(item.buffer ?? '0x20000000'),
              buffer2: String(item.buffer2 ?? '0x20001000'),
              bufferSize: Number(item.bufferSize) || undefined,
              doubleBuffer: Boolean(item.doubleBuffer),
            };
          })
        : [],
      };
    });

const spiSignalPrefix = (instance: string, params: Record<string, unknown>) =>
  String(params.spiMode ?? '').startsWith('i2s') ? `I2S${instance.slice(-1)}` : instance;

  const spis: SpiModel[] = Object.entries(r.file.peripherals ?? {})
    .filter(([instance, cfg]) => /^SPI\d+$/.test(instance) && cfg.mode === 'Enabled')
    .map(([instance, cfg]) => ({
      instance,
      params: cfg.params ?? {},
      remap: f1RemapFor(instance, r.pins.filter((pin) => pin.signal.startsWith(`${spiSignalPrefix(instance, cfg.params ?? {})}_`)).map((pin) => pin.name)),
      ports: [...new Set(r.pins.filter((pin) => pin.signal.startsWith(`${spiSignalPrefix(instance, cfg.params ?? {})}_`)).map((pin) => pin.port))],
      pins: r.pins
        .filter((pin) => pin.signal.startsWith(`${spiSignalPrefix(instance, cfg.params ?? {})}_`))
        .map((pin) => ({
          port: pin.port,
          portName: `GPIO${pin.port}`,
          index: pin.index,
          pinMacro: `GPIO_Pin_${pin.index}`,
          sourceMacro: `GPIO_PinSource${pin.index}`,
          afMacro: `GPIO_AF_${instance}`,
          af: pin.af,
          signal: pin.signal,
          otypeMacro: pin.otype === 'opendrain' ? 'GPIO_OType_OD' : 'GPIO_OType_PP',
          speedMacro: 'GPIO_Speed_100MHz',
          pullMacro: pin.pull === 'up' ? 'GPIO_PuPd_UP' : 'GPIO_PuPd_NOPULL',
        })),
      dma: Array.isArray(cfg.dma)
        ? (cfg.dma as unknown[]).map((row) => {
            const item = row as Record<string, unknown>;
            return {
              request: String(item.request ?? ''),
              channel: Number(item.channel) || 0,
              stream: String(item.stream ?? ''),
              direction: String(item.direction ?? 'p2m').toLowerCase(),
              priority: String(item.priority ?? 'low'),
              mode: String(item.mode ?? 'normal'),
              periphInc: Boolean(item.periphInc),
              memInc: item.memInc !== false,
              periphDataWidth: r.device.family.startsWith('STM32F1') ? (String(cfg.params?.dataSize) === '16' ? 'halfword' : 'byte') : String(item.periphDataWidth ?? 'byte'),
              memDataWidth: r.device.family.startsWith('STM32F1') ? (String(cfg.params?.dataSize) === '16' ? 'halfword' : 'byte') : String(item.memDataWidth ?? 'byte'),
              irqTc: item.irqTc !== false,
              irqHt: Boolean(item.irqHt),
              irqTe: Boolean(item.irqTe),
              useFifo: Boolean(item.useFifo),
              fifoThreshold: String(item.fifoThreshold ?? 'full'),
              periphBurst: String(item.periphBurst ?? 'single'),
              memBurst: String(item.memBurst ?? 'single'),
              buffer: String(item.buffer ?? '0x20000000'),
              buffer2: String(item.buffer2 ?? '0x20001000'),
              bufferSize: Number(item.bufferSize) || undefined,
              doubleBuffer: Boolean(item.doubleBuffer),
            };
          })
        : [],
      irqEnabled: Boolean(cfg.irqs?.some((irq) => irq.enabled && !String(irq.irq).startsWith('DMA'))),
      irqSources: (cfg.irqs ?? []).filter((irq) => irq.enabled && irq.source && !String(irq.irq).startsWith('DMA')).map((irq) => ({ source: irq.source!, name: irq.name })),
    }));

  for (const [i2s, cfg] of Object.entries(r.file.peripherals ?? {})) {
    if (!/^I2S[23]$/.test(i2s) || cfg.mode !== 'Enabled') continue;
    const instance = `SPI${i2s.slice(-1)}`;
    const mode = String(cfg.params?.i2sMode ?? 'master-tx');
    const params = {
      ...cfg.params,
      spiMode: mode.startsWith('master') ? 'i2s-master' : 'i2s-slave',
      i2sMode: mode,
      i2sStandard: cfg.params?.standard ?? 'philips',
      i2sDataFormat:
        String(cfg.params?.dataFormat ?? '16-16').startsWith('16-32')
          ? '16bextended'
          : String(cfg.params?.dataFormat ?? '16-16').startsWith('24')
            ? '24'
            : String(cfg.params?.dataFormat ?? '16-16').startsWith('32')
              ? '32'
              : '16',
      i2sMclk: Boolean(cfg.params?.mclk),
      i2sAudioFreq: Number(cfg.params?.audioFreq) || 8000,
      i2sCpol: cfg.params?.cpol ?? 'low',
    };
    const prefix = i2s;
    const index = spis.findIndex((entry) => entry.instance === instance);
    if (index >= 0) spis.splice(index, 1);
    spis.push({
      instance,
      name: i2s,
      params,
      constants: cfg.constants ?? [],
      remap: f1RemapFor(instance, r.pins.filter((pin) => pin.signal.startsWith(`${prefix}_`)).map((pin) => pin.name)),
      ports: [...new Set(r.pins.filter((pin) => pin.signal.startsWith(`${prefix}_`)).map((pin) => pin.port))],
      pins: r.pins
        .filter((pin) => pin.signal.startsWith(`${prefix}_`))
        .map((pin) => ({
          port: pin.port,
          portName: `GPIO${pin.port}`,
          index: pin.index,
          pinMacro: `GPIO_Pin_${pin.index}`,
          sourceMacro: `GPIO_PinSource${pin.index}`,
          afMacro: `GPIO_AF_${instance}`,
          af: pin.af,
          signal: pin.signal,
          otypeMacro: pin.otype === 'opendrain' ? 'GPIO_OType_OD' : 'GPIO_OType_PP',
          speedMacro: 'GPIO_Speed_100MHz',
          pullMacro: pin.pull === 'up' ? 'GPIO_PuPd_UP' : 'GPIO_PuPd_NOPULL',
        })),
      dma: Array.isArray(cfg.dma)
        ? (cfg.dma as unknown[])
            .filter((row) =>
              String((row as Record<string, unknown>).request ?? '').endsWith(
                mode.includes('-rx-') ? '_RX' : '_TX',
              ),
            )
            .map((row) => {
              const item = row as Record<string, unknown>;
              return {
                ...item,
                channel: Number(item.channel) || 0,
                request: String(item.request ?? ''),
                stream: String(item.stream ?? ''),
                direction: String(item.direction ?? 'm2p'),
                priority: String(item.priority ?? 'low'),
                mode: String(item.mode ?? 'normal'),
                periphInc: Boolean(item.periphInc),
                memInc: item.memInc !== false,
                periphDataWidth: String(item.periphDataWidth ?? 'halfword'),
                memDataWidth: String(item.memDataWidth ?? 'halfword'),
              };
            })
        : [],
      irqEnabled: Boolean(cfg.irqs?.some((irq) => irq.enabled && !String(irq.irq).startsWith('DMA'))),
      irqSources: [],
    });
  }

  const i2cs: I2cModel[] = Object.entries(r.file.peripherals ?? {})
    .filter(([instance, cfg]) => /^I2C\d+$/.test(instance) && cfg.mode === 'Enabled')
    .map(([instance, cfg]) => ({
      instance,
      params: cfg.params ?? {},
      remap: f1RemapFor(instance, r.pins.filter((pin) => pin.signal.startsWith(`${instance}_`)).map((pin) => pin.name)),
      pins: r.pins
        .filter((pin) => pin.signal.startsWith(`${instance}_`))
        .map((pin) => ({
          port: pin.port,
          portName: `GPIO${pin.port}`,
          index: pin.index,
          pinMacro: `GPIO_Pin_${pin.index}`,
          sourceMacro: `GPIO_PinSource${pin.index}`,
          afMacro: `GPIO_AF_${instance}`,
          af: pin.af,
          signal: pin.signal,
          otypeMacro: 'GPIO_OType_OD',
          speedMacro: 'GPIO_Speed_100MHz',
          pullMacro: 'GPIO_PuPd_UP',
        })),
      gpioGroups: gpioGroups(r.pins.filter((pin) => pin.signal.startsWith(`${instance}_`)).map(toGpioPin)),
      dma: Array.isArray(cfg.dma)
        ? (cfg.dma as unknown[]).map((row) => {
            const item = row as Record<string, unknown>;
            return {
              request: String(item.request ?? ''),
              channel: Number(item.channel) || 0,
              stream: String(item.stream ?? ''),
              direction: String(item.direction ?? 'p2m').toLowerCase(),
              priority: String(item.priority ?? 'low'),
              mode: String(item.mode ?? 'normal'),
              periphInc: Boolean(item.periphInc),
              memInc: item.memInc !== false,
              periphDataWidth: r.device.family.startsWith('STM32F1') ? 'byte' : String(item.periphDataWidth ?? 'byte'),
              memDataWidth: r.device.family.startsWith('STM32F1') ? 'byte' : String(item.memDataWidth ?? 'byte'),
              irqTc: item.irqTc !== false,
              irqHt: Boolean(item.irqHt),
              irqTe: Boolean(item.irqTe),
              useFifo: Boolean(item.useFifo),
              fifoThreshold: String(item.fifoThreshold ?? 'full'),
              periphBurst: String(item.periphBurst ?? 'single'),
              memBurst: String(item.memBurst ?? 'single'),
              buffer: String(item.buffer ?? '0x20000000'),
              buffer2: String(item.buffer2 ?? '0x20001000'),
              bufferSize: Number(item.bufferSize) || undefined,
              doubleBuffer: Boolean(item.doubleBuffer),
            };
          })
        : [],
      irqEnabled: Boolean(cfg.irqs?.some((irq) => irq.enabled && !String(irq.irq).startsWith('DMA'))),
      irqSources: (cfg.irqs ?? []).filter((irq) => irq.enabled && irq.source && !String(irq.irq).startsWith('DMA')).map((irq) => ({ source: irq.source!, name: irq.name })),
      dmaIrqEnabled: Boolean(cfg.irqs?.some((irq) => irq.enabled && String(irq.irq).startsWith('DMA'))),
      dmaIrqHandler: (() => { const irq = cfg.irqs?.find((entry) => entry.enabled && String(entry.irq).startsWith('DMA')); return irq ? (!routing(r.device.id)?.vectors[String(irq.irq)] && (String(irq.irq) === 'DMA2_Channel4_IRQn' || String(irq.irq) === 'DMA2_Channel5_IRQn') ? 'DMA2_Channel4_5_IRQHandler' : String(irq.irq).replace('_IRQn', '_IRQHandler')) : ''; })(),
      dmaIrqFlag: (() => { const stream = Array.isArray(cfg.dma) ? String((cfg.dma[0] as unknown as Record<string, unknown>)?.stream ?? '') : ''; const m = stream.match(/^(DMA\d+) (?:Channel|Stream)(\d+)$/); if (!m) return ''; return r.device.family.startsWith('STM32F1') ? `${m[1]}_IT_TC${m[2]}` : `DMA_IT_TCIF${m[2]}`; })(),
    }));

  const cans: CanModel[] = Object.entries(r.file.peripherals ?? {})
    .filter(([instance, cfg]) => /^CAN\d*$/.test(instance) && cfg.mode === 'Enabled')
    .map(([instance, cfg]) => {
      const params = cfg.params ?? {};
      const rawFilters = Array.isArray(params.filters)
        ? (params.filters as Record<string, unknown>[])
        : params.filterEnabled
          ? [{ bank: params.filterBank, mode: params.filterMode, scale: params.filterScale, id: params.filterId, mask: params.filterMask }]
          : [];
      const filters = rawFilters.map((filter, index) => {
        const scale = String(filter.scale ?? '32');
        const mode = String(filter.mode ?? 'mask');
        const id = Number(filter.id ?? 0);
        const mask = Number(filter.mask ?? 0);
        const id2 = Number(filter.id2 ?? 0);
        const ideBit = Boolean(filter.extended) ? 4 : 0;
        const idHigh = filter.idHigh === undefined ? (scale === '16' ? (id << 5) & 0xffff : (id >> 13) & 0xffff) : Number(filter.idHigh) & 0xffff;
        const idLow = filter.idLow === undefined ? (scale === '16' ? (id2 << 5) & 0xffff : ((id << 3) | ideBit) & 0xffff) : Number(filter.idLow) & 0xffff;
        const maskHigh = filter.maskHigh === undefined ? (scale === '16' ? (mask << 5) & 0xffff : (mask >> 13) & 0xffff) : Number(filter.maskHigh) & 0xffff;
        const maskLow = filter.maskLow === undefined ? (scale === '16' ? 0 : ((mask << 3) | ideBit) & 0xffff) : Number(filter.maskLow) & 0xffff;
        return { bank: Number(filter.bank ?? index), mode, scale, idHigh, idLow, maskHigh, maskLow, fifo: String(filter.fifo ?? 'fifo0') };
      });
      const canSources = (cfg.irqs ?? []).filter((irq) => irq.enabled && irq.source && !String(irq.irq).startsWith('DMA')).map((irq) => irq.source!);
      const legacyCan = r.device.family.startsWith('STM32F1') && instance === 'CAN';
      const canTxHandler = legacyCan ? 'USB_HP_CAN1_TX_IRQHandler' : `${instance === 'CAN' ? 'CAN1' : instance}_TX_IRQHandler`;
      const canRx0Handler = legacyCan ? 'USB_LP_CAN1_RX0_IRQHandler' : `${instance === 'CAN' ? 'CAN1' : instance}_RX0_IRQHandler`;
      const canGroups = [
        { handler: canTxHandler, sources: canSources.filter((src) => src === 'CAN_IT_TME') },
        { handler: canRx0Handler, sources: canSources.filter((src) => ['CAN_IT_FMP0', 'CAN_IT_FF0', 'CAN_IT_FOV0'].includes(src)) },
        { handler: `${instance === 'CAN' ? 'CAN1' : instance}_RX1_IRQHandler`, sources: canSources.filter((src) => ['CAN_IT_FMP1', 'CAN_IT_FF1', 'CAN_IT_FOV1'].includes(src)) },
        { handler: `${instance === 'CAN' ? 'CAN1' : instance}_SCE_IRQHandler`, sources: canSources.filter((src) => !src.startsWith('CAN_IT_TME') && !['CAN_IT_FMP0', 'CAN_IT_FF0', 'CAN_IT_FOV0', 'CAN_IT_FMP1', 'CAN_IT_FF1', 'CAN_IT_FOV1'].includes(src)) },
      ].filter((group) => group.sources.length > 0);
      const canSourceRows = (cfg.irqs ?? []).filter((irq) => irq.enabled && irq.source && !String(irq.irq).startsWith('DMA')).map((irq) => ({ source: irq.source!, name: irq.name }));
      return {
        instance: instance === 'CAN' ? 'CAN1' : instance,
        remap: f1RemapFor(instance, r.pins.filter((pin) => pin.signal.startsWith(`${instance}_`)).map((pin) => pin.name)),
        params,
        ports: [...new Set(r.pins.filter((pin) => /^CAN\d*_/.test(pin.signal)).map((pin) => pin.port))],
        irqSources: canSourceRows,
        irqGroups: canGroups,
        filters,
        irqEnabled: Boolean(cfg.irqs?.some((irq) => irq.enabled && !String(irq.irq).startsWith('DMA'))),
        pins: r.pins.filter((pin) => /^CAN\d*_/.test(pin.signal)).map(toGpioPin),
      };
    });

  const sdios: SdioModel[] = Object.entries(r.file.peripherals ?? {})
    .filter(([instance, cfg]) => instance === 'SDIO' && Boolean(cfg.mode) && cfg.mode !== 'Disabled')
    .map(([instance, cfg]) => ({
      instance,
      params: cfg.params ?? {},
      irqEnabled: Boolean(cfg.irqs?.some((irq) => irq.enabled && !String(irq.irq).startsWith('DMA'))),
      irqSources: (cfg.irqs ?? []).filter((irq) => irq.enabled && irq.source && !String(irq.irq).startsWith('DMA')).map((irq) => ({ source: irq.source!, name: irq.name })),
      pins: r.pins.filter((pin) => pin.signal.startsWith('SDIO_')).map(toGpioPin),
      gpioGroups: gpioGroups(r.pins.filter((pin) => pin.signal.startsWith('SDIO_')).map(toGpioPin)),
      dma: Array.isArray(cfg.dma)
        ? (cfg.dma as unknown[]).map((row) => {
            const item = row as Record<string, unknown>;
            return {
              request: String(item.request ?? ''),
              channel: Number(item.channel) || 0,
              stream: String(item.stream ?? 'DMA2 Stream3'),
              direction: String(item.direction ?? 'p2m').toLowerCase(),
              priority: String(item.priority ?? 'low'),
              mode: String(item.mode ?? 'normal'),
              periphInc: Boolean(item.periphInc),
              memInc: item.memInc !== false,
              periphDataWidth: String(item.periphDataWidth ?? 'word'),
              memDataWidth: String(item.memDataWidth ?? 'word'),
              irqTc: item.irqTc !== false,
              irqHt: Boolean(item.irqHt),
              irqTe: Boolean(item.irqTe),
              useFifo: Boolean(item.useFifo),
              fifoThreshold: String(item.fifoThreshold ?? 'full'),
              periphBurst: String(item.periphBurst ?? 'single'),
              memBurst: String(item.memBurst ?? 'single'),
              buffer: String(item.buffer ?? '0x20000000'),
              buffer2: String(item.buffer2 ?? '0x20001000'),
              bufferSize: Number(item.bufferSize) || undefined,
              doubleBuffer: Boolean(item.doubleBuffer),
            };
          })
        : [],
    }));

  const rtcConfig = r.file.peripherals?.RTC;
  const rtc =
    rtcConfig?.mode === 'Enabled'
      ? (() => {
          const params = rtcConfig.params ?? {};
          const family = r.device.family;
          const f1 = family.startsWith('STM32F1');
          const sources = (rtcConfig.irqs ?? [])
            .filter((irq) => irq.enabled && irq.source && !String(irq.irq).startsWith('DMA'))
            .map((irq) => ({ source: irq.source!, irq: irq.irq, preempt: irq.preempt, sub: irq.sub }));
          const add = (source: string, irq: string, preempt: unknown, sub: unknown) => {
            if (sources.some((entry) => entry.source === source)) return;
            sources.push({ source, irq, preempt: Number(preempt) || 0, sub: Number(sub) || 0 });
          };
          if (params.alarmAInterrupt || (f1 && params.alarmBInterrupt)) {
            add(f1 ? 'RTC_IT_ALR' : 'RTC_IT_ALRA', f1 ? 'RTCAlarm_IRQn' : 'RTC_Alarm_IRQn', params.alarmPreempt, params.alarmSub);
          }
          if (!f1&&params.alarmBInterrupt) add('RTC_IT_ALRB','RTC_Alarm_IRQn',params.alarmPreempt,params.alarmSub);
          if (params.wakeupInterrupt) add('RTC_IT_WUT', 'RTC_WKUP_IRQn', params.wakeupPreempt, params.wakeupSub);
          if (params.timestampInterrupt) add('RTC_IT_TS', 'TAMP_STAMP_IRQn', params.timestampPreempt, params.timestampSub);
          return { params, irqEnabled: sources.length > 0, irqSources: sources };
        })()
      : undefined;

  const useFmc = r.device.peripherals.some(p => p.instance === 'FMC');
  const fsmcPins = r.pins.filter((pin) => /^(FSMC|FMC)_/.test(pin.signal)).map(toGpioPin);
  const fsmcGpioGroups = [...new Set(fsmcPins.map((pin) => pin.port))].map((port) => ({ port, pins: fsmcPins.filter((pin) => pin.port === port) }));
  const fsmcs: FsmcModel[] = Object.entries(r.file.peripherals ?? {})
    .filter(([id, cfg]) => /^FSMC_(NOR[1-4]|NAND[1-4]|CF)$/.test(id) && cfg.mode === 'Enabled')
    .map(([id, cfg]) => {
      const isF1 = r.device.family.startsWith('STM32F1');
      if (id === 'FSMC_CF') {
        return {
          id,
          kind: 'pccard' as const,
          bank: 0,
          bankMacro: 'FSMC_Bank4',
          params: cfg.params ?? {},
          pins: fsmcPins,
          gpioGroups: fsmcGpioGroups,
        };
      }
      if (/^FSMC_NAND/.test(id)) {
        const n = Number(id.slice(-1));
        return {
          id,
          kind: 'nand' as const,
          bank: n,
          bankMacro: isF1
            ? `FSMC_Bank${n}_NAND`
            : n === 1
              ? 'FSMC_Bank2_NAND'
              : 'FSMC_Bank3_NAND',
          params: cfg.params ?? {},
          pins: fsmcPins,
          gpioGroups: fsmcGpioGroups,
        };
      }
      const n = Number(id.slice(-1));
      return {
        id,
        kind: 'nor' as const,
        bank: n,
        bankMacro: `FSMC_Bank1_NORSRAM${n}`,
        params: cfg.params ?? {},
        pins: fsmcPins,
        gpioGroups: fsmcGpioGroups,
      };
    });

  const wdg: WdgModel | undefined =
    r.file.peripherals?.IWDG?.mode === 'Enabled' || r.file.peripherals?.WWDG?.mode === 'Enabled'
      ? {
          iwdg:
            r.file.peripherals?.IWDG?.mode === 'Enabled'
              ? (r.file.peripherals.IWDG.params ?? {})
              : undefined,
          wwdg:
            r.file.peripherals?.WWDG?.mode === 'Enabled'
              ? (r.file.peripherals.WWDG.params ?? {})
              : undefined,
        }
      : undefined;

  const crc: CrcModel | undefined =
    r.file.peripherals?.CRC?.mode === 'Enabled'
      ? { params: r.file.peripherals.CRC.params ?? {} }
      : undefined;

  const dmaControllers = [
    ...new Set(
      Object.values(r.file.peripherals ?? {})
        .flatMap((cfg) => (Array.isArray(cfg.dma) ? cfg.dma : []))
        .map((row) => String(row.stream ?? '').split(' ')[0])
        .filter((name): name is string => typeof name === 'string' && /^DMA\d+$/.test(name)),
    ),
  ];

  const nvicByInstance: Record<string, { irq: string; preempt: number; sub: number }[]> = {};
  const dmaClockByInstance: Record<string, string[]> = {};
  for (const [instance, cfg] of Object.entries(r.file.peripherals ?? {})) {
    const rows = (cfg.irqs ?? []).filter((irq) => irq.enabled && irq.irq);
    const chip = r.device.id.split('/')[1] ?? '';
    const seenIrq = new Set<string>();
    nvicByInstance[instance] = rows
      .map((irq) => ({
        irq: chip.startsWith('STM32F100') && instance.startsWith('ADC') && irq.irq === 'ADC1_2_IRQn' ? 'ADC1_IRQn' : irq.irq,
        preempt: Number(irq.preempt) || 0,
        sub: Number(irq.sub) || 0,
      }))
      .filter((irq) => {
        if (seenIrq.has(irq.irq)) return false;
        seenIrq.add(irq.irq);
        return true;
      });
    if (rows.length === 0 && cfg.nvic?.enabled) {
      const irq = r.device.peripherals.find((p) => p.instance === instance)?.irq?.[0];
      if (irq) nvicByInstance[instance] = [{ irq, preempt: cfg.nvic.preempt, sub: cfg.nvic.sub }];
    }
    dmaClockByInstance[instance] = [...new Set((Array.isArray(cfg.dma) ? cfg.dma : []).map((row) => String((row as unknown as Record<string, unknown>).stream ?? '').split(' ')[0]).filter((name): name is string => typeof name === 'string' && /^DMA\d+$/.test(name)))];
  }

  if ((r.device.id.split('/')[1] ?? '').startsWith('STM32F100')) {
    for (const [instance, entries] of Object.entries(nvicByInstance)) {
      if (!instance.startsWith('ADC')) continue;
      for (const entry of entries) if (entry.irq === 'ADC1_2_IRQn') entry.irq = 'ADC1_IRQn';
    }
  }

  // I2S uses the SPI block's initialization template and physical IRQ.
  for (const i2s of ['I2S2', 'I2S3']) {
    if (r.file.peripherals?.[i2s]?.mode !== 'Enabled') continue;
    const spi = i2s.replace('I2S','SPI');
    nvicByInstance[spi] = nvicByInstance[i2s] ?? [];
    dmaClockByInstance[spi] = dmaClockByInstance[i2s] ?? [];
  }
  const dmaOwners = new Map<string, string[]>();
  for (const [instance, cfg] of Object.entries(r.file.peripherals ?? {})) {
    for (const row of Array.isArray(cfg.dma) ? cfg.dma : []) {
      const stream = String(row.stream ?? '');
      if (!stream) continue;
      const owners = dmaOwners.get(stream) ?? [];
      owners.push(`${instance}:${String(row.request ?? '')}`);
      dmaOwners.set(stream, owners);
    }
  }
  const dmaConflicts = [...dmaOwners.entries()]
    .filter(([, owners]) => owners.length > 1)
    .map(([stream, owners]) => `${stream} -> ${owners.join(', ')}`);
  if (dmaConflicts.length > 0) {
    throw new GenerateError(`DMA 通道冲突：${dmaConflicts.join('；')}`);
  }
  if (
    r.device.family.startsWith('STM32F1') &&
    dmaControllers.includes('DMA2') &&
    !f1HasDma2(r.device.id.split('/')[1] ?? '', r.device.memory.flash)
  ) {
    throw new GenerateError('当前 F1 型号没有 DMA2，请把 DMA2 请求改为 DMA1 通道');
  }

const f1TimerRemap = (instance: string, pinNames: string[]): string => {
  const has = (name: string) => pinNames.includes(name);
  if (instance === 'TIM1') {
    if (['PE7', 'PE8', 'PE9', 'PE10', 'PE11', 'PE12', 'PE13', 'PE14', 'PE15'].some(has)) return 'GPIO_FullRemap_TIM1';
  }
  if (instance === 'TIM2') {
    if (has('PA15') && has('PB3') && has('PB10') && has('PB11')) return 'GPIO_FullRemap_TIM2';
    if (has('PA15') && has('PB3')) return 'GPIO_PartialRemap1_TIM2';
    if (has('PB10') && has('PB11')) return 'GPIO_PartialRemap2_TIM2';
  }
  if (instance === 'TIM3') {
    if (has('PC6') && has('PC7') && has('PC8') && has('PC9')) return 'GPIO_FullRemap_TIM3';
    if (has('PB4') && has('PB5')) return 'GPIO_PartialRemap_TIM3';
  }
  if (instance === 'TIM4' && has('PD12') && has('PD13') && has('PD14') && has('PD15')) return 'GPIO_Remap_TIM4';
  if (instance === 'TIM9' && has('PE5') && has('PE6')) return 'GPIO_Remap_TIM9';
  if (instance === 'TIM10' && has('PF6')) return 'GPIO_Remap_TIM10';
  if (instance === 'TIM11' && has('PF7')) return 'GPIO_Remap_TIM11';
  if (instance === 'TIM12' && has('PB12') && has('PB13')) return 'GPIO_Remap_TIM12';
  if (instance === 'TIM13' && has('PF8')) return 'GPIO_Remap_TIM13';
  if (instance === 'TIM14' && has('PF9')) return 'GPIO_Remap_TIM14';
  if (instance === 'TIM15' && has('PB14') && has('PB15')) return 'GPIO_Remap_TIM15';
  if (instance === 'TIM16' && has('PB8')) return 'GPIO_Remap_TIM16';
  if (instance === 'TIM17' && has('PB9')) return 'GPIO_Remap_TIM17';
  return '';
};

  const timers: TimerModel[] = Object.entries(r.file.peripherals ?? {})
    .filter(([instance, cfg]) => /^TIM\d+$/.test(instance) && cfg.mode === 'Enabled')
    .map(([instance, cfg]) => {
      const dev = r.device.peripherals.find((p) => p.instance === instance);
      const number = Number(instance.replace('TIM', ''));
      const remap = f1TimerRemap(instance, r.pins.filter((pin) => pin.signal.startsWith(`${instance}_`)).map((pin) => pin.name));
      const dacRemap = (r.device.id.split('/')[1] ?? '').startsWith('STM32F100') &&
        r.device.memory.flash / 1024 >= 256 &&
        Boolean(r.file.peripherals?.DAC?.params?.tim67DacDmaRemap);
      const timerRemap = dacRemap && (instance === 'TIM6' || instance === 'TIM7');
      const channels =
        number === 6 || number === 7
          ? 0
          : number === 1 || number === 8
            ? 4
            : number === 9 || number === 12 || number === 15
              ? 2
              : number >= 10
                ? 1
                : 4;
      const params = cfg.params ?? {};
      const pins = r.pins
        .filter((pin) => pin.signal.startsWith(`${instance}_`))
        .filter((pin) => {
          const channel = pin.signal.slice(`${instance}_CH`.length);
          if (!['input', 'pwmi'].includes(String(params[`ch${channel}Mode`]))) return true;
          return params[`ch${channel}InputSelection`] === 'direct';
        })
        .map((pin) => ({
          port: pin.port,
          portName: `GPIO${pin.port}`,
          index: pin.index,
          pinMacro: `GPIO_Pin_${pin.index}`,
          sourceMacro: `GPIO_PinSource${pin.index}`,
          afMacro: `GPIO_AF_TIM${instance.replace('TIM', '')}`,
          af: pin.af,
          signal: pin.signal,
          input: ['input', 'pwmi'].includes(String(params[`ch${pin.signal.slice(`${instance}_CH`.length)}Mode`])),
          otypeMacro: pin.otype === 'opendrain' ? 'GPIO_OType_OD' : 'GPIO_OType_PP',
          speedMacro: 'GPIO_Speed_100MHz',
          pullMacro: pin.pull === 'up' ? 'GPIO_PuPd_UP' : 'GPIO_PuPd_NOPULL',
        }));
      const irqSources = (cfg.irqs ?? []).filter((entry) => entry.enabled && entry.source && !String(entry.irq).startsWith('DMA')).map((entry) => ({ source: entry.source!, name: entry.name }));
      if (irqSources.length === 0 && (params.updateInterrupt || cfg.irqs?.some((entry) => entry.enabled && !entry.source && !entry.irq.startsWith('DMA')))) irqSources.push({ source: 'TIM_IT_Update', name: 'Update interrupt' });
      const dmaIrq = cfg.irqs?.find((entry) => entry.enabled && String(entry.irq).startsWith('DMA'));
      const dmaStream = Array.isArray(cfg.dma) ? String((cfg.dma[0] as unknown as Record<string, unknown>)?.stream ?? '') : '';
      const dmaMatch = dmaStream.match(/^(DMA\d+) (Channel|Stream)(\d+)$/);
      const dmaNumber = Number(dmaMatch?.[3] ?? 0);
      const dmaIrqHandler = dmaIrq ? dmaIrq.irq.replace('_IRQn','_IRQHandler') : dmaMatch
        ? dmaMatch[2] === 'Stream'
          ? `${dmaMatch[1]}_Stream${dmaNumber}_IRQHandler`
          : `${dmaMatch[1]}_Channel${dmaNumber}_IRQHandler`
        : '';
      const dmaIrqFlag = dmaMatch?.[2] === 'Stream' ? `DMA_IT_TCIF${dmaNumber}` : dmaMatch ? `${dmaMatch[1]}_IT_TC${dmaNumber}` : '';
      return {
        instance,
        remap,
        ports: [...new Set(pins.map((pin) => pin.port))],
        bus: (dev?.bus === 'APB2' ? 'APB2' : 'APB1') as 'APB1' | 'APB2',
        afMacro: `GPIO_AF_TIM${instance.replace('TIM', '')}`,
        channels,
        enabledChannels: Array.from({ length: channels }, (_, i) => i + 1).filter(
          (channel) => (params[`ch${channel}Mode`] ?? 'disable') !== 'disable',
        ),
        needsIc: Array.from({ length: channels }, (_, i) => i + 1).some(
          (channel) =>
            ['input', 'pwmi'].includes(String(params[`ch${channel}Mode`])) &&
            !(params.encoderMode && params.encoderMode !== 'disable' && channel <= 2),
        ),
        needsOc: Array.from({ length: channels }, (_, i) => i + 1)
          .filter((channel) => params[`ch${channel}Mode`] !== 'disable')
          .some((channel) => ['output', 'pwm', 'pwm1', 'pwm2', 'compare'].includes(String(params[`ch${channel}Mode`]))),
        advanced: number === 1 || number === 8 || number === 15 || number === 16 || number === 17,
        pins,
        params,
        irqSources,
        irq: timerIrqHandler(instance, r.device.family, r.device.id.split('/')[1] ?? '', r.device.memory.flash).replace('_IRQHandler', '_IRQn'),
        dmaIrq: dmaIrq ? String(dmaIrq.irq).replace('_IRQn', '_IRQn') : '',
        dmaIrqEnabled: Boolean(dmaIrq),
        dmaIrqHandler,
        dmaIrqFlag,
        irqEnabled: Boolean(params.updateInterrupt || cfg.irqs?.some((irq) => irq.enabled && !String(irq.irq).startsWith('DMA'))),
        irqHandler: timerIrqHandler(
          instance,
          r.device.family,
          r.device.id.split('/')[1] ?? '',
          r.device.memory.flash,
        ),
        emitHandler: !(
          ((r.device.id.split('/')[1] ?? '').startsWith('STM32F100') &&
            instance === 'TIM16' &&
            Boolean(r.file.peripherals?.TIM1)) ||
          (!(r.device.id.split('/')[1] ?? '').startsWith('STM32F100') &&
            !/^STM32F10[57]/.test(r.device.id.split('/')[1] ?? '') &&
            r.device.memory.flash / 1024 > 512 &&
            instance === 'TIM10' &&
            Boolean(r.file.peripherals?.TIM1)) ||
          (!(r.device.id.split('/')[1] ?? '').startsWith('STM32F100') &&
            !/^STM32F10[57]/.test(r.device.id.split('/')[1] ?? '') &&
            r.device.memory.flash / 1024 > 512 &&
            instance === 'TIM13' &&
            Boolean(r.file.peripherals?.TIM8))
        ),
        clearDacUnderrun:
          (r.device.id.split('/')[1] ?? '').startsWith('STM32F100') &&
          instance === 'TIM6' &&
          r.file.peripherals?.DAC?.mode === 'Enabled' &&
          Boolean(
            r.file.peripherals.DAC.params?.out1Underrun ||
              r.file.peripherals.DAC.params?.out2Underrun,
          ),
        dma: Array.isArray(cfg.dma)
          ? (cfg.dma as unknown[]).map((row) => {
              const item = row as Record<string, unknown>;
              const request = String(item.request ?? '');
              return {
                request,
                channel: request.replace(new RegExp(`^${instance}_`), ''),
                channelNumber: timerRemap ? (instance === 'TIM6' ? 3 : 4) : Number(item.channel) || 0,
                stream: timerRemap ? (instance === 'TIM6' ? 'DMA1 Channel3' : 'DMA1 Channel4') : String(item.stream ?? ''),
                direction: String(item.direction ?? 'm2p'),
                priority: String(item.priority ?? 'low'),
                mode: String(item.mode ?? 'normal'),
                periphInc: Boolean(item.periphInc),
                memInc: item.memInc !== false,
                periphDataWidth: String(item.periphDataWidth ?? 'halfword'),
                memDataWidth: String(item.memDataWidth ?? 'halfword'),
              irqTc: item.irqTc !== false,
              irqHt: Boolean(item.irqHt),
              irqTe: Boolean(item.irqTe),
              useFifo: Boolean(item.useFifo),
              fifoThreshold: String(item.fifoThreshold ?? 'full'),
              periphBurst: String(item.periphBurst ?? 'single'),
              memBurst: String(item.memBurst ?? 'single'),
              buffer: String(item.buffer ?? '0x20000000'),
              buffer2: String(item.buffer2 ?? '0x20001000'),
              bufferSize: Number(item.bufferSize) || undefined,
              doubleBuffer: Boolean(item.doubleBuffer),
              };
            })
          : [],
        prescaler: Number(params.prescaler ?? 0),
        period: Number(params.counterPeriod ?? params.period ?? 0),
        clockDivision: String(params.clockDivision ?? '1'),
        counterMode: String(params.counterMode ?? 'up'),
      };
    });

  // Several timers may share a vector, while one advanced timer may use four different vectors.
  const byHandler=new Map<string,{instance:string;source:string}[]>();
  for(const timer of timers as TimerModel[]){
    timer.handlers=[];
    const entries=r.file.peripherals?.[timer.instance]?.irqs??[];
    for(const src of timer.irqSources??[]){
      const irq=entries.find(e=>e.enabled&&e.source===src.source)?.irq??timer.irq;
      const handler=irq.replace(/_IRQn$/,'_IRQHandler');
      let sources=byHandler.get(handler);
      if(!sources){sources=[];byHandler.set(handler,sources);timer.handlers.push({handler,sources})}
      if(!sources.some(s=>s.instance===timer.instance&&s.source===src.source))sources.push({instance:timer.instance,source:src.source})
    }
  }
  const peripheralIrqs = new Map<string, { irq: string; preempt: number; sub: number }>();
  const forceDma = r.file.nvic?.forceDma ?? false;
  const wwdg = r.file.peripherals?.WWDG;
  if (wwdg?.mode === 'Enabled' && wwdg.params?.ewi) {
    peripheralIrqs.set('WWDG_IRQn', {
      irq: 'WWDG_IRQn',
      preempt: Number(wwdg.params.ewiPreempt) || 0,
      sub: Number(wwdg.params.ewiSub) || 0,
    });
  }
  for (const uart of r.uarts) {
    for (const irq of uart.irqs ?? []) {
      const forced = forceDma && irq.irq.startsWith('DMA');
      if (!irq.enabled && !forced) continue;
      peripheralIrqs.set(irq.irq, {
        irq: irq.irq,
        preempt: irq.preempt,
        sub: irq.sub,
      });
    }
  }
  for (const instance of ['ADC1', 'ADC2', 'ADC3', 'DAC']) {
    const cfg = r.file.peripherals?.[instance];
    for (const irq of cfg?.irqs ?? []) {
      if (!irq.enabled) continue;
      peripheralIrqs.set(irq.irq, {
        irq: irq.irq,
        preempt: irq.preempt,
        sub: irq.sub,
      });
    }
  }
  for (const timer of timers) {
    if (timer.dmaIrqEnabled && timer.dmaIrq) {
      peripheralIrqs.set(timer.dmaIrq, { irq: timer.dmaIrq, preempt: 0, sub: 0 });
    }
    if (!timer.irqEnabled) continue;
    const explicit=(r.file.peripherals?.[timer.instance]?.irqs??[]).filter(e=>e.enabled&&!e.irq.startsWith('DMA'));
    for(const entry of explicit)peripheralIrqs.set(entry.irq,{irq:entry.irq,sub:entry.sub,preempt:entry.preempt});
    if(explicit.length)continue;
    peripheralIrqs.set(timer.irq, {
      irq: timer.irq,
      preempt: Number(timer.params.updatePreempt) || 0,
      sub: Number(timer.params.updateSub) || 0,
    });
  }
  if (rtc) {
    for (const source of rtc.irqSources) {
      peripheralIrqs.set(source.irq, { irq: source.irq, preempt: source.preempt, sub: source.sub });
    }
  }

  const order=r.file.nvic?.order??[];
  const init=r.file.nvic?.initEnabled??{};
  const deferred=order.flatMap(irq=>{
    const row=Object.values(nvicByInstance).flat().find(x=>x.irq===irq)
    return row&&init[irq]!==false?[row]:[]
  })
  for(const [id,entries] of Object.entries(nvicByInstance)){
    nvicByInstance[id]=entries.filter(x=>init[x.irq]!==false&&!order.includes(x.irq))
  }
  const nvic: NvicModel = {
    deferred,
    group: r.file.nvic?.priorityGroup ?? 4,
    forceDma,
    core: (r.file.nvic?.core ?? [])
      .filter((entry) => entry.irq !== 'SysTick_IRQn')
      .map((entry) => ({
        irq: entry.irq === 'MemManage_IRQn' ? 'MemoryManagement_IRQn' :
          entry.irq === 'DebugMon_IRQn' ? 'DebugMonitor_IRQn' : entry.irq,
        enabled: true,
        preempt: entry.preempt,
        sub: entry.sub,
      })),
    peripheral: [...peripheralIrqs.values()],
  };

  if (nvic.group < 0 || nvic.group > 7) {
    throw new GenerateError(`NVIC 优先级分组必须在 0..7，当前为 ${nvic.group}`);
  }
  const seenIrqs = new Set<string>();
  for (const entry of [...nvic.core, ...nvic.peripheral]) {
    if (entry.preempt < 0 || entry.preempt > 15 || entry.sub < 0 || entry.sub > 15) {
      throw new GenerateError(`中断 ${entry.irq} 的优先级必须在 0..15`);
    }
    if (seenIrqs.has(entry.irq)) {
      throw new GenerateError(`中断 ${entry.irq} 被重复配置`);
    }
    seenIrqs.add(entry.irq);
  }

  const isF1Device = r.device.family.startsWith('STM32F1');
  const isF0Device = r.device.family.startsWith('STM32F0');
  const structure = r.file.codegen?.structure ?? 'legacy';

  const coreSources = [
    'Core/Src/main.c',
    'Core/Src/stl_system_config.c',
    ...(structure === 'legacy' && r.file.sys?.systick?.delay ? ['Core/Src/stl_delay.c'] : []),
    ...(structure === 'current' && r.file.toolchain.id === 'mdk' ? ['BSP/Board/board.c', 'BSP/bsp_delay.c'] : []),
    ...(gpio.length > 0 ? ['Core/Src/stl_gpio.c'] : []),
  ];
  if (exti.length > 0) coreSources.push('Core/Src/stl_exti.c');
  if (uarts.length > 0) coreSources.push('Core/Src/stl_uart.c');
  if (timers.length > 0) coreSources.push('Core/Src/stl_tim.c');
  if (adcs.length > 0) coreSources.push('Core/Src/stl_adc.c');
  if (dacs.length > 0) coreSources.push('Core/Src/stl_dac.c');
  if (spis.length > 0) coreSources.push('Core/Src/stl_spi.c');
  if (i2cs.length > 0) coreSources.push('Core/Src/stl_i2c.c');
  if (cans.length > 0) coreSources.push('Core/Src/stl_can.c');
  if (sdios.length > 0) coreSources.push('Core/Src/stl_sdio.c');
  if (rtc) coreSources.push('Core/Src/stl_rtc.c');
  if (wdg) coreSources.push('Core/Src/stl_wdg.c');
  if (crc) coreSources.push('Core/Src/stl_crc.c');
  if (fsmcs.length > 0) coreSources.push('Core/Src/stl_fsmc.c');
  coreSources.push(isF1Device ? 'Core/Src/stm32f10x_it.c' : isF0Device ? 'Core/Src/stm32f0xx_it.c' : 'Core/Src/stm32f4xx_it.c');
  if (r.file.peripherals?.ETH?.mode) coreSources.push('Core/Src/stl_eth.c', 'Core/Src/stl_eth_irq.c');
  if (r.file.peripherals?.DCMI?.mode) coreSources.push('Core/Src/stl_dcmi.c');
  if (r.file.peripherals?.DMA2D?.mode) coreSources.push('Core/Src/stl_dma2d.c');
  if (r.file.peripherals?.SAI1?.mode) coreSources.push('Core/Src/stl_sai.c');
  if (r.file.peripherals?.LTDC?.mode) coreSources.push('Core/Src/stl_ltdc.c');
  if (r.file.middleware?.freertos?.enabled) coreSources.push('Core/Src/freertos.c');
  if (r.file.peripherals?.USB?.mode) {
    coreSources.push('Core/Src/stl_usb.c', 'Core/Src/stl_usb_irq.c', 'Core/Src/usb_desc.c', 'Core/Src/usb_prop.c', 'Core/Src/usb_istr.c', 'Core/Src/usb_endp.c', 'Core/Src/usb_pwr.c', 'Core/Src/hw_config.c');
  }
  if (r.file.peripherals?.USB_OTG_FS?.mode || r.file.peripherals?.USB_OTG_HS?.mode) {
    coreSources.push('Core/Src/stl_usb.c', 'Core/Src/stl_usb_irq.c', 'Core/Src/usb_bsp.c');
    const role = (r.file.peripherals.USB_OTG_FS ?? r.file.peripherals.USB_OTG_HS)?.params?.usbRole;
    if (role === 'host') {
      coreSources.push('Core/Src/usbh_usr.c');
    } else {
      coreSources.push('Core/Src/usbd_desc.c', 'Core/Src/usbd_usr.c');
      if (role === 'otg') coreSources.push('Core/Src/usbh_usr.c');
    }
  }

  if (r.file.middleware?.freertos?.enabled && r.file.middleware.freertos.cmsisV2) coreSources.push('Core/Src/stl_os_tick.c');

  const splSources = isF1Device
    ? [
        'stm32f10x_rcc.c',
        'stm32f10x_gpio.c',
        'stm32f10x_usart.c',
        'stm32f10x_tim.c',
        'stm32f10x_flash.c',
        'misc.c',
      ]
    : [
        'stm32f4xx_rcc.c',
        'stm32f4xx_gpio.c',
        'stm32f4xx_usart.c',
        'stm32f4xx_flash.c',
        'stm32f4xx_syscfg.c',
        'misc.c',
      ];

  if (uarts.some((u) => u.dma.length > 0) || r.file.dmaMemory?.length || r.file.peripherals?.SAI1?.dma?.length || r.file.peripherals?.SAI1?.params?.useDma || r.file.peripherals?.DCMI?.params?.useDma) {
    splSources.push(r.device.family.startsWith('STM32F1') ? 'stm32f10x_dma.c' : 'stm32f4xx_dma.c');
  }

  if (exti.length > 0 || r.file.peripherals?.USB?.mode) splSources.push(isF1Device ? 'stm32f10x_exti.c' : 'stm32f4xx_exti.c');
  if (timers.length > 0) {
    splSources.push(r.device.family.startsWith('STM32F1') ? 'stm32f10x_tim.c' : 'stm32f4xx_tim.c');
    if (timers.some((t) => t.dma.length > 0)) {
      splSources.push(r.device.family.startsWith('STM32F1') ? 'stm32f10x_dma.c' : 'stm32f4xx_dma.c');
    }
  }
  if (adcs.length > 0) {
    splSources.push(r.device.family.startsWith('STM32F1') ? 'stm32f10x_adc.c' : 'stm32f4xx_adc.c');
    if (adcs.some((a) => a.dma.length > 0)) {
      splSources.push(r.device.family.startsWith('STM32F1') ? 'stm32f10x_dma.c' : 'stm32f4xx_dma.c');
    }
  }
  if (dacs.length > 0) {
    splSources.push(r.device.family.startsWith('STM32F1') ? 'stm32f10x_dac.c' : 'stm32f4xx_dac.c');
    if (dacs.some((d) => d.dma.length > 0)) {
      splSources.push(r.device.family.startsWith('STM32F1') ? 'stm32f10x_dma.c' : 'stm32f4xx_dma.c');
    }
  }
  if (spis.length > 0) {
    splSources.push(r.device.family.startsWith('STM32F1') ? 'stm32f10x_spi.c' : 'stm32f4xx_spi.c');
    if (spis.some((s) => s.dma.length > 0)) {
      splSources.push(r.device.family.startsWith('STM32F1') ? 'stm32f10x_dma.c' : 'stm32f4xx_dma.c');
    }
  }
  if (i2cs.length > 0) {
    splSources.push(r.device.family.startsWith('STM32F1') ? 'stm32f10x_i2c.c' : 'stm32f4xx_i2c.c');
    if (i2cs.some((i) => i.dma.length > 0)) {
      splSources.push(r.device.family.startsWith('STM32F1') ? 'stm32f10x_dma.c' : 'stm32f4xx_dma.c');
    }
  }
  if (cans.length > 0) {
    splSources.push(r.device.family.startsWith('STM32F1') ? 'stm32f10x_can.c' : 'stm32f4xx_can.c');
  }
  if (r.file.peripherals?.DCMI?.mode) {
    splSources.push('stm32f4xx_dcmi.c');
    if ((r.file.peripherals.DCMI.dma?.length ?? 0) > 0) splSources.push('stm32f4xx_dma.c');
  }
  if (r.file.peripherals?.DMA2D?.mode) splSources.push('stm32f4xx_dma2d.c');
  if (r.file.peripherals?.SAI1?.mode) splSources.push('stm32f4xx_sai.c');
  if (r.file.peripherals?.LTDC?.mode) splSources.push('stm32f4xx_ltdc.c');
  if (sdios.length > 0) {
    splSources.push(r.device.family.startsWith('STM32F1') ? 'stm32f10x_sdio.c' : 'stm32f4xx_sdio.c');
    if (sdios.some((s) => s.dma.length > 0)) {
      splSources.push(r.device.family.startsWith('STM32F1') ? 'stm32f10x_dma.c' : 'stm32f4xx_dma.c');
    }
  }
  if (r.device.family.startsWith('STM32F4') && !rtc && (r.clock.sysclk>168e6 || r.file.rcc?.lse || r.file.rcc?.mco==='lse')) splSources.push('stm32f4xx_pwr.c');
  if (isF1Device && !rtc && r.file.rcc?.lse) splSources.push('stm32f10x_pwr.c');
  if (rtc) {
    splSources.push('stm32f4xx_pwr.c'.replace('stm32f4xx_pwr.c', r.device.family.startsWith('STM32F1') ? 'stm32f10x_pwr.c' : 'stm32f4xx_pwr.c'));
    splSources.push(r.device.family.startsWith('STM32F1') ? 'stm32f10x_rtc.c' : 'stm32f4xx_rtc.c');
    if (r.device.family.startsWith('STM32F1')) splSources.push('stm32f10x_bkp.c');
  }
  if (fsmcs.length > 0) {
    splSources.push(r.device.family.startsWith('STM32F1') ? 'stm32f10x_fsmc.c' : useFmc ? 'stm32f4xx_fmc.c' : 'stm32f4xx_fsmc.c');
  }
  if (wdg?.iwdg) splSources.push(r.device.family.startsWith('STM32F1') ? 'stm32f10x_iwdg.c' : 'stm32f4xx_iwdg.c');
  if (wdg?.wwdg) splSources.push(r.device.family.startsWith('STM32F1') ? 'stm32f10x_wwdg.c' : 'stm32f4xx_wwdg.c');
  const extras = extraModules(r);
  for (const mod of extras) {
    if (mod.source) coreSources.push('Core/Src/' + mod.name + '.c');
    if (mod.driver) splSources.push(mod.driver);
  }
  if (crc) splSources.push(r.device.family.startsWith('STM32F1') ? 'stm32f10x_crc.c' : 'stm32f4xx_crc.c');

  const chip = r.device.id.split('/')[1] ?? 'device';
  const flashKb = Math.floor(r.device.memory.flash / 1024);
  let deviceDefine = 'STM32F40_41xxx';
  let startupFile = 'startup_stm32f40_41xxx.s';
  if (isF1Device) {
    const valueLine = chip.startsWith('STM32F100');
    const connectivity = /^STM32F10[57]/.test(chip);
    let density: string;
    if (valueLine) {
      density = flashKb <= 32 ? 'ld_vl' : flashKb <= 128 ? 'md_vl' : flashKb <= 512 ? 'hd_vl' : 'xl_vl';
    } else if (connectivity) {
      density = 'cl';
    } else {
      density = flashKb <= 32 ? 'ld' : flashKb <= 128 ? 'md' : flashKb <= 512 ? 'hd' : 'xl';
    }
    startupFile = `startup_stm32f10x_${density}.s`;
    deviceDefine =
      density === 'cl'
        ? 'STM32F10X_CL'
        : density.endsWith('_vl')
          ? `STM32F10X_${density.slice(0, 2).toUpperCase()}_VL`
          : `STM32F10X_${density.toUpperCase()}`;
  }
  if (!isF1Device) {
    const series = /^STM32F(\d{3})/.exec(chip)?.[1] ?? '';
    if (series === '401') {
      deviceDefine = 'STM32F401xx';
      startupFile = 'startup_stm32f401xx.s';
    } else if (series === '411') {
      deviceDefine = 'STM32F411xE';
      startupFile = 'startup_stm32f411xe.s';
    } else if (series === '446') {
      deviceDefine = 'STM32F446xx';
      startupFile = 'startup_stm32f446xx.s';
    } else if (series === '427' || series === '437') {
      deviceDefine = 'STM32F427_437xx';
      startupFile = 'startup_stm32f427_437xx.s';
    } else if (series === '429' || series === '439') {
      deviceDefine = 'STM32F429_439xx';
      startupFile = 'startup_stm32f429_439xx.s';
    } else {
      deviceDefine = 'STM32F40_41xxx';
      startupFile = 'startup_stm32f40_41xxx.s';
    }
  }

  const ramK = Math.floor(r.device.memory.ram / 1024);
  const flashK = Math.floor(r.device.memory.flash / 1024);
  const ccmK = Math.floor((r.device.memory.ccm ?? 0) / 1024);
  const rcc = r.file.rcc ?? { hse: 'on', lse: false, css: false, mco: 'none', mcoDiv: 1 };
  const mcoSources: Record<string, string> = {
    lse: 'RCC_MCO1Source_LSE',
    hsi: 'RCC_MCO1Source_HSI',
    hse: 'RCC_MCO1Source_HSE',
    pll: 'RCC_MCO1Source_PLLCLK',
  };
  const f1McoSources: Record<string, string> = {
    sysclk: 'RCC_MCO_SYSCLK',
    pll2: 'RCC_MCO_PLL2CLK',
    pll3: 'RCC_MCO_PLL3CLK',
    pll3div2: 'RCC_MCO_PLL3CLK_Div2',
    xt1: 'RCC_MCO_XT1',
    hsi: 'RCC_MCO_HSI',
    hse: 'RCC_MCO_HSE',
    pll: 'RCC_MCO_PLLCLK_Div2',
  };
  const sys = r.file.sys ?? { vectorTable: 'flash', vectorOffset: '0x0000' };
  const usedPinMacros = new Set<string>();
  const pinLabels = r.pins
    .filter((pin) => Boolean(pin.label?.trim()))
    .map((pin) => {
      const base = sanitizeMacro(pin.label!.trim().replace(/_PIN$/i, '')) || 'PIN';
      let macro = /^[0-9]/.test(base) ? '_' + base : base;
      let suffix = 2;
      while (usedPinMacros.has(macro)) macro = `${base}_${suffix++}`;
      usedPinMacros.add(macro);
      return { label: pin.label!.trim(), macro, pinMacro: `GPIO_Pin_${pin.index}`, portName: `GPIO${pin.port}`, mode: pin.mode };
    });

  return {
    projectName: r.file.name,
    deviceId: r.device.id,
    chipName: chip,
    mdkDevice: chip.replace(/(Tx|Hx|Ux|Yx|Ix)$/, ''),
    toolchain: r.file.toolchain.id,
    packageName: r.pkg.name,
    sdkPath,
    sdkMode: r.file.sdk.mode ?? 'copy',
    pinLabels,
    nvic,
    rcc: {
      hseTimeoutMs: rcc.hseTimeoutMs ?? 100,
      lseTimeoutMs: rcc.lseTimeoutMs ?? 5000,
      hsiTrim: rcc.hsiTrim ?? 16,
      vddMv: Math.round((rcc.vdd ?? 3.3) * 1000),
      prefetch: r.clock.ahbDiv !== 1 || rcc.prefetch !== false,
      lseMacro: rcc.lseBypass ? 'RCC_LSE_Bypass' : 'RCC_LSE_ON',
      irqEnabled: !!rcc.irqEnabled,
      irqPreempt: Math.min(rcc.irqPreempt ?? 0, 2 ** (r.file.nvic?.priorityGroup ?? 4) - 1),
      irqSub: Math.min(rcc.irqSub ?? 0, 2 ** (4 - (r.file.nvic?.priorityGroup ?? 4)) - 1),
      mcoSpeed: rcc.mcoSpeed ?? 50,
      mcoOpenDrain: !!rcc.mcoOpenDrain,
      hseMacro: rcc.hse === 'bypass' ? 'RCC_HSE_Bypass' : 'RCC_HSE_ON',
      lse: rcc.lse || (r.device.family.startsWith('STM32F4') && rcc.mco==='lse') || !!(isF1Device && rtc && (rtc.params.clockSource ?? 'lse') === 'lse'),
      lsi: isF1Device ? r.file.rcc?.lsi : undefined,
      css: rcc.css,
      mcoMacro:
        rcc.mco === 'none'
          ? undefined
          : (isF1Device ? f1McoSources[rcc.mco] : mcoSources[rcc.mco]),
      mcoDivMacro: `RCC_MCO1Div_${rcc.mcoDiv}`,
    },
    sys: {
      vectorTable: sys.vectorTable === 'flash' ? 'FLASH' : 'RAM',
      vectorOffset: sys.vectorOffset,
      systick: {
        enabled: Boolean(sys.systick?.enabled) && !(
          r.file.middleware?.freertos?.enabled &&
          String(r.file.middleware.freertos.tickSource ?? 'systick') === 'systick'
        ),
        freq: Math.max(1, Number(sys.systick?.freq) || 1000),
        preempt: Number(sys.systick?.preempt) || 0,
        sub: Number(sys.systick?.sub) || 0,
        delay: Boolean(sys.systick?.delay),
        interrupt: sys.systick?.interrupt ?? false,
      },
    },
    clock: {
      f4: r.device.family.startsWith('STM32F4') ? f4Clocks(r.device.id,r.file.clocks?.overrides??{},rcc,r.clock.vcoInHz,
        id=>!!r.file.peripherals?.[id]?.mode,r.file.peripherals?.SAI1?.params) : undefined,
      prediv1Source: r.file.clocks?.overrides?.prediv1Source ?? 'HSE',
      hseHz: r.file.clocks?.sources?.HSE?.freq ?? 8e6,
      sysSource: r.file.clocks?.overrides?.sysSource ?? 'PLL',
      pll2Mul: r.file.clocks?.overrides?.pll2Mul ?? 8,
      usePll2: (r.clock.source === 'HSE' && r.file.clocks?.overrides?.prediv1Source === 'PLL2') || rcc.mco === 'pll2',
      usePll3: !!((r.file.peripherals?.I2S2?.mode && r.clock.i2s2Source === 'pll3') ||
        (r.file.peripherals?.I2S3?.mode && r.clock.i2s3Source === 'pll3') || rcc.mco?.startsWith('pll3')),
      tickDiv: r.file.clocks?.overrides?.tickDiv ?? 1,
      needsHse: rcc.mco2==='hse' || (isF1Device && rcc.hse !== 'off') || r.clock.source === 'HSE' || r.file.clocks?.overrides?.sysSource === 'HSE' ||
        rcc.css || ['hse','xt1','pll2','pll3','pll3div2'].includes(rcc.mco) || r.file.peripherals?.RTC?.params?.clockSource === 'hse',
      source: r.clock.source,
      inputHz: r.clock.inputHz,
      sysclk: r.clock.sysclk,
      hclk: r.clock.hclk,
      pclk1: r.clock.pclk1,
      pclk2: r.clock.pclk2,
      pllM: r.clock.pll.m,
      pllN: r.clock.pll.n,
      pllP: r.clock.pll.p,
      pllQ: r.clock.pll.q,
      ahbDiv: r.clock.ahbDiv,
      apb1Div: r.clock.apb1Div,
      apb2Div: r.clock.apb2Div,
      flashLatency: r.clock.flashLatency,
      initRequired:
        !(
          rcc.hse === 'on' &&
          r.clock.source === 'HSE' &&
          r.clock.inputHz === 8_000_000 &&
          r.clock.sysclk === 72_000_000
        ) ||
        rcc.lse ||
        rcc.css ||
        rcc.mco !== 'none',
      xtpre: Number(r.clock.xtpre ?? 1),
      adcDiv: Number(r.clock.adcDiv ?? 6),
      usbDiv: Number(r.clock.usbDiv ?? 1.5),
      pll3: r.clock.pll3,
      i2s2Source: r.clock.i2s2Source,
      i2s3Source: r.clock.i2s3Source,
      i2s2Hz: r.clock.i2s2Hz,
      i2s3Hz: r.clock.i2s3Hz,
    },
    gpio,
    gpioPorts: [...new Set(gpio.map((p) => p.port))],
    debugRemap,
    exti,
    extiGroups,
    led,
    uarts,
    adcs,
    dacs,
    spis,
    i2cs,
    cans,
    sdios,
    dmaControllers,
    dmaEvents: dmaInterrupts(r.file).events,
    nvicByInstance,
    dmaClockByInstance,
    rtc,
    wdg,
    crc,
    fsmcs,
    useFmc,
    dcmi: Boolean(r.file.peripherals?.DCMI?.mode),
    eth: r.file.peripherals?.ETH?.mode ? { params: r.file.peripherals.ETH.params ?? {} } : undefined,
    usb: (() => {
      const config = r.file.peripherals?.USB ?? r.file.peripherals?.USB_OTG_FS ?? r.file.peripherals?.USB_OTG_HS;
      if (!config?.mode) return undefined;
      return {
        instance: r.file.peripherals?.USB?.mode ? 'USB' : r.file.peripherals?.USB_OTG_FS?.mode ? 'USB_OTG_FS' : 'USB_OTG_HS',
        params: config.params ?? {},
      };
    })(),
    timers,
    hasTimerDma: timers.some((timer) => timer.dma.length > 0),
    hasTimerDac: timers.some((timer) => Boolean(timer.clearDacUnderrun)),
    family: r.device.family,
    structure: r.file.codegen?.structure ?? 'legacy',
    startupFile,
    deviceDefine,
    extras,
    coreSources,
    splSources,
    middleware: {
      freertos: Boolean(r.file.middleware?.freertos?.enabled),
      cmsisV2: Boolean(r.file.middleware?.freertos?.cmsisV2),
      lvgl: Boolean(r.file.middleware?.lvgl?.enabled),
    },
    freertosHeap: String(r.file.middleware?.freertos?.options?.heapScheme ?? 'heap_4'),
    freertosUsePackHeap: r.file.middleware?.freertos?.options?.useFwPackHeap !== 'Disabled',
    freertosPort: (() => {
      const core = String(r.device.core.arch ?? '').toLowerCase();
      if (core.includes('m0')) return 'ARM_CM0';
      if (core.includes('m3')) return 'ARM_CM3';
      if (core.includes('m7')) return 'ARM_CM7';
      if (core.includes('m33')) return 'ARM_CM33';
      if (core.includes('m4')) return r.device.core.fpu ? 'ARM_CM4F' : 'ARM_CM3';
      return 'ARM_CM3';
    })(),
    linkerFile: `${chip}_FLASH.ld`,
    linker: {
      stackTop: `0x${(0x20000000 + r.device.memory.ram).toString(16).toUpperCase()}`,
      ramK,
      flashK,
      ccmK,
      ccm: ccmK > 0,
      heapSize: r.file.toolchain.heapSize ?? '0x200',
      stackSize: r.file.toolchain.stackSize ?? '0x400',
    },
    d: r.dialect,
  };
}

function buildUart(u: ResolvedUart): UartModel {
  const pinModels: UartPinModel[] = [u.pins.tx, u.pins.rx, u.pins.ck]
    .filter((p): p is NonNullable<typeof p> => Boolean(p))
    .map((p) => toUartPin(u, p));

  const groups = new Map<string, PortGroup>();
  for (const p of pinModels) {
    const g = groups.get(p.port) ?? { port: p.port, portName: p.portName, pinMacros: [] };
    if (!g.pinMacros.includes(p.pinMacro)) g.pinMacros.push(p.pinMacro);
    groups.set(p.port, g);
  }

  const bus = u.bus as 'APB1' | 'APB2';

  return {
    instance: u.instance,
    funcPrefix: u.instance.replace(/^USART/, 'UART'),
    bus,
    rccFunction: bus === 'APB2' ? 'RCC_APB2PeriphClockCmd' : 'RCC_APB1PeriphClockCmd',
    rccMacro: `RCC_${bus}Periph_${u.instance}`,
    pins: pinModels,
    portGroups: [...groups.values()],
    baudRate: u.baudRate,
    wordLengthMacro: u.wordLength === '9b' ? 'USART_WordLength_9b' : 'USART_WordLength_8b',
    parityMacro:
      u.parity === 'even'
        ? 'USART_Parity_Even'
        : u.parity === 'odd'
          ? 'USART_Parity_Odd'
          : 'USART_Parity_No',
    stopMacro: u.stopBits === '2' ? 'USART_StopBits_2' : 'USART_StopBits_1',
    flowMacro:
      u.flowControl === 'rtscts'
        ? 'USART_HardwareFlowControl_RTS_CTS'
        : 'USART_HardwareFlowControl_None',
    mode: u.mode,
    directionMacro:
      u.dataDirection === 'rx'
        ? 'USART_Mode_Rx'
        : u.dataDirection === 'tx'
          ? 'USART_Mode_Tx'
          : 'USART_Mode_Rx | USART_Mode_Tx',
    overSampling: u.overSampling ?? '16',
    oneBitMethod: Boolean(u.oneBitMethod),
    clockPolarityMacro: u.clockPolarity === 'high' ? 'USART_CPOL_High' : 'USART_CPOL_Low',
    clockPhaseMacro: u.clockPhase === '2edge' ? 'USART_CPHA_2Edge' : 'USART_CPHA_1Edge',
    lastBitMacro: u.lastBit === 'enable' ? 'USART_LastBit_Enable' : 'USART_LastBit_Disable',
    address: u.address ?? 0,
    wakeUpMacro: u.wakeUp === 'address' ? 'USART_WakeUp_AddressMark' : 'USART_WakeUp_IdleLine',
    irdaModeMacro: u.irdaMode === 'lowpower' ? 'USART_IrDAMode_LowPower' : 'USART_IrDAMode_Normal',
    linBreakMacro: u.linBreak === '11b' ? 'USART_LINBreakDetectLength_11b' : 'USART_LINBreakDetectLength_10b',
    guardTime: u.guardTime ?? 0,
    prescaler: u.prescaler ?? 0,
    smartcardNackMacro: u.smartcardNack === 'enable' ? 'ENABLE' : 'DISABLE',
    irq: u.irq[0] ?? `${u.instance}_IRQn`,
    irqEnabled: Boolean(u.irqs?.some((entry) => entry.enabled && !String(entry.irq).startsWith('DMA'))),
    nvic: u.nvic ?? { enabled: false, preempt: 0, sub: 0 },
    dma: [],
    irqs:
      u.irqs && u.irqs.length > 0
        ? u.irqs
        : u.nvic
          ? [
              {
                name: `${u.instance} global interrupt`,
                irq: u.irq[0] ?? `${u.instance}_IRQn`,
                enabled: u.nvic.enabled,
                preempt: u.nvic.preempt,
                sub: u.nvic.sub,
              },
            ]
          : [],
  };
}

function gpioGroups(pins: UartPinModel[]) {
  return [...new Set(pins.map((pin) => pin.port))].map((port) => ({ port, pins: pins.filter((pin) => pin.port === port) }));
}

function toGpioPin(p: ResolvedPin): UartPinModel {
  return {
    port: p.port,
    portName: `GPIO${p.port}`,
    index: p.index,
    pinMacro: `GPIO_Pin_${p.index}`,
    sourceMacro: `GPIO_PinSource${p.index}`,
    afMacro: '',
    signal: p.signal,
    af: p.af,
    otypeMacro: '',
    speedMacro: '',
    pullMacro: '',
    input: /_RX$|_MISO$/.test(p.signal),
  };
}

function toUartPin(u: ResolvedUart, p: ResolvedPin): UartPinModel {
  return {
    port: p.port,
    portName: `GPIO${p.port}`,
    index: p.index,
    pinMacro: `GPIO_Pin_${p.index}`,
    sourceMacro: `GPIO_PinSource${p.index}`,
    afMacro: p.af ? `GPIO_AF_${u.instance}` : 'GPIO_AF_EVENTOUT',
    signal: p.signal,
    input: /_RX$/.test(p.signal),
    af: p.af,
    otypeMacro: OTYPE_MACROS[p.otype ?? 'pushpull'],
    speedMacro: SPEED_MACROS[p.speed ?? 'veryhigh'],
    pullMacro: PULL_MACROS[p.pull ?? 'up'],
  };
}

function buildMdkProject(model: CodegenModel, templatesRoot: string): string {
  const base = readFileSync(join(templatesRoot, 'project/mdk.base.uvprojx'), 'utf8');
  const copy = model.sdkMode === 'copy';
  const isF1 = model.family.startsWith('STM32F1');
  const cmsisFamily = isF1 ? 'STM32F10x' : 'STM32F4xx';
  const driverFamily = isF1 ? 'STM32F10x_StdPeriph_Driver' : 'STM32F4xx_StdPeriph_Driver';
  const systemSource = isF1 ? 'system_stm32f10x.c' : 'system_stm32f4xx.c';
  const p = (value: string) => value.replaceAll('/', '\\');
  const cmsis = copy
    ? `.\\Drivers\\CMSIS\\Device\\ST\\${cmsisFamily}`
    : `${p(model.sdkPath)}\\Libraries\\CMSIS\\Device\\ST\\${cmsisFamily}`;
  const spl = copy
    ? `.\\Drivers\\${driverFamily}`
    : `${p(model.sdkPath)}\\Libraries\\${driverFamily}`;
  const fileXml = (path: string, type: 1 | 2) =>
    `            <File>\n              <FileName>${path.split(/[\\/]/).pop()}</FileName>\n              <FileType>${type}</FileType>\n              <FilePath>${path}</FilePath>\n            </File>`;
  const groupXml = (name: string, files: string[]) =>
    `        <Group>\n          <GroupName>${name}</GroupName>\n          <Files>\n${files
      .map((file) => fileXml(file, file.toLowerCase().endsWith('.s') ? 2 : 1))
      .join('\n')}\n          </Files>\n        </Group>`;
  const coreFiles = model.coreSources.map((source) => `.\\${source.replaceAll('/', '\\')}`);
  const startup = `.\\${model.startupFile}`;
  const middlewareGroups: string[] = [];
  const driverIncludes: string[] = [];
  const addDriver = (folder: string, sources: string[]) => {
    const dir = p('./Drivers/' + folder);
    driverIncludes.push(dir + '\\inc');
    middlewareGroups.push(groupXml(folder, sources.map(source => dir + '\\src\\' + source + '.c')));
  };
  if (model.eth) {
    if (isF1) addDriver('STM32_ETH_Driver', ['stm32_eth']);
    else addDriver('STM32F4x7_ETH_Driver', ['stm32f4x7_eth']);
  }
  if (model.usb?.instance === 'USB') {
    addDriver('STM32_USB-FS-Device_Driver', ['usb_core', 'usb_init', 'usb_int', 'usb_mem', 'usb_regs', 'usb_sil']);
  } else if (model.usb) {
    const role = model.usb.params.usbRole;
    const host = role === 'host' || (isF1 && role === 'otg');
    const device = role !== 'host';
    addDriver('STM32_USB_OTG_Driver', [
      'usb_core', ...(isF1 ? ['usb_otg'] : []),
      ...(host ? ['usb_hcd', 'usb_hcd_int'] : []),
      ...(device ? ['usb_dcd', 'usb_dcd_int'] : []),
    ]);
    if (host) {
      addDriver('STM32_USB_HOST_Library/Core', ['usbh_core', 'usbh_hcs', 'usbh_ioreq', 'usbh_stdreq']);
      addDriver('STM32_USB_HOST_Library/Class/HID', ['usbh_hid_core', 'usbh_hid_keybd', 'usbh_hid_mouse']);
    }
    if (device) {
      addDriver('STM32_USB_Device_Library/Core', ['usbd_core', 'usbd_ioreq', 'usbd_req']);
      addDriver('STM32_USB_Device_Library/Class/HID', ['usbd_hid_core']);
    }
  }
  if (model.middleware.freertos) {
    middlewareGroups.push(
      groupXml('FreeRTOS', [
        '.\\Middlewares\\FreeRTOS\\tasks.c',
        '.\\Middlewares\\FreeRTOS\\queue.c',
        '.\\Middlewares\\FreeRTOS\\list.c',
        '.\\Middlewares\\FreeRTOS\\timers.c',
        '.\\Middlewares\\FreeRTOS\\event_groups.c',
        '.\\Middlewares\\FreeRTOS\\stream_buffer.c',
        `.\\Middlewares\\FreeRTOS\\portable\\RVDS\\${model.freertosPort}\\port.c`,
        ...(model.freertosUsePackHeap ? [`.\\Middlewares\\FreeRTOS\\portable\\MemMang\\${model.freertosHeap}.c`] : []),
      ]),
    );
    if (model.middleware.cmsisV2) {
      middlewareGroups.push(groupXml('CMSIS-RTOS2', ['.\\Middlewares\\FreeRTOS\\CMSIS_RTOS_V2\\cmsis_os2.c']));
    }
  }
  const groups = [
    groupXml('Core', coreFiles),
    groupXml('CMSIS', [`${cmsis}\\Source\\Templates\\${systemSource}`, startup]),
    groupXml(
      'StdPeriph',
      model.splSources.map((source) => `${spl}\\src\\${source}`),
    ),
    ...middlewareGroups,
  ].join('\n').replaceAll('.\\', '..\\');
  const includePath = [
    '.\\Core\\Inc',
    ...driverIncludes,
    `${cmsis}\\Include`,
    copy ? '.\\Drivers\\CMSIS\\Include' : `${p(model.sdkPath)}\\Libraries\\CMSIS\\Include`,
    `${spl}\\inc`,
    ...(model.middleware.freertos ? ['.\\Middlewares\\FreeRTOS\\include', `.\\Middlewares\\FreeRTOS\\portable\\RVDS\\${model.freertosPort}`, ...(model.middleware.cmsisV2 ? ['.\\Middlewares\\FreeRTOS\\CMSIS_RTOS_V2'] : [])] : []),
    ...(model.middleware.lvgl ? ['.\\Middlewares\\LVGL'] : []),
    ...(model.structure === 'current'
      ? ['.\\App\\Inc', '.\\BSP', '.\\BSP\\Board', '.\\Interfaces', '.\\Components']
      : []),
  ].join(';').replaceAll('.\\', '..\\');
  const ram = `0x${(model.linker.ramK * 1024).toString(16).toUpperCase()}`;
  const flash = `0x${(model.linker.flashK * 1024).toString(16).toUpperCase()}`;
  return withMdkMemory(base, ram, flash)
    .replace(/<Device>[\s\S]*?<\/Device>/, `<Device>${model.mdkDevice}</Device>`)
    .replace(/<PackID>[\s\S]*?<\/PackID>/, `<PackID>${isF1 ? 'Keil.STM32F1xx_DFP.2.4.1' : 'Keil.STM32F4xx_DFP.3.1.1'}</PackID>`)
    .replace(
      /<Cpu>[\s\S]*?<\/Cpu>/,
      `<Cpu>IRAM(0x20000000,${ram}) IROM(0x08000000,${flash}) CPUTYPE("${isF1 ? 'Cortex-M3' : 'Cortex-M4'}") CLOCK(8000000) ELITTLE</Cpu>`,
    )
    .replace(/<FlashDriverDll>[\s\S]*?<\/FlashDriverDll>/, '<FlashDriverDll></FlashDriverDll>')
    .replace(/<OutputName>[\s\S]*?<\/OutputName>/, `<OutputName>${model.projectName}</OutputName>`)
    .replace(/<OutputDirectory>[\s\S]*?<\/OutputDirectory>/, '<OutputDirectory>..\\build\\</OutputDirectory>')
    .replace(/<ListingPath>[\s\S]*?<\/ListingPath>/, '<ListingPath>..\\build\\</ListingPath>')
    .replace(/<CreateHexFile>[\s\S]*?<\/CreateHexFile>/, '<CreateHexFile>1</CreateHexFile>')
    .replace(/<IncludePath>[\s\S]*?<\/IncludePath>/g, `<IncludePath>${includePath}</IncludePath>`)
    .replace(
      /<Define>[\s\S]*?<\/Define>/,
      `<Define>USE_STDPERIPH_DRIVER,${model.deviceDefine},HSE_VALUE=${isF1 || model.clock.f4 ? model.clock.hseHz : model.clock.inputHz}UL</Define>`,
    )
    .replace(/<Groups>[\s\S]*?<\/Groups>/, `<Groups>\n${groups}\n      </Groups>`)
    .replaceAll('STM32F103C8', model.mdkDevice)
    .replaceAll('stm32f10x.h', isF1 ? 'stm32f10x.h' : 'stm32f4xx.h')
    .replaceAll('STM32F103xx.svd', isF1 ? 'STM32F103xx.svd' : 'STM32F4xx.svd');
}


function cIdent(value: unknown, fallback: string): string {
  const base = String(value ?? '').replace(/[^A-Za-z0-9_]/g, '_');
  return /^[A-Za-z_]/.test(base) ? base : fallback;
}

function numberValue(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function timerTickInfo(r: ResolvedProject, timer: string, tickRate: number) {
  const peripheral = r.device.peripherals.find((item) => item.instance === timer);
  const bus = peripheral?.bus === 'APB2' ? 'APB2' : 'APB1';
  const pclk = bus === 'APB2' ? r.clock.pclk2 : r.clock.pclk1;
  const divider = bus === 'APB2' ? Number(r.clock.apb2Div ?? 1) : Number(r.clock.apb1Div ?? 1);
  const timerHz = divider > 1 ? pclk * 2 : pclk;
  const irq = peripheral?.irq?.[0] ?? `${timer}_IRQn`;
  const tickHz = Math.max(1, tickRate);
  let ticks = Math.max(2, Math.round(timerHz / tickHz));
  let prescaler = 0;
  while (ticks > 65536) {
    prescaler += 1;
    ticks = Math.max(2, Math.round(timerHz / ((prescaler + 1) * tickHz)));
  }
  return {
    timer,
    bus,
    irq,
    rccFunction: bus === 'APB2' ? 'RCC_APB2PeriphClockCmd' : 'RCC_APB1PeriphClockCmd',
    rccMacro: bus === 'APB2' ? `RCC_APB2Periph_${timer}` : `RCC_APB1Periph_${timer}`,
    prescaler,
    period: Math.max(1, Math.min(0xffff, ticks - 1)),
    irqHandler: irq.replace(/_IRQn$/, '_IRQHandler'),
  };
}

function renderTimerTickSource(r: ResolvedProject, timer: string, tickRate: number): string {
  const info = timerTickInfo(r, timer, tickRate);
  return `/* HiCode: FreeRTOS system tick is generated by ${timer}. */
extern void xPortSysTickHandler(void);

void vPortSetupTimerInterrupt(void)
{
    SysTick->CTRL = 0U;
    ${info.rccFunction}(${info.rccMacro}, ENABLE);
    {
        TIM_TimeBaseInitTypeDef tim;
        TIM_TimeBaseStructInit(&tim);
        tim.TIM_Prescaler = ${info.prescaler}U;
        tim.TIM_Period = ${info.period}U;
        tim.TIM_ClockDivision = TIM_CKD_DIV1;
        tim.TIM_CounterMode = TIM_CounterMode_Up;
        TIM_TimeBaseInit(${timer}, &tim);
    }
    TIM_ClearITPendingBit(${timer}, TIM_IT_Update);
    TIM_ITConfig(${timer}, TIM_IT_Update, ENABLE);
    NVIC_SetPriority(${info.irq}, configLIBRARY_MAX_SYSCALL_INTERRUPT_PRIORITY);
    NVIC_EnableIRQ(${info.irq});
    TIM_Cmd(${timer}, ENABLE);
}

void ${info.irqHandler}(void)
{
    if (TIM_GetITStatus(${timer}, TIM_IT_Update) != RESET) {
        TIM_ClearITPendingBit(${timer}, TIM_IT_Update);
        xPortSysTickHandler();
    }
}
`;
}

function cubeTaskFunction(entry: string, mode: string, region: number, cmsis: boolean): string {
  const prefix = mode === 'Weak' ? 'FREERTOS_WEAK ' : '';
  return `/* USER CODE BEGIN Header_${entry} */
/**
  * @brief Function implementing the ${entry} thread.
  * @param argument: Not used
  * @retval None
  */
/* USER CODE END Header_${entry} */
${prefix}void ${entry}(void *argument)
{
  /* USER CODE BEGIN ${region} */
  /* Infinite loop */
  while (1)
  {
    ${cmsis ? 'osDelay(1);' : 'vTaskDelay(1);'}
  }
  /* USER CODE END ${region} */
}`;
}

function cubeTimerFunction(callback: string, mode: string, region: number, cmsis: boolean): string {
  const prefix = mode === 'Weak' ? 'FREERTOS_WEAK ' : '';
  const argument = cmsis ? 'void *argument' : 'TimerHandle_t xTimer';
  const unused = cmsis ? 'argument' : 'xTimer';
  return `/* USER CODE BEGIN Header_${callback} */
/**
  * @brief Callback function
  * @param ${unused}: Not used
  * @retval None
  */
/* USER CODE END Header_${callback} */
${prefix}void ${callback}(${argument})
{
  /* USER CODE BEGIN ${region} */
  (void)${unused};
  /* USER CODE END ${region} */
}`;
}

function renderFreeRtosNative(r: ResolvedProject): { header: string; source: string } {
  const fr = r.file.middleware?.freertos;
  const configuredTasks = (fr?.tasks ?? []) as Array<Record<string, unknown>>;
  const defaultTask: Record<string, unknown> = { 'Task Name': 'defaultTask', Priority: 'osPriorityNormal', 'Stack Size (Words)': '128', 'Entry Function': 'StartDefaultTask', 'Code Generation': 'Default', Parameter: 'NULL', Allocation: 'Dynamic', 'Buffer Name': 'NULL', 'Control Block Name': 'NULL' };
  const tasks = configuredTasks.some((row) => String(row['Task Name'] ?? '').toLowerCase() === 'defaulttask')
    ? configuredTasks
    : [defaultTask, ...configuredTasks];
  const queues = (fr?.queues ?? []) as Array<Record<string, unknown>>;
  const timers = (fr?.timers ?? []) as Array<Record<string, unknown>>;
  const binaries = (fr?.binarySemaphores ?? []) as Array<Record<string, unknown>>;
  const countings = (fr?.countingSemaphores ?? []) as Array<Record<string, unknown>>;
  const mutexes = (fr?.mutexes ?? []) as Array<Record<string, unknown>>;
  const recursive = (fr?.recursiveMutexes ?? []) as Array<Record<string, unknown>>;
  const events = (fr?.events ?? []) as Array<Record<string, unknown>>;
  const handles: string[] = [];
  const defines: string[] = [];
  const creates: string[] = [];
  const weak: string[] = [];
  let weakUsed = false;
  let functionRegion = 5;
  const prototypes = new Set<string>();
  const itemBytes: Record<string, number> = { uint8_t: 1, uint16_t: 2, uint32_t: 4 };
  const nativePriority = (value: unknown) => {
    const numeric = Number(value);
    if (Number.isFinite(numeric)) return Math.max(0, Math.floor(numeric));
    const named: Record<string, number> = {
      osPriorityIdle: 0, osPriorityLow: 1, osPriorityBelowNormal: 2, osPriorityNormal: 3,
      osPriorityAboveNormal: 4, osPriorityHigh: 5, osPriorityRealtime: 6,
    };
    return named[String(value)] ?? 1;
  };
  const nameOf = (row: Record<string, unknown>, fallback: string) => cIdent(row['Task Name'] ?? row['Queue Name'] ?? row['Timer Name'] ?? row['Semaphore Name'] ?? row['Mutex Name'] ?? row['Event flags Name'], fallback);
  const allocationOf = (row: Record<string, unknown>) => String(row.Allocation ?? 'Dynamic');

  tasks.forEach((row, index) => {
    const id = nameOf(row, `task${index + 1}`);
    const handle = `${id}Handle`;
    const entry = cIdent(row['Entry Function'], `Start${id}`);
    const stackWords = Math.max(1, numberValue(row['Stack Size (Words)'], 128));
    const staticMode = allocationOf(row) === 'Static';
    prototypes.add(`void ${entry}(void *argument);`);
    handles.push(`extern TaskHandle_t ${handle};`);
    defines.push(`TaskHandle_t ${handle} = NULL;`);
    if (staticMode) {
      defines.push(`static StackType_t ${id}_stack[${stackWords}];`, `static StaticTask_t ${id}_cb;`);
      creates.push(`    /* creation of ${id} */\n    ${handle} = xTaskCreateStatic(${entry}, ${JSON.stringify(String(row['Task Name'] ?? id))}, ${stackWords}U, (void *)${String(row.Parameter ?? 'NULL')}, ${nativePriority(row.Priority)}U, ${id}_stack, &${id}_cb);\n`);
    } else {
      creates.push(`    /* creation of ${id} */\n    xTaskCreate(${entry}, ${JSON.stringify(String(row['Task Name'] ?? id))}, ${stackWords}U, (void *)${String(row.Parameter ?? 'NULL')}, ${nativePriority(row.Priority)}U, &${handle});\n`);
    }
    const generation = String(row['Code Generation'] ?? 'Default');
    if (generation !== 'External' && !weak.some((item) => item.includes(` ${entry}(void *argument)`))) {
      if (generation === 'Weak') weakUsed = true;
      weak.push(cubeTaskFunction(entry, generation, functionRegion++, false));
    }
  });

  queues.forEach((row, index) => {
    const id = nameOf(row, `queue${index + 1}`);
    const handle = `${id}Handle`;
    const size = Math.max(1, numberValue(row['Queue Size'], 16));
    const bytes = itemBytes[String(row['Item Size'] ?? 'uint16_t')] ?? 2;
    const staticMode = allocationOf(row) === 'Static';
    handles.push(`extern QueueHandle_t ${handle};`);
    defines.push(`QueueHandle_t ${handle} = NULL;`);
    if (staticMode) {
      defines.push(`static uint8_t ${id}_buffer[${Math.max(1, size * bytes)}];`, `static StaticQueue_t ${id}_cb;`);
      creates.push(`    ${handle} = xQueueCreateStatic(${size}U, ${bytes}U, ${id}_buffer, &${id}_cb);\n`);
    } else {
      creates.push(`    ${handle} = xQueueCreate(${size}U, ${bytes}U);\n`);
    }
  });

  timers.forEach((row, index) => {
    const id = nameOf(row, `timer${index + 1}`);
    const handle = `${id}Handle`;
    const callback = cIdent(row.Callback, `Callback${index + 1}`);
    const period = Math.max(1, numberValue(row.Period, 1000));
    const reload = String(row.Type ?? 'osTimerPeriodic') === 'osTimerPeriodic' ? 'pdTRUE' : 'pdFALSE';
    const staticMode = allocationOf(row) === 'Static';
    prototypes.add(`void ${callback}(TimerHandle_t xTimer);`);
    handles.push(`extern TimerHandle_t ${handle};`);
    defines.push(`TimerHandle_t ${handle} = NULL;`);
    if (staticMode) {
      defines.push(`static StaticTimer_t ${id}_cb;`);
      creates.push(`    ${handle} = xTimerCreateStatic(${JSON.stringify(String(row['Timer Name'] ?? id))}, pdMS_TO_TICKS(${period}U), ${reload}, (void *)${String(row.Parameter ?? 'NULL')}, ${callback}, &${id}_cb);\n`);
    } else {
      creates.push(`    ${handle} = xTimerCreate(${JSON.stringify(String(row['Timer Name'] ?? id))}, pdMS_TO_TICKS(${period}U), ${reload}, (void *)${String(row.Parameter ?? 'NULL')}, ${callback});\n`);
    }
    const generation = String(row['Code Generation Option'] ?? 'Default');
    if (generation !== 'External' && !weak.some((item) => item.includes(` ${callback}(TimerHandle_t xTimer)`))) {
      if (generation === 'Weak') weakUsed = true;
      weak.push(cubeTimerFunction(callback, generation, functionRegion++, false));
    }
  });

  binaries.forEach((row, index) => {
    const id = nameOf(row, `binary${index + 1}`);
    const handle = `${id}Handle`;
    const depleted = String(row['Initial State'] ?? 'Available') === 'Depleted';
    const staticMode = allocationOf(row) === 'Static';
    handles.push(`extern SemaphoreHandle_t ${handle};`);
    defines.push(`SemaphoreHandle_t ${handle} = NULL;`);
    if (staticMode) {
      defines.push(`static StaticSemaphore_t ${id}_cb;`);
      creates.push(`    ${handle} = xSemaphoreCreateBinaryStatic(&${id}_cb);\n`);
    } else {
      creates.push(`    ${handle} = xSemaphoreCreateBinary();\n`);
    }
    if (depleted) creates.push(`    (void)xSemaphoreTake(${handle}, 0);\n`);
  });

  countings.forEach((row, index) => {
    const id = nameOf(row, `counting${index + 1}`);
    const handle = `${id}Handle`;
    const max = Math.max(1, numberValue(row['Max Count'], 1));
    const initial = Math.min(max, numberValue(row['Initial Count'], 0));
    const staticMode = allocationOf(row) === 'Static';
    handles.push(`extern SemaphoreHandle_t ${handle};`);
    defines.push(`SemaphoreHandle_t ${handle} = NULL;`);
    if (staticMode) {
      defines.push(`static StaticSemaphore_t ${id}_cb;`);
      creates.push(`    ${handle} = xSemaphoreCreateCountingStatic(${max}U, ${initial}U, &${id}_cb);\n`);
    } else {
      creates.push(`    ${handle} = xSemaphoreCreateCounting(${max}U, ${initial}U);\n`);
    }
  });

  const mutexList = [...mutexes.map((row, i) => ({ row, id: nameOf(row, `mutex${i + 1}`), recursive: false })), ...recursive.map((row, i) => ({ row, id: nameOf(row, `recursiveMutex${i + 1}`), recursive: true }))];
  mutexList.forEach(({ row, id, recursive: isRecursive }) => {
    const handle = `${id}Handle`;
    const staticMode = allocationOf(row) === 'Static';
    handles.push(`extern SemaphoreHandle_t ${handle};`);
    defines.push(`SemaphoreHandle_t ${handle} = NULL;`);
    if (staticMode) {
      defines.push(`static StaticSemaphore_t ${id}_cb;`);
      creates.push(`    ${handle} = ${isRecursive ? 'xSemaphoreCreateRecursiveMutexStatic' : 'xSemaphoreCreateMutexStatic'}(&${id}_cb);\n`);
    } else {
      creates.push(`    ${handle} = ${isRecursive ? 'xSemaphoreCreateRecursiveMutex' : 'xSemaphoreCreateMutex'}();\n`);
    }
  });

  events.forEach((row, index) => {
    const id = nameOf(row, `event${index + 1}`);
    const handle = `${id}Handle`;
    const staticMode = allocationOf(row) === 'Static';
    handles.push(`extern EventGroupHandle_t ${handle};`);
    defines.push(`EventGroupHandle_t ${handle} = NULL;`);
    if (staticMode) {
      defines.push(`static StaticEventGroup_t ${id}_cb;`);
      creates.push(`    ${handle} = xEventGroupCreateStatic(&${id}_cb);\n`);
    } else {
      creates.push(`    ${handle} = xEventGroupCreate();\n`);
    }
  });

  const header = `/* USER CODE BEGIN Header */
/**
  ******************************************************************************
  * File Name          : freertos_app.h
  * Description        : Header for freertos.c file.
  ******************************************************************************
  */
/* USER CODE END Header */

#ifndef __FREERTOS_APP_H
#define __FREERTOS_APP_H

#ifdef __cplusplus
extern "C" {
#endif

#include "FreeRTOS.h"
#include "task.h"
#include "queue.h"
#include "semphr.h"
#include "event_groups.h"
#include "timers.h"

/* USER CODE BEGIN Includes */
/* USER CODE END Includes */

void FREERTOS_Init(void);

#ifdef __cplusplus
}
#endif

#endif /* __FREERTOS_APP_H */
`;
  const weakSection = weak.length > 0 ? `${weakUsed ? '#if defined(__CC_ARM)\n#define FREERTOS_WEAK __weak\n#elif defined(__GNUC__) || defined(__ARMCC_VERSION)\n#define FREERTOS_WEAK __attribute__((weak))\n#elif defined(__ICCARM__)\n#define FREERTOS_WEAK __weak\n#else\n#define FREERTOS_WEAK\n#endif\n\n' : ''}${weak.join('\n\n')}\n` : '';
  const source = `/* USER CODE BEGIN Header */
/**
  ******************************************************************************
  * File Name          : freertos.c
  * Description        : Code for freertos applications
  ******************************************************************************
  */
/* USER CODE END Header */

/* Includes ------------------------------------------------------------------*/
#include "FreeRTOS.h"
#include "task.h"
#include "queue.h"
#include "semphr.h"
#include "event_groups.h"
#include "timers.h"
#include "main.h"
#include "freertos_app.h"

/* Private includes ----------------------------------------------------------*/
/* USER CODE BEGIN Includes */
/* USER CODE END Includes */

/* Private variables ---------------------------------------------------------*/
/* USER CODE BEGIN Variables */
/* USER CODE END Variables */

${defines.join('\n')}

/* Private function prototypes -----------------------------------------------*/
${[...prototypes].join('\n')}

/* USER CODE BEGIN FunctionPrototypes */
/* USER CODE END FunctionPrototypes */

void FREERTOS_Init(void)
{
    /* USER CODE BEGIN RTOS_MUTEX */
    /* USER CODE END RTOS_MUTEX */

    /* USER CODE BEGIN RTOS_SEMAPHORES */
    /* USER CODE END RTOS_SEMAPHORES */

    /* USER CODE BEGIN RTOS_TIMERS */
    /* USER CODE END RTOS_TIMERS */

    /* USER CODE BEGIN RTOS_QUEUES */
    /* USER CODE END RTOS_QUEUES */

${creates.join('')}
    /* USER CODE BEGIN RTOS_THREADS */
    /* USER CODE END RTOS_THREADS */
}

${weakSection}
`;
  return { header, source };
}

function renderFreeRtos(r: ResolvedProject): { header: string; source: string } {
  const fr = r.file.middleware?.freertos;
  if (!fr?.cmsisV2) return renderFreeRtosNative(r);
  const configuredTasks = (fr?.tasks ?? []) as Array<Record<string, unknown>>;
  const defaultTask: Record<string, unknown> = { 'Task Name': 'defaultTask', Priority: 'osPriorityNormal', 'Stack Size (Words)': '128', 'Entry Function': 'StartDefaultTask', 'Code Generation': 'Default', Parameter: 'NULL', Allocation: 'Dynamic', 'Buffer Name': 'NULL', 'Control Block Name': 'NULL' };
  const tasks = configuredTasks.some((row) => String(row['Task Name'] ?? '').toLowerCase() === 'defaulttask')
    ? configuredTasks
    : [defaultTask, ...configuredTasks];
  const queues = (fr?.queues ?? []) as Array<Record<string, unknown>>;
  const timers = (fr?.timers ?? []) as Array<Record<string, unknown>>;
  const binaries = (fr?.binarySemaphores ?? []) as Array<Record<string, unknown>>;
  const countings = (fr?.countingSemaphores ?? []) as Array<Record<string, unknown>>;
  const mutexes = (fr?.mutexes ?? []) as Array<Record<string, unknown>>;
  const recursive = (fr?.recursiveMutexes ?? []) as Array<Record<string, unknown>>;
  const events = (fr?.events ?? []) as Array<Record<string, unknown>>;
  const handles: string[] = [];
  const attributeDefs: string[] = [];
  const defines: string[] = [];
  const creates: string[] = [];
  const weak: string[] = [];
  let weakUsed = false;
  let functionRegion = 5;
  const prototypes = new Set<string>();
  const itemBytes: Record<string, number> = { uint8_t: 1, uint16_t: 2, uint32_t: 4 };

  const nameOf = (row: Record<string, unknown>, fallback: string) => cIdent(row['Task Name'] ?? row['Queue Name'] ?? row['Timer Name'] ?? row['Semaphore Name'] ?? row['Mutex Name'] ?? row['Event flags Name'], fallback);
  const allocationOf = (row: Record<string, unknown>) => String(row.Allocation ?? 'Dynamic');

  tasks.forEach((row, index) => {
    const id = nameOf(row, `task${index + 1}`);
    const handle = `${id}Handle`;
    const entry = cIdent(row['Entry Function'], `Start${id}`);
    prototypes.add(`void ${entry}(void *argument);`);
    const stackWords = numberValue(row['Stack Size (Words)'], 128);
    defines.push(`/* Definitions for ${id} */`, `osThreadId_t ${handle};`);
    const staticMode = allocationOf(row) === 'Static';
    if (staticMode) {
      attributeDefs.push(`static uint64_t ${id}_stack[${stackWords}];`, `static uint32_t ${id}_cb[24];`);
    }
    attributeDefs.push([
      `const osThreadAttr_t ${id}_attributes = {`,
      `  .name = ${JSON.stringify(String(row['Task Name'] ?? id))},`,
      staticMode ? `  .stack_mem = ${id}_stack,` : '',
      staticMode ? `  .stack_size = sizeof(${id}_stack),` : `  .stack_size = ${stackWords} * 4,`,
      staticMode ? `  .cb_mem = ${id}_cb,` : '',
      staticMode ? `  .cb_size = sizeof(${id}_cb),` : '',
      `  .priority = (osPriority_t) ${String(row.Priority ?? 'osPriorityNormal')},`,
      `};`,
    ].filter(Boolean).join('\n'));
    creates.push(`    /* creation of ${id} */\n    ${handle} = osThreadNew(${entry}, NULL, &${id}_attributes);\n`);
    const generation = String(row['Code Generation'] ?? 'Default');
    if (generation !== 'External' && !weak.some((item) => item.includes(` ${entry}(void *argument)`))) {
      if (generation === 'Weak') weakUsed = true;
      weak.push(cubeTaskFunction(entry, generation, functionRegion++, true));
    }
  });

  queues.forEach((row, index) => {
    const id = nameOf(row, `queue${index + 1}`);
    const handle = `${id}Handle`;
    const size = numberValue(row['Queue Size'], 16);
    const bytes = itemBytes[String(row['Item Size'] ?? 'uint16_t')] ?? 2;
    handles.push(`extern osMessageQueueId_t ${handle};`);
    defines.push(`osMessageQueueId_t ${handle} = NULL;`);
    const staticLines = allocationOf(row) === 'Static' ? [`    static uint8_t ${id}_buffer[${Math.max(1, size * bytes)}];`, `    static uint32_t ${id}_cb[16];`] : [];
    creates.push([
      ...staticLines.map((line) => `${line}\n`),
      `    osMessageQueueAttr_t ${id}_attr = {0};\n    ${id}_attr.name = ${JSON.stringify(String(row['Queue Name'] ?? id))};\n`,
      allocationOf(row) === 'Static' ? `    ${id}_attr.mq_mem = ${id}_buffer; ${id}_attr.mq_size = sizeof(${id}_buffer); ${id}_attr.cb_mem = ${id}_cb; ${id}_attr.cb_size = sizeof(${id}_cb);\n` : '',
      `    ${handle} = osMessageQueueNew(${size}U, ${bytes}U, &${id}_attr);\n`,
    ].join(''));
  });

  timers.forEach((row, index) => {
    const id = nameOf(row, `timer${index + 1}`);
    const handle = `${id}Handle`;
    const callback = cIdent(row.Callback, `Callback${index + 1}`);
    prototypes.add(`void ${callback}(void *argument);`);
    handles.push(`extern osTimerId_t ${handle};`);
    defines.push(`osTimerId_t ${handle} = NULL;`);
    const staticLines = allocationOf(row) === 'Static' ? [`    static uint32_t ${id}_cb[16];`] : [];
    creates.push([
      ...staticLines.map((line) => `${line}\n`),
      `    osTimerAttr_t ${id}_attr = {0};\n    ${id}_attr.name = ${JSON.stringify(String(row['Timer Name'] ?? id))};\n`,
      allocationOf(row) === 'Static' ? `    ${id}_attr.cb_mem = ${id}_cb; ${id}_attr.cb_size = sizeof(${id}_cb);\n` : '',
      `    ${handle} = osTimerNew(${callback}, ${String(row.Type ?? 'osTimerPeriodic')}, NULL, &${id}_attr);\n`,
    ].join(''));
    const generation = String(row['Code Generation Option'] ?? 'Default');
    if (generation !== 'External' && !weak.some((item) => item.includes(` ${callback}(void *argument)`))) {
      if (generation === 'Weak') weakUsed = true;
      weak.push(cubeTimerFunction(callback, generation, functionRegion++, true));
    }
  });

  binaries.forEach((row, index) => {
    const id = nameOf(row, `binary${index + 1}`);
    const handle = `${id}Handle`;
    const initial = String(row['Initial State'] ?? 'Available') === 'Depleted' ? 0 : 1;
    handles.push(`extern osSemaphoreId_t ${handle};`);
    defines.push(`osSemaphoreId_t ${handle} = NULL;`);
    const staticLines = allocationOf(row) === 'Static' ? [`    static uint32_t ${id}_cb[16];`] : [];
    creates.push([...staticLines.map((line) => `${line}\n`), `    osSemaphoreAttr_t ${id}_attr = {0};\n    ${id}_attr.name = ${JSON.stringify(String(row['Semaphore Name'] ?? id))};\n`, allocationOf(row) === 'Static' ? `    ${id}_attr.cb_mem = ${id}_cb; ${id}_attr.cb_size = sizeof(${id}_cb);\n` : '', `    ${handle} = osSemaphoreNew(1U, ${initial}U, &${id}_attr);\n`].join(''));
  });

  countings.forEach((row, index) => {
    const id = nameOf(row, `counting${index + 1}`);
    const handle = `${id}Handle`;
    const max = numberValue(row['Max Count'], 1);
    const initial = Math.min(max, numberValue(row['Initial Count'], 0));
    handles.push(`extern osSemaphoreId_t ${handle};`);
    defines.push(`osSemaphoreId_t ${handle} = NULL;`);
    const staticLines = allocationOf(row) === 'Static' ? [`    static uint32_t ${id}_cb[16];`] : [];
    creates.push([...staticLines.map((line) => `${line}\n`), `    osSemaphoreAttr_t ${id}_attr = {0};\n    ${id}_attr.name = ${JSON.stringify(String(row['Semaphore Name'] ?? id))};\n`, allocationOf(row) === 'Static' ? `    ${id}_attr.cb_mem = ${id}_cb; ${id}_attr.cb_size = sizeof(${id}_cb);\n` : '', `    ${handle} = osSemaphoreNew(${max}U, ${initial}U, &${id}_attr);\n`].join(''));
  });

  const mutexList = [...mutexes.map((row, i) => ({ row, id: nameOf(row, `mutex${i + 1}`), recursive: false })), ...recursive.map((row, i) => ({ row, id: nameOf(row, `recursiveMutex${i + 1}`), recursive: true }))];
  mutexList.forEach(({ row, id, recursive: isRecursive }) => {
    const handle = `${id}Handle`;
    handles.push(`extern osMutexId_t ${handle};`);
    defines.push(`osMutexId_t ${handle} = NULL;`);
    const staticLines = allocationOf(row) === 'Static' ? [`    static uint32_t ${id}_cb[16];`] : [];
    creates.push([...staticLines.map((line) => `${line}\n`), `    osMutexAttr_t ${id}_attr = {0};\n    ${id}_attr.name = ${JSON.stringify(String(row['Mutex Name'] ?? id))};\n    ${id}_attr.attr_bits = ${isRecursive ? 'osMutexRecursive' : '0'};\n`, allocationOf(row) === 'Static' ? `    ${id}_attr.cb_mem = ${id}_cb; ${id}_attr.cb_size = sizeof(${id}_cb);\n` : '', `    ${handle} = osMutexNew(&${id}_attr);\n`].join(''));
  });

  events.forEach((row, index) => {
    const id = nameOf(row, `event${index + 1}`);
    const handle = `${id}Handle`;
    handles.push(`extern osEventFlagsId_t ${handle};`);
    defines.push(`osEventFlagsId_t ${handle} = NULL;`);
    const staticLines = allocationOf(row) === 'Static' ? [`    static uint32_t ${id}_cb[16];`] : [];
    creates.push([...staticLines.map((line) => `${line}\n`), `    osEventFlagsAttr_t ${id}_attr = {0};\n    ${id}_attr.name = ${JSON.stringify(String(row['Event flags Name'] ?? id))};\n`, allocationOf(row) === 'Static' ? `    ${id}_attr.cb_mem = ${id}_cb; ${id}_attr.cb_size = sizeof(${id}_cb);\n` : '', `    ${handle} = osEventFlagsNew(&${id}_attr);\n`].join(''));
  });

  const header = `/* USER CODE BEGIN Header */
/**
  ******************************************************************************
  * File Name          : freertos_app.h
  * Description        : Header for freertos.c file.
  ******************************************************************************
  */
/* USER CODE END Header */

#ifndef __FREERTOS_APP_H
#define __FREERTOS_APP_H

#ifdef __cplusplus
extern "C" {
#endif

#include "cmsis_os2.h"

/* USER CODE BEGIN Includes */
/* USER CODE END Includes */

void FREERTOS_Init(void);

#ifdef __cplusplus
}
#endif

#endif /* __FREERTOS_APP_H */
`;
  const weakSection = weak.length > 0 ? `${weakUsed ? '#if defined(__CC_ARM)\n#define FREERTOS_WEAK __weak\n#elif defined(__GNUC__) || defined(__ARMCC_VERSION)\n#define FREERTOS_WEAK __attribute__((weak))\n#elif defined(__ICCARM__)\n#define FREERTOS_WEAK __weak\n#else\n#define FREERTOS_WEAK\n#endif\n\n' : ''}${weak.join('\n\n')}\n` : '';
  const tickSource = String(fr?.tickSource ?? 'systick');
  const tickCode = tickSource !== 'systick' ? renderTimerTickSource(r, tickSource, Number(fr?.tickRate ?? 1000)) : '';
  const deviceHeader = r.device.family.startsWith('STM32F1') ? 'stm32f10x.h' : 'stm32f4xx.h';
  const timerHeader = r.device.family.startsWith('STM32F1') ? 'stm32f10x_tim.h' : 'stm32f4xx_tim.h';
  const sourceExtras = tickSource !== 'systick' ? [`#include "${deviceHeader}"`, `#include "${timerHeader}"`] : [];
  const source = `/* USER CODE BEGIN Header */
/**
  ******************************************************************************
  * File Name          : freertos.c
  * Description        : Code for freertos applications
  ******************************************************************************
  */
/* USER CODE END Header */

/* Includes ------------------------------------------------------------------*/
#include "FreeRTOS.h"
#include "task.h"
#include "main.h"
#include "freertos_app.h"
${sourceExtras.join('\n')}

/* Private includes ----------------------------------------------------------*/
/* USER CODE BEGIN Includes */
/* USER CODE END Includes */

/* Private typedef -----------------------------------------------------------*/
/* USER CODE BEGIN PTD */
/* USER CODE END PTD */

/* Private define ------------------------------------------------------------*/
/* USER CODE BEGIN PD */
/* USER CODE END PD */

/* Private macro -------------------------------------------------------------*/
/* USER CODE BEGIN PM */
/* USER CODE END PM */

/* Private variables ---------------------------------------------------------*/
/* USER CODE BEGIN Variables */
/* USER CODE END Variables */

${defines.join('\n')}

${attributeDefs.join('\n\n')}

/* Private function prototypes -----------------------------------------------*/
${[...prototypes].join('\n')}

/* USER CODE BEGIN FunctionPrototypes */
/* USER CODE END FunctionPrototypes */

void FREERTOS_Init(void)
{
    /* USER CODE BEGIN RTOS_MUTEX */
    /* USER CODE END RTOS_MUTEX */

    /* USER CODE BEGIN RTOS_SEMAPHORES */
    /* USER CODE END RTOS_SEMAPHORES */

    /* USER CODE BEGIN RTOS_TIMERS */
    /* USER CODE END RTOS_TIMERS */

    /* USER CODE BEGIN RTOS_QUEUES */
    /* USER CODE END RTOS_QUEUES */

${creates.join('')}
    /* USER CODE BEGIN RTOS_THREADS */
    /* USER CODE END RTOS_THREADS */
}

${tickCode}${weakSection}
`;
  return { header, source };
}

function renderF4Dcmi(r: ResolvedProject): string {
  const p = r.file.peripherals?.DCMI?.params ?? {};
  const pins = r.pins.filter((pin) => pin.signal.startsWith('DCMI_'));
  const byPort = new Map<string, number[]>();
  for (const pin of pins) {
    const match = /^P([A-Z])(\d+)$/.exec(pin.name);
    if (!match) continue;
    const list = byPort.get(match[1]!) ?? [];
    list.push(Number(match[2]));
    byPort.set(match[1]!, list);
  }
  const clocks = [...byPort.keys()].map((port) => `RCC_AHB1Periph_GPIO${port}`).join(' | ') || 'RCC_AHB1Periph_GPIOA';
  const af = [...byPort.entries()]
    .flatMap(([port, numbers]) => numbers.map((n) => `    GPIO_PinAFConfig(GPIO${port}, GPIO_PinSource${n}, GPIO_AF_DCMI);`))
    .join('\n');
  const init = [...byPort.entries()]
    .map(([port, numbers]) => `    GPIO_InitStructure.GPIO_Pin = ${numbers.map((n) => `GPIO_Pin_${n}`).join(' | ')};\n    GPIO_Init(GPIO${port}, &GPIO_InitStructure);`)
    .join('\n');
  const embedded = String(p.dcmiMode ?? (String(p.syncMode ?? '') === 'embedded' ? 'embedded8' : 'external8')).startsWith('embedded');
  const dcmiDma = r.file.peripherals?.DCMI?.dma?.[0];
  const useDma = Boolean(dcmiDma) || Boolean(p.useDma);
  const dmaStream = String(dcmiDma?.stream ?? 'DMA2 Stream1');
  const streamNo = dmaStream.match(/Stream\s*(\d+)/)?.[1] ?? '1';
  const dbl = Boolean(dcmiDma?.doubleBuffer ?? p.doubleBuffer);
  const dmaPriorityMacro = dcmiDma?.priority === 'medium' ? 'DMA_Priority_Medium' : dcmiDma?.priority === 'high' ? 'DMA_Priority_High' : dcmiDma?.priority === 'veryhigh' ? 'DMA_Priority_VeryHigh' : 'DMA_Priority_Low';
  const dmaModeMacro = dcmiDma?.mode === 'circular' ? 'DMA_Mode_Circular' : 'DMA_Mode_Normal';
  const memWidthMacro = dcmiDma?.memDataWidth === 'byte' ? 'DMA_MemoryDataSize_Byte' : dcmiDma?.memDataWidth === 'halfword' ? 'DMA_MemoryDataSize_HalfWord' : 'DMA_MemoryDataSize_Word';
  const fifo = Boolean(dcmiDma?.useFifo);
  const fifoThresholdMacro = dcmiDma?.fifoThreshold === 'quarter' ? 'DMA_FIFOThreshold_1QuarterFull' : dcmiDma?.fifoThreshold === 'half' ? 'DMA_FIFOThreshold_HalfFull' : dcmiDma?.fifoThreshold === 'threeQuarter' ? 'DMA_FIFOThreshold_3QuartersFull' : 'DMA_FIFOThreshold_Full';
  const memBurstMacro = dcmiDma?.memBurst === 'inc4' ? 'DMA_MemoryBurst_INC4' : dcmiDma?.memBurst === 'inc8' ? 'DMA_MemoryBurst_INC8' : dcmiDma?.memBurst === 'inc16' ? 'DMA_MemoryBurst_INC16' : 'DMA_MemoryBurst_Single';
  const periphBurstMacro = dcmiDma?.periphBurst === 'inc4' ? 'DMA_PeripheralBurst_INC4' : dcmiDma?.periphBurst === 'inc8' ? 'DMA_PeripheralBurst_INC8' : dcmiDma?.periphBurst === 'inc16' ? 'DMA_PeripheralBurst_INC16' : 'DMA_PeripheralBurst_Single';
  const dmaIrqName = `DMA2_Stream${streamNo}_IRQn`;
  const dmaIrqConfig = (r.file.peripherals?.DCMI?.irqs ?? []).find((entry) => entry.irq === dmaIrqName);
  const dmaIrqEnabled = dmaIrqConfig?.enabled ?? (!dcmiDma && dbl);
  const dmaIrq = useDma && dmaIrqEnabled
    ? `
void DMA2_Stream${streamNo}_IRQHandler(void)
{
    if (DMA_GetITStatus(DMA2_Stream${streamNo}, DMA_IT_TCIF${streamNo}) != RESET) {
        ${dbl ? `if (DMA_GetCurrentMemoryTarget(DMA2_Stream${streamNo}) == DMA_Memory_0) {
            DMA_MemoryTargetConfig(DMA2_Stream${streamNo}, ${Number(dcmiDma?.buffer2 ?? p.dmaBuffer2 ?? 0x20000000)}U, DMA_Memory_1);
        } else {
            DMA_MemoryTargetConfig(DMA2_Stream${streamNo}, ${Number(dcmiDma?.buffer ?? p.dmaBuffer ?? 0x20000000)}U, DMA_Memory_0);
        }` : ''}
        DMA_ClearITPendingBit(DMA2_Stream${streamNo}, DMA_IT_TCIF${streamNo});
    }
}
`
    : '';
  return `/* HiCode generated STM32F4 DCMI initialization */
#include "stm32f4xx.h"
#include "stm32f4xx_dcmi.h"
#include "stm32f4xx_dma.h"
#include "stl_dcmi.h"

void STL_DCMI_Init(void)
{
    GPIO_InitTypeDef GPIO_InitStructure;
    DCMI_InitTypeDef DCMI_InitStructure;

    RCC_AHB1PeriphClockCmd(${clocks}, ENABLE);
    RCC_AHB2PeriphClockCmd(RCC_AHB2Periph_DCMI, ENABLE);

    GPIO_InitStructure.GPIO_Mode = GPIO_Mode_AF;
    GPIO_InitStructure.GPIO_Speed = GPIO_Speed_100MHz;
    GPIO_InitStructure.GPIO_OType = GPIO_OType_PP;
    GPIO_InitStructure.GPIO_PuPd = GPIO_PuPd_UP;
${af}
${init}

    DCMI_DeInit();
    DCMI_InitStructure.DCMI_CaptureMode = ${String(p.captureMode ?? 'continuous') === 'snapshot' ? 'DCMI_CaptureMode_SnapShot' : 'DCMI_CaptureMode_Continuous'};
    DCMI_InitStructure.DCMI_SynchroMode = ${embedded ? 'DCMI_SynchroMode_Embedded' : 'DCMI_SynchroMode_Hardware'};
    DCMI_InitStructure.DCMI_PCKPolarity = ${String(p.pixelClockPolarity ?? 'rising') === 'falling' ? 'DCMI_PCKPolarity_Falling' : 'DCMI_PCKPolarity_Rising'};
    DCMI_InitStructure.DCMI_VSPolarity = ${String(p.vsyncPolarity ?? 'high') === 'low' ? 'DCMI_VSPolarity_Low' : 'DCMI_VSPolarity_High'};
    DCMI_InitStructure.DCMI_HSPolarity = ${String(p.hsyncPolarity ?? 'high') === 'low' ? 'DCMI_HSPolarity_Low' : 'DCMI_HSPolarity_High'};
    DCMI_InitStructure.DCMI_CaptureRate = ${String(p.captureRate ?? 'all') === 'alternate' ? 'DCMI_CaptureRate_1of2_Frame' : String(p.captureRate ?? 'all') === 'one4' ? 'DCMI_CaptureRate_1of4_Frame' : 'DCMI_CaptureRate_All_Frame'};
    DCMI_InitStructure.DCMI_ExtendedDataMode = ${String(p.dataWidth ?? '8') === '10' ? 'DCMI_ExtendedDataMode_10b' : String(p.dataWidth ?? '8') === '12' ? 'DCMI_ExtendedDataMode_12b' : String(p.dataWidth ?? '8') === '14' ? 'DCMI_ExtendedDataMode_14b' : 'DCMI_ExtendedDataMode_8b'};
    DCMI_Init(&DCMI_InitStructure);
    if (${embedded ? '1' : '0'}) {
        DCMI_CodesInitTypeDef codes;
        codes.DCMI_FrameStartCode = ${Number(p.frameStartCode ?? 0)}U;
        codes.DCMI_FrameEndCode = ${Number(p.frameEndCode ?? 0)}U;
        codes.DCMI_LineStartCode = ${Number(p.lineStartCode ?? 0)}U;
        codes.DCMI_LineEndCode = ${Number(p.lineEndCode ?? 0)}U;
        DCMI_SetEmbeddedSynchroCodes(&codes);
    }


${!embedded && p.jpeg ? '    DCMI_JPEGCmd(ENABLE);\n' : ''}
    DCMI_Cmd(ENABLE);
    DCMI_CaptureCmd(ENABLE);
    if (${p.interrupt !== false ? '1' : '0'}) {
        DCMI_ITConfig(DCMI_IT_FRAME, ENABLE);
        NVIC_EnableIRQ(DCMI_IRQn);
    }
    if (${useDma ? '1' : '0'}) {
        DMA_InitTypeDef DMA_InitStructure;
        RCC_AHB1PeriphClockCmd(RCC_AHB1Periph_DMA2, ENABLE);
        DMA_StructInit(&DMA_InitStructure);
        DMA_InitStructure.DMA_Channel = DMA_Channel_1;
        DMA_InitStructure.DMA_PeripheralBaseAddr = (uint32_t)&DCMI->DR;
        DMA_InitStructure.DMA_Memory0BaseAddr = ${Number(dcmiDma?.buffer ?? p.dmaBuffer ?? 0x20000000)}U;
        DMA_InitStructure.DMA_DIR = DMA_DIR_PeripheralToMemory;
        DMA_InitStructure.DMA_BufferSize = ${Number(dcmiDma?.bufferSize ?? p.pixels ?? 1)}U;
        DMA_InitStructure.DMA_PeripheralInc = DMA_PeripheralInc_Disable;
        DMA_InitStructure.DMA_MemoryInc = DMA_MemoryInc_Enable;
        DMA_InitStructure.DMA_PeripheralDataSize = DMA_PeripheralDataSize_Word;
        DMA_InitStructure.DMA_MemoryDataSize = ${memWidthMacro};
        DMA_InitStructure.DMA_Mode = ${dmaModeMacro};
        DMA_InitStructure.DMA_Priority = ${dmaPriorityMacro};
        DMA_InitStructure.DMA_FIFOMode = ${fifo ? 'DMA_FIFOMode_Enable' : 'DMA_FIFOMode_Disable'};
        DMA_InitStructure.DMA_FIFOThreshold = ${fifoThresholdMacro};
        DMA_InitStructure.DMA_MemoryBurst = ${memBurstMacro};
        DMA_InitStructure.DMA_PeripheralBurst = ${periphBurstMacro};
        DMA_Init(DMA2_Stream${streamNo}, &DMA_InitStructure);
        if (${dbl ? '1' : '0'}) {
            DMA_DoubleBufferModeConfig(DMA2_Stream${streamNo}, ${Number(dcmiDma?.buffer2 ?? p.dmaBuffer2 ?? 0x20000000)}U, DMA_Memory_0);
            DMA_DoubleBufferModeCmd(DMA2_Stream${streamNo}, ENABLE);
        }
        if (${dmaIrqEnabled ? '1' : '0'}) {
            DMA_ITConfig(DMA2_Stream${streamNo}, DMA_IT_TC, ENABLE);
            ${r.file.nvic?.initEnabled?.[dmaIrqName] === false || r.file.nvic?.order?.includes(dmaIrqName) ? '' : 'NVIC_SetPriority(' + dmaIrqName + ', NVIC_EncodePriority(NVIC_GetPriorityGrouping(), ' + (dmaIrqConfig?.preempt ?? 0) + ', ' + (dmaIrqConfig?.sub ?? 0) + ')); NVIC_EnableIRQ(' + dmaIrqName + ');'}
        }
        DMA_Cmd(DMA2_Stream${streamNo}, ENABLE);
        /* DCMI DMA has no separate SPL enable function; DCMI_CaptureCmd starts it. */
    }
}

void DCMI_IRQHandler(void)
{
    if (DCMI_GetITStatus(DCMI_IT_FRAME) != RESET) {
        DCMI_ClearITPendingBit(DCMI_IT_FRAME);
    }
}
${dmaIrq}
`;
}

function renderF4Eth(r: ResolvedProject): { source: string; irq: string } {
  const params = r.file.peripherals?.ETH?.params ?? {};
  const phy = Number(params.phyAddress ?? 1);
  const pins = r.pins.filter((pin) => pin.signal.startsWith('ETH_'));
  const byPort = new Map<string, number[]>();
  for (const pin of pins) {
    const match = /^P([A-Z])(\d+)$/.exec(pin.name);
    if (!match) continue;
    const list = byPort.get(match[1]!) ?? [];
    list.push(Number(match[2]));
    byPort.set(match[1]!, list);
  }
  const portName = (port: string) => `GPIO${port}`;
  const clock = [...byPort.keys()].map((port) => `RCC_AHB1Periph_GPIO${port}`).join(' | ') || 'RCC_AHB1Periph_GPIOA';
  const af = [...byPort.entries()]
    .flatMap(([port, numbers]) => numbers.map((number) => `    GPIO_PinAFConfig(${portName(port)}, GPIO_PinSource${number}, GPIO_AF_ETH);`))
    .join('\n');
  const init = [...byPort.entries()]
    .map(([port, numbers]) => `    GPIO_InitStructure.GPIO_Pin = ${numbers.map((number) => `GPIO_Pin_${number}`).join(' | ')};\n    GPIO_Init(${portName(port)}, &GPIO_InitStructure);`)
    .join('\n');
  const resetPin = String(params.phyResetPin ?? 'none');
  const resetMatch = /^P([A-Z])(\d+)$/.exec(resetPin);
  const reset = params.phyReset && resetMatch
    ? `\n    RCC_AHB1PeriphClockCmd(RCC_AHB1Periph_GPIO${resetMatch[1]}, ENABLE);\n    GPIO_InitStructure.GPIO_Pin = GPIO_Pin_${resetMatch[2]};\n    GPIO_InitStructure.GPIO_Mode = GPIO_Mode_OUT;\n    GPIO_InitStructure.GPIO_Speed = GPIO_Speed_50MHz;\n    GPIO_InitStructure.GPIO_OType = GPIO_OType_PP;\n    GPIO_InitStructure.GPIO_PuPd = GPIO_PuPd_NOPULL;\n    GPIO_Init(GPIO${resetMatch[1]}, &GPIO_InitStructure);\n    GPIO_ResetBits(GPIO${resetMatch[1]}, GPIO_Pin_${resetMatch[2]});\n    for (volatile uint32_t delay = 0; delay < 500000U; ++delay) {}\n    GPIO_SetBits(GPIO${resetMatch[1]}, GPIO_Pin_${resetMatch[2]});`
    : '';
  const source = `/* HiCode generated STM32F4 Ethernet initialization */
#include "stm32f4xx.h"
#include "stm32f4x7_eth.h"
#include "stl_eth.h"

void STL_ETH_Init(void)
{
    GPIO_InitTypeDef GPIO_InitStructure;
    ETH_InitTypeDef ETH_InitStructure;

    RCC_AHB1PeriphClockCmd(${clock}, ENABLE);
    RCC_AHB1PeriphClockCmd(RCC_AHB1Periph_ETH_MAC | RCC_AHB1Periph_ETH_MAC_Tx | RCC_AHB1Periph_ETH_MAC_Rx, ENABLE);

    GPIO_InitStructure.GPIO_Mode = GPIO_Mode_AF;
    GPIO_InitStructure.GPIO_Speed = GPIO_Speed_100MHz;
    GPIO_InitStructure.GPIO_OType = GPIO_OType_PP;
    GPIO_InitStructure.GPIO_PuPd = GPIO_PuPd_NOPULL;
${af}
${init}
${reset}

    ETH_DeInit();
    ETH_SoftwareReset();
    while (ETH_GetSoftwareResetStatus() == SET) {}

    ETH_StructInit(&ETH_InitStructure);
    ETH_InitStructure.ETH_AutoNegotiation = ${params.autoNegotiation === false ? 'ETH_AutoNegotiation_Disable' : 'ETH_AutoNegotiation_Enable'};
    ETH_InitStructure.ETH_Speed = ${String(params.speed ?? '100') === '10' ? 'ETH_Speed_10M' : 'ETH_Speed_100M'};
    ETH_InitStructure.ETH_Mode = ${String(params.duplex ?? 'full') === 'half' ? 'ETH_Mode_HalfDuplex' : 'ETH_Mode_FullDuplex'};
    ETH_InitStructure.ETH_ReceiveAll = ${params.receiveAll ? 'ETH_ReceiveAll_Enable' : 'ETH_ReceiveAll_Disable'};
    ETH_InitStructure.ETH_PromiscuousMode = ${params.promiscuous ? 'ETH_PromiscuousMode_Enable' : 'ETH_PromiscuousMode_Disable'};
    ETH_Init(&ETH_InitStructure, ${phy});
}
`;
  return {
    source,
    irq: `/* HiCode generated STM32F4 Ethernet interrupt handler */
#include "stm32f4xx.h"
#include "stm32f4x7_eth.h"

void ETH_IRQHandler(void)
{
    ETH_DMAClearITPendingBit(ETH_DMA_IT_R | ETH_DMA_IT_T);
}
`,
  };
}

function deviceHeaderFor(model: CodegenModel): string {
  return model.family === 'STM32F1' ? 'stm32f10x.h' : model.family === 'STM32F0' ? 'stm32f0xx.h' : 'stm32f4xx.h';
}

function pinObjectGroup(label: string): string {
  const stripped = label.trim().replace(/_(PIN|GPIO_PORT|PORT|TX|RX|SCL|SDA|MOSI|MISO|SCK|CS|NSS|IN|OUT|EN|ENABLE)$/i, '').trim();
  return stripped || label.trim();
}

function renderBspPinMap(model: CodegenModel): string {
  const groups = new Map<string, CodegenModel['pinLabels']>();
  for (const pin of model.pinLabels) {
    const group = pinObjectGroup(pin.label);
    const entries = groups.get(group) ?? [];
    entries.push(pin);
    groups.set(group, entries);
  }
  const sections = [...groups.entries()].map(([title, pins]) =>
    [`/* ${title} */`, ...pins.flatMap((pin) => [
      `#define ${pin.macro}_Pin ${pin.pinMacro}`,
      `#define ${pin.macro}_GPIO_Port ${pin.portName}`,
    ])].join('\n'),
  ).join('\n\n');
  return `/* HiCode generated file: BSP/bsp_pin_map.h */
#ifndef BSP_PIN_MAP_H
#define BSP_PIN_MAP_H

#include "${deviceHeaderFor(model)}"

${sections || '/* No labeled pins. */'}

#endif /* BSP_PIN_MAP_H */
`;
}

function renderBoardHeader(model: CodegenModel): string {
  return `/* HiCode generated file: BSP/Board/board.h */
#ifndef BSP_BOARD_H
#define BSP_BOARD_H

#include "${deviceHeaderFor(model)}"
#include "bsp_pin_map.h"
#include "bsp_delay.h"

#ifdef __cplusplus
extern "C" {
#endif

void Board_Init(void);

#ifdef __cplusplus
}
#endif

#endif /* BSP_BOARD_H */
`;
}

function renderBoardSource(): string {
  return `/* HiCode generated file: BSP/Board/board.c */
#include "board.h"

void Board_Init(void)
{
    /* USER CODE BEGIN Board_Init */
    /* USER CODE END Board_Init */
}
`;
}

function renderBspDelayHeader(): string {
  return `/* HiCode generated file: BSP/bsp_delay.h */
#ifndef BSP_DELAY_H
#define BSP_DELAY_H

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

void BSP_DelayUs(uint32_t us);
void BSP_DelayMs(uint32_t ms);

#ifdef __cplusplus
}
#endif

#endif /* BSP_DELAY_H */
`;
}

function renderLegacyDelaySource(model: CodegenModel): string {
  if (model.middleware.freertos) {
    return `/* HiCode generated file: Core/Src/stl_delay.c */
#include "stl_delay.h"

/* FreeRTOS owns the system time base. Provide a non-blocking empty
 * implementation here and implement a user-specific delay if needed. */
void STL_DelayUs(uint32_t us)
{
    (void)us;
}

void STL_DelayMs(uint32_t ms)
{
    (void)ms;
}
`;
  }
  return `/* HiCode generated file: Core/Src/stl_delay.c */
#include "${deviceHeaderFor(model)}"
#include "stl_delay.h"

static uint32_t stl_delay_ticks_per_us(void)
{
    return SystemCoreClock / 1000000U;
}

void STL_DelayUs(uint32_t us)
{
    uint32_t ticks = us * stl_delay_ticks_per_us();
    uint32_t last;
    uint32_t elapsed = 0U;

    if (ticks == 0U) return;
    last = SysTick->VAL;
    while (elapsed < ticks) {
        uint32_t now = SysTick->VAL;
        if (now <= last) {
            elapsed += last - now;
        } else {
            elapsed += last + (SysTick->LOAD - now) + 1U;
        }
        last = now;
    }
}

void STL_DelayMs(uint32_t ms)
{
    while (ms-- > 0U) STL_DelayUs(1000U);
}
`;
}

function renderBspDelaySource(model: CodegenModel): string {
  if (model.middleware.freertos) {
    return `/* HiCode generated file: BSP/bsp_delay.c */
#include "bsp_delay.h"

/* FreeRTOS owns the system time base. Provide empty implementations here
 * and implement a user-specific delay if needed. */
void BSP_DelayUs(uint32_t us)
{
    (void)us;
}

void BSP_DelayMs(uint32_t ms)
{
    (void)ms;
}
`;
  }
  if (!model.sys.systick.delay) {
    return `/* HiCode generated file: BSP/bsp_delay.c */
#include "${deviceHeaderFor(model)}"
#include "bsp_delay.h"

void BSP_DelayUs(uint32_t us)
{
    volatile uint32_t loops = us * (SystemCoreClock / 1000000U);
    while (loops-- > 0U) { __NOP(); }
}

void BSP_DelayMs(uint32_t ms)
{
    while (ms-- > 0U) BSP_DelayUs(1000U);
}
`;
  }
  return `/* HiCode generated file: BSP/bsp_delay.c */
#include "${deviceHeaderFor(model)}"
#include "bsp_delay.h"

static uint32_t bsp_delay_ticks_per_us(void)
{
    return SystemCoreClock / 1000000U;
}

void BSP_DelayUs(uint32_t us)
{
    uint32_t ticks = us * bsp_delay_ticks_per_us();
    uint32_t last;
    uint32_t elapsed = 0U;

    if (ticks == 0U) return;
    last = SysTick->VAL;
    while (elapsed < ticks) {
        uint32_t now = SysTick->VAL;
        if (now <= last) {
            elapsed += last - now;
        } else {
            elapsed += last + (SysTick->LOAD - now) + 1U;
        }
        last = now;
    }
}

void BSP_DelayMs(uint32_t ms)
{
    while (ms-- > 0U) BSP_DelayUs(1000U);
}
`;
}

function renderMainHeader(model: CodegenModel): string {
  const device = model.family === 'STM32F1' ? 'stm32f10x.h' : 'stm32f4xx.h';
  return [
    '/* HiCode managed file: Core/Inc/main.h */',
    '#ifndef __MAIN_H',
    '#define __MAIN_H',
    '',
    '/* USER CODE BEGIN Header */',
    '/* USER CODE END Header */',
    '',
    '#ifdef __cplusplus',
    'extern "C" {',
    '#endif',
    '',
    '/* Includes ------------------------------------------------------------------*/',
    `#include "${device}"`,
    '',
    '/* Private includes ----------------------------------------------------------*/',
    '/* USER CODE BEGIN Includes */',
    '/* USER CODE END Includes */',
    '',
    '/* Exported types ------------------------------------------------------------*/',
    '/* USER CODE BEGIN ET */',
    '/* USER CODE END ET */',
    '',
    '/* Exported constants --------------------------------------------------------*/',
    '/* USER CODE BEGIN EC */',
    '/* USER CODE END EC */',
    '',
    '/* Private defines -----------------------------------------------------------*/',
    ...(model.structure === 'legacy'
      ? model.pinLabels.flatMap((pin) => [
          `#define ${pin.macro}_Pin ${pin.pinMacro}`,
          `#define ${pin.macro}_GPIO_Port ${pin.portName}`,
        ])
      : []),
    '',
    '/* USER CODE BEGIN Private defines */',
    '/* USER CODE END Private defines */',
    '',
    '/* Exported macro ------------------------------------------------------------*/',
    '/* USER CODE BEGIN EM */',
    '/* USER CODE END EM */',
    '',
    '/* Exported functions prototypes ---------------------------------------------*/',
    '/* USER CODE BEGIN EFP */',
    '/* USER CODE END EFP */',
    '',
    '/* Private variables ---------------------------------------------------------*/',
    '/* USER CODE BEGIN PV */',
    '/* USER CODE END PV */',
    '',
    '/* Private function prototypes -----------------------------------------------*/',
    '/* USER CODE BEGIN PFP */',
    '/* USER CODE END PFP */',
    '',
    '#ifdef __cplusplus',
    '}',
    '#endif',
    '',
    '#endif /* __MAIN_H */',
    '',
  ].join('\n');
}

function addCubeUserSections(file: GeneratedFile): GeneratedFile {
  if (!/^Core\/(Src|Inc)\/stl_[^/]+\.(c|h)$/.test(file.path)) return file;
  if (file.content.includes('USER CODE BEGIN Includes')) return file;
  const isHeader = file.path.endsWith('.h');
  const lines = file.content.split('\n');
  if (isHeader) {
    const guard = lines.findIndex((line) => /^#define\s+\w+\s*$/.test(line));
    const insertAt = guard >= 0 ? guard + 1 : Math.min(1, lines.length);
    const blocks = ['', '/* USER CODE BEGIN Includes */', '/* USER CODE END Includes */', ''];
    lines.splice(insertAt, 0, ...blocks);
    const prototype = lines.findIndex((line) => /^void\s+STL_[A-Za-z0-9_]+_Init\s*\(/.test(line));
    if (prototype >= 0) {
      lines.splice(prototype, 0, '/* USER CODE BEGIN Prototypes */', '/* USER CODE END Prototypes */', '');
    }
    return { ...file, content: lines.join('\n') };
  }
  let lastInclude = -1;
  for (let i = 0; i < lines.length; i += 1) if (/^#include\s/.test(lines[i]!)) lastInclude = i;
  const insertAt = lastInclude >= 0 ? lastInclude + 1 : Math.min(1, lines.length);
  const header = ['', '/* USER CODE BEGIN Includes */', '/* USER CODE END Includes */', '', '/* USER CODE BEGIN PV */', '/* USER CODE END PV */', '', '/* USER CODE BEGIN PFP */', '/* USER CODE END PFP */', '', '/* USER CODE BEGIN 0 */', '/* USER CODE END 0 */'];
  lines.splice(insertAt, 0, ...header);
  const tail = ['', '/* USER CODE BEGIN 1 */', '/* USER CODE END 1 */'];
  if (!lines.some((line) => line.includes('USER CODE BEGIN 1'))) lines.push(...tail);
  return { ...file, content: lines.join('\n') };
}

function expandGlobalIrqSources(r: ResolvedProject): void {
  const add = (cfg: { irqs?: { irq: string; source?: string; enabled: boolean; name: string; preempt: number; sub: number }[] }, irq: string, sources: string[]) => {
    if (!cfg.irqs) return;
    const row = cfg.irqs.find((item) => item.irq === irq && item.enabled && !item.source);
    if (!row) return;
    for (const source of sources) {
      if (!cfg.irqs.some((item) => item.irq === irq && item.source === source)) {
        cfg.irqs.push({ name: source, irq, source, enabled: true, preempt: row.preempt, sub: row.sub });
      }
    }
  };
  for (const [instance, cfg] of Object.entries(r.file.peripherals ?? {})) {
    for (const row of cfg.irqs ?? []) {
      if (!row.enabled || row.source || /^DMA[12]_/.test(row.irq)) continue;
      const irq = String(row.irq);
      if (/^(USART|UART)\d+$/.test(instance)) add(cfg, irq, ['USART_IT_RXNE']);
      else if (/^SPI\d+$/.test(instance)) add(cfg, irq, ['SPI_I2S_IT_RXNE']);
      else if (/^I2C\d+$/.test(instance)) add(cfg, irq, irq.includes('_ER_') ? ['I2C_IT_ERR'] : ['I2C_IT_EVT', 'I2C_IT_BUF']);
      else if (/^ADC\d+$/.test(instance)) add(cfg, irq, ['ADC_IT_EOC']);
      else if (instance === 'DAC') add(cfg, irq, ['DAC_IT_DMAUDR']);
      else if (/^CAN\d*$/.test(instance)) add(cfg, irq, irq.includes('_TX_') ? ['CAN_IT_TME'] : irq.includes('_RX0_') ? ['CAN_IT_FMP0'] : irq.includes('_RX1_') ? ['CAN_IT_FMP1'] : ['CAN_IT_ERR']);
      else if (instance === 'SDIO') add(cfg, irq, ['SDIO_IT_CMDREND', 'SDIO_IT_DATAEND']);
      else if (/^TIM\d+$/.test(instance)) add(cfg, irq, !['TIM1','TIM8'].includes(instance)||irq.includes('_UP') ? ['TIM_IT_Update'] : irq.includes('_BRK') ? ['TIM_IT_Break'] : irq.includes('_TRG_COM') ? ['TIM_IT_Trigger', 'TIM_IT_COM'] : irq.includes('_CC_') ? ['TIM_IT_CC1', 'TIM_IT_CC2', 'TIM_IT_CC3', 'TIM_IT_CC4'] : ['TIM_IT_Update']);
    }
  }
}

export function renderProject(input:ResolvedProject,extras:RenderExtras={}):GeneratedFile[]{
 const file=structuredClone(input.file);
 const vector = (irq: string) => splVector(input.device.id,irq);
 for(const cfg of Object.values(file.peripherals ?? {})) {
   for(const entry of cfg.irqs ?? []) entry.irq = vector(entry.irq);
 }
 if(file.nvic){
   file.nvic.order = file.nvic.order?.map(vector);
   for(const key of ['handlers','initEnabled','usesRtos'] as const){
     const flags = file.nvic[key];
     if(flags) file.nvic[key] = Object.fromEntries(Object.entries(flags).map(([k,v])=>[vector(k),v]));
   }
 }
 prepareDmaInterrupts(file);
 const {handlers: dmaHandlers}=dmaInterrupts(file);
  const files=renderConfiguredProject({...input,file,uarts:input.uarts.map(u=>({...u,irqs:file.peripherals?.[u.instance]?.irqs??u.irqs}))},extras)
 const handlers=file.nvic?.handlers??{};
 for(const item of files){
   if(!item.path.endsWith('.c'))continue
   if(dmaHandlers && /\/stm32f\w+_it\.c$/.test(item.path)){
     const header=item.path.split('/').pop()!.replace('_it.c','_dma.h');
     item.content+='\n#include "'+header+'"\n\n'+dmaHandlers+'\n';
   }
   for(const [irq,allowed] of Object.entries(handlers)){
     if(allowed||!/^\w+_IRQn$/.test(irq))continue;
     const handler=irq.replace(/_IRQn$/,'_IRQHandler')
     // Retain managed user sections even when the application supplies its own ISR.
     const signature=new RegExp('^void\\s+'+handler+'\\s*\\(void\\)\\s*\\{[\\s\\S]*?^\\}', 'gm')
     item.content=item.content.replace(signature,body=>'#if 0 /* IRQ handler supplied by application */\n'+body+'\n#endif')
   }
   if(item.path==='Core/Src/main.c'&&file.dmaMemory?.length)item.content+=memoryDma(file.dmaMemory,input.device.family)
 }
 return files
}

function memoryDma(rows:import('../core/types').DmaConfig[],family:string){
 const f4=family.startsWith('STM32F4');
 const driver=f4?'stm32f4xx':family.startsWith('STM32F1')?'stm32f10x':'stm32f0xx'
 const width=(v?:string)=>v==='word'?'Word':v==='halfword'?'HalfWord':'Byte'
 const blocks=rows.map(row=>{
  const slot=row.stream.replace(' ','_')
  if(!/^DMA[12]_(Channel[1-7]|Stream[0-7])$/.test(slot))throw new GenerateError('Invalid memory DMA slot')
  const bus=f4?'AHB1':'AHB'
  const priority=({low:'Low',medium:'Medium',high:'High',veryhigh:'VeryHigh'} as Record<string,string>)[row.priority]??'Low'
  const burst=(s?:string)=>['inc4','inc8','inc16'].includes(s??'')?s!.toUpperCase():'Single'
  const threshold=({quarter:'1QuarterFull',half:'HalfFull',threeQuarter:'3QuartersFull'} as Record<string,string>)[row.fifoThreshold??'']??'Full'
  const mem=f4?'Memory0':'Memory'
  return `
void STL_${slot}_Copy(void *dst, const void *src, uint16_t count)
{
    DMA_InitTypeDef d;
    if (!count) return;
    RCC_${bus}PeriphClockCmd(RCC_${bus}Periph_${slot.slice(0,4)}, ENABLE);
    DMA_DeInit(${slot});
    ${f4?'while (DMA_GetCmdStatus('+slot+') != DISABLE) {}':''}
    DMA_StructInit(&d);
    d.DMA_PeripheralBaseAddr = (uint32_t)src;
    d.DMA_${mem}BaseAddr = (uint32_t)dst;
    d.DMA_BufferSize = count;
    d.DMA_PeripheralInc = DMA_PeripheralInc_${row.periphInc?'Enable':'Disable'};
    d.DMA_MemoryInc = DMA_MemoryInc_${row.memInc?'Enable':'Disable'};
    d.DMA_PeripheralDataSize = DMA_PeripheralDataSize_${width(row.periphDataWidth)};
    d.DMA_MemoryDataSize = DMA_MemoryDataSize_${width(row.memDataWidth)};
    d.DMA_Priority = DMA_Priority_${priority};
    ${f4?'d.DMA_Channel = DMA_Channel_0;\n    d.DMA_DIR = DMA_DIR_MemoryToMemory;\n    d.DMA_FIFOMode = DMA_FIFOMode_Enable;\n    d.DMA_FIFOThreshold = DMA_FIFOThreshold_'+threshold+';\n    d.DMA_PeripheralBurst = DMA_PeripheralBurst_'+burst(row.periphBurst)+';\n    d.DMA_MemoryBurst = DMA_MemoryBurst_'+burst(row.memBurst)+';':'d.DMA_DIR = DMA_DIR_PeripheralSRC;\n    d.DMA_M2M = DMA_M2M_Enable;'}
    DMA_Init(${slot}, &d);
    DMA_Cmd(${slot}, ENABLE);
}
`
 })
 return '\n#include "'+driver+'_dma.h"\n#include "'+driver+'_rcc.h"\n'+blocks.join('\n')
}

function renderConfiguredProject(r: ResolvedProject, extras: RenderExtras): GeneratedFile[] {
  const adapter = resolveVendorAdapter(r.file.device.pack.split('@')[0]!, r.device.vendor);
  if (!adapter) {
    throw new GenerateError(
      `未找到 ${r.device.vendor} / ${r.file.device.pack} 的代码生成后端；请安装对应 Vendor Adapter。`,
    );
  }
  expandGlobalIrqSources(r);
  const backend = getCodegenBackend(adapter.codegenBackend);
  if (backend) return backend.render(r);
  const model = buildModel(r);
  const env = new nunjucks.Environment(
    new nunjucks.FileSystemLoader(r.templatesRoot, { noCache: true }),
    { autoescape: false },
  );

  const render = (template: string): string => env.render(template, model);
  const files: GeneratedFile[] = [];

  files.push(
    { path: 'Core/Inc/stl_config.h', ownership: 'generated', content: render('common/stl_config.h.njk') },
    { path: 'Core/Inc/main.h', ownership: 'managed', content: renderMainHeader(model) },
    { path: 'Core/Src/main.c', ownership: 'managed', content: render('common/main.c.njk') },
    { path: 'Core/Inc/stl_system_config.h', ownership: 'generated', content: render('spl/stl_system_config.h.njk') },
    { path: 'Core/Src/stl_system_config.c', ownership: 'generated', content: render('spl/stl_system_config.c.njk') },
    ...(model.structure === 'current'
      ? [
          { path: 'BSP/Board/board.h', ownership: 'generated' as const, content: renderBoardHeader(model) },
          { path: 'BSP/Board/board.c', ownership: 'generated' as const, content: renderBoardSource() },
          { path: 'BSP/bsp_pin_map.h', ownership: 'generated' as const, content: renderBspPinMap(model) },
          { path: 'BSP/bsp_delay.h', ownership: 'generated' as const, content: renderBspDelayHeader() },
          { path: 'BSP/bsp_delay.c', ownership: 'generated' as const, content: renderBspDelaySource(model) },
          { path: 'App/.gitkeep', ownership: 'generated' as const, content: '' },
          { path: 'Interfaces/.gitkeep', ownership: 'generated' as const, content: '' },
          { path: 'Components/.gitkeep', ownership: 'generated' as const, content: '' },
        ]
      : []),
    ...(model.structure === 'legacy' && model.sys.systick.delay
      ? [
          {
            path: 'Core/Inc/stl_delay.h',
            ownership: 'generated' as const,
            content: '/* HiCode generated file: Core/Inc/stl_delay.h */\n#ifndef STL_DELAY_H\n#define STL_DELAY_H\n\n#include <stdint.h>\n\nvoid STL_DelayUs(uint32_t us);\nvoid STL_DelayMs(uint32_t ms);\n\n#endif\n',
          },
          {
            path: 'Core/Src/stl_delay.c',
            ownership: 'generated' as const,
            content: renderLegacyDelaySource(model),
          },
        ]
      : []),
    ...(model.gpio.length > 0
      ? [{ path: 'Core/Inc/stl_gpio.h', ownership: 'generated' as const, content: render('spl/stl_gpio.h.njk') }]
      : []),
    ...(model.exti.length > 0 ? [
      { path: 'Core/Inc/stl_exti.h' as const, ownership: 'generated' as const, content: render('spl/stl_exti.h.njk') },
      { path: 'Core/Src/stl_exti.c' as const, ownership: 'generated' as const, content: render('spl/stl_exti.c.njk') },
    ] : []),
    ...(model.gpio.length > 0
      ? [{ path: 'Core/Src/stl_gpio.c', ownership: 'generated' as const, content: render('spl/stl_gpio.c.njk') }]
      : []),
    {
      path:
        model.family.startsWith('STM32F1')
          ? 'Core/Inc/stm32f10x_conf.h'
          : model.family.startsWith('STM32F0')
            ? 'Core/Inc/stm32f0xx_conf.h'
            : 'Core/Inc/stm32f4xx_conf.h',
      ownership: 'generated',
      content: render(
        model.family.startsWith('STM32F1')
          ? 'project/stm32f10x_conf.h.njk'
          : model.family.startsWith('STM32F0')
            ? 'project/stm32f0xx_conf.h.njk'
            : 'project/stm32f4xx_conf.h.njk',
      ),
    },
    {
      path: model.family.startsWith('STM32F1') ? 'Core/Src/stm32f10x_it.c' : model.family.startsWith('STM32F0') ? 'Core/Src/stm32f0xx_it.c' : 'Core/Src/stm32f4xx_it.c',
      ownership: 'managed',
      content: render(model.family.startsWith('STM32F1') ? 'spl/stm32f10x_it.c.njk' : model.family.startsWith('STM32F0') ? 'spl/stm32f0xx_it.c.njk' : 'spl/stm32f4xx_it.c.njk'),
    },
  );

  if (model.toolchain === 'cmake-gcc') {
    files.push(
      { path: 'cmake/arm-none-eabi.cmake', ownership: 'generated', content: render('project/arm-none-eabi.cmake.njk') },
      { path: model.linkerFile, ownership: 'generated', content: render('project/linker.ld.njk') },
      { path: 'CMakeLists.txt', ownership: 'managed', content: render('project/CMakeLists.txt.njk') },
    );
  }

  if (model.toolchain === 'mdk') {
    files.push({
      path: 'MDK-ARM/Project.uvprojx',
      ownership: 'managed',
      content: buildMdkProject(model, r.templatesRoot),
    });
  }

  if (model.uarts.length > 0) {
    files.push(
      { path: 'Core/Inc/stl_uart.h', ownership: 'generated', content: render('spl/stl_uart.h.njk') },
      { path: 'Core/Src/stl_uart.c', ownership: 'generated', content: render('spl/stl_uart.c.njk') },
    );
  }

  if (model.timers.length > 0) {
    files.push(
      { path: 'Core/Inc/stl_tim.h', ownership: 'generated', content: render('spl/stl_tim.h.njk') },
      { path: 'Core/Src/stl_tim.c', ownership: 'generated', content: render('spl/stl_tim.c.njk') },
    );
  }

  if (model.adcs.length > 0) {
    files.push(
      { path: 'Core/Inc/stl_adc.h', ownership: 'generated', content: render('spl/stl_adc.h.njk') },
      { path: 'Core/Src/stl_adc.c', ownership: 'generated', content: render('spl/stl_adc.c.njk') },
    );
  }

  if (model.dacs.length > 0) {
    files.push(
      { path: 'Core/Inc/stl_dac.h', ownership: 'generated', content: render('spl/stl_dac.h.njk') },
      { path: 'Core/Src/stl_dac.c', ownership: 'generated', content: render('spl/stl_dac.c.njk') },
    );
  }

  if (model.spis.length > 0) {
    files.push(
      { path: 'Core/Inc/stl_spi.h', ownership: 'generated', content: render('spl/stl_spi.h.njk') },
      { path: 'Core/Src/stl_spi.c', ownership: 'generated', content: render('spl/stl_spi.c.njk') },
    );
  }

  if (model.i2cs.length > 0) {
    files.push(
      { path: 'Core/Inc/stl_i2c.h', ownership: 'generated', content: render('spl/stl_i2c.h.njk') },
      { path: 'Core/Src/stl_i2c.c', ownership: 'generated', content: render('spl/stl_i2c.c.njk') },
    );
  }

  if (model.cans.length > 0) {
    files.push(
      { path: 'Core/Inc/stl_can.h', ownership: 'generated', content: render('spl/stl_can.h.njk') },
      { path: 'Core/Src/stl_can.c', ownership: 'generated', content: render('spl/stl_can.c.njk') },
    );
  }

  if (model.sdios.length > 0) {
    files.push(
      { path: 'Core/Inc/stl_sdio.h', ownership: 'generated', content: render('spl/stl_sdio.h.njk') },
      { path: 'Core/Src/stl_sdio.c', ownership: 'generated', content: render('spl/stl_sdio.c.njk') },
    );
  }

  if (model.rtc) {
    files.push(
      { path: 'Core/Inc/stl_rtc.h', ownership: 'generated', content: render('spl/stl_rtc.h.njk') },
      { path: 'Core/Src/stl_rtc.c', ownership: 'generated', content: render('spl/stl_rtc.c.njk') },
    );
  }

  if (model.fsmcs.length > 0) {
    files.push(
      { path: 'Core/Inc/stl_fsmc.h', ownership: 'generated', content: render('spl/stl_fsmc.h.njk') },
      { path: 'Core/Src/stl_fsmc.c', ownership: 'generated', content: render('spl/stl_fsmc.c.njk') },
    );
  }

  if (model.wdg) {
    files.push(
      { path: 'Core/Inc/stl_wdg.h', ownership: 'generated', content: render('spl/stl_wdg.h.njk') },
      { path: 'Core/Src/stl_wdg.c', ownership: 'generated', content: render('spl/stl_wdg.c.njk') },
    );
  }

  if (model.crc) {
    files.push(
      { path: 'Core/Inc/stl_crc.h', ownership: 'generated', content: render('spl/stl_crc.h.njk') },
      { path: 'Core/Src/stl_crc.c', ownership: 'generated', content: render('spl/stl_crc.c.njk') },
    );
  }


    const freertos = {
      enabled: false,
      cmsisV2: true,
      heapSize: 15360,
      tickRate: 1000,
      maxPriorities: 7,
      minimalStackSize: 128,
      maxTaskNameLen: 16,
      queueRegistrySize: 8,
      useTimers: true,
      useMutexes: true,
      useRecursiveMutexes: true,
      useCountingSemaphores: true,
      useTraceFacility: true,
      useIdleHook: false,
      useTickHook: false,
      useMallocFailedHook: false,
      options: {},
      includeParams: {},
      ...(r.file.middleware?.freertos ?? {}),
    };
  if (freertos?.enabled) {
    const generated = renderFreeRtos(r);
    files.push(
      { path: 'Core/Inc/freertos_app.h', ownership: 'managed', content: generated.header },
      { path: 'Core/Src/freertos.c', ownership: 'managed', content: generated.source },
      ...(freertos.cmsisV2 ? [{
        path: 'Core/Src/stl_os_tick.c',
        ownership: 'generated' as const,
        content: `/* HiCode generated file: Core/Src/stl_os_tick.c */\n#include \"${r.device.family.startsWith('STM32F1') ? 'stm32f10x.h' : 'stm32f4xx.h'}\"\n#include \"os_tick.h\"\n\nuint32_t OS_Tick_GetInterval(void)\n{\n    return ${String(freertos.tickSource ?? 'systick') === 'systick' ? 'SysTick->LOAD + 1U' : `${String(freertos.tickSource)}->ARR + 1U`};\n}\n\nuint32_t OS_Tick_GetCount(void)\n{\n    return ${String(freertos.tickSource ?? 'systick') === 'systick' ? 'SysTick->VAL' : `${String(freertos.tickSource)}->CNT`};\n}\n\nuint32_t OS_Tick_GetOverflow(void)\n{\n    return ${String(freertos.tickSource ?? 'systick') === 'systick' ? '(SysTick->CTRL & SysTick_CTRL_COUNTFLAG_Msk) ? 1U : 0U' : `(${String(freertos.tickSource)}->SR & TIM_SR_UIF) ? 1U : 0U`};\n}\n`,
      }] : []),
    );
  }
  if (freertos?.enabled) {
    const cmsis = freertos.cmsisV2 ? 1 : 0;
    const freertosIncludeDefaults: Record<string, boolean> = {
      vTaskPrioritySet: true,
      uxTaskPriorityGet: true,
      vTaskDelete: true,
      vTaskCleanUpResources: false,
      vTaskSuspend: true,
      xTaskDelayUntil: true,
      vTaskDelay: true,
      xTaskGetSchedulerState: true,
      xTaskResumeFromISR: true,
      xQueueGetMutexHolder: true,
      xSemaphoreGetMutexHolder: false,
      pcTaskGetTaskName: false,
      uxTaskGetStackHighWaterMark: true,
      xTaskGetCurrentTaskHandle: true,
      eTaskGetState: true,
      xEventGroupSetBitFromISR: false,
      xTimerPendFunctionCall: true,
      xTaskAbortDelay: false,
      xTaskGetHandle: false,
      uxTaskGetStackHighWaterMark2: false,
    };
    const freertosIncludes = { ...freertosIncludeDefaults, ...(freertos.includeParams ?? {}) } as Record<string, boolean>;
    delete freertosIncludes.vTaskDelayUntil;
    if (cmsis) {
      // CMSIS-RTOS2 osThreadResume also unblocks tasks waiting on a delay.
      freertosIncludes.xTaskAbortDelay = true;
      // CMSIS-RTOS v2 的 osEventFlags*FromISR 依赖 timer daemon + xTimerPendFunctionCall。
      freertosIncludes.xTimerPendFunctionCall = true;
      freertosIncludes.xTimerGetTimerDaemonTaskHandle = true;
    } else if (!freertos.useTimers) {
      delete freertosIncludes.xTimerPendFunctionCall;
      delete freertosIncludes.xTimerGetTimerDaemonTaskHandle;
    }
    const includeLines = Object.entries(freertosIncludes)
      .filter(([name, enabled]) => enabled && name !== 'vTaskDelayUntil')
      .map(([name]) => `#define INCLUDE_${name} 1`)
      .join('\n');
    files.push({
      path: 'Core/Inc/FreeRTOSConfig.h',
      ownership: 'generated',
      content: `/* HiCode generated file: Core/Inc/FreeRTOSConfig.h */
#ifndef FREERTOS_CONFIG_H
#define FREERTOS_CONFIG_H
#define CMSIS_device_header "${r.device.family.startsWith('STM32F1') ? 'stm32f10x.h' : 'stm32f4xx.h'}"
#define xPortPendSVHandler PendSV_Handler
#define vPortSVCHandler SVC_Handler
${cmsis ? '' : String(freertos.tickSource ?? 'systick') === 'systick' ? '#define xPortSysTickHandler SysTick_Handler' : ''}

#define configUSE_PREEMPTION                     ${freertos.options?.usePreemption === 'Disabled' ? 0 : 1}
#define configUSE_IDLE_HOOK                      ${freertos.useIdleHook ? 1 : 0}
#define configUSE_TICK_HOOK                      ${freertos.useTickHook ? 1 : 0}
#define configCPU_CLOCK_HZ                       ${r.clock.sysclk}U
#define configPRIO_BITS                          4
#define configLIBRARY_LOWEST_INTERRUPT_PRIORITY  15
#define configLIBRARY_MAX_SYSCALL_INTERRUPT_PRIORITY 5
#define configKERNEL_INTERRUPT_PRIORITY          0xF0
#define configMAX_SYSCALL_INTERRUPT_PRIORITY     0x50
#define configUSE_TIME_SLICING                   1

#define configTICK_RATE_HZ                       ${freertos.tickRate}U
#define configMAX_PRIORITIES                     ${freertos.cmsisV2 ? 56 : freertos.maxPriorities}U
#define configMINIMAL_STACK_SIZE                 ${freertos.minimalStackSize}U
#define configMAX_TASK_NAME_LEN                  ${freertos.maxTaskNameLen}U
#define configUSE_16_BIT_TICKS                   ${freertos.options?.use16BitTicks === 'Enabled' ? 1 : 0}
#define configUSE_PORT_OPTIMISED_TASK_SELECTION  ${freertos.options?.usePortOptimisedTaskSelection === 'Enabled' ? 1 : 0}
#define configIDLE_SHOULD_YIELD                  1
#define configUSE_MUTEXES                        ${freertos.useMutexes ? 1 : 0}
#define configUSE_RECURSIVE_MUTEXES              ${freertos.useRecursiveMutexes ? 1 : 0}
#define configUSE_COUNTING_SEMAPHORES            ${freertos.useCountingSemaphores ? 1 : 0}
#define configUSE_TRACE_FACILITY                 1
#define configQUEUE_REGISTRY_SIZE                ${freertos.queueRegistrySize}U
#define configCHECK_FOR_STACK_OVERFLOW           ${freertos.options?.checkStackOverflowMode === 'Option2' ? 2 : freertos.options?.checkStackOverflowMode === 'Option1' ? 1 : 0}
#define configUSE_MALLOC_FAILED_HOOK             ${freertos.useMallocFailedHook ? 1 : 0}
#define configUSE_TIMERS                         ${cmsis || freertos.useTimers ? 1 : 0}
#define configTIMER_TASK_PRIORITY                ${freertos.options?.timerTaskPriority ?? 2}
#define configTIMER_QUEUE_LENGTH                 ${freertos.options?.timerQueueLength ?? 10}
#define configTIMER_TASK_STACK_DEPTH             ${freertos.options?.timerTaskStackDepth ?? freertos.minimalStackSize}U
#define configSUPPORT_STATIC_ALLOCATION          1
#define configKERNEL_PROVIDED_STATIC_MEMORY      1
#define configSUPPORT_DYNAMIC_ALLOCATION         1
#define configTOTAL_HEAP_SIZE                    ((size_t)${freertos.heapSize}U)
#define configUSE_CMSIS_RTOS_V2                  ${cmsis}
#define USE_CMSIS_RTOS_V2                        ${cmsis}
#define configUSE_APPLICATION_TASK_TAG           ${freertos.options?.useApplicationTaskTag === 'Enabled' ? 1 : 0}
#define configUSE_TICKLESS_IDLE                  ${freertos.options?.useTicklessIdle === 'User defined functionality enabled' ? 2 : freertos.options?.useTicklessIdle === 'Built in functionality enabled' ? 1 : 0}
#define configUSE_TASK_NOTIFICATIONS             ${freertos.options?.useTaskNotifications === 'Disabled' ? 0 : 1}
#define configENABLE_BACKWARD_COMPATIBILITY      ${freertos.options?.enableBackwardCompatibility === 'Disabled' ? 0 : 1}
#define configGENERATE_RUN_TIME_STATS            ${freertos.options?.generateRunTimeStats === 'Enabled' ? 1 : 0}
#define configUSE_STATS_FORMATTING_FUNCTIONS     ${freertos.options?.useStatsFormattingFunctions === 'Enabled' ? 1 : 0}
#define configUSE_CO_ROUTINES                    ${freertos.options?.useCoRoutines === 'Enabled' ? 1 : 0}
#define configMAX_CO_ROUTINE_PRIORITIES          ${freertos.options?.maxCoRoutinePriorities ?? 2}
#define configMESSAGE_BUFFER_LENGTH_TYPE         ${freertos.options?.messageBufferLengthType ?? 'size_t'}
#define configUSE_POSIX_ERRNO                    ${freertos.options?.usePosixErrno === 'Enabled' ? 1 : 0}
#define configUSE_NEWLIB_REENTRANT               ${freertos.options?.useNewlibReentrant === 'Enabled' ? 1 : 0}
${includeLines}
${(freertos.userConstants ?? []).filter((item) => item.name).map((item) => `#define ${item.name} ${item.value}`).join('\n')}

#endif /* FREERTOS_CONFIG_H */
`,
    });
  }

  const lvgl = r.file.middleware?.lvgl;
  if (lvgl?.enabled) {
    const options = { ...lvgl.options };
    if (lvgl.memKB) options.LV_MEM_SIZE ??= lvgl.memKB * 1024;
    if (lvgl.colorDepth && options.LV_COLOR_FORMAT_DEFAULT === undefined) {
      options.LV_COLOR_DEPTH ??= lvgl.colorDepth;
    }
    const fallback = `#ifndef LV_CONF_H
#define LV_CONF_H

#define LV_COLOR_DEPTH ${options.LV_COLOR_DEPTH ?? lvgl.colorDepth ?? 16}
#define LV_MEM_SIZE ${options.LV_MEM_SIZE ?? (lvgl.memKB ? lvgl.memKB * 1024 : 48 * 1024)}
#define LV_USE_LOG ${options.LV_USE_LOG === true ? 1 : 0}
#define LV_USE_ASSERT_NULL ${options.LV_USE_ASSERT_NULL === false ? 0 : 1}
#define LV_USE_ASSERT_MALLOC ${options.LV_USE_ASSERT_MALLOC === false ? 0 : 1}

#endif /* LV_CONF_H */
`;
    const content = extras.lvglTemplate ? renderLvglConf(extras.lvglTemplate, options) : fallback;
    files.push({
      path: 'Core/Inc/lv_conf.h',
      ownership: 'generated',
      content: `/* HiCode generated file: Core/Inc/lv_conf.h — from lv_conf_template.h of ${lvgl.version} */\n${content}`,
    });
  }

  for (const file of files) {
    if (!/^Core\/(Inc|Src)\//.test(file.path) || !/\.(c|h)$/.test(file.path)) continue;
    if (file.path === 'Core/Src/freertos.c') continue;
    if (file.path.endsWith('.h')) continue;
    if (file.content.includes('USER CODE BEGIN Extra')) continue;
    const block = '\n/* USER CODE BEGIN Extra */\n/* USER CODE END Extra */\n';
    if (file.path.endsWith('.h')) {
      const end = file.content.lastIndexOf('#endif');
      file.content = end >= 0
        ? file.content.slice(0, end) + block + file.content.slice(end)
        : file.content + block;
    } else {
      file.content += block;
    }
  }
  // Centralize peripheral clock enables: each clock source is enabled exactly once,
  // before any peripheral initialization. This removes duplicates such as AFIO/GPIOA.
  const clockCalls = new Set<string>();
  const clockPattern = /^[ \t]*(RCC_[A-Z0-9]+PeriphClockCmd\([^;]+?,\s*ENABLE\);)[ \t]*\r?\n?/gm;
  for (const file of files) {
    if (!file.path.startsWith('Core/Src/')) continue;
    // F1 needs backup-domain and MCO GPIO clocks before STL_Clock_Init runs.
    if (model.family === 'STM32F1' && file.path === 'Core/Src/stl_system_config.c') continue;
    file.content = file.content.replace(clockPattern, (_match, call: string) => {
      clockCalls.add(call.replace(/\s+/g, ' ').replace(/\s*,\s*/g, ', ').trim());
      return '';
    });
  }
  const systemSource = files.find((file) => file.path === 'Core/Src/stl_system_config.c');
  const systemHeader = files.find((file) => file.path === 'Core/Inc/stl_system_config.h');
  if (systemSource && systemHeader) {
    // SPI3 and other AF-only projects may have no standalone GPIO module.
    if (model.debugRemap) clockCalls.add('RCC_APB2PeriphClockCmd(RCC_APB2Periph_AFIO, ENABLE);');
    const calls = [...clockCalls].sort();
    if (model.debugRemap) calls.push(`GPIO_PinRemapConfig(${model.debugRemap}, ENABLE);`);
    const body = calls.map((call) => `    ${call}`).join('\n');
    systemSource.content += `\nvoid STL_Clock_Init(void)\n{\n${body}\n}\n`;
    systemHeader.content = systemHeader.content.replace(
      'void STL_System_Init(void);',
      'void STL_System_Init(void);\nvoid STL_Clock_Init(void);',
    );
    const main = files.find((file) => file.path === 'Core/Src/main.c');
    if (main && main.content.includes('STL_System_Init();')) {
      main.content = main.content.replace(
        'STL_System_Init();',
        'STL_System_Init();\n    STL_Clock_Init();',
      );
    }
  }

  if (model.usb && model.usb.instance === 'USB_OTG_HS' && !r.device.family.startsWith('STM32F1')) {
    for (const file of renderF4UsbHs(r)) files.push({ path: file.path, ownership: 'generated', content: file.content });
  } else if (model.usb && model.usb.instance === 'USB_OTG_FS' && !r.device.family.startsWith('STM32F1')) {
    const usb = model.usb;
    const role = String(usb.params.usbRole ?? 'device');
    const host = role === 'host';
    const usbConf = `/* HiCode generated STM32F4 USB OTG configuration */
#ifndef __USB_CONF__H__
#define __USB_CONF__H__

#include "stm32f4xx.h"

#define USE_USB_OTG_FS
${host ? '#define USE_HOST_MODE' : '#define USE_DEVICE_MODE'}
#define USB_OTG_FS_CORE
#define USB_OTG_MAX_EP0_SIZE 64
#define RX_FIFO_FS_SIZE 128
#define TXH_NP_FS_FIFOSIZ 128
#define TXH_P_FS_FIFOSIZ 128
#define TX0_FIFO_FS_SIZE 64
#define TX1_FIFO_FS_SIZE 128
#define TX2_FIFO_FS_SIZE 0
#define TX3_FIFO_FS_SIZE 0

#ifndef __ALIGN_BEGIN
#define __ALIGN_BEGIN
#endif
#ifndef __ALIGN_END
#define __ALIGN_END __attribute__((aligned(4)))
#endif
#if defined(__GNUC__)
#ifndef __packed
#define __packed __attribute__((packed))
#endif
#endif

#endif
`;
    const bsp = `/* HiCode generated STM32F4 USB OTG board support */
#include "stm32f4xx.h"
#include "usb_bsp.h"
#include "usb_core.h"

void USB_OTG_BSP_Init(USB_OTG_CORE_HANDLE *pdev)
{
    GPIO_InitTypeDef gpio;
    (void)pdev;

    RCC_AHB1PeriphClockCmd(RCC_AHB1Periph_GPIOA, ENABLE);
    RCC_AHB2PeriphClockCmd(RCC_AHB2Periph_OTG_FS, ENABLE);

    GPIO_PinAFConfig(GPIOA, GPIO_PinSource11, GPIO_AF_OTG1_FS);
    GPIO_PinAFConfig(GPIOA, GPIO_PinSource12, GPIO_AF_OTG1_FS);
    gpio.GPIO_Pin = GPIO_Pin_11 | GPIO_Pin_12;
    gpio.GPIO_Mode = GPIO_Mode_AF;
    gpio.GPIO_Speed = GPIO_Speed_100MHz;
    gpio.GPIO_OType = GPIO_OType_PP;
    gpio.GPIO_PuPd = GPIO_PuPd_NOPULL;
    GPIO_Init(GPIOA, &gpio);
${host ? `
    gpio.GPIO_Pin = GPIO_Pin_9;
    gpio.GPIO_Mode = GPIO_Mode_OUT;
    gpio.GPIO_Speed = GPIO_Speed_100MHz;
    gpio.GPIO_OType = GPIO_OType_PP;
    gpio.GPIO_PuPd = GPIO_PuPd_NOPULL;
    GPIO_Init(GPIOA, &gpio);` : ''}
}

void USB_OTG_BSP_EnableInterrupt(USB_OTG_CORE_HANDLE *pdev)
{
    NVIC_InitTypeDef nvic;
    (void)pdev;
    nvic.NVIC_IRQChannel = OTG_FS_IRQn;
    nvic.NVIC_IRQChannelPreemptionPriority = 2;
    nvic.NVIC_IRQChannelSubPriority = 0;
    nvic.NVIC_IRQChannelCmd = ENABLE;
    NVIC_Init(&nvic);
}

void USB_OTG_BSP_DriveVBUS(USB_OTG_CORE_HANDLE *pdev, uint8_t state)
{
    (void)pdev;
    if (state) GPIO_SetBits(GPIOA, GPIO_Pin_9);
    else GPIO_ResetBits(GPIOA, GPIO_Pin_9);
}

void USB_OTG_BSP_ConfigVBUS(USB_OTG_CORE_HANDLE *pdev) { (void)pdev; }
void USB_OTG_BSP_uDelay(const uint32_t usec)
{
    volatile uint32_t count = usec * (SystemCoreClock / 1000000U);
    while (count-- > 0U) {}
}
void USB_OTG_BSP_mDelay(const uint32_t msec) { USB_OTG_BSP_uDelay(msec * 1000U); }
`;
    const init = host ? `/* HiCode generated STM32F4 USB host initialization */
#include "stm32f4xx.h"
#include "usbh_core.h"
#include "usbh_hid_core.h"
#include "usbh_usr.h"
#include "usb_bsp.h"
#include "stl_usb.h"

USB_OTG_CORE_HANDLE USB_OTG_Core_dev;
USBH_HOST USB_Host;

void STL_USB_Init(void)
{
    USB_OTG_BSP_Init(&USB_OTG_Core_dev);
    USBH_Init(&USB_OTG_Core_dev, USB_OTG_FS_CORE_ID, &USB_Host, &HID_cb, &USR_Callbacks);
}

void STL_USB_Process(void)
{
    USBH_Process(&USB_OTG_Core_dev, &USB_Host);
}
` : `/* HiCode generated STM32F4 USB device initialization */
#include "stm32f4xx.h"
#include "usb_core.h"
#include "usbd_core.h"
#include "usbd_hid_core.h"
#include "usbd_desc.h"
#include "usbd_usr.h"
#include "usb_bsp.h"
#include "stl_usb.h"

USB_OTG_CORE_HANDLE USB_OTG_dev;

void STL_USB_Init(void)
{
    USB_OTG_BSP_Init(&USB_OTG_dev);
    USBD_Init(&USB_OTG_dev, USB_OTG_FS_CORE_ID, &USR_desc, &USBD_HID_cb, &USR_cb);
}
`;
    const irq = host ? `/* HiCode generated STM32F4 USB host interrupt handler */
#include "stm32f4xx.h"
#include "usb_core.h"
#include "usb_hcd_int.h"
#include "stl_usb.h"

extern USB_OTG_CORE_HANDLE USB_OTG_Core_dev;

void OTG_FS_IRQHandler(void)
{
    USBH_OTG_ISR_Handler(&USB_OTG_Core_dev);
}
` : `/* HiCode generated STM32F4 USB device interrupt handler */
#include "stm32f4xx.h"
#include "usb_core.h"
#include "usbd_core.h"
#include "usb_dcd_int.h"
#include "stl_usb.h"

extern USB_OTG_CORE_HANDLE USB_OTG_dev;

void OTG_FS_IRQHandler(void)
{
    USBD_OTG_ISR_Handler(&USB_OTG_dev);
}
`;
    files.push(
      { path: 'Core/Inc/usb_conf.h', ownership: 'generated', content: usbConf },
      { path: 'Core/Inc/lcd_log.h', ownership: 'generated', content: '/* HiCode generated LCD log stubs */\n#ifndef LCD_LOG_H\n#define LCD_LOG_H\n#define LCD_LOG_Init() ((void)0)\n#define LCD_LOG_SetHeader(v) ((void)(v))\n#define LCD_LOG_SetFooter(v) ((void)(v))\n#define LCD_UsrLog(...) ((void)0)\n#define LCD_ErrLog(...) ((void)0)\n#endif\n' },
      { path: 'Core/Src/usb_bsp.c', ownership: 'generated', content: bsp },
      { path: 'Core/Src/stl_usb.c', ownership: 'generated', content: init },
      { path: 'Core/Src/stl_usb_irq.c', ownership: 'generated', content: irq },
      { path: 'Core/Inc/stl_usb.h', ownership: 'generated', content: host
        ? '/* HiCode generated USB initialization */\n#ifndef STL_USB_H\n#define STL_USB_H\n\nvoid STL_USB_Init(void);\nvoid STL_USB_Process(void);\n\n#endif\n'
        : '/* HiCode generated USB initialization */\n#ifndef STL_USB_H\n#define STL_USB_H\n\nvoid STL_USB_Init(void);\n\n#endif\n' },
    );
    if (host) {
      files.push(
        { path: 'Core/Inc/usbh_conf.h', ownership: 'generated', content: renderUsbStatic('usbh_conf.h', r.templatesRoot, 'usb_host') },
        { path: 'Core/Inc/usbh_usr.h', ownership: 'generated', content: renderUsbStatic('usbh_usr.h', r.templatesRoot, 'usb_host') },
        { path: 'Core/Inc/usbh_usr_lcd.h', ownership: 'generated', content: renderUsbStatic('usbh_usr_lcd.h', r.templatesRoot, 'usb_host') },
        { path: 'Core/Src/usbh_usr.c', ownership: 'generated', content: `/* HiCode generated USB host callbacks */
#include "usbh_usr.h"

static void STL_HOST_Init(void) {}
static void STL_HOST_DeInit(void) {}
static void STL_HOST_Attached(void) {}
static void STL_HOST_Reset(void) {}
static void STL_HOST_Disconnected(void) {}
static void STL_HOST_OverCurrent(void) {}
static void STL_HOST_Speed(uint8_t speed) { (void)speed; }
static void STL_HOST_Desc(void *desc) { (void)desc; }
static void STL_HOST_Address(void) {}
static void STL_HOST_Config(USBH_CfgDesc_TypeDef *cfg, USBH_InterfaceDesc_TypeDef *itf, USBH_EpDesc_TypeDef *ep)
{
    (void)cfg; (void)itf; (void)ep;
}
static void STL_HOST_Manufacturer(void *value) { (void)value; }
static void STL_HOST_Product(void *value) { (void)value; }
static void STL_HOST_Serial(void *value) { (void)value; }
static void STL_HOST_EnumDone(void) {}
static USBH_USR_Status STL_HOST_Input(void) { return USBH_USR_NO_RESP; }
static int STL_HOST_App(void) { return 0; }
static void STL_HOST_NotSupported(void) {}
static void STL_HOST_Error(void) {}

USBH_Usr_cb_TypeDef USR_Callbacks = {
    STL_HOST_Init, STL_HOST_DeInit, STL_HOST_Attached, STL_HOST_Reset, STL_HOST_Disconnected,
    STL_HOST_OverCurrent, STL_HOST_Speed, STL_HOST_Desc, STL_HOST_Address, STL_HOST_Config,
    STL_HOST_Manufacturer, STL_HOST_Product, STL_HOST_Serial, STL_HOST_EnumDone,
    STL_HOST_Input, STL_HOST_App, STL_HOST_NotSupported, STL_HOST_Error,
};
` },
      );
    } else {
      const desc = '#include "usb_conf.h"\n' + renderUsbStatic('usbd_desc.c', r.templatesRoot, 'usb_otg')
        .replace(/#define USBD_VID\s+.*/, `#define USBD_VID                     ${String(usb.params.vid ?? '0x0483')}`)
        .replace(/#define USBD_PID\s+.*/, `#define USBD_PID                     ${String(usb.params.pid ?? '0x5710')}`)
        .replace(/#define USBD_MANUFACTURER_STRING\s+.*/, `#define USBD_MANUFACTURER_STRING      "${String(usb.params.manufacturer ?? 'STMicroelectronics')}"`)
        .replace(/#define USBD_PRODUCT_FS_STRING\s+.*/, `#define USBD_PRODUCT_FS_STRING             "${String(usb.params.product ?? 'HiCode USB OTG Device')}"`)
        .replace(/#define USBD_PRODUCT_HS_STRING\s+.*/, `#define USBD_PRODUCT_HS_STRING             "${String(usb.params.product ?? 'HiCode USB OTG Device')}"`);
      files.push(
        { path: 'Core/Inc/usbd_conf.h', ownership: 'generated', content: renderUsbStatic('usbd_conf.h', r.templatesRoot, 'usb_otg') },
        { path: 'Core/Inc/usbd_desc.h', ownership: 'generated', content: renderUsbStatic('usbd_desc.h', r.templatesRoot, 'usb_otg') },
        { path: 'Core/Src/usbd_desc.c', ownership: 'generated', content: desc },
        { path: 'Core/Src/usbd_usr.c', ownership: 'generated', content: `/* HiCode generated USB device callbacks */
#include "usbd_usr.h"
static void STL_USBD_Init(void) {}
static void STL_USBD_Reset(uint8_t speed) { (void)speed; }
static void STL_USBD_Configured(void) {}
static void STL_USBD_Suspended(void) {}
static void STL_USBD_Resumed(void) {}
static void STL_USBD_Connected(void) {}
static void STL_USBD_Disconnected(void) {}
USBD_Usr_cb_TypeDef USR_cb = { STL_USBD_Init, STL_USBD_Reset, STL_USBD_Configured, STL_USBD_Suspended, STL_USBD_Resumed, STL_USBD_Connected, STL_USBD_Disconnected };
` },
      );
    }
  } else if (model.usb && model.usb.instance === 'USB_OTG_FS' && (model.usb.params.usbRole === 'host' || model.usb.params.usbRole === 'otg')) {
    const usb = model.usb;
    const usbConf = `/* HiCode generated USB host configuration */
#ifndef __USB_CONF__H__
#define __USB_CONF__H__

#include "stm32f10x.h"

#define USE_USB_OTG_FS
#define USE_DEVICE_MODE
#define USE_HOST_MODE
#define USE_OTG_MODE
#define USB_OTG_FS_CORE
#define USB_OTG_MAX_EP0_SIZE 64
#define RX_FIFO_FS_SIZE 128
#define TXH_NP_FS_FIFOSIZ 128
#define TXH_P_FS_FIFOSIZ 128
#define TX0_FIFO_FS_SIZE 64
#define TX1_FIFO_FS_SIZE 128
#define TX2_FIFO_FS_SIZE 0
#define TX3_FIFO_FS_SIZE 0

#if defined(__CC_ARM)
#define __ALIGN_BEGIN __align(4)
#define __ALIGN_END
#elif defined(__GNUC__)
#define __ALIGN_BEGIN
#define __ALIGN_END __attribute__((aligned(4)))
#define __packed __attribute__((packed))
#endif

#endif
`;
    const bsp = `/* HiCode generated USB host board support */
#include "stm32f10x.h"
#include "usb_bsp.h"

void USB_OTG_BSP_Init(USB_OTG_CORE_HANDLE *pdev)
{
    GPIO_InitTypeDef gpio;
    (void)pdev;

    RCC_AHBPeriphClockCmd(RCC_AHBPeriph_OTG_FS, ENABLE);
    RCC_APB2PeriphClockCmd(RCC_APB2Periph_GPIOA, ENABLE);

    gpio.GPIO_Pin = GPIO_Pin_11 | GPIO_Pin_12;
    gpio.GPIO_Speed = GPIO_Speed_50MHz;
    gpio.GPIO_Mode = GPIO_Mode_AF_PP;
    GPIO_Init(GPIOA, &gpio);

    gpio.GPIO_Pin = GPIO_Pin_9;
    gpio.GPIO_Mode = GPIO_Mode_Out_PP;
    GPIO_Init(GPIOA, &gpio);
    GPIO_ResetBits(GPIOA, GPIO_Pin_9);
}

void USB_OTG_BSP_EnableInterrupt(USB_OTG_CORE_HANDLE *pdev)
{
    NVIC_InitTypeDef nvic;
    (void)pdev;
    nvic.NVIC_IRQChannel = OTG_FS_IRQn;
    nvic.NVIC_IRQChannelPreemptionPriority = 1;
    nvic.NVIC_IRQChannelSubPriority = 0;
    nvic.NVIC_IRQChannelCmd = ENABLE;
    NVIC_Init(&nvic);
    nvic.NVIC_IRQChannel = OTG_FS_WKUP_IRQn;
    nvic.NVIC_IRQChannelPreemptionPriority = 2;
    NVIC_Init(&nvic);
}

void USB_OTG_BSP_DriveVBUS(USB_OTG_CORE_HANDLE *pdev, uint8_t state)
{
    (void)pdev;
    if (state) GPIO_SetBits(GPIOA, GPIO_Pin_9);
    else GPIO_ResetBits(GPIOA, GPIO_Pin_9);
}

void USB_OTG_BSP_ConfigVBUS(USB_OTG_CORE_HANDLE *pdev)
{
    (void)pdev;
}

void USB_OTG_BSP_uDelay(const uint32_t usec)
{
    volatile uint32_t count = usec * (SystemCoreClock / 1000000U);
    while (count-- > 0U) {
    }
}

void USB_OTG_BSP_mDelay(const uint32_t msec)
{
    USB_OTG_BSP_uDelay(msec * 1000U);
}

void USB_OTG_BSP_Suspend(USB_OTG_CORE_HANDLE *pdev) { (void)pdev; }
void USB_OTG_BSP_Resume(USB_OTG_CORE_HANDLE *pdev) { (void)pdev; }
`;
    const usr = `/* HiCode generated USB host callbacks */
#include "usbh_usr.h"

static void STL_HOST_Init(void) {}
static void STL_HOST_DeInit(void) {}
static void STL_HOST_Attached(void) {}
static void STL_HOST_Reset(void) {}
static void STL_HOST_Disconnected(void) {}
static void STL_HOST_OverCurrent(void) {}
static void STL_HOST_Speed(uint8_t speed) { (void)speed; }
static void STL_HOST_DeviceDesc(void *desc) { (void)desc; }
static void STL_HOST_Address(void) {}
static void STL_HOST_Config(USBH_CfgDesc_TypeDef *cfg, USBH_InterfaceDesc_TypeDef *itf, USBH_EpDesc_TypeDef *ep)
{
    (void)cfg; (void)itf; (void)ep;
}
static void STL_HOST_Manufacturer(void *value) { (void)value; }
static void STL_HOST_Product(void *value) { (void)value; }
static void STL_HOST_Serial(void *value) { (void)value; }
static void STL_HOST_EnumDone(void) {}
static USBH_USR_Status STL_HOST_Input(void) { return USBH_USR_NO_RESP; }
static int STL_HOST_App(void) { return 0; }
static void STL_HOST_NotSupported(void) {}
static void STL_HOST_Error(void) {}

USBH_Usr_cb_TypeDef USR_Callbacks = {
    STL_HOST_Init,
    STL_HOST_DeInit,
    STL_HOST_Attached,
    STL_HOST_Reset,
    STL_HOST_Disconnected,
    STL_HOST_OverCurrent,
    STL_HOST_Speed,
    STL_HOST_DeviceDesc,
    STL_HOST_Address,
    STL_HOST_Config,
    STL_HOST_Manufacturer,
    STL_HOST_Product,
    STL_HOST_Serial,
    STL_HOST_EnumDone,
    STL_HOST_Input,
    STL_HOST_App,
    STL_HOST_NotSupported,
    STL_HOST_Error,
};
`;
    const init = `/* HiCode generated USB host initialization */
#include "stm32f10x.h"
#include "usb_core.h"
#include "usbh_core.h"
#include "usbh_hid_core.h"
#include "usbh_usr.h"
#include "usb_bsp.h"
#include "stl_usb.h"

USB_OTG_CORE_HANDLE USB_OTG_Core_dev;
USBH_HOST USB_Host;

void STL_USB_Init(void)
{
    USB_OTG_BSP_Init(&USB_OTG_Core_dev);
    USBH_Init(&USB_OTG_Core_dev, USB_OTG_FS_CORE_ID, &USB_Host, &HID_cb, &USR_Callbacks);
}

void STL_USB_Process(void)
{
    USBH_Process(&USB_OTG_Core_dev, &USB_Host);
}
`;
    const irq = `/* HiCode generated USB host interrupt handler */
#include "usb_core.h"
#include "usb_hcd_int.h"
#include "stl_usb.h"

extern USB_OTG_CORE_HANDLE USB_OTG_Core_dev;

void OTG_FS_IRQHandler(void)
{
    USBH_OTG_ISR_Handler(&USB_OTG_Core_dev);
}

void OTG_FS_WKUP_IRQHandler(void)
{
    EXTI_ClearITPendingBit(EXTI_Line18);
}
`;
    files.push(
      { path: 'Core/Inc/usb_conf.h', ownership: 'generated', content: usbConf },
      { path: 'Core/Inc/usbh_conf.h', ownership: 'generated', content: renderUsbStatic('usbh_conf.h', r.templatesRoot, 'usb_host') },
      { path: 'Core/Inc/usbh_usr.h', ownership: 'generated', content: renderUsbStatic('usbh_usr.h', r.templatesRoot, 'usb_host') },
      { path: 'Core/Inc/usbh_usr_lcd.h', ownership: 'generated', content: renderUsbStatic('usbh_usr_lcd.h', r.templatesRoot, 'usb_host') },
      { path: 'Core/Inc/lcd_log.h', ownership: 'generated', content: '/* HiCode generated LCD log stubs */\n#ifndef __LCD_LOG_H\n#define __LCD_LOG_H\n#define LCD_LOG_Init() ((void)0)\n#define LCD_LOG_SetHeader(value) ((void)(value))\n#define LCD_LOG_SetFooter(value) ((void)(value))\n#define LCD_UsrLog(...) ((void)0)\n#define LCD_ErrLog(...) ((void)0)\n#define LED1 0\n#define STM_EVAL_LEDInit(...) ((void)0)\n#define STM_EVAL_LEDOn(...) ((void)0)\n#define STM_EVAL_LEDOff(...) ((void)0)\n#define STM_EVAL_LEDToggle(...) ((void)0)\n#endif\n' },
      { path: 'Core/Src/usb_bsp.c', ownership: 'generated', content: bsp },
      { path: 'Core/Src/usbh_usr.c', ownership: 'generated', content: usr },
      { path: 'Core/Inc/stl_usb.h', ownership: 'generated', content: '/* HiCode generated USB initialization */\n#ifndef STL_USB_H\n#define STL_USB_H\nvoid STL_USB_Init(void);\nvoid STL_USB_Process(void);\n#endif\n' },
      { path: 'Core/Src/stl_usb.c', ownership: 'generated', content: init },
      { path: 'Core/Src/stl_usb_irq.c', ownership: 'generated', content: irq },
    );
  }

  if (r.device.family.startsWith('STM32F1') && model.usb && model.usb.instance === 'USB_OTG_FS' && model.usb.params.usbRole !== 'host') {
    const usb = model.usb;
    const desc = renderUsbStatic('usbd_desc.c', r.templatesRoot, 'usb_otg')
      .replace(/#define USBD_VID\s+.*/, `#define USBD_VID                     ${String(usb.params.vid ?? '0x0483')}`)
      .replace(/#define USBD_PID\s+.*/, `#define USBD_PID                     ${String(usb.params.pid ?? '0x5710')}`)
      .replace(/#define USBD_MANUFACTURER_STRING\s+.*/, `#define USBD_MANUFACTURER_STRING      "${String(usb.params.manufacturer ?? 'STMicroelectronics')}"`)
      .replace(/#define USBD_PRODUCT_FS_STRING\s+.*/, `#define USBD_PRODUCT_FS_STRING        "${String(usb.params.product ?? 'HiCode USB OTG Device')}"`)
      .replace(/#define USBD_PRODUCT_HS_STRING\s+.*/, `#define USBD_PRODUCT_HS_STRING        "${String(usb.params.product ?? 'HiCode USB OTG Device')}"`);
    const usbConf = `/* HiCode generated USB OTG configuration */
#ifndef __USB_CONF__H__
#define __USB_CONF__H__

#include "stm32f10x.h"

#define USE_USB_OTG_FS
#define USE_DEVICE_MODE
#define USE_HOST_MODE
#define USE_OTG_MODE
#define USB_OTG_FS_CORE
#define USE_STM3210C_EVAL
#define USB_OTG_MAX_EP0_SIZE 64
#define USB_OTG_FS_LOW_PWR_MGMT_SUPPORT
#define RX_FIFO_FS_SIZE 128
#define TX0_FIFO_FS_SIZE 64
#define TX1_FIFO_FS_SIZE 128
#define TX2_FIFO_FS_SIZE 0
#define TX3_FIFO_FS_SIZE 0
#define TXH_NP_FS_FIFOSIZ 128
#define TXH_P_FS_FIFOSIZ 128
#define RX_FIFO_HS_SIZE 512
#define TX0_FIFO_HS_SIZE 128
#define TX1_FIFO_HS_SIZE 372
#define TXH_NP_HS_FIFOSIZ 128
#define TXH_P_HS_FIFOSIZ 128

#if defined(__CC_ARM)
#define __ALIGN_BEGIN __align(4)
#define __ALIGN_END
#elif defined(__GNUC__)
#define __ALIGN_BEGIN
#define __ALIGN_END __attribute__((aligned(4)))
#define __packed __attribute__((packed))
#endif

#endif
`;
    const bsp = `/* HiCode generated USB OTG board support */
#include "stm32f10x.h"
#include "usb_bsp.h"

void USB_OTG_BSP_Init(USB_OTG_CORE_HANDLE *pdev)
{
    GPIO_InitTypeDef gpio;
    (void)pdev;

    RCC_AHBPeriphClockCmd(RCC_AHBPeriph_OTG_FS, ENABLE);
    RCC_APB2PeriphClockCmd(RCC_APB2Periph_GPIOA, ENABLE);

    gpio.GPIO_Pin = GPIO_Pin_11 | GPIO_Pin_12;
    gpio.GPIO_Speed = GPIO_Speed_50MHz;
    gpio.GPIO_Mode = GPIO_Mode_AF_PP;
    GPIO_Init(GPIOA, &gpio);
}

void USB_OTG_BSP_EnableInterrupt(USB_OTG_CORE_HANDLE *pdev)
{
    NVIC_InitTypeDef nvic;
    (void)pdev;

    nvic.NVIC_IRQChannel = OTG_FS_IRQn;
    nvic.NVIC_IRQChannelPreemptionPriority = 1;
    nvic.NVIC_IRQChannelSubPriority = 0;
    nvic.NVIC_IRQChannelCmd = ENABLE;
    NVIC_Init(&nvic);
    nvic.NVIC_IRQChannel = OTG_FS_WKUP_IRQn;
    nvic.NVIC_IRQChannelPreemptionPriority = 2;
    NVIC_Init(&nvic);
}

void USB_OTG_BSP_DriveVBUS(USB_OTG_CORE_HANDLE *pdev, uint8_t state)
{
    (void)pdev;
    (void)state;
}

void USB_OTG_BSP_ConfigVBUS(USB_OTG_CORE_HANDLE *pdev)
{
    (void)pdev;
}

void USB_OTG_BSP_uDelay(const uint32_t usec)
{
    volatile uint32_t count = usec * (SystemCoreClock / 1000000U);
    while (count-- > 0U) {
    }
}

void USB_OTG_BSP_mDelay(const uint32_t msec)
{
    USB_OTG_BSP_uDelay(msec * 1000U);
}
`;
    const init = `/* HiCode generated USB OTG initialization */
#include "stm32f10x.h"
#include "usb_core.h"
#include "usbd_core.h"
#include "usbd_hid_core.h"
#include "usbd_desc.h"
#include "usbd_usr.h"
#include "stl_usb.h"

USB_OTG_CORE_HANDLE USB_OTG_dev;

void STL_USB_Init(void)
{
    USBD_Init(&USB_OTG_dev, USB_OTG_FS_CORE_ID, &USR_desc, &USBD_HID_cb, &USR_cb);
}
`;
    const irq = `/* HiCode generated USB OTG interrupt handler */
#include "usb_core.h"
#include "usbd_core.h"
#include "usb_bsp.h"
#include "usb_dcd_int.h"
#include "stl_usb.h"

extern USB_OTG_CORE_HANDLE USB_OTG_dev;

void OTG_FS_IRQHandler(void)
{
    USBD_OTG_ISR_Handler(&USB_OTG_dev);
}
`;
    files.push(
      { path: 'Core/Inc/usb_conf.h', ownership: 'generated', content: usbConf },
      { path: 'Core/Inc/lcd_log.h', ownership: 'generated', content: '/* HiCode generated LCD log stubs */\n#ifndef __LCD_LOG_H\n#define __LCD_LOG_H\n\n#define LCD_LOG_Init() ((void)0)\n#define LCD_LOG_SetHeader(value) ((void)(value))\n#define LCD_LOG_SetFooter(value) ((void)(value))\n#define LCD_UsrLog(...) ((void)0)\n#define LCD_ErrLog(...) ((void)0)\n#define LED1 0\n#define STM_EVAL_LEDInit(...) ((void)0)\n#define STM_EVAL_LEDOn(...) ((void)0)\n#define STM_EVAL_LEDOff(...) ((void)0)\n#define STM_EVAL_LEDToggle(...) ((void)0)\n\n#endif\n' },
      { path: 'Core/Inc/usbd_conf.h', ownership: 'generated', content: renderUsbStatic('usbd_conf.h', r.templatesRoot, 'usb_otg') },
      { path: 'Core/Inc/usbd_desc.h', ownership: 'generated', content: renderUsbStatic('usbd_desc.h', r.templatesRoot, 'usb_otg') },
      { path: 'Core/Src/usbd_desc.c', ownership: 'generated', content: desc },
      { path: 'Core/Src/usbd_usr.c', ownership: 'generated', content: '/* HiCode generated USB device user callbacks */\n#include "usbd_usr.h"\n\nstatic void STL_USBD_Init(void) {}\nstatic void STL_USBD_Reset(uint8_t speed) { (void)speed; }\nstatic void STL_USBD_Configured(void) {}\nstatic void STL_USBD_Suspended(void) {}\nstatic void STL_USBD_Resumed(void) {}\nstatic void STL_USBD_Connected(void) {}\nstatic void STL_USBD_Disconnected(void) {}\n\nUSBD_Usr_cb_TypeDef USR_cb = {\n    STL_USBD_Init,\n    STL_USBD_Reset,\n    STL_USBD_Configured,\n    STL_USBD_Suspended,\n    STL_USBD_Resumed,\n    STL_USBD_Connected,\n    STL_USBD_Disconnected,\n};\n' },
      { path: 'Core/Src/usb_bsp.c', ownership: 'generated', content: bsp },
      { path: 'Core/Inc/stl_usb.h', ownership: 'generated', content: '/* HiCode generated USB initialization */\n#ifndef STL_USB_H\n#define STL_USB_H\n\nvoid STL_USB_Init(void);\n\n#endif\n' },
      { path: 'Core/Src/stl_usb.c', ownership: 'generated', content: init },
      { path: 'Core/Src/stl_usb_irq.c', ownership: 'generated', content: irq },
    );
  }

  if (r.device.family.startsWith('STM32F1') && model.usb && model.usb.instance === 'USB_OTG_FS' && model.usb.params.usbRole === 'otg') {
    const bsp = `/* HiCode generated USB OTG dual-role board support */
#include "stm32f10x.h"
#include "usb_bsp.h"

void USB_OTG_BSP_Init(USB_OTG_CORE_HANDLE *pdev)
{
    GPIO_InitTypeDef gpio;
    (void)pdev;

    RCC_AHBPeriphClockCmd(RCC_AHBPeriph_OTG_FS, ENABLE);
    RCC_APB2PeriphClockCmd(RCC_APB2Periph_GPIOA, ENABLE);

    gpio.GPIO_Pin = GPIO_Pin_11 | GPIO_Pin_12;
    gpio.GPIO_Speed = GPIO_Speed_50MHz;
    gpio.GPIO_Mode = GPIO_Mode_AF_PP;
    GPIO_Init(GPIOA, &gpio);

    gpio.GPIO_Pin = GPIO_Pin_9;
    gpio.GPIO_Mode = GPIO_Mode_Out_PP;
    GPIO_Init(GPIOA, &gpio);
    GPIO_ResetBits(GPIOA, GPIO_Pin_9);

    gpio.GPIO_Pin = GPIO_Pin_10;
    gpio.GPIO_Mode = GPIO_Mode_IN_FLOATING;
    GPIO_Init(GPIOA, &gpio);
}

void USB_OTG_BSP_EnableInterrupt(USB_OTG_CORE_HANDLE *pdev)
{
    NVIC_InitTypeDef nvic;
    (void)pdev;
    nvic.NVIC_IRQChannel = OTG_FS_IRQn;
    nvic.NVIC_IRQChannelPreemptionPriority = 1;
    nvic.NVIC_IRQChannelSubPriority = 0;
    nvic.NVIC_IRQChannelCmd = ENABLE;
    NVIC_Init(&nvic);
    nvic.NVIC_IRQChannel = OTG_FS_WKUP_IRQn;
    nvic.NVIC_IRQChannelPreemptionPriority = 2;
    NVIC_Init(&nvic);
}

void USB_OTG_BSP_DriveVBUS(USB_OTG_CORE_HANDLE *pdev, uint8_t state)
{
    (void)pdev;
    if (state) GPIO_SetBits(GPIOA, GPIO_Pin_9);
    else GPIO_ResetBits(GPIOA, GPIO_Pin_9);
}

void USB_OTG_BSP_ConfigVBUS(USB_OTG_CORE_HANDLE *pdev) { (void)pdev; }
void USB_OTG_BSP_uDelay(const uint32_t usec)
{
    volatile uint32_t count = usec * (SystemCoreClock / 1000000U);
    while (count-- > 0U) {}
}
void USB_OTG_BSP_mDelay(const uint32_t msec) { USB_OTG_BSP_uDelay(msec * 1000U); }
void USB_OTG_BSP_Suspend(USB_OTG_CORE_HANDLE *pdev) { (void)pdev; }
void USB_OTG_BSP_Resume(USB_OTG_CORE_HANDLE *pdev) { (void)pdev; }
`;
    const init = `/* HiCode generated USB OTG dual-role initialization */
#include "stm32f10x.h"
#include "usb_core.h"
#include "usbd_core.h"
#include "usbd_desc.h"
#include "usbd_usr.h"
#include "usbh_core.h"
#include "usbh_usr.h"

extern USBD_Class_cb_TypeDef USBD_HID_cb;
extern USBH_Class_cb_TypeDef HID_cb;
#include "usb_bsp.h"
#include "stl_usb.h"

USB_OTG_CORE_HANDLE USB_OTG_dev;
USB_OTG_CORE_HANDLE USB_OTG_Core_dev;
USBH_HOST USB_Host;
uint8_t STL_USB_HostMode;

void STL_USB_Init(void)
{
    USB_OTG_BSP_Init(&USB_OTG_dev);
    STL_USB_HostMode = (GPIO_ReadInputDataBit(GPIOA, GPIO_Pin_10) == Bit_RESET) ? 1U : 0U;
    if (STL_USB_HostMode) {
        USBH_Init(&USB_OTG_Core_dev, USB_OTG_FS_CORE_ID, &USB_Host, &HID_cb, &USR_Callbacks);
    } else {
        USBD_Init(&USB_OTG_dev, USB_OTG_FS_CORE_ID, &USR_desc, &USBD_HID_cb, &USR_cb);
    }
}

void STL_USB_Process(void)
{
    uint8_t host_mode = (GPIO_ReadInputDataBit(GPIOA, GPIO_Pin_10) == Bit_RESET) ? 1U : 0U;
    if (host_mode != STL_USB_HostMode) {
        STL_USB_HostMode = host_mode;
        if (host_mode) {
            USBH_Init(&USB_OTG_Core_dev, USB_OTG_FS_CORE_ID, &USB_Host, &HID_cb, &USR_Callbacks);
        } else {
            USBD_Init(&USB_OTG_dev, USB_OTG_FS_CORE_ID, &USR_desc, &USBD_HID_cb, &USR_cb);
        }
        return;
    }
    if (STL_USB_HostMode) {
        USBH_Process(&USB_OTG_Core_dev, &USB_Host);
    }
}
`;
    const irq = `/* HiCode generated USB OTG dual-role interrupt handler */
#include "usb_core.h"
#include "usb_dcd_int.h"
#include "usb_hcd_int.h"
#include "stl_usb.h"

extern USB_OTG_CORE_HANDLE USB_OTG_dev;
extern USB_OTG_CORE_HANDLE USB_OTG_Core_dev;
extern uint8_t STL_USB_HostMode;

void OTG_FS_IRQHandler(void)
{
    if (STL_USB_HostMode) {
        USBH_OTG_ISR_Handler(&USB_OTG_Core_dev);
    } else {
        USBD_OTG_ISR_Handler(&USB_OTG_dev);
    }
}

void OTG_FS_WKUP_IRQHandler(void)
{
    EXTI_ClearITPendingBit(EXTI_Line18);
}
`;
    const header = '/* HiCode generated USB OTG dual-role header */\n#ifndef STL_USB_H\n#define STL_USB_H\nvoid STL_USB_Init(void);\nvoid STL_USB_Process(void);\n#endif\n';
    const paths = new Set(['Core/Src/usb_bsp.c', 'Core/Src/stl_usb.c', 'Core/Src/stl_usb_irq.c', 'Core/Inc/stl_usb.h']);
    for (let index = files.length - 1; index >= 0; index -= 1) if (paths.has(files[index]!.path)) files.splice(index, 1);
    files.push(
      { path: 'Core/Src/usb_bsp.c', ownership: 'generated', content: bsp },
      { path: 'Core/Inc/stl_usb.h', ownership: 'generated', content: header },
      { path: 'Core/Src/stl_usb.c', ownership: 'generated', content: init },
      { path: 'Core/Src/stl_usb_irq.c', ownership: 'generated', content: irq },
    );
  }

  for (const mod of model.extras) {
    if (!mod.source) continue;
    files.push(
      { path: 'Core/Inc/' + mod.name + '.h', ownership: 'generated',
        content: '#pragma once\nvoid STL_' + mod.id + '_Init(void);\n' },
      { path: 'Core/Src/' + mod.name + '.c', ownership: 'generated', content: mod.source },
    );
  }
  if (r.file.peripherals?.DMA2D?.mode) {
    files.push(
      { path: 'Core/Inc/stl_dma2d.h', ownership: 'generated', content: '/* HiCode generated DMA2D header */\n#ifndef STL_DMA2D_H\n#define STL_DMA2D_H\n\nvoid STL_DMA2D_Init(void);\n\n#endif\n' },
      { path: 'Core/Src/stl_dma2d.c', ownership: 'generated', content: renderF4Dma2d(r) },
    );
  }
  if (r.file.peripherals?.SAI1?.mode) {
    files.push(
      { path: 'Core/Inc/stl_sai.h', ownership: 'generated', content: '/* HiCode generated SAI header */\n#ifndef STL_SAI_H\n#define STL_SAI_H\n\nvoid STL_SAI1_Init(void);\n\n#endif\n' },
      { path: 'Core/Src/stl_sai.c', ownership: 'generated', content: renderF4Sai(r) },
    );
  }
  if (r.file.peripherals?.LTDC?.mode) {
    files.push(
      { path: 'Core/Inc/stl_ltdc.h', ownership: 'generated', content: '/* HiCode generated LTDC header */\n#ifndef STL_LTDC_H\n#define STL_LTDC_H\n\nvoid STL_LTDC_Init(void);\n\n#endif\n' },
      { path: 'Core/Src/stl_ltdc.c', ownership: 'generated', content: renderF4Ltdc(r) },
    );
  }

  if (r.file.peripherals?.DCMI?.mode) {
    files.push(
      { path: 'Core/Inc/stl_dcmi.h', ownership: 'generated', content: '/* HiCode generated DCMI header */\n#ifndef STL_DCMI_H\n#define STL_DCMI_H\n\nvoid STL_DCMI_Init(void);\n\n#endif\n' },
      { path: 'Core/Src/stl_dcmi.c', ownership: 'generated', content: renderF4Dcmi(r) },
    );
  }

  if (model.eth && !r.device.family.startsWith('STM32F1')) {
    const eth = renderF4Eth(r);
    files.push(
      { path: 'Core/Inc/stl_eth.h', ownership: 'generated', content: '/* HiCode generated Ethernet header */\n#ifndef STL_ETH_H\n#define STL_ETH_H\n\nvoid STL_ETH_Init(void);\n\n#endif\n' },
      { path: 'Core/Src/stl_eth.c', ownership: 'generated', content: eth.source },
      { path: 'Core/Src/stl_eth_irq.c', ownership: 'generated', content: eth.irq },
    );
  } else if (model.eth) {
    const p = model.eth.params;
    const mac = String(p.macAddress ?? '00:00:00:00:00:00').split(':').map((part) => Number.parseInt(part, 16) & 0xff);
    const auto = p.autoNegotiation !== false;
    const speed = String(p.speed ?? '100') === '10' ? 'ETH_Speed_10M' : 'ETH_Speed_100M';
    const duplex = String(p.duplex ?? 'full') === 'half' ? 'ETH_Mode_HalfDuplex' : 'ETH_Mode_FullDuplex';
    const phyAddress = Number(p.phyAddress ?? 1);
    const resetPin = String(p.phyResetPin ?? 'none');
    const resetMatch = /^P([A-G])(\d+)$/.exec(resetPin);
    const resetPort = resetMatch ? `GPIO${resetMatch[1]}` : 'GPIOA';
    const resetPinNumber = resetMatch ? Number(resetMatch[2]) : 0;
    const resetCode = !resetMatch ? '' : `    /* PHY reset: ${resetPin} */
    RCC_APB2PeriphClockCmd(RCC_APB2Periph_${resetPort}, ENABLE);
    gpio.GPIO_Pin = GPIO_Pin_${resetPinNumber};
    gpio.GPIO_Speed = GPIO_Speed_50MHz;
    gpio.GPIO_Mode = GPIO_Mode_Out_PP;
    GPIO_Init(${resetPort}, &gpio);
    GPIO_ResetBits(${resetPort}, GPIO_Pin_${resetPinNumber});
    for (volatile uint32_t delay = 0; delay < 500000U; ++delay) {}
    GPIO_SetBits(${resetPort}, GPIO_Pin_${resetPinNumber});
    for (volatile uint32_t delay = 0; delay < 500000U; ++delay) {}
`;
    const source = `/* HiCode generated Ethernet initialization */
#include "stm32f10x.h"
#include "stm32_eth.h"
#include "stl_eth.h"

void STL_ETH_Init(void)
{
    GPIO_InitTypeDef gpio;
    ETH_InitTypeDef eth;
    NVIC_InitTypeDef nvic;

    RCC_APB2PeriphClockCmd(RCC_APB2Periph_GPIOA | RCC_APB2Periph_GPIOB | RCC_APB2Periph_GPIOC, ENABLE);
    RCC_AHBPeriphClockCmd(RCC_AHBPeriph_ETH_MAC | RCC_AHBPeriph_ETH_MAC_Tx | RCC_AHBPeriph_ETH_MAC_Rx, ENABLE);

    gpio.GPIO_Pin = GPIO_Pin_1 | GPIO_Pin_7;
    gpio.GPIO_Speed = GPIO_Speed_50MHz;
    gpio.GPIO_Mode = GPIO_Mode_IN_FLOATING;
    GPIO_Init(GPIOA, &gpio);
    gpio.GPIO_Pin = GPIO_Pin_2;
    gpio.GPIO_Mode = GPIO_Mode_AF_PP;
    GPIO_Init(GPIOA, &gpio);

    gpio.GPIO_Pin = GPIO_Pin_1;
    gpio.GPIO_Mode = GPIO_Mode_AF_PP;
    GPIO_Init(GPIOC, &gpio);
    gpio.GPIO_Pin = GPIO_Pin_4 | GPIO_Pin_5;
    gpio.GPIO_Mode = GPIO_Mode_IN_FLOATING;
    GPIO_Init(GPIOC, &gpio);

    gpio.GPIO_Pin = GPIO_Pin_11 | GPIO_Pin_12 | GPIO_Pin_13;
    gpio.GPIO_Mode = GPIO_Mode_AF_PP;
    GPIO_Init(GPIOB, &gpio);
${resetCode}
    ETH_StructInit(&eth);
    eth.ETH_AutoNegotiation = ${auto ? 'ETH_AutoNegotiation_Enable' : 'ETH_AutoNegotiation_Disable'};
    eth.ETH_Speed = ${speed};
    eth.ETH_Mode = ${duplex};
    eth.ETH_ChecksumOffload = ETH_ChecksumOffload_Enable;
    ETH_Init(&eth, ${phyAddress});
    ETH_MACAddressConfig(ETH_MAC_Address0, (uint8_t[]){${mac.join(', ')}});
    ETH_Start();

    nvic.NVIC_IRQChannel = ETH_IRQn;
    nvic.NVIC_IRQChannelPreemptionPriority = 1;
    nvic.NVIC_IRQChannelSubPriority = 0;
    nvic.NVIC_IRQChannelCmd = ENABLE;
    NVIC_Init(&nvic);
}
`;
    files.push(
      { path: 'Core/Inc/stl_eth.h', ownership: 'generated', content: '/* HiCode generated Ethernet header */\n#ifndef STL_ETH_H\n#define STL_ETH_H\nvoid STL_ETH_Init(void);\n#endif\n' },
      { path: 'Core/Src/stl_eth.c', ownership: 'generated', content: source },
      { path: 'Core/Src/stl_eth_irq.c', ownership: 'generated', content: '/* HiCode generated Ethernet interrupt handler */\n#include "stm32f10x.h"\n#include "stm32_eth.h"\n\nvoid ETH_IRQHandler(void)\n{\n    ETH_DMAClearITPendingBit(ETH_DMA_IT_R | ETH_DMA_IT_T);\n}\n' },
    );
  }

  if (model.usb && model.usb.instance === 'USB') {
    const usb = model.usb;
    const isOtg = false;
    const options = {
      vid: String(usb.params.vid ?? '0x0483'),
      pid: String(usb.params.pid ?? '0x5710'),
      manufacturer: String(usb.params.manufacturer ?? 'STMicroelectronics'),
      product: String(usb.params.product ?? 'HiCode HID Device'),
      serial: '000000000001',
      maxPower: Number(usb.params.maxPower ?? 100),
    };
    const descriptors = renderUsbDescriptors(options);
    const usbInit = isOtg
      ? '/* HiCode generated USB OTG initialization */\n#include "stm32f10x.h"\n#include "misc.h"\n#include "usb_lib.h"\n#include "hw_config.h"\n#include "stl_usb.h"\n\nvoid STL_USB_Init(void)\n{\n    GPIO_InitTypeDef gpio;\n    NVIC_InitTypeDef nvic;\n\n    RCC_APB2PeriphClockCmd(RCC_APB2Periph_GPIOA, ENABLE);\n    RCC_AHBPeriphClockCmd(RCC_AHBPeriph_OTG_FS, ENABLE);\n    gpio.GPIO_Pin = GPIO_Pin_11 | GPIO_Pin_12;\n    gpio.GPIO_Speed = GPIO_Speed_50MHz;\n    gpio.GPIO_Mode = GPIO_Mode_AF_PP;\n    GPIO_Init(GPIOA, &gpio);\n\n    Set_USBClock();\n    USB_Init();\n\n    nvic.NVIC_IRQChannel = OTG_FS_IRQn;\n    nvic.NVIC_IRQChannelPreemptionPriority = 1;\n    nvic.NVIC_IRQChannelSubPriority = 0;\n    nvic.NVIC_IRQChannelCmd = ENABLE;\n    NVIC_Init(&nvic);\n    nvic.NVIC_IRQChannel = OTG_FS_WKUP_IRQn;\n    nvic.NVIC_IRQChannelPreemptionPriority = 2;\n    NVIC_Init(&nvic);\n}\n'
      : '/* HiCode generated USB initialization */\n#include "stm32f10x.h"\n#include "misc.h"\n#include "usb_lib.h"\n#include "hw_config.h"\n#include "stl_usb.h"\n\nvoid STL_USB_Init(void)\n{\n    GPIO_InitTypeDef gpio;\n    NVIC_InitTypeDef nvic;\n\n    RCC_APB2PeriphClockCmd(RCC_APB2Periph_GPIOA, ENABLE);\n    gpio.GPIO_Pin = GPIO_Pin_11 | GPIO_Pin_12;\n    gpio.GPIO_Speed = GPIO_Speed_50MHz;\n    gpio.GPIO_Mode = GPIO_Mode_AF_PP;\n    GPIO_Init(GPIOA, &gpio);\n\n    Set_USBClock();\n    USB_Init();\n\n    nvic.NVIC_IRQChannel = USB_LP_CAN1_RX0_IRQn;\n    nvic.NVIC_IRQChannelPreemptionPriority = 1;\n    nvic.NVIC_IRQChannelSubPriority = 0;\n    nvic.NVIC_IRQChannelCmd = ENABLE;\n    NVIC_Init(&nvic);\n    nvic.NVIC_IRQChannel = USB_HP_CAN1_TX_IRQn;\n    NVIC_Init(&nvic);\n    nvic.NVIC_IRQChannel = USBWakeUp_IRQn;\n    nvic.NVIC_IRQChannelPreemptionPriority = 2;\n    NVIC_Init(&nvic);\n}\n';
    const usbIrq = isOtg
      ? '/* HiCode generated USB OTG interrupt handler */\n#include "usb_lib.h"\n#include "usb_istr.h"\n\nvoid OTG_FS_IRQHandler(void)\n{\n    (void)STM32_PCD_OTG_ISR_Handler();\n}\n\nvoid OTG_FS_WKUP_IRQHandler(void)\n{\n    EXTI_ClearITPendingBit(EXTI_Line18);\n}\n'
      : '/* HiCode generated USB interrupt handlers */\n#include "usb_lib.h"\n#include "usb_istr.h"\n\nvoid USB_LP_CAN1_RX0_IRQHandler(void)\n{\n    USB_Istr();\n}\n\nvoid USB_HP_CAN1_TX_IRQHandler(void)\n{\n    USB_Istr();\n}\n\nvoid USBWakeUp_IRQHandler(void)\n{\n    EXTI_ClearITPendingBit(EXTI_Line18);\n}\n';
    const hwConfig = isOtg
      ? '/* HiCode generated USB OTG hardware configuration */\n#include "stm32f10x.h"\n#include "hw_config.h"\n\nvoid Set_System(void)\n{\n}\n\nvoid Set_USBClock(void)\n{\n    RCC_USBCLKConfig(RCC_USBCLKSource_PLLCLK_1Div5);\n    RCC_AHBPeriphClockCmd(RCC_AHBPeriph_OTG_FS, ENABLE);\n}\n\nvoid USB_Cable_Config(FunctionalState NewState)\n{\n    (void)NewState;\n}\n\nvoid Enter_LowPowerMode(void)\n{\n}\n\nvoid Leave_LowPowerMode(void)\n{\n}\n\nvoid Get_SerialNum(void)\n{\n}\n'
      : '/* HiCode generated USB hardware configuration */\n#include "stm32f10x.h"\n#include "hw_config.h"\n\nvoid Set_System(void)\n{\n}\n\nvoid Set_USBClock(void)\n{\n    RCC_USBCLKConfig(RCC_USBCLKSource_PLLCLK_1Div5);\n    RCC_APB1PeriphClockCmd(RCC_APB1Periph_USB, ENABLE);\n}\n\nvoid USB_Cable_Config(FunctionalState NewState)\n{\n    (void)NewState;\n}\n\nvoid Enter_LowPowerMode(void)\n{\n}\n\nvoid Leave_LowPowerMode(void)\n{\n}\n\nvoid Get_SerialNum(void)\n{\n}\n';
    files.push(
      { path: 'Core/Inc/usb_desc.h', ownership: 'generated', content: descriptors.header },
      { path: 'Core/Src/usb_desc.c', ownership: 'generated', content: descriptors.source },
      { path: 'Core/Inc/usb_conf.h', ownership: 'generated', content: renderUsbStatic('usb_conf.h', r.templatesRoot) },
      { path: 'Core/Inc/usb_prop.h', ownership: 'generated', content: renderUsbStatic('usb_prop.h', r.templatesRoot) },
      { path: 'Core/Src/usb_prop.c', ownership: 'generated', content: renderUsbStatic('usb_prop.c', r.templatesRoot) },
      { path: 'Core/Inc/usb_istr.h', ownership: 'generated', content: renderUsbStatic('usb_istr.h', r.templatesRoot) },
      { path: 'Core/Src/usb_endp.c', ownership: 'generated', content: renderUsbStatic('usb_endp.c', r.templatesRoot) },
      { path: 'Core/Src/usb_istr.c', ownership: 'generated', content: renderUsbStatic('usb_istr.c', r.templatesRoot) },
      { path: 'Core/Inc/usb_pwr.h', ownership: 'generated', content: renderUsbStatic('usb_pwr.h', r.templatesRoot) },
      { path: 'Core/Src/usb_pwr.c', ownership: 'generated', content: renderUsbStatic('usb_pwr.c', r.templatesRoot) },
      { path: 'Core/Inc/hw_config.h', ownership: 'generated', content: '/* HiCode generated USB hardware configuration */\n#ifndef __HW_CONFIG_H\n#define __HW_CONFIG_H\n\n#include "stm32f10x.h"\n\nvoid Set_System(void);\nvoid Set_USBClock(void);\nvoid Enter_LowPowerMode(void);\nvoid Leave_LowPowerMode(void);\nvoid USB_Cable_Config(FunctionalState NewState);\nvoid Get_SerialNum(void);\n\n#endif\n' },
      { path: 'Core/Src/hw_config.c', ownership: 'generated', content: model.clock.usbDiv === 1 ? hwConfig.replace('RCC_USBCLKSource_PLLCLK_1Div5', 'RCC_USBCLKSource_PLLCLK_Div1') : hwConfig },
      { path: 'Core/Inc/stl_usb.h', ownership: 'generated', content: '/* HiCode generated USB initialization */\n#ifndef STL_USB_H\n#define STL_USB_H\n\nvoid STL_USB_Init(void);\n\n#endif\n' },
      { path: 'Core/Src/stl_usb.c', ownership: 'generated', content: usbInit },
      { path: 'Core/Src/stl_usb_irq.c', ownership: 'generated', content: usbIrq },
    );
  }

  const formatted = files.map(addCubeUserSections);
  if (process.env.MGCODE_CLANG_FORMAT === '1') {
    formatGeneratedFiles(formatted);
  }
  return formatted;
}

function formatGeneratedFiles(files: GeneratedFile[]): void {
  const configured = process.env.CLANG_FORMAT;
  const candidates = [
    configured,
    'clang-format',
    'D:\\software\\LLVM\\bin\\clang-format.exe',
  ].filter((item): item is string => Boolean(item));
  const binary = candidates.find((candidate) => {
    if (candidate.includes('/') || candidate.includes('\\')) return existsSync(candidate);
    return true;
  });
  if (!binary) return;
  const style = `file:${join(process.cwd(), '.clang-format')}`;
  for (const file of files) {
    if (!/\.(c|h)$/.test(file.path)) continue;
    const result = spawnSync(binary, ['--style', style, '--assume-filename', file.path], {
      input: file.content,
      encoding: 'utf8',
    });
    if (result.status === 0 && result.stdout) file.content = result.stdout;
  }
}

function sanitizeMacro(name: string): string {
  return name
    .replace(/[^A-Za-z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .toUpperCase();
}

/** 展开 ${ENV_VAR} 形式的环境变量引用 */
export function expandEnv(value: string): string {
  return value.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (_whole, name: string) => process.env[name] ?? '');
}

export type { ResolvedProject };
