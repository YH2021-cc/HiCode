export type PinMode = 'unused' | 'gpio-out' | 'gpio-in' | 'analog' | 'af';

export interface GuiPin {
  name: string;
  port: string;
  index: number;
  signal: string | null;
  label?: string;
  candidates: string[];
  caps?: string[];
  ft?: boolean;
  mode: PinMode;
  af?: string;
  pull?: 'none' | 'up' | 'down';
  speed?: 'low' | 'medium' | 'high' | 'veryhigh';
  otype?: 'pushpull' | 'opendrain';
  init?: 'low' | 'high';
  extiLine?: number;
  extiMode?: 'interrupt' | 'event';
  extiEdge?: 'rising' | 'falling' | 'both';
  extiPreempt?: number;
  extiSub?: number;
}

export interface GuiClock {
  hseHz?: number;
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
  xtpre?: number;
  adcDiv?: number;
  usbHz: number | null;
  usbDiv?: number;
  pll3?: { prediv2: number; mul: number; vcoHz: number; i2sHz: number };
  i2s2Source?: 'sysclk' | 'pll3';
  i2s3Source?: 'sysclk' | 'pll3';
  i2s2Hz?: number;
  i2s3Hz?: number;
}

export interface GuiDiagnostic {
  severity: 'error' | 'warning' | 'info';
  code: string;
  message: string;
}

export interface GuiFile {
  path: string;
  content: string;
}

export interface GuiUart {
  instance: string;
  bus: string;
  baudRate: number;
  tx: string;
  rx: string;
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

export interface DmaRow {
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
  periphBurst?: string;
  memBurst?: string;
  doubleBuffer?: boolean;
  buffer?: string;
  buffer2?: string;
  bufferSize?: number;
  irqTc?: boolean;
  irqHt?: boolean;
  irqTe?: boolean;
}

export interface GuiPeripheralParam {
  type: string;
  values?: unknown[];
  min?: number;
  max?: number;
  default?: unknown;
}

export interface GuiPeripheral {
  instance: string;
  category: string;
  kind: string;
  active: boolean;
  mode?: string;
  modes: string[];
  params: Record<string, unknown>;
  paramSpecs: Record<string, GuiPeripheralParam>;
  pins: string[];
  configurable: boolean;
  constants: { name: string; value: string }[];
  nvic: { enabled: boolean; preempt: number; sub: number };
  dma: DmaRow[];
  dmaStreams?: string[];
  dmaControllers: string[];
  irqs: { name: string; irq: string; source?: string; enabled: boolean; preempt: number; sub: number }[];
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
  hse: 'on' | 'bypass' | 'off';
  lse: boolean;
  lsi?: boolean;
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

export interface GuiState {
  electrical?: Record<string, unknown>;
  project: {
    name: string;
    path: string;
    deviceId: string;
    deviceName: string;
    flashKB: number;
    family: string;
    packageName: string;
    pack: string;
    packCoverage: string;
    sdkPath: string;
    sdkMode: 'copy' | 'reference';
    toolchain: 'cmake-gcc' | 'mdk';
    compiler: 'gcc' | 'armcc';
    heapSize: string;
    stackSize: string;
    generateUnderRoot: boolean;
    sdkLabel: string;
    sdkCopyAll: boolean;
    rtosMode: 'none' | 'freertos' | 'cmsis-rtos-v2';
    middlewareConfig: MiddlewareConfig;
    structure: 'legacy' | 'current';
    codegenFlags: {
      peripheralPair: boolean;
      backupGenerated: boolean;
      keepUserCode: boolean;
      deleteUnused: boolean;
    };
  };
  clock: GuiClock;
  clockOverrides: ClockOverrides;
  clockLimits: {
    sysclk: number;
    hclk: number;
    pclk1: number;
    pclk2: number;
    deviceMax: number;
  };
  clockAllowed: {
    m: number[];
    n: number[];
    p: number[];
    q: number[];
    ahb: number[];
    apb1: number[];
    apb2: number[];
  };
  canUndoPin?: boolean;
  packagePins?: {name:string; number?:number; io:boolean}[];
  pins: GuiPin[];
  uarts: GuiUart[];
  peripherals: GuiPeripheral[];
  objectConfigs: Record<string, { mode?: string; params?: Record<string, unknown> }>;
  dmaMemory?: DmaRow[];
  nvic: { handlers?:Record<string,boolean>; initEnabled?:Record<string,boolean>; order?:string[]; usesRtos?:Record<string,boolean>; priorityGroup: number; forceDma: boolean; core: NvicEntry[] };
  rcc: RccConfig;
  sys: SysConfig;
  diagnostics: GuiDiagnostic[];
  files: GuiFile[];
  outputDir: string;
  outputDirRel: string;
}

export interface BrandInfo {
  id: string;
  name: string;
  subtitle: string;
  color: string;
  available: boolean;
}

export interface PackInfo {
  id: string;
  name: string;
  vendor: string;
  version: string;
  kind: 'device' | 'middleware';
  installed: boolean;
  devices: number;
  description?: string;
  size?: string;
  brand?: string;
  downloadUrl?: string;
}

export interface PackCatalogEntry {
  id: string;
  name: string;
  version: string;
  description?: string;
  devices: number;
  size?: string;
  url: string;
}

export interface PackCatalogBrand {
  id: string;
  name: string;
  packs: PackCatalogEntry[];
}

export interface PackCatalog {
  schema: string;
  updatedAt?: string;
  brands: PackCatalogBrand[];
}

export interface FirmwareEntry {
  id: string;
  family: string;
  name: string;
  version: string;
  url: string;
  size?: string;
  description?: string;
  unsupported?: boolean;
  installed?: boolean;
  path?: string;
}

export interface FirmwareBrand {
  id: string;
  name: string;
  status?: string;
  firmwares: FirmwareEntry[];
}

export interface FirmwareCatalog {
  brands: FirmwareBrand[];
}

export interface FirmwareProgress {
  id: string;
  phase: 'download' | 'extract' | 'install' | 'done';
  percent?: number;
  message?: string;
}

export interface DeviceSummary {
  id: string;
  name: string;
  family: string;
  core: string;
  flashKB: number;
  ramKB: number;
  packages: string[];
  packId: string;
  packName: string;
  coverage: string;
}

export interface RecentProject {
  name: string;
  path: string;
  deviceId: string;
  modified: string;
}

export interface AppInfo {
  brands: BrandInfo[];
  packs: PackInfo[];
  devices: DeviceSummary[];
  recents: RecentProject[];
  version: string;
  packageDir?: string;
}

export interface GenerateResult {
  ok: boolean;
  outDir?: string;
  appFiles?: number;
  vendorFiles?: number;
  statuses?: Array<{ path: string; status: string }>;
  error?: string;
}

export interface FlashResult {
  ok: boolean;
  message: string;
}

export interface InstallPackResult {
  ok: boolean;
  message: string;
  info?: AppInfo;
}

export interface FreeRtosConfig {
  enabled: boolean;
  cmsisV2: boolean;
  version: string;
  tickSource?: string;
  heapSize: number;
  tickRate: number;
  maxPriorities: number;
  cmsisStackSize: number;
  useTimers: boolean;
  useMutexes: boolean;
  useRecursiveMutexes: boolean;
  useCountingSemaphores: boolean;
  useTraceFacility: boolean;
  checkStackOverflow: boolean;
  useIdleHook: boolean;
  useTickHook: boolean;
  useMallocFailedHook: boolean;
  maxTaskNameLen: number;
  minimalStackSize: number;
  queueRegistrySize: number;
  tasks: Array<Record<string, unknown>>;
  queues: Array<Record<string, unknown>>;
  timers: Array<Record<string, unknown>>;
  binarySemaphores: Array<Record<string, unknown>>;
  countingSemaphores: Array<Record<string, unknown>>;
  mutexes: Array<Record<string, unknown>>;
  recursiveMutexes: Array<Record<string, unknown>>;
  events: Array<Record<string, unknown>>;
  includeParams: Record<string, boolean>;
  options: Record<string, string | number | boolean>;
  userConstants: Array<{ name: string; value: string }>;
}

export type LvglOptionValue = string | number | boolean;

export interface LvglConfig {
  enabled: boolean;
  version: string;
  /** @deprecated 使用 options（只保存与模板默认值不同的项） */
  colorDepth?: number;
  /** @deprecated 使用 options.LV_MEM_SIZE（字节） */
  memKB?: number;
  /** 与 lv_conf_template.h 默认值不同的配置项；默认值不落盘 */
  options?: Record<string, LvglOptionValue>;
  /** 额外复制到工程的可选目录（相对中间件包根目录）；必需目录始终复制 */
  dirs?: string[];
}

export interface LvglDirEntry {
  path: string;
  sizeBytes: number;
  required: boolean;
  desc: string;
  tag?: string;
}

export interface LvglDirListResult {
  ok: boolean;
  dirs: LvglDirEntry[];
  /** 包根目录中的文件，始终随工程复制 */
  rootFiles?: string[];
  error?: string;
  source?: string;
}

export interface MiddlewareConfig {
  freertos: FreeRtosConfig;
  lvgl: LvglConfig;
}

export interface ProjectPatch {
  name?: string;
  outputDir?: string;
  sdkPath?: string;
  sdkMode?: 'copy' | 'reference';
  projectDir?: string;
  toolchain?: 'cmake-gcc' | 'mdk';
  compiler?: 'gcc' | 'armcc';
  heapSize?: string;
  stackSize?: string;
  generateUnderRoot?: boolean;
  sdkCopyAll?: boolean;
  rtosMode?: 'none' | 'freertos' | 'cmsis-rtos-v2';
  middleware?: Partial<MiddlewareConfig>;
  structure?: 'legacy' | 'current';
  codegenFlags?: {
    peripheralPair?: boolean;
    backupGenerated?: boolean;
    keepUserCode?: boolean;
    deleteUnused?: boolean;
  };
}

export interface UpdateCheckResult {
  ok: boolean;
  online: boolean;
  available?: boolean;
  currentVersion: string;
  latestVersion?: string;
  name?: string;
  notes?: string;
  assetUrl?: string;
  assetName?: string;
  /** 更新包 SHA-256（用于下载后校验） */
  assetSha256?: string;
  /** 本次使用增量包时，需删除的旧文件相对路径 */
  deletePaths?: string[];
  /** 是否使用增量包 */
  delta?: boolean;
  publishedAt?: string;
  message?: string;
}

export interface PreviewFile {
  path: string;
  content?: string;
  source?: 'generated' | 'lvgl' | 'freertos' | 'sdk';
}

export interface UpdateProgress {
  phase: 'download' | 'extract' | 'verify' | 'ready';
  percent: number;
  message: string;
}

export interface UpdateInstallResult {
  ok: boolean;
  message?: string;
}

export interface MgApi {
  info(): Promise<AppInfo>;
  openDevice(packId: string, deviceId: string): Promise<GuiState>;
  removeRecent(path: string): Promise<RecentProject[]>;
  openRecent(path: string): Promise<GuiState>;
  takeStartupProject(): Promise<string | null>;
  onOpenProject(callback: (path: string) => void): () => void;
  undoPin(): Promise<GuiState>;
  assign(pin: string, signal: string | null): Promise<GuiState>;
  assignMany(entries: { pin: string; signal: string | null }[]): Promise<GuiState>;
  setLabel(pin: string, label: string): Promise<GuiState>;
  setPinAttrs(
    pin: string,
    patch: {
      init?: 'low' | 'high';
      pull?: 'none' | 'up' | 'down';
      speed?: 'low' | 'medium' | 'high' | 'veryhigh';
      otype?: 'pushpull' | 'opendrain';
      extiLine?: number;
      extiMode?: 'interrupt' | 'event';
      extiEdge?: 'rising' | 'falling' | 'both';
    },
  ): Promise<GuiState>;
  setPeripheral(
    instance: string,
    mode: string | null,
    params?: Record<string, unknown>,
  ): Promise<GuiState>;
  setPeripheralConfig(
    instance: string,
    patch: {
      constants?: { name: string; value: string }[];
      nvic?: { enabled: boolean; preempt: number; sub: number };
      dma?: DmaRow[];
      irqs?: { name: string; irq: string; enabled: boolean; preempt: number; sub: number }[];
    },
  ): Promise<GuiState>;
  setNvic(patch: { priorityGroup?: number; forceDma?: boolean; core?: NvicEntry[] }): Promise<GuiState>;
  setRcc(patch: Partial<RccConfig>): Promise<GuiState>;
  setSys(patch: Partial<SysConfig>): Promise<GuiState>;
  setClock(overrides: ClockOverrides | null): Promise<GuiState>;
  setHseFrequency(freqHz: number): Promise<GuiState>;
  updateProject(patch: ProjectPatch): Promise<GuiState>;
  generate(): Promise<GenerateResult>;
  refreshState(): Promise<GuiState>;
  onGenerateProgress(callback: (progress: { percent: number; label: string }) => void): () => void;
  flash(): Promise<FlashResult>;
  installPack(id: string): Promise<InstallPackResult>;
  getPackCatalog(): Promise<PackCatalog>;
  getFirmwareCatalog(): Promise<FirmwareCatalog>;
  downloadFirmware(
    firmware: FirmwareEntry,
    dir: string,
  ): Promise<InstallPackResult>;
  importFirmware(firmware: FirmwareEntry): Promise<InstallPackResult>;
  onFirmwareProgress(callback: (progress: FirmwareProgress) => void): () => void;
  openPackageDir(): Promise<string>;
  openExternal(url: string): Promise<void>;
  downloadMiddleware(item: { id: string; name: string; version: string; url: string }): Promise<InstallPackResult>;
  getInstalledMiddleware(): Promise<Record<string, boolean>>;
  getLvglDirs(version: string): Promise<LvglDirListResult>;
  uninstallFirmware(id: string): Promise<InstallPackResult>;
  uninstallMiddleware(id: string): Promise<InstallPackResult>;
  choosePackageDir(): Promise<string | null>;
  downloadPack(
    pack: { id: string; url: string; version: string },
    dir: string,
  ): Promise<InstallPackResult>;
  openOutput(): Promise<void>;
  openPath(target: string): Promise<{ ok: boolean; message?: string }>;
  chooseDirectory(): Promise<string | null>;
  windowControl(action: 'minimize' | 'maximize' | 'close'): Promise<void>;
  previewProjectFiles(): Promise<{ ok: boolean; files: PreviewFile[]; error?: string }>;
  readPreviewFile(path: string): Promise<{ ok: boolean; content?: string; error?: string }>;
  checkForUpdates(): Promise<UpdateCheckResult>;
  installUpdate(assetUrl: string, version: string, sha256?: string, deletePaths?: string[], delta?: boolean): Promise<UpdateInstallResult>;
  onUpdateProgress(callback: (progress: UpdateProgress) => void): () => void;
  finishUpdate(defer: boolean): Promise<UpdateInstallResult>;
  ready(): void;
}
