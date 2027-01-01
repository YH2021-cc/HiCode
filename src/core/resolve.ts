import { nativeHost } from './nativeHost.js';
import {networkPins,canRemaps} from './networkPins.js';
import {serialGroups, serialRoles, singleWire} from './serial.js';
import { routing } from './routes.js';
import { tscGroups,tscPad } from './tsc.js';
import { spiParams, i2sParams } from './spi.js';
import { f4Signals, usbConflict } from './f1Usb.js';
import { join } from 'node:path';
import { readValidated } from './json.js';
import { loadPack } from './pack.js';
import { f0Branches, f0McoDiv } from '../solver/f0Profile.js';
import { f4Clocks } from '../solver/f4Profile.js';
import { solveClock } from '../solver/clock.js';
import { solvePins, type PinRequirement } from '../solver/pins.js';
import { repoRoot } from './paths.js';
import type {
  DevicePin,
  Diagnostic,
  IpMode,
  IpSpec,
  PinMode,
  ProjectFile,
  ResolvedPin,
  ResolvedProject,
  ResolvedUart,
} from './types.js';

const GPIO_SIGNALS: Record<string, PinMode> = {
  GPIO_Output: 'gpio-out',
  GPIO_Input: 'gpio-in',
  GPIO_Analog: 'analog',
};

/**
 * 外设复用脚默认电气属性。
 * - F1 的接收脚是 GPIO 输入模式；F4 统一 AF 模式 + 上/下拉。
 * - I2C 固定复用开漏 + 上拉。
 * - ADC/DAC 固定模拟输入。
 */
function autoElectrical(signal: string, family: string, peripherals: ProjectFile['peripherals']): {
  mode: PinMode;
  otype?: 'pushpull' | 'opendrain';
  pull?: 'none' | 'up' | 'down';
  speed?: 'low' | 'medium' | 'high' | 'veryhigh';
} {
  const isF1 = family.startsWith('STM32F1');
  const inputMode: PinMode = isF1 ? 'gpio-in' : 'af';
  const output = (
    pull: 'none' | 'up' = 'none',
    otype: 'pushpull' | 'opendrain' = 'pushpull',
  ) => ({
    mode: 'af' as PinMode,
    otype,
    pull,
    speed: 'high' as const,
  });

  if (/^(ADC|DAC)/.test(signal)) {
    return { mode: 'analog', speed: 'high' };
  }
  if (signal === 'CEC') return { mode: 'af', pull: 'none', otype: 'opendrain' };
  if (isF1 && /^I2C\d+_SMBA$/.test(signal)) return { mode: 'gpio-in', pull: 'none' };
  if (/^I2C/.test(signal)) {
    return { mode: 'af', otype: 'opendrain', pull: 'up', speed: 'high' };
  }
  const tx = /^(U(?:S)?ART\d+)_TX$/.exec(signal);
  if (tx && singleWire(peripherals?.[tx[1]!]?.mode ?? ''))
    return { mode: 'af', otype: 'opendrain', pull: 'up', speed: 'high' };
  if (/^(USART|UART)\d*_(RX|CTS)$/.test(signal)) {
    return { mode: inputMode, otype: 'pushpull', pull: 'up', speed: 'high' };
  }
  const bus = /^(SPI\d+|I2S\d+)_(SCK|MISO|MOSI|NSS|SD|CK|WS|MCK)$/.exec(signal);
  if (bus) {
    const id = bus[1]!, role = bus[2];
    let input: boolean;
    if (id.startsWith('I2S')) {
      const legacy = peripherals?.[id.replace('I2S', 'SPI')]?.params;
      const audio = i2sParams(peripherals?.[id]?.params ?? legacy);
      const slave = audio.slave || legacy?.spiMode === 'i2s-slave';
      input = role === 'SD' ? audio.i2sMode.includes('-rx-') : role !== 'MCK' && slave;
    } else {
      const p = spiParams(peripherals?.[id]?.params);
      input = role === 'NSS' ? !p.ssOutput : role === 'MISO' ? !p.slave : p.slave;
    }
    return input
      ? { mode: inputMode, otype: 'pushpull', pull: role === 'MISO' && !isF1 ? 'up' : 'none', speed: 'high' }
      : output();
  }
  if (/^CAN\d*_RX$/.test(signal)) {
    return { mode: inputMode, otype: 'pushpull', pull: 'up', speed: 'high' };
  }
  if (signal.startsWith('ETH_')) {
    const input=/^ETH_(REF_CLK|RX.*|TX_CLK|CRS.*|COL)$/.test(signal);
    return input ? { mode:inputMode, otype:'pushpull', pull:'none', speed:'high' } : output('none','pushpull');
  }
  if (/^USB_.*(ID|VBUS|SOF)/.test(signal)) {
    return { mode: inputMode, otype: 'pushpull', pull: 'up', speed: 'high' };
  }
  if (/^USB_/.test(signal)) {
    return output('none', 'pushpull');
  }
  if (signal.startsWith('SDIO_')) {
    return output(isF1 || signal==='SDIO_CK' ? 'none':'up', 'pushpull');
  }
  if (/^DCMI_.*(HSYNC|VSYNC|PIXCLK|D\d)/.test(signal)) {
    return { mode: inputMode, otype: 'pushpull', pull: 'up', speed: 'high' };
  }
  if (/^FS?MC_.*(NWAIT)/.test(signal)) {
    return { mode: inputMode, otype: 'pushpull', pull: 'up', speed: 'high' };
  }
  if (/^FS?MC_/.test(signal)) {
    return output();
  }
  if (/^TIM\d+_(ETR|BKIN)$/.test(signal)) {
    return { mode: inputMode, otype: 'pushpull', pull: 'up', speed: 'high' };
  }
  if (/^TIM\d+_CH/.test(signal)) {
    return output();
  }
  if (/^I2S/.test(signal)) {
    return output();
  }
  return output();
}

export class ResolveError extends Error {
  constructor(
    message: string,
    readonly diagnostics: Diagnostic[] = [],
  ) {
    super(message);
    this.name = 'ResolveError';
  }
}

export interface ResolveOptions {
  packsRoot?: string;
}

export async function loadProjectFile(file: string): Promise<ProjectFile> {
  return readValidated<ProjectFile>('project', file);
}

export async function resolveProjectFile(
  file: string,
  opts: ResolveOptions = {},
): Promise<ResolvedProject> {
  return resolveProject(await loadProjectFile(file), opts);
}

export async function resolveProject(
  project: ProjectFile,
  opts: ResolveOptions = {},
): Promise<ResolvedProject> {
  const packsRoot = opts.packsRoot ?? join(repoRoot, 'packs');
  const packId = project.device.pack.split('@')[0]!;
  const pack = await loadPack(join(packsRoot, packId));

  const device = pack.devices.get(project.device.id);
  if (!device) throw new ResolveError(`器件未找到: ${project.device.id}（包 ${packId}）`);

  const pkg = device.packages.find((p) => p.name === project.device.package);
  if (!pkg) throw new ResolveError(`封装未找到: ${project.device.package}`);

  const diagnostics: Diagnostic[] = [];

  const fr = project.middleware?.freertos;
  const lv = project.middleware?.lvgl;
  // Smallest combined ARM GCC audit profile with live LVGL entry points exceeds 32 KiB.
  if (fr?.enabled && lv?.enabled && device.memory.flash <= 32 * 1024) {
    diagnostics.push({
      severity: 'warning', code: 'MIDDLEWARE_FLASH_BUDGET',
      message: `芯片 Flash 仅 ${device.memory.flash / 1024} KiB。FreeRTOS 与 LVGL 同时使用时，包含图形初始化的多外设测试工程超出此容量。请核对实际链接占用，必要时裁剪功能或更换型号。`,
      subjects: [],
    });
  }
  const internalPool = !['1','true'].includes(String(lv?.options?.LV_MEM_CUSTOM));
  const lvBytes = lv?.enabled && internalPool
    ? Number(lv.options?.LV_MEM_SIZE ?? 48 * 1024) : 0;
  const heapScheme = String(fr?.options?.heapScheme ?? 'heap_4');
  const kernelHeap = fr?.enabled && fr.options?.useFwPackHeap !== 'Disabled' && /^heap_[124]$/.test(heapScheme)
    ? Number(fr.heapSize ?? (device.family === 'STM32F0' ? Math.min(15360, device.memory.ram / 2) : 15360)) : 0;
  const reserve = parseInt(project.toolchain.heapSize ?? '0x200', 16) + parseInt(project.toolchain.stackSize ?? '0x400', 16);
  if ((kernelHeap || lvBytes) && kernelHeap + lvBytes + reserve >= device.memory.ram) {
    diagnostics.push({
      severity: 'warning', code: 'MIDDLEWARE_RAM_BUDGET',
      message: `RAM 可能不足。FreeRTOS 堆 ${kernelHeap} B、LVGL 内存池 ${lvBytes} B、工程堆栈预留 ${reserve} B，合计 ${kernelHeap + lvBytes + reserve} B，芯片 RAM ${device.memory.ram} B。还需为全局变量和显示缓冲留出空间，请核对链接结果。`,
      subjects: [],
    });
  }

  const clockSpec = pack.clocks.get(device.clock);
  if (!clockSpec) throw new ResolveError(`时钟描述未找到: ${device.clock}`);

  const hseHz = project.clocks?.sources?.HSE?.freq ?? 8_000_000;
  const requestedHz = project.clocks?.targets?.SYSCLK ?? (clockSpec.solver === 'stm32f0-pll' ? device.core.maxClockHz : 168_000_000);
  const maxClockHz = device.core.maxClockHz;
  const targetHz = Math.min(requestedHz, maxClockHz);
  if (requestedHz > maxClockHz) {
    diagnostics.push({
      severity: 'error',
      code: 'CLOCK_OVER_MAX',
      message: `SYSCLK ${requestedHz / 1_000_000} MHz 超过 ${device.id} 最大 ${maxClockHz / 1_000_000} MHz`,
    });
  }
  if (clockSpec.solver === 'stm32f1-pll' && project.rcc?.hse === 'off') {
    const o = project.clocks?.overrides;
    const rtc = project.peripherals?.RTC;
    if (rtc?.mode && rtc.params?.clockSource === 'hse') {
      diagnostics.push(err('CLOCK_RTC_HSE', 'RTC 需要 HSE，请先在 RCC 启用高速时钟或切换 RTC 时钟源', 'RTC'));
    }
    const rcc = project.rcc;
    project = {
      ...project,
      rcc: { ...rcc, css: false, mco: ['hse','xt1','pll2','pll3','pll3div2'].includes(rcc.mco) ? 'hsi' : rcc.mco },
      clocks: { ...project.clocks, overrides: {
        ...o, source: 'HSI', sysSource: o?.sysSource === 'PLL' ? 'PLL' : 'HSI',
        n: o?.source === 'HSI' ? o.n : undefined, xtpre: 1, prediv1Source: 'HSE',
        i2s2Source: 'sysclk', i2s3Source: 'sysclk',
      } },
    };
  }
  if (clockSpec.solver === 'stm32f0-pll' && !project.rcc && project.clocks?.sources?.LSE?.enabled) {
    project = { ...project, rcc: { hse: 'on', lse: true, lsi: false, css: false, mco: 'none', mcoDiv: 1 } };
  }
  if (clockSpec.solver === 'stm32f0-pll' && project.rcc?.hse === 'off' && !project.clocks?.overrides?.source) {
    const overrides = project.clocks?.overrides;
    project = { ...project, clocks: { ...project.clocks, overrides: {
      ...overrides, source: 'HSI', sysSource: overrides?.sysSource ?? 'HSI', xtpre: 2, n: overrides?.n ?? 12,
    } } };
  }
  // At 180 MHz the main PLL has no integer Q for 48 MHz. Keep the original
  // target for disconnect and never replace an explicitly configured PLL.
  const autoUsb = clockSpec.solver === 'stm32f4-pll' && targetHz === 180_000_000 &&
    !Object.keys(project.clocks?.overrides ?? {}).length &&
    ['USB_OTG_FS', 'USB_OTG_HS'].some(id => {
      const mode = project.peripherals?.[id]?.mode;
      return mode && mode !== 'Disabled';
    });
  const clockOptions = {
    deviceId: device.id,
    deviceMax: maxClockHz,
    mco: project.rcc?.mco,
    hseHz,
    targetHz: autoUsb ? 168_000_000 : targetHz,
    overrides: project.clocks?.overrides,
  };
  const useRust = nativeHost && clockSpec.solver !== 'generic';
  const clockRes = useRust
    ? await nativeHost!('clock', { spec: clockSpec, opts: clockOptions }) as ReturnType<typeof solveClock>
    : solveClock(clockSpec, clockOptions);
  if (useRust && process.env.HICODE_VERIFY_CORE === '1') {
    const expected = solveClock(clockSpec, clockOptions);
    const { isDeepStrictEqual } = await import('node:util');
    if (!isDeepStrictEqual(clockRes, expected))
      throw new Error(device.id + ' Rust clock mismatch ' + JSON.stringify({clockOptions, clockRes, expected}));
  }
  diagnostics.push(...clockRes.diagnostics.filter(d => clockSpec.solver !== 'stm32f4-pll' || d.code !== 'CLOCK_USB_INEXACT'));
  if (!clockRes.solution) {
    throw new ResolveError('时钟求解失败', diagnostics);
  }
  const clock = clockRes.solution;
  const peripheralsForClock = project.peripherals ?? {};
  const clockActive = (id:string) => !!peripheralsForClock[id]?.mode && peripheralsForClock[id]?.mode !== 'Disabled';
  const treeInput = {
    id: device.id, o: clockOptions.overrides ?? {}, rcc: project.rcc ?? {}, input: clock.vcoInHz,
    active: Object.keys(peripheralsForClock).filter(clockActive),
    rtc: peripheralsForClock.RTC?.params?.clockSource,
    sai: peripheralsForClock.SAI1?.params, display: peripheralsForClock.LTDC?.params,
  };
  async function resolveTree<T>(reference:()=>T):Promise<T> {
    if (!nativeHost) return reference();
    const tree = await nativeHost('branches',treeInput) as T;
    if (process.env.HICODE_VERIFY_CORE === '1') {
      const {isDeepStrictEqual} = await import('node:util');
      const expected=reference();
      if (!isDeepStrictEqual(tree,expected)) throw Error(treeInput.id+' clock branches mismatch '+JSON.stringify({tree,expected}));
    }
    return tree;
  }
  let f0Tree: ReturnType<typeof f0Branches> | undefined;
  let f4Tree: ReturnType<typeof f4Clocks> | undefined;
  const f0UartClocks = new Map<string, number>();
  if (clockSpec.solver === 'stm32f0-pll') {
    const o = project.clocks?.overrides ?? {},
      r = project.rcc;
    const f = f0Tree = await resolveTree(()=>f0Branches(
      device.id,
      o,
      r ?? {},
      project.peripherals?.RTC?.params?.clockSource,
      clockActive,
    ));
    for (const uart of f.serial) {
      f0UartClocks.set(
        uart.name,
        { pclk: clock.pclk1, sysclk: clock.sysclk, lse: 32768, hsi: 8e6 }[uart.source],
      );
    }
    const invalid = (message: string) => diagnostics.push(err('CLOCK_F0_INVALID', message, 'RCC'));
    const usb = project.peripherals?.USB;
    if (usb?.mode && usb.mode !== 'Disabled') {
      const p = usb.params ?? {};
      const reject = (msg: string) => diagnostics.push(err('F0_USB_CONFIG', msg, 'USB'));
      if (!device.peripherals.some(x => x.instance === 'USB')) reject('当前芯片不支持 USB。');
      if ((p.usbRole ?? 'device') !== 'device' || (p.usbClass ?? 'hid') !== 'hid') reject('F0 当前仅支持 HID 鼠标设备。');
      for (const key of ['vid','pid']) {
        if (p[key] != null && !/^(0x)?[0-9a-f]{4}$/i.test(String(p[key]))) reject(key.toUpperCase() + ' 需要四位十六进制数。');
      }
      for (const key of ['manufacturer','product']) {
        if (p[key] != null && !/^[ -~]{1,31}$/.test(String(p[key]))) reject('USB 描述符需要 1 至 31 个可打印 ASCII 字符。');
      }
      if (usb.irqs?.some(i => i.irq === 'USB_IRQn' && !i.enabled)) reject('HID 鼠标需要启用 USB_IRQn。');
      if (/^(TSSOP20|UFQFPN28)$/.test(project.device.package) && (project.pins?.PA9?.signal || project.pins?.PA10?.signal))
        reject('USB 与 PA9、PA10 共用封装引脚，请先解除冲突。');
    }
    if (!f.usb) clock.usbHz = null;
    if (f.usb && !clock.usbHz) invalid('USB 需要准确的 48 MHz');
    if (
      f.pll &&
      (clock.vcoOutHz > 48e6 || clock.vcoOutHz < 16e6 || clock.inputHz < 1e6 || clock.inputHz > 24e6) &&
      !clockRes.diagnostics.some((d) => d.severity === 'error')
    )
      invalid('PLL 输入应为 1–24 MHz，输出应为 16–48 MHz');
    if (f.adc && o.adcSource === 'pclk' && (![2, 4].includes(clock.adcDiv ?? 0) || (clock.adcHz ?? 0) > 14e6))
      invalid('ADC 必须使用 PCLK /2、/4 且不能超过 14 MHz');
    if (f.hse && r?.hse === 'off') invalid('当前时钟路径需要 HSE，请在 RCC 启用或切换时钟源');
    if (f.hse && (hseHz < (r?.hse === 'bypass' ? 1e6 : 4e6) || hseHz > 32e6)) invalid('HSE 输入频率超出范围');
    if (f.use48 && !f.hsi48) invalid('此型号没有 HSI48');
    const hasSignal = (signal: string) => pkg.pins.some((p) => p.mux?.some((m) => m.signal === signal));
    if (f.lse && !hasSignal('RCC_OSC32_IN')) invalid('当前封装没有 LSE 引脚，请切换低速时钟源');
    if (r?.mco && r.mco !== 'none') {
      if (!hasSignal('RCC_MCO')) invalid('当前封装没有 MCO 引脚');
      if (!f0McoDiv.includes(r.mcoDiv) || (!f.mcoDiv && r.mcoDiv !== 1)) invalid('此型号不支持所选 MCO 分频');
      if (
        project.pins?.PA8 &&
        project.pins.PA8.signal !== 'RCC_MCO' &&
        project.pins?.PA9?.signal !== 'RCC_MCO'
      )
        invalid('MCO 与 PA8 当前分配冲突');
    }
    clock.rtcHz = f.rtcSrc === 'hse' ? hseHz / 32 : f.rtcSrc === 'lsi' ? 40000 : 32768;
  }
  if (clockSpec.solver === 'stm32f4-pll') {
    const o = project.clocks?.overrides ?? {};
    const peripherals = project.peripherals ?? {};
    const active = clockActive;
    const f = f4Tree = await resolveTree(()=>f4Clocks(device.id,o,project.rcc??{},clock.vcoInHz,active,peripherals.SAI1?.params, peripherals.LTDC?.params));
    const invalid = (message:string) => diagnostics.push(err('CLOCK_F4_INVALID',message,'RCC'));
    const range = (value:number,min:number,max:number) => Number.isInteger(value) && value>=min && value<=max;
    if (f.usb && !clock.usbHz) invalid('USB 需要 48 MHz，请调整 PLLQ 或降低 HCLK');
    if ((f.sdio || f.rng) && clock.vcoOutHz / clock.pll.q > 48e6+1) invalid('SDIO/RNG 时钟不能超过 48 MHz');
    if (f.useI2s && (!range(f.i2sN,50,432) || !range(f.i2sR,2,7) || !range(f.i2sQ,2,15) ||
        f.i2sVco<100e6 || f.i2sVco>432e6)) invalid('PLLI2S 参数无效，VCO 应为 100–432 MHz');
    if (f.useSai && (!range(f.saiN,50,432) || !range(f.saiR,2,7) || !range(f.saiQ,2,15) ||
        f.saiVco<100e6 || f.saiVco>432e6)) invalid('PLLSAI 参数无效，VCO 应为 100–432 MHz');
    if (f.sai && (!range(f.i2sDiv,1,32) || !range(f.saiDiv,1,32))) invalid('SAI 分频应为 1–32');
    if (f.lcd && ![2,4,8,16].includes(f.lcdDiv)) invalid('LCD 分频应为 2、4、8 或 16');
    if (active('RTC') && peripherals.RTC?.params?.clockSource==='hse' && (!range(f.rtcDiv,2,31) || hseHz/f.rtcDiv>1e6))
      invalid('RTC 的 HSE 分频应为 2–31，分频后不超过 1 MHz');
    if (f.external && !range(f.externalHz,1,192e6)) invalid('外部音频时钟超出范围');
    if (f.external && f.mco2!=='none') invalid('PC9 不能同时用于 I2S_CKIN 和 MCO2');
    for (const [pin,signal,enabled] of [
      ['PA8','RCC_MCO_1',!!project.rcc?.mco && project.rcc.mco!=='none'],
      ['PC9','RCC_MCO_2',f.mco2!=='none'],['PC9','I2S_CKIN',f.external],
    ] as const) {
      if (!enabled) continue;
      if (!pkg.pins.some(p=>p.name===pin && p.mux?.some(m=>m.signal===signal))) invalid('当前封装不支持 '+signal);
      if (project.pins?.[pin] && project.pins[pin]!.signal!==signal) invalid(signal+' 与 '+pin+' 的现有分配冲突');
    }
  }
  if (clockSpec.solver === 'stm32f1-pll') {
    const rtc = project.peripherals?.RTC;
    const lse = project.rcc?.lse || (rtc?.mode && (rtc.params?.clockSource ?? 'lse') === 'lse');
    const signals = [
      ...(project.rcc?.hse !== 'off' ? ['RCC_OSC_IN', 'RCC_OSC_OUT'] : []),
      ...(lse ? ['RCC_OSC32_IN', 'RCC_OSC32_OUT'] : []),
    ];
    for (const signal of signals) {
      const pin = pkg.pins.find(p => p.mux?.some(m => m.signal === signal));
      if (!pin) {
        diagnostics.push(err('CLOCK_OSC_PIN_MISSING', '当前封装没有 ' + signal + ' 引脚', 'RCC'));
      } else if (project.pins?.[pin.name] && project.pins[pin.name]!.signal !== signal) {
        diagnostics.push(err('CLOCK_OSC_CONFLICT', signal + ' 与 ' + pin.name + ' 的现有分配冲突', pin.name));
      }
    }
    if (project.rcc?.mco && project.rcc.mco !== 'none' && project.pins?.PA8 && project.pins.PA8.signal !== 'RCC_MCO') {
      diagnostics.push(err('CLOCK_MCO_CONFLICT','MCO 输出与 PA8 的现有分配冲突','PA8'));
    }
    const active = Object.entries(project.peripherals ?? {}).filter(([,p]) => !!p.mode).map(([id]) => id);
    if (active.some(id => /^USB(_OTG_FS)?$/.test(id)) && !clock.usbHz) {
      diagnostics.push(err('CLOCK_USB_REQUIRED', '已启用 USB，需要精确的 48 MHz 时钟', 'USB'));
    }
    if (active.some(id => /^ADC/.test(id)) && (clock.adcHz ?? 0) > 14e6) {
      diagnostics.push(err('CLOCK_ADC_OVER_MAX', 'ADC 时钟超过 14 MHz', 'ADC'));
    }
  }

  const pinByName = new Map(pkg.pins.map((p) => [p.name, p]));
  const resolved = new Map<string, ResolvedPin>();
  const touch = project.peripherals?.TSC ?? project.peripherals?.TOUCHSENSING;
  const samples = new Set(tscGroups(Object.values(project.pins ?? {}).map(p => p.signal), touch?.params)
    .map(group => group.sample));
  const usedPins = new Set<string>();

  for (const [pinName, cfg] of Object.entries(project.pins ?? {})) {
    const pin = pinByName.get(pinName);
    if (!pin) {
      diagnostics.push(err('PIN_NOT_FOUND', `工程引用了封装中不存在的引脚 ${pinName}`, pinName));
      continue;
    }
    if (pin.type !== 'io' || pin.port === undefined || pin.index === undefined) {
      diagnostics.push(err('PIN_NOT_IO', `${pinName} 不是可配置 IO 引脚`, pinName));
      continue;
    }

    const gpioMode = GPIO_SIGNALS[cfg.signal];
    if (gpioMode) {
      resolved.set(pinName, {
        name: pinName,
        port: pin.port,
        index: pin.index,
        signal: cfg.signal,
        mode: gpioMode,
        label: cfg.label,
        initHigh: cfg.init === 'high',
        pull: cfg.pull,
        speed: cfg.speed,
        otype: cfg.otype,
        extiLine: cfg.extiLine,
        extiMode: cfg.extiMode,
        extiEdge: cfg.extiEdge,
        extiPreempt: cfg.extiPreempt,
        extiSub: cfg.extiSub,
      });
      usedPins.add(pinName);
      continue;
    }

    const mux = pin.mux?.find((m) => m.signal === cfg.signal);
    if (!mux) {
      diagnostics.push(
        err(
          'PIN_NO_MUX',
          `${pinName} 不支持信号 ${cfg.signal}（可用：${(pin.mux ?? []).map((m) => m.signal).join(', ') || '无'}）`,
          pinName,
        ),
      );
      continue;
    }

    const timerMatch = /^(TIM\d+)_CH(\d+)$/.exec(cfg.signal);
    const timerConfig = timerMatch ? project.peripherals?.[timerMatch[1]!] : undefined;
    const timerInput =
      timerMatch !== null &&
      timerConfig?.params?.[`ch${timerMatch[2]}Mode`] === 'input' &&
      (timerConfig?.params?.[`ch${timerMatch[2]}InputSelection`] ?? 'direct') === 'direct';
    const auto = autoElectrical(cfg.signal, device.family, project.peripherals);
    if (tscPad.test(cfg.signal)) auto.otype = samples.has(cfg.signal) ? 'opendrain' : 'pushpull';
    resolved.set(pinName, {
      name: pinName,
      port: pin.port,
      index: pin.index,
      signal: cfg.signal,
      mode:
        mux.af === 'ANALOG' || /^(ADC|DAC|COMP[12]_IN)/.test(cfg.signal)
          ? 'analog'
          : timerInput && device.family.startsWith('STM32F1')
            ? 'gpio-in'
            : auto.mode,
      af: mux.af,
      label: cfg.label,
      pull: (/^(COMP[12]_IN|TSC_G)/.test(cfg.signal) || (cfg.signal.startsWith('SDIO_')&&device.family.startsWith('STM32F1'))) ? 'none' : cfg.pull ?? auto.pull,
      speed: cfg.speed ?? auto.speed,
      otype: (auto.otype==='opendrain' && /^U(S)?ART\d+_TX$/.test(cfg.signal)) || /^(I2C\d+_|CEC$|TSC_G|SDIO_|ETH_)/.test(cfg.signal) ? auto.otype : cfg.otype ?? auto.otype,
      extiLine: cfg.extiLine,
      extiMode: cfg.extiMode,
      extiEdge: cfg.extiEdge,
      extiPreempt: cfg.extiPreempt,
      extiSub: cfg.extiSub,
    });
    usedPins.add(pinName);
  }

  // 同一条非 GPIO 信号不允许占两个引脚
  const bySignal = new Map<string, ResolvedPin[]>();
  for (const pin of resolved.values()) {
    if (pin.signal.startsWith('GPIO_')) continue;
    const list = bySignal.get(pin.signal) ?? [];
    list.push(pin);
    bySignal.set(pin.signal, list);
  }
  for (const [signal, list] of bySignal) {
    if (list.length > 1) {
      diagnostics.push(
        err(
          'PIN_DUPLICATE_SIGNAL',
          `信号 ${signal} 被分配给多个引脚：${list.map((p) => p.name).join(', ')}`,
          signal,
        ),
      );
    }
  }

  const extiLines = new Map<number, string>();
  for (const pin of resolved.values()) {
    if (!pin.extiMode) continue;
    const existing = extiLines.get(pin.index);
    if (existing) {
      diagnostics.push(
        err(
          'EXTI_LINE_DUPLICATE',
          `EXTI${pin.index} 已被 ${existing} 占用，不能再分配给 ${pin.name}`,
          pin.name,
        ),
      );
    } else {
      extiLines.set(pin.index, pin.name);
    }
  }

  const uarts: ResolvedUart[] = [];

  const dcmiConfig = project.peripherals?.DCMI;
  if (dcmiConfig?.mode) {
    const params = dcmiConfig.params ?? {};
    const mode = String(params.dcmiMode ?? (String(params.syncMode ?? '') === 'embedded' ? 'embedded8' : 'external8'));
    const width = Number(String(params.dataWidth ?? (mode.includes('external') ? mode.replace('external', '') : '8')) || 8);
    const external = !mode.startsWith('embedded');
    const required = [`DCMI_PIXCLK`, ...Array.from({ length: width }, (_, i) => `DCMI_D${i}`)];
    if (external) required.push('DCMI_HSYNC', 'DCMI_VSYNC');
    for (const signal of required) {
      if (!pkg.pins.some((pin) => pin.type === 'io' && pin.mux?.some((mux) => mux.signal === signal))) {
        diagnostics.push(err('DCMI_PIN_UNSUPPORTED', `${device.id} 封装不支持 ${signal}，不能使用 ${mode}`, 'DCMI'));
        break;
      }
    }
    const dmaStream = dcmiConfig.dma?.[0]?.stream;
    const devDcmi = device.peripherals.find((item) => item.instance === 'DCMI');
    const slots = routing(device.id)?.routes.DCMI;
    const streams = slots ? Object.keys(slots) : [...new Set((devDcmi?.dma ?? []).map((row) => row.stream))];
    if (dmaStream && streams.length > 0 && !streams.includes(dmaStream)) {
      diagnostics.push(err('DCMI_DMA_STREAM_UNSUPPORTED', `${device.id} 不支持 DCMI ${dmaStream}`, 'DCMI'));
    }
  }

  for (const [instance, pcfg] of Object.entries(project.peripherals ?? {})) {
    const dev = device.peripherals.find((p) => p.instance === instance);
    if (!dev) {
      // Memory banks are logical configurations of a single FSMC/FMC controller.
      const bank = /^FSMC_(NOR[1-4]|NAND[1-4]|CF|SDRAM[12])$/.exec(instance)?.[1];
      if (bank) {
        const n = bank.slice(-1);
        const select = bank.startsWith('NOR') ? 'NE' + n : bank.startsWith('SDRAM') ? 'SDNE' + (Number(n) - 1)
          : bank === 'CF' ? 'NCE4_1' : 'NCE' + n;
        if (device.peripherals.some(({ instance: controller }) =>
          (controller === 'FSMC' || controller === 'FMC') &&
          pkg.pins.some(pin => pin.mux?.some(m => m.signal === controller + '_' + select)))) continue;
        diagnostics.push(err('PERIPHERAL_NOT_PRESENT', device.id + ' 当前封装不支持存储区 ' + instance, instance));
        continue;
      }
      if (device.family.startsWith('STM32F4')) {
        diagnostics.push(err('PERIPHERAL_NOT_PRESENT', `${device.id} 没有外设 ${instance}，不能生成初始化代码`, instance));
      }
      continue;
    }
    const args = pcfg.params ?? {};
    const invalidParam = (key: string) => diagnostics.push(err('PERIPHERAL_PARAMETER_UNSUPPORTED',
      device.id + ' 的 ' + instance + ' 不支持 ' + key + ' = ' + args[key], instance));
    if (/^TIM\d+$/.test(instance) && !/^TIM[1-58]$/.test(instance) && args.counterMode && args.counterMode !== 'up')
      invalidParam('counterMode');
    if (/^ADC\d?$/.test(instance) && args.commonMode && args.commonMode !== 'independent' &&
        !device.peripherals.some(d => d.instance === 'ADC2')) invalidParam('commonMode');
    if (args.flowControl === 'rtscts' && (/^UART\d/.test(instance) ||
        !['RTS', 'CTS'].every(role => pkg.pins.some(pin => pin.mux?.some(m => m.signal === instance + '_' + role)))))
      invalidParam('flowControl');
    if (instance === 'HASH' && /STM32F41[57]/.test(device.id) &&
        ['sha224','sha256'].includes(String(args.algorithm))) invalidParam('algorithm');
    if (instance === 'CRYP' && args.mode === 'ctr' && args.algorithm && args.algorithm !== 'aes')
      invalidParam('mode');
    const ip = pack.ips.get(dev.ip);
    if (!ip) continue;
    if (pcfg.mode && !['Enabled', 'Disabled', 'Disable'].includes(pcfg.mode) && (dev.excludeModes?.includes(pcfg.mode) || !ip.modes.some((mode) => mode.id === pcfg.mode))) {
      diagnostics.push(err('PERIPHERAL_MODE_UNSUPPORTED', `${device.id} 的 ${instance} 不支持模式 ${pcfg.mode}`, instance));
      continue;
    }
    if (ip.kind !== 'serial') continue;
    const availableModes = ip.modes.filter((m) => !dev.excludeModes?.includes(m.id));
    const mode = availableModes.find((m) => m.id === pcfg.mode) ?? availableModes[0];
    if (!mode) {
      diagnostics.push(err('IP_MODE_MISSING', `IP ${ip.id} 没有任何工作模式`, instance));
      continue;
    }

    if (ip.kind !== 'serial') continue;

    const params = resolveParams(ip, mode, pcfg.params);
    const needRoles = serialRoles(mode.id, params);
    const groups = device.family==='STM32F1' ? serialGroups[instance] : undefined;
    const group = groups?.find(names=>needRoles.every(role=>{
      const signal = instance+'_'+role;
      const existing = findBySignal(resolved,signal);
      return existing ? names.includes(existing.name) :
        pkg.pins.some(p=>names.includes(p.name) && !resolved.has(p.name) && p.mux?.some(m=>m.signal===signal));
    }));
    if(groups && !group){
      diagnostics.push(err('PIN_UNASSIGNED',instance+' 无法在同一组 AFIO 映射中分配所需引脚',instance));
      continue;
    }
    const missing: PinRequirement[] = [];
    for (const role of needRoles) {
      const signal = `${instance}_${role}`;
      if (findBySignal(resolved, signal)) continue;
      const candidates = pkg.pins
        .filter((p) => p.type === 'io' && (!group || group.includes(p.name)) && p.mux?.some((m) => m.signal === signal))
        .map((p) => p.name);
      missing.push({ id: `${instance}.${role}`, signal, candidates });
    }

    if (missing.length > 0) {
      const fixed = new Map([...resolved.values()].map((p) => [p.signal, p.name]));
      const pending = missing.filter(req => !fixed.has(req.signal));
      const native = nativeHost ? await nativeHost('pins', {
        requirements: pending, used: [...resolved.keys()],
      }) as {assignment?: [string,string][]; conflict?: {reason:string}} : undefined;
      const result = native
        ? {assignment:native.assignment && new Map(native.assignment), conflict:native.conflict}
        : solvePins({requirements: missing, fixed, forbidden: new Set(resolved.keys())});
      if (result.assignment) {
        for (const [signal, pinName] of result.assignment) {
          if (fixed.has(signal)) continue;
          const pin = pinByName.get(pinName)!;
          const mux = pin.mux?.find((m) => m.signal === signal);
          const auto = autoElectrical(signal, device.family, project.peripherals);
          resolved.set(pinName, {
            name: pinName,
            port: pin.port!,
            index: pin.index!,
            signal,
            mode:
              mux?.af === 'ANALOG' || /^(ADC|DAC)/.test(signal)
                ? 'analog'
                : auto.mode,
            af: mux?.af,
            pull: auto.pull,
            speed: auto.speed,
            otype: auto.otype,
          });
          usedPins.add(pinName);
        }
      } else {
        diagnostics.push(
          err(
            'PIN_UNASSIGNED',
            `无法为 ${instance} 分配引脚：${result.conflict?.reason ?? '无可行解'}`,
            instance,
          ),
        );
      }
    }

    const rolePin = (role: string) => needRoles.includes(role) ? findBySignal(resolved, instance+'_'+role) : undefined;
    if (needRoles.some(role=>!rolePin(role))) {
      diagnostics.push(err('UART_PINS_MISSING',instance+' 缺少必要引脚 '+needRoles.filter(role=>!rolePin(role)).join('/'),instance));
      continue;
    }

    const clockHz = clockSpec.solver === 'stm32f0-pll'
      ? f0UartClocks.get(instance) ?? clock.pclk1
      : dev.bus === 'APB2' ? clock.pclk2 : clock.pclk1;
    const baudRate = Number(params.baudRate ?? 115200);
    const baudError = calcBaudError(clockHz, baudRate, params.overSampling === '8' ? 8 : 16);
    if (baudError > 0.03) {
      diagnostics.push({
        severity: 'warning',
        code: 'BAUD_ERROR',
        message: `${instance} 波特率误差 ${(baudError * 100).toFixed(2)}%（时钟 ${clockHz} Hz，目标 ${baudRate} bps）`,
        subjects: [{ kind: 'peripheral', id: instance }],
      });
    }

    uarts.push({
      instance,
      mode: mode.id,
      base: dev.base,
      bus: dev.bus,
      clockGate: dev.clockGate,
      irq: dev.irq ?? [],
      clockHz,
      baudRate,
      baudError,
      wordLength: String(params.wordLength ?? '8b'),
      parity: String(params.parity ?? 'none'),
      stopBits: String(params.stopBits ?? '1'),
      flowControl: needRoles.includes('CTS') && needRoles.includes('RTS') ? 'rtscts' : String(params.flowControl ?? 'none'),
      dataDirection: String(params.dataDirection ?? 'rx_tx'),
      overSampling: String(params.overSampling ?? '16'),
      oneBitMethod: Boolean(params.oneBitMethod),
      clockPolarity: String(params.clockPolarity ?? 'low'),
      clockPhase: String(params.clockPhase ?? '1edge'),
      lastBit: String(params.lastBit ?? 'disable'),
      address: Number(params.address ?? 0),
      wakeUp: String(params.wakeUp ?? 'idle'),
      irdaMode: String(params.irdaMode ?? 'normal'),
      linBreak: String(params.linBreak ?? '10b'),
      guardTime: Number(params.guardTime ?? 0),
      prescaler: Number(params.prescaler ?? 0),
      smartcardNack: String(params.smartcardNack ?? 'disable'),
      nvic: pcfg.nvic,
      irqs: pcfg.irqs,
      pins: { tx:rolePin('TX'), rx:rolePin('RX'), ck:rolePin('CK'), rts:rolePin('RTS'), cts:rolePin('CTS') },
    });
  }

  const pins = [...resolved.values()].sort((a, b) =>
    a.port === b.port ? a.index - b.index : a.port.localeCompare(b.port),
  );

  const peripherals = project.peripherals ?? {};
  const checks = Object.entries(peripherals).flatMap(([id,cfg])=>{
    if (!cfg.mode || cfg.mode === 'Disabled') return [];
    const required = networkPins(id,device.family,cfg,pins.some(p=>p.signal.startsWith(id+'_ULPI_')));
    return required ? [{id,required,groups:device.family==='STM32F1'?canRemaps[id]:undefined}] : [];
  });
  if (nativeHost && checks.length) {
    const issues = await nativeHost('resources', {
      device:device.id, checks, pins:pins.map(({name,signal})=>({name,signal})),
    }) as [string,string,string][];
    for (const [code,message,owner] of issues) diagnostics.push(err(code,message,owner));
  } else {
    for (const {id,required,groups} of checks) {
      const missing=required.filter(signal=>!pins.some(p=>p.signal===signal));
      if(missing.length)diagnostics.push(err('PERIPHERAL_PINS_MISSING',id+' 缺少必要引脚 '+missing.join('、'),id));
      if(groups&&!groups.some(group=>pins.filter(p=>required.includes(p.signal)).every(p=>group.includes(p.name))))
        diagnostics.push(err('CAN_REMAP',id+' 收发引脚必须使用同一组 AFIO 重映射',id));
    }
    if (usbConflict(device.id, id => Boolean(peripherals[id]?.mode && peripherals[id]?.mode !== 'Disabled')))
      diagnostics.push(err('USB_CAN_CONFLICT', 'USB 与 CAN 共用专用 SRAM，无法同时使用。', 'USB'));
  }
  if (device.family === 'STM32F1' || device.family === 'STM32F4') {
    const f4 = device.family === 'STM32F4';
    const activeUsb = (f4 ? ['USB_OTG_FS','USB_OTG_HS'] : ['USB','USB_OTG_FS'])
      .filter(id => peripherals[id]?.mode && peripherals[id]?.mode !== 'Disabled');
    if (activeUsb.length > 1)
      diagnostics.push(err('USB_MULTIPLE', '当前工程只支持一个 USB 控制器。', 'USB'));
    for (const id of activeUsb) {
      const cfg = peripherals[id]!;
      const u = cfg.params ?? {};
      if (f4) {
        const signals = Array.from(resolved.values()).map(pin => pin.signal).filter(x => x.startsWith(id+'_'));
        const phy = signals.some(x=>x.includes('_ULPI_')) ? 'ulpi' : 'internal';
        const required = f4Signals(id, {phy, ...u});
        if ((u.phy && u.phy !== phy) || required.some(x=>!signals.includes(x)) ||
            signals.some(x=>phy==='ulpi' ? !x.includes('_ULPI_') : x.includes('_ULPI_')))
          diagnostics.push(err('USB_PINS', 'USB 接口与引脚不匹配，需要 ' + required.join(', '), id));
      }
      if (![u.vid ?? '0483',u.pid ?? '5710'].every(x => /^(0x)?[0-9a-f]{1,4}$/i.test(String(x))))
        diagnostics.push(err('USB_DESCRIPTOR', 'VID 和 PID 必须是 1–4 位十六进制数。', id));
      const classes = f4 || id === 'USB' ? ['hid', 'keyboard', 'custom', 'cdc'] : ['hid'];
      const roles = f4 ? ['device','host'] : id === 'USB' ? ['device'] : ['device', 'host', 'otg'];
      if (!classes.includes(String(u.usbClass ?? 'hid')) || !roles.includes(String(u.usbRole ?? 'device')))
        diagnostics.push(err('USB_MODE', '当前控制器不支持所选 USB 角色或设备类。', id));
      if (['host', 'otg'].includes(String(u.usbRole)) &&
          (!['both','mouse','keyboard'].includes(String(u.hidInterfaces ?? 'both')) ||
           !['boot','report'].includes(String(u.hidProtocol ?? 'boot')) ||
           !['decoded','raw','both'].includes(String(u.hidCallback ?? 'decoded'))))
        diagnostics.push(err('USB_HID_HOST', 'HID 主机接口、协议或回调模式无效。', id));
      const power = Number(u.maxPower ?? 100);
      if (!Number.isInteger(power) || power < 0 || power > 500 ||
          [u.manufacturer, u.product, u.serial].some(x => String(x ?? '').length > 126))
        diagnostics.push(err('USB_DESCRIPTOR', '最大电流应为 0–500 mA，描述符字符串最多 126 个 UTF-16 码元。', id));
      const requiredIrq = id === 'USB' ? 'USB_LP_CAN1_RX0_IRQn' : id === 'USB_OTG_HS' ? 'OTG_HS_IRQn' : 'OTG_FS_IRQn';
      if (u.stackEnabled !== false && cfg.irqs?.some(x => x.irq === requiredIrq && !x.enabled))
        diagnostics.push(err('USB_IRQ', 'USB 协议栈需要启用 ' + requiredIrq, id));
      const pin = id === 'USB' ? u.disconnectPin : ['host','otg'].includes(String(u.usbRole)) && u.vbusPin;
      if (pin && (resolved.get(String(pin))?.signal !== 'GPIO_Output' || (id !== 'USB' && pin === (id==='USB_OTG_HS'?'PB13':'PA9'))))
        diagnostics.push(err('USB_CONTROL_PIN', '请配置独立的 GPIO 输出控制引脚。', id));
    }
  }
  // ST high-density F101/F103 errata §2.3.9. NADV can drive PB7 even
  // without an explicit NADV pin assignment. Time-sharing remains possible.
  if (/\/STM32F10[13][A-Z][CDE]/.test(device.id) &&
      device.peripherals.some(p => p.instance === 'FSMC') &&
      Object.entries(peripherals).some(([id, cfg]) =>
        /^FSMC_(NOR[1-4]|NAND[1-4]|CF)$/.test(id) && cfg.mode === 'Enabled')) {
    const signal = resolved.get('PB7')?.signal;
    const tim = peripherals.TIM4;
    const i2c = signal === 'I2C1_SDA' && peripherals.I2C1?.mode === 'Enabled';
    const output = signal === 'TIM4_CH2' && tim?.mode === 'Enabled' &&
      ['output', 'pwm', 'pwm1', 'pwm2', 'compare'].includes(String(tim.params?.ch2Mode));
    if (i2c || output) {
      diagnostics.push({
        severity: 'warning',
        code: 'FSMC_NADV_PB7',
        message: `PB7 上的 ${signal} 与 FSMC_NADV 冲突。根据 ST 芯片勘误 2.3.9，` +
          (i2c ? '请在接线允许时将 I2C1 重映射到 PB8/PB9，或确保没有外部存储器访问后，在 I2C1 通信期间暂停 FSMC 时钟。'
               : '使用 FSMC 时请勿在 PB7 输出 TIM4_CH2，请改用其他可用引脚或通道。'),
        subjects: [{ kind: 'peripheral', id: 'FSMC' }, { kind: 'peripheral', id: i2c ? 'I2C1' : 'TIM4' }],
      });
    }
  }

  return {
    file: project,
    packDir: pack.dir,
    device,
    pkg,
    clock,
    f0Tree,
    f4Tree,
    pins,
    uarts,
    templatesRoot: pack.templatesRoot,
    dialect: pack.dialect,
    clockSpec,
    ipSpecs: pack.ips,
    diagnostics,
  };
}

function findBySignal(pins: Map<string, ResolvedPin>, signal: string): ResolvedPin | undefined {
  for (const pin of pins.values()) {
    if (pin.signal === signal) return pin;
  }
  return undefined;
}

function resolveParams(
  ip: IpSpec,
  mode: IpMode,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, spec] of Object.entries(mode.params ?? {})) {
    out[key] = spec.default;
  }
  return { ...out, ...overrides };
}

export function calcBaudError(clockHz: number, baud: number, overSampling = 16): number {
  if (baud <= 0) return 1;
  const divisions = overSampling === 8 ? 8 : 16;
  const usartDiv = clockHz / (divisions * baud);
  let mantissa = Math.floor(usartDiv);
  let fraction = Math.round((usartDiv - mantissa) * divisions);
  if (fraction === divisions) {
    mantissa += 1;
    fraction = 0;
  }
  const actual = clockHz / (divisions * (mantissa + fraction / divisions));
  return Math.abs(actual - baud) / baud;
}

function err(code: string, message: string, id: string): Diagnostic {
  return { severity: 'error', code, message, subjects: [{ kind: 'pin', id }] };
}

export type { DevicePin };
