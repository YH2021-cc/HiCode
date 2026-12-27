import {hasIrMux,cecDivider} from '../../../../src/core/f0aux';
import {hasCrcPolynomial} from '../../../../src/core/crc';
import { exitMotion } from '../transitions';
import PropertyPanel from './PropertyPanel';
import {requests} from '../../../../src/core/routes';
import {RouteTab, RouteContext} from './RouteTab';
import BooleanField from './BooleanField';
import { routes } from '../../../shared/pinRoutes';
import { Empty } from './PinFlow';
import { Icon } from './PackageDrawing';
import { f0Branches } from '../../../../src/solver/f0Profile';
import F0Rcc from './F0Rcc';
import F4Rcc from './F4Rcc';
import { F1Rcc } from './F1Rcc';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { DmaRow, GuiPeripheral, GuiState, NvicEntry } from '../../../shared/types';
import ChipView from './ChipView';
import SdioPanel from './SdioPanel';
import UartConfig from './UartConfig';
import Dropdown from './Dropdown';
import GpioSettingsTable from './GpioSettingsTable';
import WatchdogConfig from './WatchdogConfig';
import DmaConfig from './DmaConfig';
import NvicConfig from './NvicConfig';
import AnalogPanel from './AnalogPanel';
import AdcPanel from './AdcPanel';
import DacPanel from './DacPanel';
import CompPanel from './CompPanel';
import CecPanel from './CecPanel';
import TscPanel from './TscPanel';
import RtcPanel from './RtcPanel';
import TimerPanel, { timerInfo } from './TimerPanel';
import I2cPanel from './I2cPanel';
import SpiPanel from './SpiPanel';
import I2sPanel from './I2sPanel';
import F1UsbSettings from './F1UsbSettings';
import UsbPanel from './UsbPanel';
import CanPanel from './CanPanel';
import FsmcPanel from './FsmcPanel';
import EthPanel from './EthPanel';
import DcmiPanel from './DcmiPanel';
import ExtiConfig from './ExtiConfig';
import DebugConfig, { type DebugMode } from './DebugConfig';
import SysTickConfig from './SysTickConfig';
import FreeRtosPanel from './FreeRtosPanel';
import LvglPanel from './LvglPanel';
import { propertyTip as explainProperty } from '../propertyTips';

interface Props {
  undo?: () => void;
  state: GuiState;
  busy: boolean;
  onAssign: (pin: string, signal: string | null) => void | Promise<void>;
  onAssignMany: (entries: { pin: string; signal: string | null }[]) => void | Promise<void>;
  onLabel: (pin: string, label: string) => void;
  onPinConfig: (
    pin: string,
    patch: {
      init?: 'low' | 'high';
      pull?: 'none' | 'up' | 'down';
      speed?: 'low' | 'medium' | 'high' | 'veryhigh';
      otype?: 'pushpull' | 'opendrain';

      extiLine?: number;

      extiMode?: 'interrupt' | 'event';

      extiEdge?: 'rising' | 'falling' | 'both';
      extiPreempt?: number;
      extiSub?: number;
    },
  ) => void;
  onPeripheral: (instance: string, mode: string | null, params?: Record<string, unknown>) => void | Promise<void>;
  onConfig: (
    instance: string,
    patch: {
      constants?: { name: string; value: string }[];
      nvic?: { enabled: boolean; preempt: number; sub: number };
      dma?: DmaRow[];
      irqs?: { name: string; irq: string; enabled: boolean; preempt: number; sub: number }[];
    },
  ) => void | Promise<void>;
  onRcc: (patch: Partial<import('../../../shared/types').RccConfig>) => Promise<void>;
  onSys: (patch: Partial<import('../../../shared/types').SysConfig>) => void | Promise<void>;
  onMiddleware: (patch: Partial<import('../../../shared/types').MiddlewareConfig>) => void | Promise<void>;
  onManagePacks: () => void;
  onNvic: (patch: { priorityGroup?: number; forceDma?: boolean; core?: NvicEntry[] }) => void | Promise<void>;
}

interface TreeItem {
  key: string;
  label: string;
  kind: 'system' | 'peripheral' | 'middleware' | 'placeholder';
  peripheral?: GuiPeripheral;
  unsupported?: boolean;
  active?: boolean;
  tag?: string;
  tagClass?: string;
}

interface TreeGroup {
  name: string;
  items: TreeItem[];
}

const SYSTEM_ORDER = ['DMA', 'GPIO', 'IWDG', 'NVIC', 'SysTick', 'EXTI', 'Debug', 'WWDG'];

const GROUP_TIPS: Record<string, string> = {
  'System Core': '内核与系统级配置：DMA、GPIO、看门狗、中断控制器等',
  Analog: '模拟外设：ADC 模数转换器、DAC 数模转换器',
  Timers: '定时器与实时时钟：PWM、输入捕获、编码器、RTC 等',
  Connectivity: '通信接口：串口、SPI、I2C、CAN、USB、SDIO、FSMC 等',
  Multimedia: '多媒体接口：I2S 音频等',
  Middleware: '中间件：FreeRTOS、LVGL、FatFS、LwIP',
  Computing: '运算加速外设：CRC、RNG、CRYP、HASH',
};

const TREE_TIPS: Record<string, string> = {
  DMA: '直接存储器访问：外设与内存之间自动搬运数据，不占用 CPU',
  GPIO: '通用输入输出：配置引脚方向、上下拉、速度、开漏/推挽和初始电平',
  IWDG: '独立看门狗：由 LSI 独立时钟驱动，程序跑飞时复位芯片，适合长时间监控',
  NVIC: '嵌套向量中断控制器：配置中断优先级分组、抢占优先级和子优先级',
  WWDG: '窗口看门狗：由 APB1 时钟驱动，必须在指定窗口内喂狗，适合严格时序监控',
  EXTI: '外部中断/事件控制器：管理 EXTI0–15 的引脚映射、触发边沿和中断/事件模式',
  Debug: '调试接口：Serial Wire / JTAG / Trace，选择后自动占用对应调试引脚',
  ADC1: '12 位模数转换器 1：把模拟电压转换为数字量，支持规则/注入通道和 DMA',
  ADC2: '12 位模数转换器 2：与 ADC1 共享部分通道，可独立或双重模式采样',
  ADC3: '12 位模数转换器 3：F1 高容量型号的第三路 ADC，支持独立采样和 DMA',
  DAC: '12 位数模转换器：把数字量转换为模拟电压输出',
  RTC: '实时时钟：独立计数年月日时分秒，可由 LSE、LSI 或 HSE/128 提供时钟',
  USART1: '通用同步/异步收发器 1：支持异步串口、同步时钟、硬件流控、DMA 和中断',
  USART2: '通用同步/异步收发器 2：APB1 上的串口，支持异步/同步、流控、DMA 和中断',
  USART3: '通用同步/异步收发器 3：APB1 上的串口，支持异步/同步、流控、DMA 和中断',
  USART6: '通用同步/异步收发器 6：APB2 上的串口，支持异步/同步、流控、DMA 和中断',
  UART4: '通用异步收发器 4：仅支持异步串口、DMA 和中断',
  UART5: '通用异步收发器 5：仅支持异步串口、DMA 和中断',
  SPI1: '串行外设接口 1：APB2 上的全双工/半双工 SPI，可做主/从、DMA 和中断',
  SPI2: '串行外设接口 2：APB1 上的 SPI，可做主/从、DMA 和中断，也可复用为 I2S',
  SPI3: '串行外设接口 3：APB1 上的 SPI，可做主/从、DMA 和中断，也可复用为 I2S',
  I2C1: '内部集成电路总线 1：两线制主/从总线，支持 7/10 位地址、DMA 和中断',
  I2C2: '内部集成电路总线 2：两线制主/从总线，支持 7/10 位地址、DMA 和中断',
  I2C3: '内部集成电路总线 3：F1 部分型号的第三路 I2C，支持主/从和 DMA',
  CAN1: 'CAN 总线控制器 1：支持标准帧/扩展帧、过滤器、回环和中断',
  CAN2: 'CAN 总线控制器 2：F1 互联型型号的第二路 CAN，与 CAN1 共享过滤器组',
  USB_OTG_FS: 'USB OTG FS：支持 Device/Host/OTG，使用 STM32 USB OTG Library',
  USB_OTG_HS: 'USB OTG 高速接口：支持高速设备/主机/OTG 模式',
  SDIO: 'SD 卡/MMC 接口：支持 1/4/8 位总线、DMA、中断和 SD 协议',
  FSMC: '灵活静态存储控制器：驱动 NOR/PSRAM、NAND、PC Card 等外部存储器',
  FMC: '灵活存储控制器：驱动外部 SRAM、SDRAM、NAND、NOR 等',
  CRC: '循环冗余校验：硬件计算 CRC，用于数据完整性校验',
  RNG: '硬件随机数发生器：产生真随机数，用于加密和安全场景',
  CRYP: '硬件加密处理器：支持 AES、DES、TDES 等对称加密',
  HASH: '硬件哈希处理器：支持 MD5、SHA-1、SHA-224、SHA-256',
  CEC: '消费电子控制：通过 HDMI-CEC 单线总线控制影音设备',
  DCMI: '数字摄像头接口：接收并口摄像头数据，支持 DMA 和裁剪',
  I2S2: 'I2S 接口 2：音频数据/时钟，由 SPI2 复用',
  I2S3: 'I2S 接口 3：音频数据/时钟，由 SPI3 复用',
  USB_DEVICE: '配置 USB 设备类与描述符。请先开启 USB 设备模式。双角色模式共用协议栈开关。',
  USB_HOST: '配置 USB 主机。请先开启主机或双角色模式。双角色模式共用协议栈开关。',
  USB: 'USB Device FS：8 个双向端点，使用 STM32 USB-FS-Device Library',
  ETH: '以太网 MAC：支持 RMII/MII、DMA、MAC 过滤和流控',
  FreeRTOS: '实时操作系统：任务调度、信号量、队列、软件定时器等',
  LVGL: '嵌入式图形库：控件、动画、字体和显示驱动',
  FatFS: 'FAT 文件系统：在 SD 卡、Flash 等存储介质上读写 FAT 文件',
  LwIP: '轻量级 TCP/IP 协议栈：为以太网提供 IP、TCP、UDP、DHCP 等协议',
};

function treeTip(key: string): string {
  if (TREE_TIPS[key]) return TREE_TIPS[key];
  if (/^TIM\d+$/.test(key)) {
    const n = Number(key.slice(3));
    if ([1, 8, 9, 10, 11].includes(n)) return `${key} 高级定时器：支持互补 PWM、死区、刹车、编码器和输入捕获`;
    if ([6, 7].includes(n)) return `${key} 基本定时器：只有计数和更新中断，常用于定时和触发 DAC`;
    return `${key} 通用定时器：支持 PWM、输入捕获、输出比较、编码器和单脉冲`;
  }
  if (/^ADC\d+$/.test(key)) return `${key} 模数转换器：把模拟电压转换为数字量，支持规则/注入通道`;
  if (/^DAC\d*$/.test(key)) return `${key} 数模转换器：把数字量转换为模拟电压`;
  return `${key}：配置该外设的模式、参数、引脚、DMA 和中断`;
}

const PROPERTY_TIPS: Record<string, string> = {
  Mode: '选择外设的工作模式；不同模式会改变可用参数和引脚功能',
  'Clock Prescaler': 'ADC 时钟分频：ADC 时钟 = PCLK2 / 分频值，频率越低采样越稳，但转换越慢',
  'Data Alignment': '数据对齐：右对齐时转换结果低位对齐；左对齐时高位对齐，便于 8 位读取',
  'Scan Conversion Mode': '扫描模式：开启后按 Rank 顺序依次转换多个通道，需配合 DMA 使用',
  'Continuous Conversion Mode': '连续转换：一次启动后不断重复转换，直到手动停止',
  'Discontinuous Conversion Mode': '间断模式：每次触发只转换指定数量的通道，然后等待下一次触发',
  'Number Of Conversion': '规则组转换通道数：设置 Rank 1..n 共转换几个通道',
  'External Trigger Conversion Source': '规则组外部触发源：选择软件启动或某个定时器/EXTI 事件启动转换',
  'External Trigger Conversion Edge': '外部触发边沿：选择上升沿、下降沿或双边沿触发',
  Channel: '通道选择：选择该 Rank 对应的 ADC 输入通道或内部温度/Vrefint/Vbat 通道',
  'Sampling Time': '采样时间：采样保持时间越长，对高阻信号越准，但转换速度越慢',
  'Number Of Conversions': '注入组转换通道数：设置注入组依次转换几个通道',
  'Injected Conversion Mode': '注入组转换模式：设置注入通道的扫描/间断方式',
  'Injected Sampling Time': '注入通道采样时间：注入组的采样保持时间',
  'Enable Analog WatchDog Mode': '模拟看门狗：转换值超出上下限时产生中断，用于电压监控',
  'Watchdog Mode': '看门狗监控模式：选择监控单个通道或全部规则/注入通道',
  'High Threshold': '模拟看门狗上限：转换结果高于该值时触发',
  'Low Threshold': '模拟看门狗下限：转换结果低于该值时触发',
  'Watchdog Channel': '选择模拟看门狗监控的 ADC 通道',
  Resolution: 'ADC 分辨率：12/10/8/6 位，位数越低转换越快',
  'EOC Selection': '转换结束标志：单通道结束或整个序列结束时置位 EOC',
  'DMA Continuous Requests': 'DMA 连续请求：DMA 模式下持续产生请求，直到传输完成',
  'Overrun behaviour': '溢出行为：ADC 数据未及时读取时覆盖旧数据或保留旧数据',
  'Baud Rate': '波特率：串口每秒传输的位数，收发双方必须一致',
  'Word Length': '字长：一帧数据的位数，通常 8 位或 9 位',
  Parity: '校验位：无校验、偶校验或奇校验，用于简单差错检测',
  'Stop Bits': '停止位：一帧结束的停止位长度，通常 1 位或 2 位',
  'Hardware Flow Control': '硬件流控：使用 RTS/CTS 引脚控制发送节奏，防止接收溢出',
  'Over Sampling': '过采样：对同一信号多次采样求平均，提高有效分辨率',
  Prescaler: '预分频：把输入时钟除以该值，决定计数器/外设的工作频率',
  'Counter Period': '计数周期（ARR）：计数器从 0 计到该值后溢出，决定 PWM 频率',
  'Counter Mode': '计数模式：向上、向下或中央对齐计数',
  'Clock Division': '时钟分频：定时器内部采样时钟的附加分频',
  'Auto-reload preload': '自动重装载预装载：使能后 ARR 在更新事件时生效，避免波形抖动',
  'Repetition Counter': '重复计数：高级定时器每 N 次溢出才产生一次更新事件',
  Pulse: '比较值（CCR）：决定 PWM 占空比，占空比 = Pulse / (Period + 1)',
  Polarity: '输出极性：选择通道输出高电平有效或低电平有效',
  'Idle State': '空闲状态：定时器停止时输出引脚的电平',
  'Break State': '刹车状态：刹车输入有效时输出引脚的电平',
  'Dead Time': '死区时间：互补 PWM 上下管切换之间插入的等待时间，防止直通',
  'Frame Format': '帧格式：选择 Motorola/ TI 等 SPI 时序格式',
  'Data Size': '数据帧长度：SPI 一次传输 4~16 位数据',
  'First Bit': '位序：先发送 MSB 或 LSB',
  'Baud Rate Prescaler': 'SPI 波特率分频：SPI 时钟 = PCLK / 分频值',
  'Clock Polarity': '时钟极性 CPOL：空闲时 SCK 为高或低',
  'Clock Phase': '时钟相位 CPHA：在第一个或第二个时钟边沿采样',
  'NSS Signal': '片选信号：硬件 NSS 或软件片选',
  'Clock Speed': 'I2C 时钟频率：标准 100 kHz、快速 400 kHz 或快速+ 1 MHz',
  'Duty Cycle': 'I2C 占空比：快速模式下 SCL 高低电平比例',
  'Addressing Mode': '地址模式：7 位或 10 位从机地址',
  'Own Address': '本机地址：作为从机时使用的 I2C 地址',
  'DMA Requests': 'DMA 请求：为该外设选择要使用的 DMA 通道和方向',
  'GPIO output level': 'GPIO 输出电平：初始化后的默认高/低电平',
  'GPIO mode': 'GPIO 模式：输入、输出、复用功能或模拟',
  'GPIO Pull-up/Pull-down': '上下拉：内部上拉、下拉或浮空',
  'Maximum output speed': '输出速度：引脚翻转速率，速度越高噪声越大',
  'User Label': '用户标签：给引脚起一个便于代码阅读的名字',
  'Pin Name': '引脚名称：芯片封装上的物理引脚名',
  'Signal on Pin': '引脚功能：该引脚当前分配的复用功能信号',
  'NVIC Interrupt': '中断使能：开启该外设的中断并设置抢占/子优先级',
  'DMA Request': 'DMA 请求：选择通道、方向、优先级和传输宽度',
};

function propertyTip(text: string): string | undefined {
  const base = text.replace(/[:：]\s*$/, '').replace(/\s+\d+$/, '');
  return PROPERTY_TIPS[text] ?? PROPERTY_TIPS[base];
}


const CATALOG: Record<string, string[]> = {
  Analog: ['ADC1', 'ADC2', 'ADC3', 'DAC'],
  Timers: [
    'TIM1',
    'TIM2',
    'TIM3',
    'TIM4',
    'TIM5',
    'TIM6',
    'TIM7',
    'TIM8',
    'TIM9',
    'TIM10',
    'TIM11',
    'TIM12',
    'TIM13',
    'TIM14',
    'RTC',
  ],
  Connectivity: [
    'USART1',
    'USART2',
    'USART3',
    'USART6',
    'UART4',
    'UART5',
    'SPI1',
    'SPI2',
    'SPI3',
    'I2C1',
    'I2C2',
    'I2C3',
    'CAN1',
    'CAN2',
    'FSMC',
    'FMC',
    'SDIO',
    'USB',
    'USB_OTG_FS',
    'USB_OTG_HS',
  ],
  Middleware: ['FreeRTOS', 'LVGL', 'FatFS', 'LwIP'],
  Computing: ['CRC'],
};

export default function PinoutTab({
  undo,
  state,
  busy,
  onAssign,
  onAssignMany,
  onLabel,
  onPinConfig,
  onPeripheral,
  onConfig,
  onNvic,
  onRcc,
  onSys,
  onMiddleware,
  onManagePacks,
}: Props) {
  const family = state.project.pack.startsWith('st.stm32f1') ? 'STM32F1' : state.project.family;
  const [expanded, setExpanded] = useState<Set<string>>(new Set(['System Core', 'Connectivity']));
  const [selection, setSelection] = useState<{ kind: string; id: string } | null>(null);
  const [pinName, setPinName] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [hoverTip, setHoverTip] = useState<{ text: string; left: number; top: number } | null>(null);
  const [unavailable, setUnavailable] = useState<string | null>(null);
  const [lvglMissing, setLvglMissing] = useState(false);
  const [pinConflictOpen, setPinConflictOpen] = useState(false);
  const [saiNotice, setSaiNotice] = useState(false);
  const pinConflicts = useMemo(() => {
    const signals = new Map<string, string[]>();
    const exti = new Map<number, string[]>();
    for (const pin of state.pins) {
      if (pin.signal && !pin.signal.startsWith('GPIO_')) {
        const list = signals.get(pin.signal) ?? [];
        list.push(pin.name);
        signals.set(pin.signal, list);
      }
      if (pin.extiMode) {
        const line = pin.extiLine ?? pin.index;
        const list = exti.get(line) ?? [];
        list.push(pin.name);
        exti.set(line, list);
      }
    }
    return {
      signals: [...signals.entries()].filter(([, pins]) => pins.length > 1),
      exti: [...exti.entries()].filter(([, pins]) => pins.length > 1),
    };
  }, [state.pins]);
  const pinErrors = state.diagnostics.filter(
    (item) => item.severity === 'error' && (item.code.startsWith('PIN_') || item.code.startsWith('EXTI_')),
  );
  const pinConflictCount = pinConflicts.signals.length + pinConflicts.exti.length + pinErrors.length;
  useEffect(() => {
    if (pinConflictCount > 0) setPinConflictOpen(true);
  }, [pinConflictCount]);

  const [leftWidth, setLeftWidth] = useState<number>();
  const [treeFilter, setTreeFilter] = useState('');
  const layout = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  const controllers = state.peripherals.filter(p=>p.kind==='usb');
  const usbController = family === 'STM32F1' || family.startsWith('STM32F4')
    ? controllers.find(p=>state.objectConfigs[p.instance]?.mode && state.objectConfigs[p.instance]?.mode !== 'Disabled') ?? controllers[0] : undefined;
  const usbConfig = usbController && state.objectConfigs[usbController.instance];
  const usbParams = usbConfig?.params ?? {};
  const groups = useMemo<TreeGroup[]>(() => {
    const isF4Baseline = state.project.pack.startsWith('st.stm32f4');
    const byName = new Map(state.peripherals.map((p) => [p.instance, p]));
    const objectOn = (id: string) => Boolean(state.objectConfigs[id]?.mode);
    const instances = new Set(state.peripherals.map((peripheral) => peripheral.instance));
    const explicitPeripherals = state.peripherals.length > 0;
    if (!explicitPeripherals) {
      for (const pin of state.pins) {
        for (const signal of pin.candidates) {
          const instance = signal.split('_')[0];
          if (!instance) continue;
          if (/^ADC\d{2,}$/.test(instance)) continue;
          if (
            /^(ADC|DAC|TIM|RTC|USART|UART|SPI|I2S|I2C|CAN|CEC|HDMI_CEC|ETH|USB(_OTG_(FS|HS))?|SDIO|CRC|RNG|CRYP|HASH|DCMI|FSMC|FMC)\d*$/.test(
              instance,
            )
          ) {
            instances.add(instance);
          }
        }
      }
    }
    const fsmcActive = Object.entries(state.objectConfigs).some(
      ([key, cfg]) => key.startsWith('FSMC_') && cfg.mode === 'Enabled',
    );
    const makeItem = (item: string, category: string): TreeItem => {
      const peripheral = byName.get(item);
      const timer = category === 'Timers' && !item.startsWith('RTC') ? timerInfo(item) : null;
      const tag =
        timer?.kind === 'advanced'
          ? 'Advanced'
          : timer?.kind === 'basic'
            ? 'Basic'
            : timer
              ? 'General'
              : undefined;
      return peripheral
        ? {
            key: item,
            label: item,
            kind: 'peripheral' as const,
            peripheral,
            tag,
            tagClass: timer?.kind,
          }
        : {
            key: item,
            label: item,
            kind: 'placeholder' as const,
            active: (item==='FSMC'||item==='FMC') ? fsmcActive : objectOn(item),
            tag,
            tagClass: timer?.kind,
          };
    };
    const entries = [...instances];
    if (
      !entries.some((item) => item === 'FSMC' || item === 'FMC') &&
      state.pins.some((pin) => pin.candidates.some((signal) => signal.startsWith('FSMC_')))
    ) {
      entries.push('FSMC');
    }
    const categorized = (pattern: RegExp, category: string) =>
      entries
        .filter((item) => pattern.test(item))
        .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
        .map((item) => makeItem(item, category));

    const hasDma = !!state.dmaMemory?.length || state.peripherals.some((p) => p.active && (p.dma?.length ?? 0) > 0);
    const hasIrq =
      state.peripherals.some(
        (p) =>
          p.nvic?.enabled ||
          p.irqs?.some((irq) => irq.enabled) ||
          (state.nvic.forceDma && !!p.active && !!p.dma?.length),
      ) ||
      state.pins.some((pin) => pin.extiMode === 'interrupt') ||
      state.sys.systick?.enabled === true ||
      Object.entries(state.objectConfigs).some(
        ([name, config]) =>
          /^TIM\d+$/.test(name) && config.mode === 'Enabled' && Boolean(config.params?.updateInterrupt),
      );
    const instanceHas = (pattern: RegExp) =>
      state.peripherals.some((peripheral) => pattern.test(peripheral.instance));
    const systemNames = explicitPeripherals
      ? SYSTEM_ORDER.filter((name) => {
          if (name === 'DMA') return state.peripherals.some((p) => p.dma?.length) || instanceHas(/^DMA\d*$/);
          if (name === 'IWDG') return instanceHas(/^IWDG$/);
          if (name === 'WWDG') return instanceHas(/^WWDG$/);
          return true;
        })
      : SYSTEM_ORDER;
    const system: TreeItem[] = systemNames.map<TreeItem>((name) => {
      let active = false;
      if (name === 'GPIO') active = state.pins.some((pin) => pin.signal);
      else if (name === 'DMA') active = hasDma;
      else if (name === 'NVIC') active = hasIrq;
      else if (name === 'SysTick') active = state.sys.systick?.enabled === true;
      else if (name === 'EXTI')
        active = state.pins.some((pin) => pin.extiLine !== undefined && Boolean(pin.extiMode));
      else if (name === 'Debug') active = (state.sys.debug ?? 'swd') !== 'none';
      else if (name === 'IWDG' || name === 'WWDG') active = objectOn(name);
      return { key: name, label: name, kind: 'system', active };
    });

    if (family === 'STM32F1' || family.startsWith('STM32F0') || isF4Baseline)
      system.unshift({ key: 'RCC', label: 'RCC', kind: 'system', active: true });
    const middleware = (CATALOG.Middleware ?? []).map<TreeItem>((item) => ({
      key: item,
      label: item,
      kind: 'middleware',
      active:
        item === 'FreeRTOS'
          ? state.project.middlewareConfig.freertos.enabled
          : item === 'LVGL'
            ? state.project.middlewareConfig.lvgl.enabled
            : objectOn(item),
    }));

    if (usbController) {
      const stackOn = !!usbConfig?.mode && usbParams.stackEnabled !== false;
      for (const key of ['USB_DEVICE', ...(usbController.instance.startsWith('USB_OTG_')?['USB_HOST']:[])]) {
        const allowed = key==='USB_DEVICE' ? usbParams.usbRole!=='host' : ['host','otg'].includes(String(usbParams.usbRole));
        middleware.push({key,label:key,kind:'middleware',active:allowed&&stackOn,unsupported:!allowed||!usbConfig?.mode});
      }
    }
    const connectivity = categorized(
      /^(USART|UART|SPI|I2C|FMPI2C|CAN|CEC|HDMI_CEC|ETH|USB(_OTG_(FS|HS))?|SDIO|FSMC|FMC|SPDIFRX)\d*$/,
      'Connectivity',
    );
    const multimedia = categorized(/^(I2S\d+|SAI\d+|DCMI|IRTIM)$/, 'Multimedia');
    const display = categorized(/^(LTDC|DMA2D)$/, 'Display');

    return [
      { name: 'System Core', items: system.filter((item) => !['SysTick', 'EXTI'].includes(item.key)) },
      { name: 'Connectivity', items: connectivity },
      { name: 'Analog', items: categorized(/^(ADC|DAC|COMP|TSC|TOUCHSENSING)\d*$/, 'Analog') },
      { name: 'Timers', items: categorized(/^(TIM\d+|LPTIM\d*|RTC)$/, 'Timers') },
      {
        name: 'Multimedia',
        items: multimedia,
      },
      { name: '系统时基与中断', items: system.filter((item) => ['SysTick', 'EXTI'].includes(item.key)) },
      { name: 'Middleware', items: middleware },
      {
        name: 'Computing',
        items: categorized(/^(CRC|RNG|CRYP|HASH)$/, 'Computing'),
      },
      { name: 'Display', items: display },
    ];
  }, [state]);

  const names: Record<string, string> = {
    'System Core': '内核与系统',
    Connectivity: '通信接口',
    Analog: '模拟外设',
    Timers: '定时器',
    Middleware: '中间件',
    Display: '显示',
    Computing: '计算',
    Multimedia: '多媒体',
  };
  const visibleGroups = treeFilter.trim()
    ? groups
        .map((group) => ({
          ...group,
          items: group.items.filter((item) =>
            (
              item.label +
              ' ' +
              item.key +
              ' ' +
              (item.key === 'Debug' ? 'SYS' : '') +
              ' ' +
              (names[group.name] ?? group.name)
            )
              .toLowerCase()
              .includes(treeFilter.trim().toLowerCase()),
          ),
        }))
        .filter((group) => group.items.length > 0)
    : groups;

  useEffect(() => {
    const move = (event: MouseEvent) => {
      if (!dragging.current || !layout.current) return;
      const left = layout.current.getBoundingClientRect().left;
      setLeftWidth(Math.min(window.innerWidth * 0.34, Math.max(196, event.clientX - left)));
    };
    const up = () => {
      dragging.current = false;
      document.body.style.cursor = '';
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    return () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
  }, []);

  useEffect(() => {
    const desired = new Map<string, string>();
    const add = (signal: string) => {
      const pin =
        state.pins.find((item) => item.signal === signal) ??
        state.pins.find((item) => !item.signal && item.candidates.includes(signal));
      if (pin) desired.set(signal, pin.name);
    };
    if (state.rcc.hse !== 'off') add('RCC_OSC_IN');
    if (state.rcc.hse === 'on' || (family === 'STM32F1' && state.rcc.hse === 'bypass')) add('RCC_OSC_OUT');
    const rtcLse =
      (family === 'STM32F1' || family.startsWith('STM32F4')) &&
      state.objectConfigs.RTC?.mode &&
      (state.objectConfigs.RTC.params?.clockSource ?? 'lse') === 'lse';
    const f0Lse =
      family.startsWith('STM32F0') &&
      f0Branches(
        state.project.deviceName,
        state.clockOverrides,
        state.rcc,
        state.objectConfigs.RTC?.params?.clockSource,
        (id) => !!state.objectConfigs[id]?.mode,
      ).lse;
    if (f0Lse || state.rcc.lse || rtcLse || (family.startsWith('STM32F4') && state.rcc.mco === 'lse')) {
      add('RCC_OSC32_IN');
      add('RCC_OSC32_OUT');
    }
    const debug = state.sys.debug ?? 'swd';
    const debugSignals =
      family.startsWith('STM32F0') && debug === 'swd'
        ? ['SYS_SWDIO', 'SYS_SWCLK']
        : debug === 'jtag5'
          ? ['SYS_JTMS-SWDIO', 'SYS_JTCK-SWCLK', 'SYS_JTDI', 'SYS_JTDO-TRACESWO', 'SYS_NJTRST']
          : debug === 'jtag4'
            ? ['SYS_JTMS-SWDIO', 'SYS_JTCK-SWCLK', 'SYS_JTDI', 'SYS_JTDO-TRACESWO']
            : debug === 'swd'
              ? ['SYS_JTMS-SWDIO', 'SYS_JTCK-SWCLK']
              : debug === 'trace'
                ? ['SYS_JTMS-SWDIO', 'SYS_JTCK-SWCLK', 'SYS_JTDO-TRACESWO']
                : [];
    for (const signal of debugSignals) add(signal);
    const managed = (signal: string | null) =>
      Boolean(signal && (/^SYS_(JT|NJTRST|SWDIO|SWCLK)/.test(signal) || signal.startsWith('RCC_OSC')));
    const kept = new Set(desired.values());
    const changes: { pin: string; signal: string | null }[] = [];
    for (const pin of state.pins) {
      if (managed(pin.signal) && !kept.has(pin.name)) changes.push({ pin: pin.name, signal: null });
    }
    for (const [signal, pinName] of desired) {
      const pin = state.pins.find((item) => item.name === pinName);
      if (pin && pin.signal !== signal) changes.push({ pin: pinName, signal });
    }
    if (changes.length > 0) void onAssignMany(changes);
  }, [
    state.rcc.hse,
    state.rcc.lse,
    state.rcc.mco,
    state.sys.debug,
    state.pins,
    family,
    state.objectConfigs,
    state.clockOverrides,
  ]);

  useEffect(() => {
    if (!modalOpen) return;
    const root = document.querySelector('.config-modal');
    if (!root) return;
    const apply = () => {
      root.querySelectorAll<HTMLElement>('.rcc-field').forEach((row) => {
        const label = row.textContent ?? '';
        const message = label.includes('High Speed Clock')
          ? '选择外部高速时钟。旁路模式从 OSC_IN 输入时钟。'
          : label.includes('Low Speed Clock')
            ? '选择低速外部时钟源。RTC 使用 LSE 时不能关闭。'
            : label.includes('Master Clock')
              ? '启用时钟输出，在时钟树中选择输出源和分频。'
              : label.includes('Clock Security')
                ? '检测外部高速时钟故障，启用前请先配置 HSE。'
                : '';
        const tip = message + (row.querySelector('small')?.textContent ?? '');
        if (tip) row.dataset.tip = tip;
      });
      root
        .querySelectorAll<HTMLElement>(
          '.uart-label, .dma-settings-row > span, .dma-field-label, .dma-check > span, .dma-head span, .nvic-head span',
        )
        .forEach((label) => {
          const text = label.textContent?.trim() ?? '';
          const tip = explainProperty(text);
          if (tip) {
            label.removeAttribute('title');
            label.dataset.tip = tip;
          }
        });
    };
    apply();
    const observer = new MutationObserver(apply);
    observer.observe(root, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [modalOpen, selection]);

  const selectedPeripheral =
    selection?.kind === 'peripheral' ? (state.peripherals.find((p) => p.instance === selection.id) ?? null) : null;
  const fsmcTreeActive = Object.entries(state.objectConfigs).some(
    ([key, cfg]) => key.startsWith('FSMC_') && cfg.mode === 'Enabled',
  );

  const toggle = (name: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  const [gates, setGates] = useState<Record<string, boolean>>({});
  const allItems = groups.flatMap((g) => g.items);
  const activeItem = (item: TreeItem) =>
    gates[item.key] ??
    Boolean(
      (item.key === 'FSMC'||item.key==='FMC')
        ? fsmcTreeActive
        : item.active || item.peripheral?.active || state.objectConfigs[item.key]?.mode,
    );
  const locked = !!selection && !allItems.some((i) => i.key === selection.id && activeItem(i));
  async function gate(item: TreeItem, on: boolean) {
    const k = item.key,
      p = item.peripheral;
    if (['GPIO', 'NVIC', 'EXTI', 'DMA', 'RCC'].includes(k)) {
      setGates((g) => ({ ...g, [k]: on }));
      return;
    }
    if (k === 'Debug') return onSys({ debug: on ? 'swd' : 'none' });
    if (k === 'SysTick') return onSys({ systick: { ...state.sys.systick, enabled: on } });
    if (usbController && (k === 'USB_DEVICE' || k === 'USB_HOST')) {
      return onPeripheral(usbController.instance,'Enabled',{...usbParams, stackEnabled:on});
    }
    if (k === 'FreeRTOS' || k === 'LVGL') {
      const key = k === 'LVGL' ? 'lvgl' : 'freertos';
      if (on && key === 'lvgl') {
        const installed = await window.mgcode.getInstalledMiddleware();
        if (!Object.keys(installed).some((x) => x.startsWith('lvgl-') && installed[x])) {
          setLvglMissing(true);
          return;
        }
      }
      return onMiddleware({ [key]: { ...state.project.middlewareConfig[key], enabled: on } });
    }
    const mode =
      p?.kind === 'serial'
        ? (p.modes.find((m) => m === 'Asynchronous') ?? p.modes[0])
        : k === 'SDIO'
          ? 'SD 4 bits Wide bus'
          : k === 'DCMI'
            ? p?.modes.find((x) => x !== 'Disabled')
            : 'Enabled';
    await onPeripheral(k, on ? (mode ?? 'Enabled') : null);
  }

  const [jump, inc] = useState(0);
  function preview(item: TreeItem) {
    setSelection({ kind: item.kind, id: item.key });
    setModalOpen(false);
    setPinName(null);
    inc((i) => i + 1);
    setHoverTip(null);
  }
  const focusKey = selection?.id;
  const route = focusKey ? routes(state, focusKey) : null;
  const first = route?.linked.find((p) => p.name === pinName) ?? route?.linked[0];

  const selectedSignal = state.pins.find((p) => p.name === (pinName ?? 'PA9'))?.signal;
  const selectedOwner =
    selection?.id ??
    (selectedSignal?.startsWith('SYS_')
      ? 'Debug'
      : allItems.find((t) => selectedSignal?.startsWith(t.key + '_'))?.key);
  const rank = (item: TreeItem) =>
    ['RCC', 'Debug', 'GPIO', 'IWDG', 'WWDG', 'DMA', 'NVIC', 'SysTick', 'EXTI'].indexOf(item.key);
  const open = (id: string) => {
    const item =
      allItems.find((t) => t.key === id) ??
      allItems.find((t) => id.startsWith(t.key + '_')) ??
      allItems.find((t) => t.key === 'GPIO');
    if (!item) return;
    if (item.unsupported) {
      setUnavailable(item.key);
      return;
    }
    setSelection({ kind: item.kind, id: item.key });

    setModalOpen(true);
  };
  return (
    <div className="pinout-layout" ref={layout}>
      <aside className="pinout-left ref-ui" style={{ width: leftWidth ?? 'clamp(220px,17.2vw,288px)' }}>
        <div className="bar">
          <h3>外设配置</h3>
          <span className="grow" />
          <small>{allItems.filter(activeItem).length} 项已启用</small>
        </div>
        <div className="pad">
          <label className="search pinout-pane-search">
            <Icon n="search" s={16} />
            <input
              value={treeFilter}
              onChange={(event) => setTreeFilter(event.target.value)}
              placeholder="搜索外设"
            />
            {treeFilter && (
              <button onClick={() => setTreeFilter('')}>
                <Icon n="x" />
              </button>
            )}
          </label>
        </div>
        {!visibleGroups.some((g) => g.items.length) && <div className="emptyTree">暂无匹配的外设</div>}
        <div
          className="scroll peripheral-list pinout-tree"
          onClickCapture={() => setHoverTip(null)}
          onMouseOver={(event) => {
            const el = (event.target as HTMLElement).closest<HTMLElement>('[data-tip]');
            if (!el) return;
            const rect = el.getBoundingClientRect();
            setHoverTip({
              text: el.dataset.tip ?? '',
              left: Math.min(rect.right + 8, window.innerWidth - 372),
              top: Math.min(rect.top, window.innerHeight - 100),
            });
          }}
          onMouseOut={(event) => {
            const next = event.relatedTarget as HTMLElement | null;
            if (!next?.closest?.('[data-tip]')) setHoverTip(null);
          }}
        >
          {visibleGroups
            .filter((group) => group.items.length)
            .map((group) => (
              <section className="tree-group" key={group.name}>
                <button
                  className="group tree-group-head"
                  aria-expanded={!!treeFilter.trim() || expanded.has(group.name)}
                  data-tip={GROUP_TIPS[group.name] ?? `${group.name} 分类`}
                  aria-label={`${group.name}：${GROUP_TIPS[group.name] ?? ''}`}
                  onClick={() => toggle(group.name)}
                >
                  <Icon
                    n={
                      group.name === 'Connectivity'
                        ? 'link'
                        : group.name === 'Timers'
                          ? 'clock'
                          : group.name === 'Analog'
                            ? 'wave'
                            : group.name === 'System Core'
                              ? 'cpu'
                              : 'layers'
                    }
                  />
                  {names[group.name] ?? group.name}
                  <span className="grow" />
                  <small>{group.items.length}</small>
                  <Icon n="right" s={14} />
                </button>
                <div className="tree-fold" inert={!treeFilter.trim() && !expanded.has(group.name)}>
                  <div className="tree-items">
                    {[...group.items]
                      .sort((a, b) =>
                        group.name === 'System Core'
                          ? rank(a) - rank(b)
                          : a.key.localeCompare(b.key, 'en', { numeric: true }),
                      )
                      .map((item) => {
                        const dev = item.peripheral;
                        const quick =
                          dev?.configurable &&
                          !item.unsupported &&
                          (dev.kind === 'serial' || dev.modes.length === 1);
                        const on = activeItem(item);
                        return (
                          <div className={'item ' + (selectedOwner === item.key ? 'on' : '')} key={item.key}>
                            <button
                              data-tip={treeTip(item.key)}
                              aria-label={item.label + '：' + treeTip(item.key)}
                              className="peripheral-name tree-item"
                              data-key={item.key}
                              data-off={!!item.unsupported || item.key === 'FatFS' || item.key === 'LwIP'}
                              onClick={() => {
                                if (
                                  item.unsupported ||
                                  (item.kind === 'middleware' && !['FreeRTOS','LVGL','USB_DEVICE','USB_HOST'].includes(item.key))
                                ) {
                                  setUnavailable(item.key);
                                  return;
                                }
                                preview(item);
                              }}
                            >
                              {item.key === 'Debug' ? 'SYS' : item.label}
                              {item.tag && <small>{item.tag}</small>}
                            </button>
                            <button
                              role="switch"
                              className={'switch ' + (on ? 'checked' : '')}
                              aria-checked={on}
                              aria-label={item.label}
                              disabled={busy || item.unsupported || ['FatFS', 'LwIP'].includes(item.key)}
                              title={
                                item.unsupported || ['FatFS', 'LwIP'].includes(item.key)
                                  ? (item.key.startsWith('USB_') ? treeTip(item.key) : '当前版本暂不支持')
                                  : (on ? '停用 ' : '启用 ') + item.label
                              }
                              onClick={() => {
                                void gate(item, !on);
                                preview(item);
                              }}
                            />
                          </div>
                        );
                      })}
                    {group.items.length === 0 && <p className="tree-empty">无</p>}
                  </div>
                </div>
              </section>
            ))}
        </div>
      </aside>

      <div
        className="splitter-v"
        onMouseDown={() => {
          dragging.current = true;
          document.body.style.cursor = 'col-resize';
        }}
      />

      <section className="pinout-right">
        {pinConflictCount > 0 && (
          <button className="pin-conflict-trigger" onClick={() => setPinConflictOpen(true)}>
            <strong>引脚冲突 {pinConflictCount} 项</strong>
            <span>查看详情与解决方法</span>
          </button>
        )}
        <ChipView
          jump={jump}
          focusKey={focusKey}
          state={state}
          selected={focusKey ? (first?.name ?? null) : pinName}
          open={open}
          undo={undo}
          related={route?.linked.map((p) => p.name) ?? []}
          panel={
            focusKey && (locked || !first) ? (
              <Empty
                state={state}
                k={focusKey}
                enabled={!locked}
                open={open}
                onAssign={onAssign}
                choose={setPinName}
              />
            ) : undefined
          }
          onSelect={(name, force) => {
            setPinName(name);
            if (force || !route?.linked.some((p) => p.name === name)) setSelection(null);
          }}
          onPinConfig={onPinConfig}
          onAssign={onAssign}
          onLabel={onLabel}
        />
      </section>

      {modalOpen && selection && (
        <div ref={exitMotion} className="modal-overlay editor" style={{ left: leftWidth ?? 'clamp(220px,17.2vw,288px)' }}>
          <div
            className={`config-modal ${selectedPeripheral?.kind === 'serial' ? 'wide' : ''} ${
              selection.id === 'GPIO' ||
              selection.id === 'DMA' ||
              selection.id === 'NVIC' ||
              selection.id === 'EXTI'
                ? 'xwide'
                : ''
            } ${
              selection.kind === 'middleware' ? 'mw-wide' : ''
            } ${selection.id === 'IWDG' || selection.id === 'WWDG' ? 'medium' : ''} ${
              selection.id.startsWith('ADC') ||
              selection.id === 'DAC' ||
              selection.id === 'RTC' ||
              selection.id === 'FSMC' || selection.id === 'FMC' ||
              /^TIM\d+$/.test(selection.id) ||
              /^(I2C|SPI|I2S)\d+$/.test(selection.id) ||
              selection.id === 'USB' ||
              selection.id === 'USB_OTG_FS' ||
              selection.id === 'USB_OTG_HS' ||
              selection.id === 'ETH'
                ? 'wide'
                : ''
            } ${/^CAN/i.test(selection.id) || selectedPeripheral?.kind === 'can' ? 'can-modal' : ''} ${selection.id === 'DCMI' ? 'dcmi-modal' : ''}`}
            onMouseDown={(event) => event.stopPropagation()}
            onMouseOver={(event) => {
              const el = (event.target as HTMLElement).closest<HTMLElement>('[data-tip]');
              if (!el) return;
              const rect = el.getBoundingClientRect();
              setHoverTip({
                text: el.dataset.tip ?? '',
                left: Math.min(Math.max(12, rect.left), window.innerWidth - 372),
                top: Math.min(rect.bottom + 7, window.innerHeight - 100),
              });
            }}
            onMouseOut={(event) => {
              const next = event.relatedTarget as HTMLElement | null;
              if (!next?.closest?.('[data-tip]')) setHoverTip(null);
            }}
          >
            <header className="config-modal-head">
              <button className="back" onClick={() => setModalOpen(false)}>
                <Icon n="cpu" />
                Pinout
              </button>
              <Icon n="right" s={14} />
              <span className="property-icon" aria-hidden="true"><Icon n="cpu" s={21} /></span>
              <div className="config-modal-title">
                <strong>{selectedPeripheral?.instance ?? selection.id}</strong>
                <small>
                  {(
                    {
                      RCC: 'Reset and Clock Control',
                      IWDG: 'Independent Watchdog',
                      WWDG: 'Window Watchdog',
                      Debug: 'System Debug',
                      GPIO: 'General Purpose I/O',
                      DMA: 'Direct Memory Access',
                      NVIC: 'Nested Vectored Interrupt Controller',
                    } as any
                  )[selection.id] ??
                    (selectedPeripheral?.kind === 'serial' ? 'Serial Communication' :
                     selectedPeripheral?.kind === 'can' ? 'Controller Area Network' : state.project.packageName)}
                </small>
              </div>
              {locked && (
                <span className="off-note" data-tip="请使用左侧外设名称旁的开关启用此项。">
                  Disabled · Enable in the sidebar
                </span>
              )}
              <button className="finish" onClick={() => setModalOpen(false)}>
                Done
              </button>
            </header>
            <div
              key={selection.id}
              className="config-modal-body property-editor"
              data-id={selection.id}
              data-locked={locked}
              onClickCapture={(e) => {
                if (locked && !(e.target as HTMLElement).closest('nav, [class*=tabs], summary')) {
                  e.stopPropagation();
                  e.preventDefault();
                }
              }}
            >
              <RouteContext.Provider value={{scope:selectedPeripheral?.instance??selection.id,state,busy,onConfig,onNvic,onSys,onPinConfig,
                onTimer:(id,patch)=>onPeripheral(id,'Enabled',patch),onRtc:patch=>onPeripheral('RTC','Enabled',patch)}}>
              {usbController && (selection.id==='USB_DEVICE'||selection.id==='USB_HOST') ? (
                <F1UsbSettings key={selection.id+usbController.instance} hz={state.clock.usbHz} f4={family.startsWith('STM32F4')} id={usbController.instance} page={selection.id} pins={state.pins} busy={busy}
                  params={usbParams} save={patch=>onPeripheral(usbController.instance,'Enabled',{...usbParams,...patch})}/>
              ) : selectedPeripheral ? (
                selectedPeripheral.kind === 'serial' ? (
                  <UartConfig
                    hasDma={requests(state.project.deviceId, selectedPeripheral.instance).length > 0}
                    packagePins={state.pins}
                    peripheral={selectedPeripheral}
                    pins={state.pins.filter((pin) => pin.signal?.startsWith(`${selectedPeripheral.instance}_`))}
                    family={family}
                    busy={busy}
                    onPeripheral={onPeripheral}
                    onConfig={onConfig}
                    onPinConfig={onPinConfig}
                    onLabel={onLabel}
                    onAssignMany={onAssignMany}
                  />
                ) : selectedPeripheral.kind === 'adc' ? (
                  <AdcPanel
                    hasDma={requests(state.project.deviceId, selectedPeripheral.instance).length > 0}
                    peripheral={selectedPeripheral}
                    config={state.objectConfigs[selectedPeripheral.instance]}
                    pins={state.pins}
                    availablePeripherals={state.peripherals.map((item) => item.instance)}
                    busy={busy}
                    onPeripheral={onPeripheral}
                    onConfig={onConfig}
                    onAssign={onAssign}
                    onAssignMany={onAssignMany}
                    onPinConfig={onPinConfig}
                    onLabel={onLabel}
                    family={family}
                  />
                ) : selectedPeripheral.kind === 'dac' ? (
                  <DacPanel
                    peripheral={selectedPeripheral}
                    config={state.objectConfigs[selectedPeripheral.instance]}
                    pins={state.pins}
                    family={family}
                    chip={state.project.deviceName}
                    flashKB={state.project.flashKB}
                    availablePeripherals={state.peripherals.map((item) => item.instance)}
                    hasIrq={!family.startsWith('STM32F1') || state.project.deviceName.startsWith('STM32F100')}
                    busy={busy}
                    onPeripheral={onPeripheral}
                    onConfig={onConfig}
                    onAssignMany={onAssignMany}
                    onPinConfig={onPinConfig}
                    onLabel={onLabel}
                  />
                ) : selectedPeripheral.kind === 'tsc' ? (
                  <TscPanel
                    peripheral={selectedPeripheral}
                    config={state.objectConfigs[selectedPeripheral.instance]}
                    pins={state.pins}
                    busy={busy}
                    onPeripheral={onPeripheral}
                    onAssignMany={onAssignMany}
                  />
                ) : selectedPeripheral.kind === 'cec' && family !== 'STM32F1' ? (
                  <CecPanel
                    peripheral={selectedPeripheral}
                    config={state.objectConfigs[selectedPeripheral.instance]}
                    pins={state.pins}
                    busy={busy}
                    onPeripheral={onPeripheral}
                    onAssignMany={onAssignMany}
                  />
                ) : selectedPeripheral.kind === 'comp' ? (
                  <CompPanel
                    peripheral={selectedPeripheral}
                    config={state.objectConfigs[selectedPeripheral.instance]}
                    pins={state.pins}
                    family={family}
                    busy={busy}
                    onPeripheral={onPeripheral}
                    onAssignMany={onAssignMany}
                    onPinConfig={onPinConfig}
                    onLabel={onLabel}
                  />
                ) : selectedPeripheral.kind === 'i2c' ? (
                  <I2cPanel
                    peripheral={selectedPeripheral}
                    config={state.objectConfigs[selectedPeripheral.instance]}
                    pins={state.pins}
                    family={family}
                    busy={busy}
                    onPeripheral={onPeripheral}
                    onConfig={onConfig}
                    onAssignMany={onAssignMany}
                    onPinConfig={onPinConfig}
                    onLabel={onLabel}
                  />
                ) : selectedPeripheral.kind === 'spi' ? (
                  <SpiPanel
                    peripheral={selectedPeripheral}
                    config={state.objectConfigs[selectedPeripheral.instance]}
                    pins={state.pins}
                    family={family}
                    clock={{ pclk1: state.clock.pclk1, pclk2: state.clock.pclk2 }}
                    busy={busy}
                    onPeripheral={onPeripheral}
                    onConfig={onConfig}
                    onAssignMany={onAssignMany}
                    onPinConfig={onPinConfig}
                    onLabel={onLabel}
                  />
                ) : selectedPeripheral.kind === 'i2s' ? (
                  <I2sPanel
                    peripheral={selectedPeripheral}
                    config={state.objectConfigs[selectedPeripheral.instance]}
                    pins={state.pins}
                    family={family}
                    i2sClockHz={
                      selectedPeripheral.instance === 'I2S2'
                        ? (state.clock.i2s2Hz ?? state.clock.sysclk)
                        : (state.clock.i2s3Hz ?? state.clock.sysclk)
                    }
                    busy={busy}
                    onPeripheral={onPeripheral}
                    onConfig={onConfig}
                    onAssignMany={onAssignMany}
                    onPinConfig={onPinConfig}
                    onLabel={onLabel}
                  />
                ) : selectedPeripheral.kind === 'usb' ? (
                  <UsbPanel
                    hz={state.clock.usbHz}
                    peripheral={selectedPeripheral}
                    config={state.objectConfigs[selectedPeripheral.instance]}
                    pins={state.pins}
                    family={family}
                    busy={busy}
                    onPeripheral={onPeripheral}
                    onConfig={onConfig}
                    onAssignMany={onAssignMany}
                    onPinConfig={onPinConfig}
                    onLabel={onLabel}
                  />
                ) : selectedPeripheral.kind === 'can' ? (
                  <CanPanel
                    peripheral={selectedPeripheral}
                    config={state.objectConfigs[selectedPeripheral.instance]}
                    pins={state.pins}
                    busy={busy}
                    onPeripheral={onPeripheral}
                    onConfig={onConfig}
                    onAssignMany={onAssignMany}
                    onPinConfig={onPinConfig}
                    onLabel={onLabel}
                    apb1Hz={state.clock.pclk1}
                    family={family}
                  />
                ) : selectedPeripheral.kind === 'eth' ? (
                  <EthPanel
                    peripheral={selectedPeripheral}
                    config={state.objectConfigs[selectedPeripheral.instance]}
                    pins={state.pins}
                    busy={busy}
                    onPeripheral={onPeripheral}
                    onConfig={onConfig}
                    onAssignMany={onAssignMany}
                    onPinConfig={onPinConfig}
                    onLabel={onLabel}
                  />
                ) : selectedPeripheral.kind === 'sdio' ? (
                  <SdioPanel
                    peripheral={selectedPeripheral}
                    config={state.objectConfigs[selectedPeripheral.instance]}
                    pins={state.pins}
                    family={family}
                    busy={busy}
                    onPeripheral={onPeripheral}
                    onConfig={onConfig}
                    onAssignMany={onAssignMany}
                    onPinConfig={onPinConfig}
                    onLabel={onLabel}
                  />
                ) : selectedPeripheral.kind === 'tim' ? (
                  <TimerPanel
                    id={selectedPeripheral.instance}
                    config={state.objectConfigs[selectedPeripheral.instance]}
                    family={family}
                    chip={state.project.deviceId}
                    flashKB={state.project.flashKB}
                    dacRemap={Boolean(state.objectConfigs.DAC?.params?.tim67DacDmaRemap)}
                    peripheral={selectedPeripheral}
                    pins={state.pins}
                    onPeripheral={onPeripheral}
                    onConfig={onConfig}
                    onAssignMany={onAssignMany}
                    onPinConfig={onPinConfig}
                    onLabel={onLabel}
                  />
                ) : selectedPeripheral.kind === 'rtc' ? (
                  <RtcPanel
                    state={state}
                    config={state.objectConfigs[selectedPeripheral.instance]}
                    family={family}
                    onPeripheral={onPeripheral}
                    onConfig={onConfig}
                    irqs={selectedPeripheral.irqs}
                  />
                ) : selectedPeripheral.kind === 'fsmc' ? (
                  <FsmcPanel
                    configs={state.objectConfigs}
                    pins={state.pins}
                    family={family}
                    onPeripheral={onPeripheral}
                    onAssignMany={onAssignMany}
                    onPinConfig={onPinConfig}
                    onLabel={onLabel}
                  />
                ) : selectedPeripheral.instance === 'DCMI' ? (
                  <DcmiPanel
                    peripheral={selectedPeripheral}
                    pins={state.pins}
                    busy={busy}
                    onPeripheral={onPeripheral}
                    onConfig={onConfig}
                    onAssignMany={onAssignMany}
                  />
                ) : (
                  <GenericPanel key={selection.id}
                    id={selectedPeripheral.instance}
                    state={state}
                    onPeripheral={onPeripheral}
                    onConfig={onConfig}
                  />
                )
              ) : (selection.id === 'FSMC'||selection.id==='FMC') ? (
                <FsmcPanel
                  configs={state.objectConfigs}
                  pins={state.pins}
                  family={family}
                  onPeripheral={onPeripheral}
                  onAssignMany={onAssignMany}
                  onPinConfig={onPinConfig}
                  onLabel={onLabel}
                />
              ) : /^TIM\d+$/.test(selection.id) ? (
                <TimerPanel
                  id={selection.id}
                  config={state.objectConfigs[selection.id]}
                  family={family}
                  chip={state.project.deviceId}
                  flashKB={state.project.flashKB}
                  dacRemap={Boolean(state.objectConfigs.DAC?.params?.tim67DacDmaRemap)}
                  onPeripheral={onPeripheral}
                />
              ) : selection.id === 'RCC' && family.startsWith('STM32F0') ? (
                <F0Rcc state={state} onRcc={onRcc} />
              ) : selection.id === 'RCC' && family.startsWith('STM32F4') ? (
                <F4Rcc state={state} onRcc={onRcc} />
              ) : selection.id === 'RCC' && family === 'STM32F1' ? (
                <F1Rcc state={state} onRcc={onRcc} />
              ) : selection.id === 'RTC' ? (
                <RtcPanel
                  state={state}
                  config={state.objectConfigs.RTC}
                  family={family}
                  onPeripheral={onPeripheral}
                  onConfig={onConfig}
                  irqs={state.peripherals.find((p) => p.instance === 'RTC')?.irqs ?? []}
                />
              ) : ['GPIO', 'DMA', 'NVIC', 'IWDG', 'SysTick', 'EXTI', 'Debug', 'WWDG'].includes(selection.id) ||
                selection.id.startsWith('ADC') ||
                selection.id === 'DAC' ||
                selection.kind === 'middleware' ? (
                <SystemPanel
                  kind={selection.kind}
                  id={selection.id}
                  state={state}
                  onPeripheral={onPeripheral}
                  onPinConfig={onPinConfig}
                  onLabel={onLabel}
                  onConfig={onConfig}
                  onAssign={onAssign}
                  busy={busy}
                  onNvic={onNvic}
                  onSys={onSys}
                  onMiddleware={onMiddleware}
                />
              ) : selection.id === 'DCMI' ? (
                <DcmiPanel
                  peripheral={state.peripherals.find((p) => p.instance === 'DCMI')!}
                  pins={state.pins}
                  busy={busy}
                  onPeripheral={onPeripheral}
                  onConfig={onConfig}
                  onAssignMany={onAssignMany}
                />
              ) : (
                <GenericPanel key={selection.id} id={selection.id} state={state} onPeripheral={onPeripheral} onConfig={onConfig} />
              )}
              </RouteContext.Provider>
            </div>
          </div>
        </div>
      )}
      {saiNotice && (
        <div ref={exitMotion} className="modal-backdrop">
          <div className="conflict-dialog">
            <h3>SAI1 使用限制</h3>
            <p>当前 SAI1 可以生成初始化和 DMA 代码，但以下内容尚未完成验证，使用时请自行确认：</p>
            <ul>
              <li>PLLI2S 自动求解按近似组合选择 N/Q/R，不能保证精确命中目标采样率。</li>
              <li>实际 MCLK 和采样率没有回读校验，需要逻辑分析仪或 I2S 从设备确认。</li>
              <li>F407 不支持 SAI 时钟分频配置；F429 支持。</li>
              <li>DMA 仅覆盖 SAI1_A 的 TX/RX；SAI1_B 尚未接入。</li>
              <li>未做真实音频链路验证。</li>
            </ul>
            <div className="form-actions">
              <button className="btn primary" onClick={() => setSaiNotice(false)}>
                继续配置
              </button>
            </div>
          </div>
        </div>
      )}
      {pinConflictOpen && pinConflictCount > 0 && (
        <div ref={exitMotion} className="modal-backdrop" onClick={() => setPinConflictOpen(false)}>
          <div className="conflict-dialog pin-conflict-modal" onClick={(event) => event.stopPropagation()}>
            <div className="pin-conflict-modal-head">
              <div>
                <h3>引脚冲突检查</h3>
                <p>
                  {pinConflicts.signals.length + pinConflicts.exti.length} 个冲突 · {pinErrors.length} 个错误
                </p>
              </div>
              <button className="icon-btn" onClick={() => setPinConflictOpen(false)} aria-label="关闭">
                ×
              </button>
            </div>
            <div className="pin-conflict-modal-body">
              {pinConflicts.signals.map(([signal, names]) => (
                <div className="pin-conflict-card" key={'signal-' + signal}>
                  <strong>{signal} 被重复分配</strong>
                  <p>{names.join('、')} 同时使用该信号。</p>
                  <div className="pin-conflict-actions">
                    <span>解决方法：只保留一个引脚，或关闭产生该信号的外设。</span>
                    <button
                      className="btn primary"
                      onClick={() => void onAssignMany(names.slice(1).map((pin) => ({ pin, signal: null })))}
                    >
                      保留 {names[0]}，解除其余
                    </button>
                  </div>
                </div>
              ))}
              {pinConflicts.exti.map(([line, names]) => (
                <div className="pin-conflict-card" key={'exti-' + line}>
                  <strong>EXTI{line} 被重复占用</strong>
                  <p>{names.join('、')} 同时映射到该 EXTI 线。</p>
                  <div className="pin-conflict-actions">
                    <span>解决方法：F4 每个 EXTI 线只能选择一个 GPIO，其余改为普通 GPIO 或换到别的 EXTI 线。</span>
                    <button
                      className="btn primary"
                      onClick={() => void onAssignMany(names.slice(1).map((pin) => ({ pin, signal: null })))}
                    >
                      保留 {names[0]}，解除其余
                    </button>
                  </div>
                </div>
              ))}
              {pinErrors
                .filter((item) => !item.code.startsWith('PIN_DUPLICATE') && !item.code.startsWith('EXTI_LINE'))
                .map((item) => (
                  <div className="pin-conflict-card" key={item.code + item.message}>
                    <strong>{item.code}</strong>
                    <p>{item.message}</p>
                    <div className="pin-conflict-actions">
                      <span>
                        解决方法：改选该引脚支持的候选复用信号；若该外设不再使用，请关闭对应外设后重新分配。
                      </span>
                    </div>
                  </div>
                ))}
            </div>
            <div className="form-actions">
              <button className="btn" onClick={() => setPinConflictOpen(false)}>
                稍后处理
              </button>
              <button className="btn primary" onClick={() => setPinConflictOpen(false)}>
                知道了
              </button>
            </div>
          </div>
        </div>
      )}
      {lvglMissing && (
        <div ref={exitMotion} className="modal-backdrop" onClick={() => setLvglMissing(false)}>
          <div className="conflict-dialog" onClick={(event) => event.stopPropagation()}>
            <h3>未安装 LVGL</h3>
            <p>
              当前没有可用的 LVGL 版本。请先在包管理器中安装 LVGL（v7.11.0、v8.4.0 或
              v9.3–v9.6），安装完成后才能打开 LVGL 配置面板。
            </p>
            <div className="form-actions">
              <button className="btn" onClick={() => setLvglMissing(false)}>
                稍后
              </button>
              <button
                className="btn primary"
                onClick={() => {
                  setLvglMissing(false);
                  onManagePacks();
                }}
              >
                打开包管理器
              </button>
            </div>
          </div>
        </div>
      )}
      {unavailable && (
        <div ref={exitMotion} className="modal-backdrop">
          <div className="conflict-dialog">
            <h3>中间件暂不可用</h3>
            <p>{unavailable} 配置尚未接入。请选择 FreeRTOS 或 LVGL 查看中间件设置。</p>
            <div className="form-actions">
              <button className="btn primary" onClick={() => setUnavailable(null)}>
                知道了
              </button>
            </div>
          </div>
        </div>
      )}
      {hoverTip &&
        createPortal(
          <span
            className="help-pop property-pop"
            style={{ left: hoverTip.left, top: hoverTip.top }}
            role="tooltip"
          >
            {hoverTip.text}
          </span>,
          document.body,
        )}
    </div>
  );
}

function SystemPanel({
  kind,
  id,
  state,
  onPeripheral,
  onPinConfig,
  onAssign,
  onLabel,
  onConfig,
  busy,
  onNvic,
  onSys,
  onMiddleware,
}: {
  kind: string;
  id: string;
  state: GuiState;
  onPeripheral: (instance: string, mode: string | null, params?: Record<string, unknown>) => void;
  onAssign: (pin: string, signal: string | null) => void | Promise<void>;
  onPinConfig: (
    pin: string,
    patch: {
      init?: 'low' | 'high';
      pull?: 'none' | 'up' | 'down';
      speed?: 'low' | 'medium' | 'high' | 'veryhigh';
      otype?: 'pushpull' | 'opendrain';

      extiLine?: number;

      extiMode?: 'interrupt' | 'event';

      extiEdge?: 'rising' | 'falling' | 'both';
      extiPreempt?: number;
      extiSub?: number;
    },
  ) => void;
  onLabel: (pin: string, label: string) => void;
  onConfig: (instance: string, patch: { dma?: DmaRow[]; irqs?: NvicEntry[] }) => void | Promise<void>;
  busy: boolean;
  onNvic: (patch: { priorityGroup?: number; forceDma?: boolean; core?: NvicEntry[] }) => void | Promise<void>;
  onSys: (patch: Partial<import('../../../shared/types').SysConfig>) => void | Promise<void>;
  onMiddleware: (patch: Partial<import('../../../shared/types').MiddlewareConfig>) => void | Promise<void>;
}) {
  const activePeripherals = state.peripherals.filter((p) => p.active);
  const family = state.project.pack.startsWith('st.stm32f1') ? 'STM32F1' : state.project.family;

  if (id === 'IWDG' || id === 'WWDG') {
    return (
      <WatchdogConfig
        kind={id}
        config={state.peripherals.find(p => p.instance === id) ?? state.objectConfigs[id]}
        family={family}
        pclk1={state.clock.pclk1}
        onPeripheral={onPeripheral}
      />
    );
  }

  if (id === 'GPIO') {
    return (
      <div>
        <div className="cfg-head">
          <strong>GPIO</strong>
          <span className="badge">System Core</span>
        </div>
        <GpioSettingsTable
          pins={state.pins.filter((pin) => pin.signal)}
          family={family}
          onPinConfig={onPinConfig}
          onLabel={onLabel}
        />
      </div>
    );
  }

  if (id === 'Debug') {
    return (
      <DebugConfig
        debug={(state.sys.debug ?? 'swd') as DebugMode}
        pins={state.pins}
        onChange={(debug) => void onSys({ debug })}
      />
    );
  }

  if (id === 'SysTick') {
    return <SysTickConfig state={state} busy={busy} onSys={onSys} />;
  }

  if (id === 'EXTI') {
    return <ExtiConfig state={state} family={family} busy={busy} onAssign={onAssign} onPinConfig={onPinConfig} />;
  }

  if (id === 'DMA') {
    return (
      <div>
        <div className="cfg-head">
          <strong>DMA</strong>
          <span className="badge">System Core</span>
        </div>
        <DmaConfig state={state} busy={busy} onConfig={onConfig} />
      </div>
    );
  }

  if (id === 'NVIC') {
    return (
      <div>
        <div className="cfg-head">
          <strong>NVIC</strong>
          <span className="badge">System Core</span>
        </div>
        <NvicConfig
          state={state}
          busy={busy}
          onConfig={onConfig}
          onNvic={onNvic}
          onRtc={(patch) => onPeripheral('RTC', 'Enabled', patch)}
          onTimer={(instance, patch) => onPeripheral(instance, 'Enabled', patch)}
          onPinConfig={onPinConfig}
          onSys={onSys}
        />
      </div>
    );
  }

  if (id.startsWith('ADC') || id === 'DAC') {
    return (
      <div>
        <div className="cfg-head">
          <strong>{id}</strong>
          <span className="badge">Analog</span>
        </div>
        <AnalogPanel
          id={id}
          kind={id === 'DAC' ? 'DAC' : 'ADC'}
          config={state.objectConfigs[id]}
          onPeripheral={onPeripheral}
        />
      </div>
    );
  }

  if (id === 'RTC') {
    return (
      <div>
        <div className="cfg-head">
          <strong>RTC</strong>
          <span className="badge">Timers</span>
        </div>
      </div>
    );
  }

  if (kind === 'middleware') {
    if (id === 'FreeRTOS') {
      return (
        <FreeRtosPanel
          config={state.project.middlewareConfig.freertos}
          family={state.project.family}
          timers={state.peripherals
            .filter((peripheral) => /^TIM\d+$/.test(peripheral.instance))
            .map((peripheral) => peripheral.instance)}
          onSysTickDisable={() =>
            void onSys({ systick: { ...state.sys.systick, enabled: false, delay: false, interrupt: false } })
          }
          onChange={(patch) =>
            void onMiddleware({ freertos: { ...state.project.middlewareConfig.freertos, ...patch } })
          }
        />
      );
    }
    if (id === 'LVGL') {
      return (
        <LvglPanel
          config={state.project.middlewareConfig.lvgl}
          family={state.project.family}
          onChange={(patch) => void onMiddleware({ lvgl: { ...state.project.middlewareConfig.lvgl, ...patch } })}
        />
      );
    }
    return (
      <div>
        <div className="cfg-head">
          <strong>{id}</strong>
          <span className="badge middleware">Middleware</span>
        </div>
        <p className="hint">该中间件配置尚未接入。</p>
      </div>
    );
  }

  return (
    <div>
      <div className="cfg-head">
        <strong>{id}</strong>
        <span className="badge">System Core</span>
      </div>
      <p className="hint">该外设配置界面待补（S1）。</p>
      {activePeripherals.length > 0 && (
        <p className="hint">已启用：{activePeripherals.map((p) => p.instance).join(', ')}</p>
      )}
    </div>
  );
}

interface GenericField {
  key: string;
  label: string;
  type: 'enum' | 'number' | 'bool';
  values?: { value: string; label: string }[];
  default: string | number | boolean;
  min?: number;
  max?: number;
}

function genericFields(id: string, state: GuiState, params: Record<string, unknown>): GenericField[] {
  const num = (key: string, label: string, value: number, min = 0, max = 65535): GenericField => ({
    key,
    label,
    type: 'number',
    default: value,
    min,
    max,
  });
  const en = (key: string, label: string, values: [string, string][], value: string): GenericField => ({
    key,
    label,
    type: 'enum',
    values: values.map(([v, l]) => ({ value: v, label: l })),
    default: value,
  });

  const chip = state.project.deviceId;
  const legacyHash = /STM32F41[57]/.test(chip);
  const dataType = en('dataType', 'Data Type', [['32b','32-bit'],['16b','16-bit'],['8b','8-bit'],['1b','1-bit']], '32b');
  if (id === 'HDMI_CEC' && chip.includes('STM32F100')) return [
    en('timing', 'Bit Timing Error Mode', [['std','Standard'],['free','Error Free']], 'std'),
    en('period', 'Bit Period Error Mode', [['std','Standard'],['flex','Flexible']], 'std'),
    num('address', 'Own Address', 0, 0, 15),
    num('prescaler', 'Prescaler', cecDivider(state.clock.pclk1), 0, 16383),
  ];
  if (id === 'IRTIM') {
    const sources = (hasIrMux(chip) ? ['TIM16', 'USART1', 'USART4'] : ['TIM16']).filter(name => state.peripherals.some(d => d.instance === name));
    return [en('envelope', 'Envelope Source', sources.map(name => [name, name]), 'TIM16')];
  }
  if (id === 'CRC' && chip.includes('STM32F0')) return [
    ...(hasCrcPolynomial(chip) ? [
      en('width','Polynomial Size',[['32','32-bit'],['16','16-bit'],['8','8-bit'],['7','7-bit']], '32'),
      num('polynomial','Generating Polynomial', 0x04c11db7, 1, 0xffffffff),
    ] : []),
    num('initial','Initial Value', 0xffffffff, 0, 0xffffffff),
    en('reverseIn','Input Data Inversion',[['No','None'],['8bits','Byte'],['16bits','Half Word'],['32bits','Word']], 'No'),
    en('reverseOut','Output Data Inversion',[['off','Disabled'],['on','Enabled']], 'off'),
  ];

  if (id === 'DCMI') {
    return [
      en(
        'captureMode',
        'Capture Mode',
        [
          ['continuous', 'Continuous'],
          ['snapshot', 'Snapshot'],
        ],
        'continuous',
      ),
      en(
        'dataWidth',
        'Data Width',
        [
          ['8', '8-bit'],
          ['10', '10-bit'],
          ['12', '12-bit'],
          ['14', '14-bit'],
        ],
        '8',
      ),
      en(
        'hsyncPolarity',
        'HSYNC Polarity',
        [
          ['low', 'Low'],
          ['high', 'High'],
        ],
        'high',
      ),
      en(
        'vsyncPolarity',
        'VSYNC Polarity',
        [
          ['low', 'Low'],
          ['high', 'High'],
        ],
        'high',
      ),
      en(
        'pixelClockPolarity',
        'PIXCLK Polarity',
        [
          ['rising', 'Rising'],
          ['falling', 'Falling'],
        ],
        'rising',
      ),
      { key: 'jpeg', label: 'JPEG Mode', type: 'bool', default: false },
      { key: 'interrupt', label: 'Interrupt', type: 'bool', default: true },
      { key: 'useDma', label: 'DMA', type: 'bool', default: false },
      num('dmaBuffer', 'DMA Buffer', 0x20000000, 0, 0xffffffff),
      { key: 'doubleBuffer', label: 'Double Buffer', type: 'bool', default: false },
      num('dmaBuffer2', 'DMA Buffer 2', 0x20000000, 0, 0xffffffff),
    ];
  }
  if (id === 'DMA2D') {
    return [
      en(
        'mode',
        'Transfer Mode',
        [
          ['m2m', 'Memory to Memory'],
          ['m2m-pfc', 'Memory to Memory + PFC'],
          ['m2m-blend', 'Memory to Memory + Blend'],
        ],
        'm2m',
      ),
      en(
        'colorMode',
        'Output Format',
        [
          ['argb8888', 'ARGB8888'],
          ['rgb888', 'RGB888'],
          ['rgb565', 'RGB565'],
        ],
        'argb8888',
      ),
      num('outputOffset', 'Output Offset', 0, 0, 65535),
      num('outputAddress', 'Output Address', 0x20000000, 0, 0xffffffff),
      num('foregroundAddress', 'Foreground Address', 0x20000000, 0, 0xffffffff),
      num('backgroundAddress', 'Background Address', 0x20000000, 0, 0xffffffff),
      num('pixels', 'Pixels / Line', 1, 1, 16383),
      num('lines', 'Lines', 1, 1, 65535),
      num('alpha', 'Alpha', 255, 0, 255),
      en(
        'fgColorMode',
        'Foreground Format',
        [
          ['argb8888', 'ARGB8888'],
          ['rgb888', 'RGB888'],
          ['rgb565', 'RGB565'],
        ],
        'rgb565',
      ),
      en(
        'bgColorMode',
        'Background Format',
        [
          ['argb8888', 'ARGB8888'],
          ['rgb888', 'RGB888'],
          ['rgb565', 'RGB565'],
        ],
        'rgb565',
      ),
      num('fgAlpha', 'Foreground Alpha', 255, 0, 255),
      num('bgAlpha', 'Background Alpha', 255, 0, 255),
      { key: 'clutEnable', label: 'CLUT', type: 'bool', default: false },
      num('clutAddress', 'CLUT Address', 0x20000000, 0, 0xffffffff),
      num('clutSize', 'CLUT Size', 16, 1, 256),
      { key: 'bgClutEnable', label: 'BG CLUT', type: 'bool', default: false },
      num('bgClutAddress', 'BG CLUT Address', 0x20000000, 0, 0xffffffff),
      num('bgClutSize', 'BG CLUT Size', 16, 1, 256),
    ];
  }
  if (id === 'SAI1') {
    return [
      en(
        'protocol',
        'Protocol',
        [
          ['free', 'Free'],
          ['i2s', 'I2S'],
          ['ac97', 'AC97'],
          ['spdif', 'SPDIF'],
        ],
        'i2s',
      ),
      en(
        'direction',
        'Direction',
        [
          ['tx', 'Transmit'],
          ['rx', 'Receive'],
        ],
        'tx',
      ),
      { key: 'master', label: 'Master', type: 'bool', default: true },
      en(
        'dataSize',
        'Data Size',
        [
          ['8', '8-bit'],
          ['16', '16-bit'],
          ['24', '24-bit'],
          ['32', '32-bit'],
        ],
        '16',
      ),
      num('audioFreq', 'Audio Frequency', 48000, 8000, 192000),
      num('frameLength', 'Frame Length', 64, 8, 256),
      num('activeFrameLength', 'Active Frame Length', 32, 1, 128),
      en(
        'slotSize',
        'Slot Size',
        [
          ['datasize', 'Data Size'],
          ['16', '16-bit'],
          ['32', '32-bit'],
        ],
        'datasize',
      ),
      num('slotCount', 'Slot Count', 2, 1, 16),
      num('slotActive', 'Slot Active', 3, 0, 65535),
      num('firstBitOffset', 'First Bit Offset', 0, 0, 24),
      en(
        'fsPolarity',
        'FS Polarity',
        [
          ['low', 'Low'],
          ['high', 'High'],
        ],
        'low',
      ),
      en(
        'fsOffset',
        'FS Offset',
        [
          ['before', 'Before First Bit'],
          ['on', 'On First Bit'],
        ],
        'before',
      ),
      num('pllN', 'PLLI2S N', 192, 50, 432),
      num('pllQ', 'PLLI2S Q', 4, 2, 15),
      num('pllR', 'PLLI2S R', 2, 2, 7),
      num('mclkDiv', 'MCLK Divider', 0, 0, 63),
      num('saiDiv', 'SAI Clock Divider', 1, 1, 32),
      { key: 'autoPll', label: 'Auto PLLI2S', type: 'bool', default: true },
      num('dmaBuffer', 'DMA Buffer', 0x20000000, 0, 0xffffffff),
    ];
  }
  if (id === 'LTDC') {
    return [
      num('width', 'Width', 800, 16, 4096),
      num('height', 'Height', 480, 16, 4096),
      num('hsync', 'HSYNC', 48, 1, 1024),
      num('hbp', 'HBP', 88, 0, 1024),
      num('hfp', 'HFP', 40, 1, 1024),
      num('vsync', 'VSYNC', 3, 1, 1024),
      num('vbp', 'VBP', 32, 0, 1024),
      num('vfp', 'VFP', 13, 1, 1024),
      num('pixelClockHz', 'Pixel Clock', 33000000, 1000000, 100000000),
      { key: 'layer2Enable', label: 'Layer 2', type: 'bool', default: false },
      num('layer2Address', 'Layer 2 Address', 0x20000000, 0, 0xffffffff),
      en(
        'layer2Format',
        'Layer 2 Format',
        [
          ['rgb565', 'RGB565'],
          ['rgb888', 'RGB888'],
          ['argb8888', 'ARGB8888'],
        ],
        'rgb565',
      ),
      num('layer2Alpha', 'Layer 2 Alpha', 255, 0, 255),
      { key: 'colorKeyEnable', label: 'Color Keying', type: 'bool', default: false },
      num('colorKeyRed', 'Color Key R', 0, 0, 255),
      num('colorKeyGreen', 'Color Key G', 0, 0, 255),
      num('colorKeyBlue', 'Color Key B', 0, 0, 255),
      en(
        'blendFactor1',
        'Blend Factor 1',
        [
          ['ca', 'Constant Alpha'],
          ['paxca', 'Pixel Alpha x CA'],
        ],
        'ca',
      ),
      en(
        'blendFactor2',
        'Blend Factor 2',
        [
          ['ca', 'Constant Alpha'],
          ['paxca', 'Pixel Alpha x CA'],
        ],
        'ca',
      ),
      { key: 'clutEnable', label: 'CLUT', type: 'bool', default: false },
      num('clutAddress', 'CLUT Index', 0, 0, 255),
      num('clutRed', 'CLUT R', 0, 0, 255),
      num('clutGreen', 'CLUT G', 0, 0, 255),
      num('clutBlue', 'CLUT B', 0, 0, 255),
    ];
  }
  if (id === 'IWDG') {
    return [
      en(
        'prescaler',
        'Prescaler',
        [
          ['4', '4'],
          ['8', '8'],
          ['16', '16'],
          ['32', '32'],
          ['64', '64'],
          ['128', '128'],
          ['256', '256'],
        ],
        '4',
      ),
      num('reload', 'Reload', 4095, 0, 4095),
      num('window', 'Window', 4095, 0, 4095),
    ];
  }
  if (id === 'WWDG') {
    return [
      en(
        'prescaler',
        'Prescaler',
        [
          ['1', '1'],
          ['2', '2'],
          ['4', '4'],
          ['8', '8'],
        ],
        '1',
      ),
      num('window', 'Window', 0x50, 0, 0x7f),
      num('counter', 'Counter', 0x7f, 0, 0x7f),
    ];
  }
  if (id === 'RTC') {
    return [
      en(
        'clockSource',
        'Clock Source',
        [
          ['lse', 'LSE'],
          ['lsi', 'LSI'],
          ['hse', 'HSE'],
        ],
        'lse',
      ),
      en(
        'hourFormat',
        'Hour Format',
        [
          ['24', '24 Hour'],
          ['12', '12 Hour'],
        ],
        '24',
      ),
      num('asyncPrescaler', 'Asynchronous Prescaler', 127, 0, 0x7f),
      num('syncPrescaler', 'Synchronous Prescaler', 255, 0, 0x7fff),
    ];
  }
  if (/^ADC/.test(id)) {
    return [
      en(
        'resolution',
        'Resolution',
        [
          ['12', '12 Bits'],
          ['10', '10 Bits'],
          ['8', '8 Bits'],
          ['6', '6 Bits'],
        ],
        '12',
      ),
      { key: 'scan', label: 'Scan Conversion', type: 'bool', default: false },
      { key: 'continuous', label: 'Continuous Conversion', type: 'bool', default: false },
      num('nbrOfConversion', 'Number of Conversion', 1, 1, 16),
    ];
  }
  if (/^DAC/.test(id)) {
    return [
      en(
        'trigger',
        'Trigger',
        [
          ['none', 'None'],
          ['tim2', 'TIM2'],
          ['tim4', 'TIM4'],
          ['tim5', 'TIM5'],
          ['tim6', 'TIM6'],
          ['tim7', 'TIM7'],
          ['tim8', 'TIM8'],
        ],
        'none',
      ),
      { key: 'outputBuffer', label: 'Output Buffer', type: 'bool', default: true },
      en(
        'wave',
        'Wave Generation',
        [
          ['disable', 'Disable'],
          ['noise', 'Noise'],
          ['triangle', 'Triangle'],
        ],
        'disable',
      ),
    ];
  }
  if (/^TIM/.test(id)) {
    return [
      num('prescaler', 'Prescaler', 8399),
      num('period', 'Counter Period', 9999),
      en(
        'counterMode',
        'Counter Mode',
        [
          ['up', 'Up'],
          ['down', 'Down'],
          ['center', 'Center Aligned'],
        ],
        'up',
      ),
      en(
        'clockDivision',
        'Clock Division',
        [
          ['1', '1'],
          ['2', '2'],
          ['4', '4'],
        ],
        '1',
      ),
    ];
  }
  if (/^SPI/.test(id)) {
    return [
      en(
        'mode',
        'Mode',
        [
          ['full', 'Full-Duplex'],
          ['rx', 'Receive Only'],
          ['half', 'Half-Duplex'],
        ],
        'full',
      ),
      en(
        'dataSize',
        'Data Size',
        [
          ['8', '8 Bits'],
          ['16', '16 Bits'],
        ],
        '8',
      ),
      en(
        'cpol',
        'Clock Polarity',
        [
          ['low', 'Low'],
          ['high', 'High'],
        ],
        'low',
      ),
      en(
        'cpha',
        'Clock Phase',
        [
          ['1edge', '1 Edge'],
          ['2edge', '2 Edge'],
        ],
        '1edge',
      ),
      en(
        'nss',
        'NSS',
        [
          ['soft', 'Software'],
          ['hard', 'Hardware'],
        ],
        'soft',
      ),
      en(
        'baudPrescaler',
        'Baud Rate Prescaler',
        [
          ['2', '2'],
          ['4', '4'],
          ['8', '8'],
          ['16', '16'],
          ['32', '32'],
          ['64', '64'],
          ['128', '128'],
          ['256', '256'],
        ],
        '2',
      ),
    ];
  }
  if (/^I2C/.test(id)) {
    return [
      en(
        'speed',
        'Speed Mode',
        [
          ['standard', 'Standard'],
          ['fast', 'Fast'],
        ],
        'standard',
      ),
      num('clockSpeed', 'Clock Speed', 100000, 10000, 400000),
      en(
        'addressing',
        'Addressing Mode',
        [
          ['7bit', '7-bit'],
          ['10bit', '10-bit'],
        ],
        '7bit',
      ),
      num('ownAddress', 'Own Address', 0, 0, 0x3ff),
    ];
  }
  if (/^CAN/.test(id)) {
    return [
      en(
        'mode',
        'Mode',
        [
          ['normal', 'Normal'],
          ['loopback', 'Loopback'],
          ['silent', 'Silent'],
          ['loopbackSilent', 'Loopback + Silent'],
        ],
        'normal',
      ),
      num('prescaler', 'Prescaler', 6, 1, 1024),
      num('bs1', 'BS1', 8, 1, 16),
      num('bs2', 'BS2', 3, 1, 8),
      num('sjw', 'SJW', 1, 1, 4),
    ];
  }
  if (/^USB/.test(id)) {
    return [
      en(
        'speed',
        'Speed',
        [
          ['full', 'Full Speed'],
          ['high', 'High Speed'],
        ],
        'full',
      ),
      en(
        'mode',
        'Mode',
        [
          ['device', 'Device'],
          ['host', 'Host'],
          ['otg', 'OTG'],
        ],
        'device',
      ),
    ];
  }
  if (id === 'ETH') {
    return [
      en(
        'phy',
        'PHY Speed',
        [
          ['auto', 'Auto'],
          ['10m', '10 Mbps'],
          ['100m', '100 Mbps'],
        ],
        'auto',
      ),
      en(
        'interface',
        'Interface',
        [
          ['rmii', 'RMII'],
          ['mii', 'MII'],
        ],
        'rmii',
      ),
    ];
  }
  if (/^SDIO/.test(id)) {
    return [
      en(
        'busWidth',
        'Bus Width',
        [
          ['1', '1 Bit'],
          ['4', '4 Bits'],
          ['8', '8 Bits'],
        ],
        '4',
      ),
      num('clockDiv', 'Clock Divider', 0, 0, 255),
    ];
  }
  if (id === 'HASH') {
    const algorithms: [string,string][] = [['md5','MD5'],['sha1','SHA-1']];
    if (!legacyHash) algorithms.push(['sha224','SHA-224'],['sha256','SHA-256']);
    return [
      en('algorithm','Algorithm', algorithms, legacyHash ? 'sha1' : 'sha256'),
      en('hashMode','Mode',[['hash','HASH'],['hmac','HMAC']], 'hash'),
      dataType,
    ];
  }
  if (/^CRYP/.test(id)) {
    return [
      dataType,
      en(
        'algorithm',
        'Algorithm',
        [
          ['aes', 'AES'],
          ['des', 'DES'],
          ['tdes', 'Triple DES'],
        ],
        'aes',
      ),
      en(
        'mode',
        'Mode',
        [
          ['ecb', 'ECB'],
          ['cbc', 'CBC'],
          ...(!params.algorithm || params.algorithm === 'aes'
            ? [['ctr', 'CTR'] as [string,string]] : []),
        ],
        'cbc',
      ),
      en(
        'keySize',
        'Key Size',
        [
          ['128', '128-bit'],
          ['192', '192-bit'],
          ['256', '256-bit'],
        ],
        '128',
      ),
      en(
        'direction',
        'Direction',
        [
          ['encrypt', 'Encrypt'],
          ['decrypt', 'Decrypt'],
        ],
        'encrypt',
      ),
    ];
  }
  if (/^LTDC/.test(id)) {
    return [
      num('width', 'Width', 800, 1, 4096),
      num('height', 'Height', 480, 1, 4096),
      en(
        'pixelFormat',
        'Pixel Format',
        [
          ['rgb565', 'RGB565'],
          ['rgb888', 'RGB888'],
          ['argb8888', 'ARGB8888'],
        ],
        'rgb565',
      ),
      num('hsync', 'HSYNC', 96, 1, 1024),
      num('vsync', 'VSYNC', 2, 1, 1024),
      num('backgroundColor', 'Background Color', 0, 0, 0xffffff),
      en(
        'layer1Enable',
        'Layer 1',
        [
          ['enabled', 'Enabled'],
          ['disabled', 'Disabled'],
        ],
        'enabled',
      ),
      num('layer1X', 'Layer 1 X', 0, 0, 4096),
      num('layer1Y', 'Layer 1 Y', 0, 0, 4096),
      num('layer1Width', 'Layer 1 Width', 800, 1, 4096),
      num('layer1Height', 'Layer 1 Height', 480, 1, 4096),
      en(
        'layer1Format',
        'Layer 1 Format',
        [
          ['rgb565', 'RGB565'],
          ['argb8888', 'ARGB8888'],
        ],
        'rgb565',
      ),
      num('layer1Alpha', 'Layer 1 Alpha', 255, 0, 255),
      en(
        'layer2Enable',
        'Layer 2',
        [
          ['disabled', 'Disabled'],
          ['enabled', 'Enabled'],
        ],
        'disabled',
      ),
      num('layer2X', 'Layer 2 X', 0, 0, 4096),
      num('layer2Y', 'Layer 2 Y', 0, 0, 4096),
      num('layer2Width', 'Layer 2 Width', 800, 1, 4096),
      num('layer2Height', 'Layer 2 Height', 480, 1, 4096),
      en(
        'layer2Format',
        'Layer 2 Format',
        [
          ['rgb565', 'RGB565'],
          ['argb8888', 'ARGB8888'],
        ],
        'rgb565',
      ),
      num('layer2Alpha', 'Layer 2 Alpha', 255, 0, 255),
    ];
  }
  if (/^DMA2D/.test(id)) {
    return [
      en(
        'mode',
        'Mode',
        [
          ['m2m', 'Memory to Memory'],
          ['m2mBlend', 'Memory to Memory with Blending'],
          ['register', 'Register to Memory'],
        ],
        'm2m',
      ),
      en(
        'colorMode',
        'Color Mode',
        [
          ['rgb565', 'RGB565'],
          ['rgb888', 'RGB888'],
          ['argb8888', 'ARGB8888'],
        ],
        'rgb565',
      ),
      en(
        'alphaMode',
        'Alpha Mode',
        [
          ['noModify', 'No Modify'],
          ['fixed', 'Fixed'],
          ['pixel', 'Pixel Alpha'],
        ],
        'noModify',
      ),
    ];
  }
  if (/^SPDIFRX/.test(id)) {
    return [
      en(
        'input',
        'Input',
        [
          ['spdifrx_in0', 'IN0'],
          ['spdifrx_in1', 'IN1'],
          ['spdifrx_in2', 'IN2'],
          ['spdifrx_in3', 'IN3'],
        ],
        'spdifrx_in0',
      ),
      en(
        'sync',
        'Sync',
        [
          ['noPreamble', 'No Preamble'],
          ['preamble', 'Preamble'],
        ],
        'preamble',
      ),
    ];
  }
  if (/^LPTIM/.test(id)) {
    return [
      num('prescaler', 'Prescaler', 1, 1, 128),
      num('period', 'Period', 65535, 1, 65535),
      en(
        'clockSource',
        'Clock Source',
        [
          ['apb', 'APB'],
          ['lsi', 'LSI'],
          ['lse', 'LSE'],
        ],
        'apb',
      ),
    ];
  }
  if (/^DCMI/.test(id)) {
    return [
      en(
        'captureMode',
        'Capture Mode',
        [
          ['snapshot', 'Snapshot'],
          ['continuous', 'Continuous'],
        ],
        'snapshot',
      ),
      en(
        'dataWidth',
        'Data Width',
        [
          ['8', '8-bit'],
          ['10', '10-bit'],
          ['12', '12-bit'],
          ['14', '14-bit'],
        ],
        '8',
      ),
      en(
        'hsync',
        'HSYNC Polarity',
        [
          ['low', 'Low'],
          ['high', 'High'],
        ],
        'low',
      ),
      en(
        'vsync',
        'VSYNC Polarity',
        [
          ['low', 'Low'],
          ['high', 'High'],
        ],
        'low',
      ),
      en(
        'jpeg',
        'JPEG Mode',
        [
          ['disable', 'Disable'],
          ['enable', 'Enable'],
        ],
        'disable',
      ),
    ];
  }
  if (/^SAI/.test(id)) {
    return [
      en(
        'mode',
        'Mode',
        [
          ['masterTx', 'Master TX'],
          ['masterRx', 'Master RX'],
          ['slaveTx', 'Slave TX'],
          ['slaveRx', 'Slave RX'],
        ],
        'masterTx',
      ),
      en(
        'protocol',
        'Protocol',
        [
          ['free', 'Free'],
          ['i2s', 'I2S'],
          ['tdm', 'TDM'],
        ],
        'free',
      ),
      en(
        'dataSize',
        'Data Size',
        [
          ['8', '8-bit'],
          ['16', '16-bit'],
          ['24', '24-bit'],
          ['32', '32-bit'],
        ],
        '16',
      ),
      en(
        'masterClock',
        'Master Clock',
        [
          ['disable', 'Disable'],
          ['enable', 'Enable'],
        ],
        'disable',
      ),
    ];
  }
  return [];
}

function GenericPanel({
  id,
  state,
  onPeripheral,
  onConfig,
}: {
  id: string;
  state: GuiState;
  onPeripheral: (instance: string, mode: string | null, params?: Record<string, unknown>) => void;
  onConfig: (instance: string, patch: { dma?: DmaRow[]; irqs?: NvicEntry[] }) => void | Promise<void>;
}) {
  const config = state.objectConfigs[id];
  const enabled = Boolean(config?.mode);
  const params = config?.params ?? {};
  const fields = genericFields(id, state, params);
  const device = state.peripherals.find((item) => item.instance === id);
  const [tab, setTab] = useState('params');
  const hasDma = requests(state.project.deviceId, id).length > 0;
  return (
    <PropertyPanel className="adc-config">
      <div className="uart-tabs">
        <button className={tab === 'params' ? 'active' : ''} onClick={() => setTab('params')}>Parameter Settings</button>
        {!!device?.irqs.length && <button className={tab === 'nvic' ? 'active' : ''} onClick={() => setTab('nvic')}>NVIC Settings</button>}
        {hasDma && <button className={tab === 'dma' ? 'active' : ''} onClick={() => setTab('dma')}>DMA Settings</button>}
      </div>
      {tab === 'nvic' && <RouteTab type="nvic" />}
      {tab === 'dma' && <RouteTab type="dma" />}
      {tab === 'params' && <>
      {fields.length === 0 ? (
        <p className="hint">No additional parameters.</p>
      ) : (
        fields.map((field) => (
          <div className="uart-row" key={field.key}>
            <span className="uart-label">{field.label}</span>
            <div className="uart-control">
              {field.type === 'enum' ? (
                <Dropdown
                  value={String(params[field.key] ?? field.default)}
                  disabled={!enabled}
                  options={field.values ?? []}
                  onChange={(value) => onPeripheral(id, config?.mode ?? 'Enabled', {
                    [field.key]: value,
                    ...(id === 'CRYP' && field.key === 'algorithm' && value !== 'aes' && params.mode === 'ctr'
                      ? { mode: 'cbc' } : {}),
                  })}
                />
              ) : field.type === 'bool' ? (
                <BooleanField
                  checked={Boolean(params[field.key] ?? field.default)}
                  disabled={!enabled}
                  onChange={(nextChecked) => onPeripheral(id, config?.mode ?? 'Enabled', { [field.key]: nextChecked })}
                />
              ) : (
                <input
                  type="text"
                  inputMode="numeric"
                  min={field.min}
                  max={field.max}
                  value={Number(params[field.key] ?? field.default)}
                  disabled={!enabled}
                  onChange={(e) =>
                    onPeripheral(id, config?.mode ?? 'Enabled', { [field.key]: Number(e.target.value) })
                  }
                />
              )}
            </div>
          </div>
        ))
      )}
      </>}
    </PropertyPanel>
  );
}

function PeripheralConfig({
  peripheral,
  busy,
  onPeripheral,
}: {
  peripheral: GuiPeripheral;
  busy: boolean;
  onPeripheral: (instance: string, mode: string | null, params?: Record<string, unknown>) => void;
}) {
  const active = Boolean(peripheral.mode);

  return (
    <div>
      <div className="cfg-head">
        <strong>{peripheral.instance}</strong>
        <span className="badge">{peripheral.kind}</span>
      </div>

      {peripheral.kind === 'gpio' ? (
        <p className="hint">GPIO 端口共 {peripheral.pins.length} 个已分配引脚。点击右侧引脚切换功能。</p>
      ) : !peripheral.configurable ? (
        <p className="hint">该外设的配置界面待补（S1）。</p>
      ) : (
        <>
          <label className="field">
            <span>模式</span>
            <Dropdown
              value={peripheral.mode ?? ''}
              disabled={busy}
              options={[
                { value: '', label: '未启用' },
                ...peripheral.modes.map((mode) => ({ value: mode, label: mode })),
              ]}
              onChange={(value) => onPeripheral(peripheral.instance, value || null)}
            />
          </label>

          {active &&
            Object.entries(peripheral.paramSpecs).map(([key, spec]) => (
              <label className="field" key={key}>
                <span>{key}</span>
                {spec.type === 'enum' && spec.values ? (
                  <Dropdown
                    value={String(peripheral.params[key] ?? spec.default ?? '')}
                    disabled={busy}
                    options={spec.values.map((value) => ({
                      value: String(value),
                      label: String(value),
                    }))}
                    onChange={(value) =>
                      onPeripheral(peripheral.instance, peripheral.mode ?? null, {
                        [key]: value,
                      })
                    }
                  />
                ) : (
                  <input
                    type="number"
                    defaultValue={String(peripheral.params[key] ?? spec.default ?? '')}
                    disabled={busy}
                    onBlur={(e) =>
                      onPeripheral(peripheral.instance, peripheral.mode ?? null, {
                        [key]: Number(e.target.value),
                      })
                    }
                  />
                )}
              </label>
            ))}

          {active && (
            <>
              <div className="section-title" style={{ marginTop: 10 }}>
                引脚
              </div>
              {peripheral.pins.length === 0 ? (
                <p className="hint">尚未分配引脚，生成时会自动分配。</p>
              ) : (
                <div className="pin-tags">
                  {peripheral.pins.map((name) => (
                    <span className="pin-tag" key={name}>
                      {name}
                    </span>
                  ))}
                </div>
              )}
              <button
                className="btn"
                style={{ marginTop: 10, width: '100%' }}
                disabled={busy}
                onClick={() => onPeripheral(peripheral.instance, null)}
              >
                停用 {peripheral.instance}
              </button>
            </>
          )}
        </>
      )}
    </div>
  );
}
