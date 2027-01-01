/** HiCode 内核类型定义（S0 最小集） */

export type Severity = 'error' | 'warning' | 'info';

export interface Diagnostic {
  severity: Severity;
  code: string;
  message: string;
  subjects?: Array<{ kind: 'pin' | 'peripheral' | 'clock' | 'project' | 'file'; id: string }>;
}

export interface PackManifest {
  schema: 'mgcode.pack/v1';
  id: string;
  name?: string;
  displayName?: string;
  version: string;
  coreApi: string;
  vendor?: string;
  license?: string;
  activationEvents?: string[];
  contributes: {
    devices: string[];
    ip?: string[];
    clocks?: string[];
    dialects?: string[];
    templates?: { root: string; backends?: string[] };
    toolchains?: string[];
    boards?: string[];
  };
  main?: string;
}

export interface DeviceMuxOption {
  signal: string;
  af?: string;
  remap?: string;
}

export interface DevicePin {
  number?: number;
  name: string;
  type: 'io' | 'power' | 'reset' | 'boot' | 'other';
  port?: string;
  index?: number;
  caps?: string[];
  ft?: boolean;
  mux?: DeviceMuxOption[];
  remap?: { signal: string; group: string; value: number };
}

export interface DevicePackage {
  name: string;
  pinCount?: number;
  note?: string;
  pins: DevicePin[];
}

export interface DevicePeripheral {
  instance: string;
  ip: string;
  base: string;
  bus: 'AHB1' | 'AHB2' | 'APB1' | 'APB2';
  irq?: string[];
  dma?: { request: string; stream: string; channel?: number; remap?: string; direction: string; priority: string }[];
  clockGate?: string;
  signals?: string[];
  excludeModes?: string[];
}

export interface DeviceDescriptor {
  schema: 'mgcode.device/v1';
  id: string;
  vendor: string;
  family: string;
  series?: string;
  coverage?: 'partial' | 'complete';
  core: { arch: string; maxClockHz: number; fpu?: boolean; nvicPrioBits?: number };
  memory: { flash: number; ram: number; ccm?: number };
  voltage?: { min?: number; max?: number };
  packages: DevicePackage[];
  peripherals: DevicePeripheral[];
  clock: string;
  sdk?: { adapter?: string; version?: string };
}

export interface ParamSpec {
  type: 'uint32' | 'int32' | 'bool' | 'enum' | 'string' | 'pin';
  default?: unknown;
  min?: number;
  max?: number;
  values?: unknown[];
  unit?: string;
  label?: Record<string, string>;
}

export interface IpConstraint {
  id: string;
  expr: string;
  severity?: Severity;
  message: string;
}

export interface IpMode {
  id: string;
  label?: Record<string, string>;
  requires?: string[];
  optional?: string[];
  params?: Record<string, ParamSpec>;
  constraints?: IpConstraint[];
}

export interface IpSpec {
  schema: 'mgcode.ip/v1';
  id: string;
  kind?: string;
  modes: IpMode[];
  emit?: { template?: string; header?: string };
}

export interface ClockSource {
  id: string;
  type?: 'osc' | 'pll' | 'mux';
  freq: number | { min?: number; max?: number };
  default?: number;
  accuracy?: number;
  alwaysOn?: boolean;
}

export interface ClockNode {
  id: string;
  type: 'pll' | 'mux' | 'div' | 'fixed' | 'gate';
  input?: string;
  inputs?: string[];
  div?: number[];
  max?: number;
  params?: Record<string, unknown>;
  out?: Record<string, unknown>;
  constraints?: string[];
  expr?: string;
  require?: number;
}

export interface ClockSpec {
  schema: 'mgcode.clock/v1';
  solver: string;
  sources: ClockSource[];
  nodes: ClockNode[];
  derived?: Array<Record<string, unknown>>;
  flashLatencyTable?: Array<{ maxHz: number; ws: number }>;
}

export interface Dialect {
  id: string;
  basedOn?: string;
  types: Record<string, string>;
  functions: Record<string, string>;
  macros: Record<string, string>;
  naming?: Record<string, string>;
  quirks?: string[];
}

export interface PinConfig {
  signal: string;
  label?: string;
  locked?: boolean;
  init?: 'low' | 'high';
  pull?: 'none' | 'up' | 'down';
  speed?: 'low' | 'medium' | 'high' | 'veryhigh';
  otype?: 'pushpull' | 'opendrain';
  extiAutoInput?: boolean;
  extiLine?: number;
  extiMode?: 'interrupt' | 'event';
  extiEdge?: 'rising' | 'falling' | 'both';
  extiPreempt?: number;
  extiSub?: number;
}

export interface DmaConfig {
  request: string;
  stream: string;
  channel?: number;
  remap?: string;
  direction: string;
  priority: string;
  mode?: string;
  periphInc?: boolean;
  memInc?: boolean;
  useFifo?: boolean;
  fifoThreshold?: string;
  periphDataWidth?: string;
  memDataWidth?: string;
  irqTc?: boolean;
  irqHt?: boolean;
  irqTe?: boolean;
  periphBurst?: string;
  memBurst?: string;
  doubleBuffer?: boolean;
  buffer?: string;
  buffer2?: string;
  bufferSize?: number;
}

export interface PeripheralConfig {
  mode: string;
  params?: Record<string, unknown>;
  irq?: { enabled?: boolean; priority?: number };
  constants?: { name: string; value: string }[];
  nvic?: { enabled: boolean; preempt: number; sub: number };
  dma?: DmaConfig[];
  irqs?: { name: string; irq: string; source?: string; enabled: boolean; preempt: number; sub: number }[];
}

export interface ClockOverrides {
  rtcDiv?: number;
  i2sSource?: 'plli2s' | 'external';
  externalHz?: number;
  i2sN?: number;
  i2sQ?: number;
  i2sR?: number;
  i2sDiv?: number;
  saiN?: number;
  saiQ?: number;
  saiR?: number;
  saiDiv?: number;
  saiA?: 'plli2s' | 'external' | 'pllsai';
  saiB?: 'plli2s' | 'external' | 'pllsai';
  lcdDiv?: number;
  sysSource?: 'PLL' | 'HSI' | 'HSE' | 'HSI48';
  adcSource?: 'hsi14' | 'pclk';
  i2c1Source?: 'hsi' | 'sysclk';
  cecSource?: 'hsi' | 'lse';
  usart1Source?: 'pclk' | 'hsi' | 'lse' | 'sysclk';
  usart2Source?: 'pclk' | 'hsi' | 'lse' | 'sysclk';
  usart3Source?: 'pclk' | 'hsi' | 'lse' | 'sysclk';
  prediv1Source?: 'HSE' | 'PLL2';
  pll2Mul?: number;
  tickDiv?: 1 | 8;
  source?: 'HSE' | 'HSI' | 'HSI48';
  usbSource?: 'hsi48' | 'pll';
  m?: number;
  n?: number;
  p?: number;
  q?: number;
  ahbDiv?: number;
  apb1Div?: number;
  apb2Div?: number;
  xtpre?: number;
  adcDiv?: 2 | 4 | 6 | 8;
  usbDiv?: 1 | 1.5;
  pll3Prediv2?: number;
  pll3Mul?: number;
  i2s2Source?: 'sysclk' | 'pll3';
  i2s3Source?: 'sysclk' | 'pll3';
}

export interface RccConfig {
  mco2?: 'none' | 'sysclk' | 'hse' | 'pll' | 'plli2s';
  mco2Div?: number;
  lseBypass?: boolean;
  hseTimeoutMs?: number;
  lseTimeoutMs?: number;
  hsiTrim?: number;
  vdd?: number;
  prefetch?: boolean;
  irqEnabled?: boolean;
  irqPreempt?: number;
  irqSub?: number;
  mcoSpeed?: 2 | 10 | 50;
  mcoOpenDrain?: boolean;
  lsi?: boolean;
  hse: 'on' | 'bypass' | 'off';
  lse: boolean;
  css: boolean;
  mcoPllDiv?: 1 | 2;
  mco: 'none' | 'lsi' | 'hsi14' | 'hsi48' | 'lse' | 'hsi' | 'hse' | 'pll' | 'sysclk' | 'pll2' | 'pll3' | 'pll3div2' | 'xt1';
  mcoDiv: number;
}

export interface SysConfig {
  vectorTable: 'flash' | 'sram';
  vectorOffset: string;
  debug?: 'none' | 'swd' | 'jtag4' | 'jtag5' | 'trace';
  systick?: { enabled?: boolean; freq?: number; preempt?: number; sub?: number; delay?: boolean; interrupt?: boolean };
}

export interface NvicEntry {
  name: string;
  irq: string;
  source?: string;
  enabled: boolean;
  preempt: number;
  sub: number;
}

export interface ProjectFile {
  schema: 'mgcode.project/v2';
  name: string;
  device: { id: string; package: string; pack: string };
  sdk: { adapter: string; version?: string; path?: string; mode?: 'copy' | 'reference'; copyAll?: boolean };
  toolchain: {
    id: 'cmake-gcc' | 'mdk' | 'iar' | 'makefile';
    compiler?: string;
    generateUnderRoot?: boolean;
    heapSize?: string;
    stackSize?: string;
  };
  clocks?: {
    sources?: Record<string, { enabled?: boolean; freq?: number }>;
    targets?: Record<string, number>;
    overrides?: ClockOverrides;
  };
  dmaMemory?: DmaConfig[];
  nvic?: { handlers?:Record<string,boolean>; initEnabled?:Record<string,boolean>; order?:string[]; usesRtos?:Record<string,boolean>; priorityGroup?: number; forceDma?: boolean; core?: NvicEntry[] };
  rcc?: RccConfig;
  sys?: SysConfig;
  middleware?: {
    rtos?: 'none' | 'freertos' | 'cmsis-rtos-v2';
    freertos?: {
      enabled?: boolean; cmsisV2?: boolean; version?: string; tickSource?: string; heapSize?: number; tickRate?: number; maxPriorities?: number; cmsisStackSize?: number;
      useTimers?: boolean; useMutexes?: boolean; useRecursiveMutexes?: boolean; useCountingSemaphores?: boolean; useTraceFacility?: boolean;
      checkStackOverflow?: boolean; useIdleHook?: boolean; useTickHook?: boolean; useMallocFailedHook?: boolean;
      maxTaskNameLen?: number; minimalStackSize?: number; queueRegistrySize?: number;
      tasks?: Array<Record<string, unknown>>; queues?: Array<Record<string, unknown>>; timers?: Array<Record<string, unknown>>;
      binarySemaphores?: Array<Record<string, unknown>>; countingSemaphores?: Array<Record<string, unknown>>; mutexes?: Array<Record<string, unknown>>; recursiveMutexes?: Array<Record<string, unknown>>; events?: Array<Record<string, unknown>>;
      includeParams?: Record<string, boolean>; options?: Record<string, string | number | boolean>; userConstants?: Array<{ name: string; value: string }>;
    };
    lvgl?: {
      enabled?: boolean;
      version?: string;
      options?: Record<string, string | number | boolean>;
      dirs?: string[];
    };
  };
  pins?: Record<string, PinConfig>;
  peripherals?: Record<string, PeripheralConfig>;
  codegen?: {
    outputDir?: string;
    generateProject?: boolean;
    format?: string | null;
    header?: string;
    peripheralPair?: boolean;
    backupGenerated?: boolean;
    keepUserCode?: boolean;
    deleteUnused?: boolean;
    structure?: 'legacy' | 'current';
  };
}

export interface ClockSolution {
  source: 'HSE' | 'HSI' | 'HSI48';
  inputHz: number;
  pll: { m: number; n: number; p: number; q: number };
  vcoInHz: number;
  vcoOutHz: number;
  sysclk: number;
  hclk: number;
  pclk1: number;
  pclk2: number;
  usbHz: number | null;
  usbSource?: 'hsi48' | 'pll';
  adcHz?: number;
  rtcHz?: number;
  xtpre?: number;
  adcDiv?: number;
  usbDiv?: number;
  ahbDiv: number;
  apb1Div: number;
  apb2Div: number;
  flashLatency: number;
  pll3?: {
    prediv2: number;
    mul: number;
    vcoHz: number;
    i2sHz: number;
  };
  i2s2Source?: 'sysclk' | 'pll3';
  i2s3Source?: 'sysclk' | 'pll3';
  i2s2Hz?: number;
  i2s3Hz?: number;
}

export type PinMode = 'gpio-out' | 'gpio-in' | 'analog' | 'af';

export interface ResolvedPin {
  name: string;
  port: string;
  index: number;
  signal: string;
  af?: string;
  mode: PinMode;
  label?: string;
  initHigh?: boolean;
  pull?: 'none' | 'up' | 'down';
  speed?: 'low' | 'medium' | 'high' | 'veryhigh';
  otype?: 'pushpull' | 'opendrain';
  extiLine?: number;
  extiMode?: 'interrupt' | 'event';
  extiEdge?: 'rising' | 'falling' | 'both';
  extiPreempt?: number;
  extiSub?: number;
}

export interface ResolvedUart {
  instance: string;
  mode: string;
  base: string;
  bus: string;
  clockGate?: string;
  irq: string[];
  clockHz: number;
  baudRate: number;
  baudError: number;
  wordLength: string;
  parity: string;
  stopBits: string;
  flowControl: string;
  dataDirection?: string;
  overSampling?: string;
  oneBitMethod?: boolean;
  clockPolarity?: string;
  clockPhase?: string;
  lastBit?: string;
  address?: number;
  wakeUp?: string;
  irdaMode?: string;
  linBreak?: string;
  guardTime?: number;
  prescaler?: number;
  smartcardNack?: string;
  nvic?: { enabled: boolean; preempt: number; sub: number };
  irqs?: { name: string; irq: string; source?: string; enabled: boolean; preempt: number; sub: number }[];
  pins: { tx?: ResolvedPin; rx?: ResolvedPin; ck?: ResolvedPin; cts?: ResolvedPin; rts?: ResolvedPin };
}

export interface ResolvedProject {
  file: ProjectFile;
  packDir: string;
  device: DeviceDescriptor;
  pkg: DevicePackage;
  clock: ClockSolution;
  f0Tree?: ReturnType<typeof import('../solver/f0Profile.js').f0Branches>;
  f4Tree?: ReturnType<typeof import('../solver/f4Profile.js').f4Clocks>;
  pins: ResolvedPin[];
  uarts: ResolvedUart[];
  templatesRoot: string;
  dialect: Dialect;
  clockSpec: ClockSpec;
  ipSpecs: Map<string, IpSpec>;
  diagnostics: Diagnostic[];
}
