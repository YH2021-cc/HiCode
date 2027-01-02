import { tickVector } from '../core/rtosTick.js';
import { timerDmaRequest } from '../core/routes.js';
import { dmaStorage } from './dmaStorage.js';
import { touchSource } from './tsc.js';
import { hasIrMux } from '../core/f0aux.js';
import { crcSettings } from '../core/crc.js';
import { rtcCode } from './rtc.js';
import { dacParams } from '../core/dac.js';
import { i2cRegisters, f0I2cClock, i2cTiming } from '../core/i2c.js';
import { spiParams, i2sParams } from '../core/spi.js';
import { adcEdge, adcInput } from './adc.js';
import { canFilters, canParams } from '../core/can.js';
import { rtosHooks, timerCallbackName, timerTicks } from './rtosCallbacks.js';
import { withMdkMemory } from './mdk-memory.js';
import { f0Branches, f0Sys, f0Usb } from '../solver/f0Profile.js';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ResolvedProject } from '../core/types.js';
import { repoRoot } from '../core/paths.js';
import type { GeneratedFile } from './generate.js';
import { GenerateError, renderFreeRtos } from './generate.js';
import type { VendorFile } from './sdk.js';
import { registerCodegenBackend } from './backends.js';

const family = 'STM32F0';

function f0DeviceMacro(deviceId: string): string {
  const chip = deviceId.split('/').pop() ?? deviceId;
  if (chip.includes('STM32F030')) {
    if (/C[CR]|R[CR]/.test(chip)) return 'STM32F030xC';
    if (/[CR]8|C8|R8/.test(chip)) return 'STM32F030X8';
    return 'STM32F030X6';
  }
  if (chip.includes('STM32F070')) return /C6|F6/.test(chip) ? 'STM32F070x6' : 'STM32F070xB';
  if (chip.includes('STM32F031') || chip.includes('STM32F038')) return 'STM32F031';
  if (chip.includes('STM32F042') || chip.includes('STM32F048')) return 'STM32F042';
  if (chip.includes('STM32F051') || chip.includes('STM32F058')) return 'STM32F051';
  if (chip.includes('STM32F091') || chip.includes('STM32F098')) return 'STM32F091';
  if (chip.includes('STM32F071') || chip.includes('STM32F072') || chip.includes('STM32F078')) return 'STM32F072';
  return 'STM32F051';
}

function f0StartupFile(deviceId: string): string {
  const chip = deviceId.split('/').pop() ?? deviceId;
  if (chip.includes('STM32F030')) {
    return /C[CR]|R[CR]/.test(chip) ? 'startup_stm32f030xc.s' : 'startup_stm32f030.s';
  }
  if (chip.includes('STM32F031') || chip.includes('STM32F038')) return 'startup_stm32f031.s';
  if (chip.includes('STM32F042') || chip.includes('STM32F048')) return 'startup_stm32f042.s';
  if (chip.includes('STM32F051') || chip.includes('STM32F058')) return 'startup_stm32f051.s';
  if (chip.includes('STM32F070')) return /C6|F6/.test(chip) ? 'startup_stm32f070x6.s' : 'startup_stm32f070xb.s';
  if (chip.includes('STM32F091') || chip.includes('STM32F098')) return 'startup_stm32f091.s';
  if (chip.includes('STM32F071') || chip.includes('STM32F072') || chip.includes('STM32F078')) return 'startup_stm32f072.s';
  return 'startup_stm32f0xx.s';
}

function patchF0Startup(text: string, heap?: string, stack?: string): string {
  const hex = (value: string | undefined, fallback: string) => {
    const parsed = Number.parseInt(value ?? '', 16);
    return Number.isFinite(parsed) ? `0x${parsed.toString(16).toUpperCase().padStart(8, '0')}` : fallback;
  };
  return text
    .replace(/(Stack_Size\s+EQU\s+)0x[0-9A-Fa-f]+/, `$1${hex(stack, '0x00000400')}`)
    .replace(/(Heap_Size\s+EQU\s+)0x[0-9A-Fa-f]+/, `$1${hex(heap, '0x00000200')}`);
}

function hz(value: number): string {
  return `${(value / 1_000_000).toFixed(value % 1_000_000 === 0 ? 0 : 2)} MHz`;
}

function pinsOf(r: ResolvedProject, instance: string) {
  return r.pins.filter((pin) => pin.signal.startsWith(`${instance}_`));
}

function afFor(signal: string, instance: string): number {
  // Fallback only: a device pack without numeric AF data uses these common mappings.
  if (/^I2C1_/.test(signal)) return 1;
  if (/^USART1_|^USART2_/.test(signal)) return 1;
  if (/^USART3_/.test(signal)) return 4;
  if (/^SPI1_/.test(signal)) return 0;
  if (/^SPI2_/.test(signal)) return 0;
  if (/^TIM1_/.test(signal)) return 2;
  if (/^TIM2_|^TIM3_/.test(signal)) return 1;
  if (/^ADC/.test(signal)) return 0;
  return instance === 'USART1' ? 1 : 0;
}

function pinAf(pin: ResolvedProject['pins'][number], instance: string): number | null {
  const af = String(pin.af ?? '').trim();
  if (/^\d+$/.test(af)) return Number(af);
  if (!af || af.toUpperCase() === 'ANALOG') return null;
  return afFor(pin.signal, instance);
}

function gpioPull(pin: ResolvedProject['pins'][number]): string {
  if (pin.pull === 'up') return 'GPIO_PuPd_UP';
  if (pin.pull === 'down') return 'GPIO_PuPd_DOWN';
  return 'GPIO_PuPd_NOPULL';
}

function gpioOType(pin: ResolvedProject['pins'][number]): string {
  return pin.otype === 'opendrain' ? 'GPIO_OType_OD' : 'GPIO_OType_PP';
}

function gpioSpeed(pin: ResolvedProject['pins'][number]): string {
  if (pin.speed === 'low') return 'GPIO_Speed_Level_1';
  if (pin.speed === 'high' || pin.speed === 'veryhigh') return 'GPIO_Speed_Level_3';
  return 'GPIO_Speed_Level_2';
}

function sanitizeMacro(name: string): string {
  return name
    .replace(/[^A-Za-z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .toUpperCase();
}

function gpioPins(r: ResolvedProject) {
  return r.pins.filter((pin) => /^GPIO_(Output|Input|Analog)$/.test(pin.signal));
}

function gpioLines(pins: ReturnType<typeof pinsOf>, mode: string) {
  const ports = [...new Set(pins.map((pin) => pin.port))];
  return {
    clocks: ports.map((port) => `    RCC_AHBPeriphClockCmd(RCC_AHBPeriph_GPIO${port}, ENABLE);`).join('\n'),
    lines: pins.map((pin) => {
      const instance = pin.signal.split('_')[0] ?? '';
      const af = pinAf(pin, instance);
      return `    GPIO_InitStructure.GPIO_Pin = GPIO_Pin_${pin.index};
    GPIO_InitStructure.GPIO_Mode = ${mode};
    GPIO_InitStructure.GPIO_OType = ${gpioOType(pin)};
    GPIO_InitStructure.GPIO_PuPd = ${gpioPull(pin)};
    GPIO_InitStructure.GPIO_Speed = ${gpioSpeed(pin)};
    GPIO_Init(GPIO${pin.port}, &GPIO_InitStructure);${mode === 'GPIO_Mode_AF' && af !== null ? `\n    GPIO_PinAFConfig(GPIO${pin.port}, GPIO_PinSource${pin.index}, GPIO_AF_${af});` : ''}`;
    }).join('\n'),
  };
}

function adcSampleTime(value: unknown): string {
  const key = String(value ?? '6');
  const map: Record<string, string> = {
    '1': 'ADC_SampleTime_1_5Cycles',
    '2': 'ADC_SampleTime_7_5Cycles',
    '3': 'ADC_SampleTime_13_5Cycles',
    '4': 'ADC_SampleTime_28_5Cycles',
    '5': 'ADC_SampleTime_41_5Cycles',
    '6': 'ADC_SampleTime_55_5Cycles',
    '7': 'ADC_SampleTime_71_5Cycles',
    '8': 'ADC_SampleTime_239_5Cycles',
    '15': 'ADC_SampleTime_13_5Cycles',
    '28': 'ADC_SampleTime_28_5Cycles',
    '56': 'ADC_SampleTime_55_5Cycles',
    '84': 'ADC_SampleTime_71_5Cycles',
    '112': 'ADC_SampleTime_71_5Cycles',
    '144': 'ADC_SampleTime_239_5Cycles',
    '480': 'ADC_SampleTime_239_5Cycles',
  };
  return map[key] ?? 'ADC_SampleTime_55_5Cycles';
}

function adcTrigger(value: unknown): { edge: string; source: string } {
  const key = String(value ?? 'none').toLowerCase();
  if (key === 'none' || key === 'software') {
    return { edge: 'ADC_ExternalTrigConvEdge_None', source: 'ADC_ExternalTrigConv_T1_TRGO' };
  }
  const map: Record<string, string> = {
    t1trgo: 'ADC_ExternalTrigConv_T1_TRGO',
    t1cc4: 'ADC_ExternalTrigConv_T1_CC4',
    t2trgo: 'ADC_ExternalTrigConv_T2_TRGO',
    t3trgo: 'ADC_ExternalTrigConv_T3_TRGO',
    t15trgo: 'ADC_ExternalTrigConv_T15_TRGO',
  };
  return { edge: 'ADC_ExternalTrigConvEdge_Rising', source: map[key] ?? 'ADC_ExternalTrigConv_T1_TRGO' };
}

// F0 TIMINGR. Work in ns and include synchronization and filter delays once per edge.
function timCounterMode(value: unknown): string {
  const key = String(value ?? 'up');
  const map: Record<string, string> = {
    up: 'TIM_CounterMode_Up',
    down: 'TIM_CounterMode_Down',
    center: 'TIM_CounterMode_CenterAligned1',
    center1: 'TIM_CounterMode_CenterAligned1',
    center2: 'TIM_CounterMode_CenterAligned2',
    center3: 'TIM_CounterMode_CenterAligned3',
  };
  return map[key] ?? 'TIM_CounterMode_Up';
}

function timClockDivision(value: unknown): string {
  const key = String(value ?? '1');
  return key === '2' ? 'TIM_CKD_DIV2' : key === '4' ? 'TIM_CKD_DIV4' : 'TIM_CKD_DIV1';
}

function timOcMode(value: unknown, mode: string): string {
  if (mode === 'pwm2' || value === 'pwm2') return 'TIM_OCMode_PWM2';
  if (value === 'active') return 'TIM_OCMode_Active';
  if (value === 'inactive') return 'TIM_OCMode_Inactive';
  if (value === 'toggle') return 'TIM_OCMode_Toggle';
  if (value === 'forcedactive' || value === 'forcedinactive') return 'TIM_OCMode_PWM1';
  return 'TIM_OCMode_PWM1';
}

function timPolarity(value: unknown): string {
  return String(value ?? 'high') === 'low' ? 'TIM_OCPolarity_Low' : 'TIM_OCPolarity_High';
}

function timIcPolarity(value: unknown): string {
  return String(value ?? 'high') === 'low' ? 'TIM_ICPolarity_Falling' : 'TIM_ICPolarity_Rising';
}

function timIcSelection(value: unknown): string {
  return String(value ?? 'direct') === 'indirect'
    ? 'TIM_ICSelection_IndirectTI'
    : String(value) === 'trc'
      ? 'TIM_ICSelection_TRC'
      : 'TIM_ICSelection_DirectTI';
}

function timIcPrescaler(value: unknown): string {
  const key = String(value ?? 'div1');
  return key === 'div2' ? 'TIM_ICPSC_DIV2' : key === 'div4' ? 'TIM_ICPSC_DIV4' : key === 'div8' ? 'TIM_ICPSC_DIV8' : 'TIM_ICPSC_DIV1';
}

function timTriggerOutput(value: unknown): string {
  const key = String(value ?? 'reset');
  const map: Record<string, string> = {
    disable: 'TIM_TRGOSource_Reset',
    reset: 'TIM_TRGOSource_Reset',
    enable: 'TIM_TRGOSource_Enable',
    update: 'TIM_TRGOSource_Update',
    oc1: 'TIM_TRGOSource_OC1',
    oc1ref: 'TIM_TRGOSource_OC1Ref',
    oc2ref: 'TIM_TRGOSource_OC2Ref',
    oc3ref: 'TIM_TRGOSource_OC3Ref',
    oc4ref: 'TIM_TRGOSource_OC4Ref',
  };
  return map[key] ?? 'TIM_TRGOSource_Reset';
}

function timSlaveMode(value: unknown): string {
  const key = String(value ?? 'disable');
  const map: Record<string, string> = {
    reset: 'TIM_SlaveMode_Reset',
    trigger: 'TIM_SlaveMode_Trigger',
    gated: 'TIM_SlaveMode_Gated',
    external1: 'TIM_SlaveMode_External1',
  };
  return map[key] ?? 'TIM_SlaveMode_Reset';
}

function timInputTrigger(value: unknown): string {
  const key = String(value ?? 'disable');
  const map: Record<string, string> = {
    itr0: 'TIM_TS_ITR0', itr1: 'TIM_TS_ITR1', itr2: 'TIM_TS_ITR2', itr3: 'TIM_TS_ITR3',
    ti1f_ed: 'TIM_TS_TI1F_ED', ti1fp1: 'TIM_TS_TI1FP1', ti2fp2: 'TIM_TS_TI2FP2', etrf: 'TIM_TS_ETRF',
  };
  return map[key] ?? 'TIM_TS_ITR0';
}

function timEtrPrescaler(value: unknown): string {
  const key = String(value ?? 'div1');
  return key === 'div2' ? 'TIM_ExtTRGPSC_DIV2' : key === 'div4' ? 'TIM_ExtTRGPSC_DIV4' : key === 'div8' ? 'TIM_ExtTRGPSC_DIV8' : 'TIM_ExtTRGPSC_OFF';
}

function timEtrPolarity(value: unknown): string {
  return String(value ?? 'noninverted') === 'inverted' ? 'TIM_ExtTRGPolarity_Inverted' : 'TIM_ExtTRGPolarity_NonInverted';
}

function dmaPeripheralAddress(request: string): string {
  const owner = request.split('_')[0] ?? '';
  const rest = request.slice(owner.length + 1);
  if (/^SPI\d+$/.test(owner)) return `(uint32_t)&${owner}->DR`;
  if (/^I2C\d+$/.test(owner)) return `(uint32_t)&${owner}->${/^RX/.test(rest) ? 'RXDR' : 'TXDR'}`;
  if (/^(USART|UART)\d+$/.test(owner)) return `(uint32_t)&${owner}->${/^RX/.test(rest) ? 'RDR' : 'TDR'}`;
  if (/^ADC\d*$/.test(owner)) return '(uint32_t)&ADC1->DR';
  if (/^DAC\d*$/.test(owner)) return `(uint32_t)&DAC->DHR12R${rest.includes('CH2') || rest.endsWith('2') ? '2' : '1'}`;
  if (/^TIM\d+$/.test(owner)) {
    const channel = /_CH(\d+)/.exec(request);
    return channel ? `(uint32_t)&${owner}->CCR${channel[1]}` : `(uint32_t)&${owner}->ARR`;
  }
  return '0U';
}

function dmaWidth(value: unknown): string {
  const key = String(value ?? 'byte');
  return key === 'word' ? 'DMA_PeripheralDataSize_Word' : key === 'halfword' ? 'DMA_PeripheralDataSize_HalfWord' : 'DMA_PeripheralDataSize_Byte';
}

function dmaMemoryWidth(value: unknown): string {
  return dmaWidth(value).replace('PeripheralDataSize', 'MemoryDataSize');
}

function dmaPriority(value: unknown): string {
  const key = String(value ?? 'low');
  return key === 'veryhigh' ? 'DMA_Priority_VeryHigh' : key === 'high' ? 'DMA_Priority_High' : key === 'medium' ? 'DMA_Priority_Medium' : 'DMA_Priority_Low';
}

function adcInterrupts(r: ResolvedProject): string[] {
  const adc = r.file.peripherals?.ADC ?? r.file.peripherals?.ADC1;
  if (!adc?.mode) return [];
  const sources = (adc.irqs ?? [])
    .filter(it => it.enabled && /^ADC/.test(it.irq))
    .map(it => it.source || 'ADC_IT_EOC')
    .filter(source => /^ADC_IT_(EOC|EOSEQ|EOSMP|OVR|AWD)$/.test(source));
  return [...new Set(sources)];
}

function f0DmaSource(r: ResolvedProject, instance: string, source: string, afterDma = ''): string {
  const rows = (r.file.peripherals?.[instance]?.dma ?? []) as unknown as Array<Record<string, unknown>>;
  if (rows.length === 0) return afterDma ? source.replace(/\n}\s*$/, '\n' + afterDma + '\n}\n') : source;
  const targets = rows.map((row, index) => {
    const name = `STL_${instance}_DMA_BUFFER_${index}`;
    return dmaStorage(row, name, 64, 1);
  });
  const buffers = targets.map(t => t.storage).join('\n');
  const inits = rows.map((row, index) => {
    const request = timerDmaRequest(String(row.request ?? ''), r.file.peripherals?.[instance]?.params);
    const slot=/^(DMA[12])[ _]Channel(\d+)/.exec(String(row.stream));
    const unit=slot?.[1]??'DMA1',channel=Number(slot?.[2]??1);
    const it = [row.irqTc ? 'DMA_IT_TC' : '', row.irqHt ? 'DMA_IT_HT' : '', row.irqTe ? 'DMA_IT_TE' : ''].filter(Boolean).join(' | ');
    const selector=/STM32F(09|030[CR]C)/.test(r.device.id);
    const remap=String(row.remap??(unit+'_CH'+channel+'_'+request.split('/')[0]));
    const syscfg:Record<string,string>={'ADC:2':'ADC1','USART1_RX:5':'USART1Rx','USART1_TX:4':'USART1Tx'};
    const alt=syscfg[request+':'+channel]??(/^USART3_/.test(request)&&[2,3].includes(channel)?'USART3':
      /^(SPI2|I2C1|USART2)_/.test(request)&&channel>=6?request.split('_')[0]:
      request.startsWith('TIM17')?(channel===7?'TIM17_2':channel===2?'TIM17':''):
      request.startsWith('TIM16')?(channel===6?'TIM16_2':channel===4?'TIM16':''):
      request.startsWith('TIM1_')&&channel===6?'TIM1':
      request.startsWith('TIM2_')&&channel===7?'TIM2':
      request.startsWith('TIM3_')&&channel===6?'TIM3':'');
    const setup=selector||row.remap?(!remap.endsWith('_DEFAULT')?'    DMA_RemapConfig('+unit+', '+remap+');\n':''):
      alt?'    RCC_APB2PeriphClockCmd(RCC_APB2Periph_SYSCFG, ENABLE);\n    SYSCFG_DMAChannelRemapConfig(SYSCFG_DMARemap_'+alt+', ENABLE);\n':'';
    return `${setup}    DMA_DeInit(${unit}_Channel${channel});
    DMA_StructInit(&DMA_InitStructure);
    DMA_InitStructure.DMA_PeripheralBaseAddr = ${dmaPeripheralAddress(request)};
    DMA_InitStructure.DMA_MemoryBaseAddr = (uint32_t)(${targets[index]!.buffer});
    DMA_InitStructure.DMA_DIR = ${String(row.direction ?? 'p2m') === 'm2p' ? 'DMA_DIR_PeripheralDST' : 'DMA_DIR_PeripheralSRC'};
    DMA_InitStructure.DMA_BufferSize = ${Math.max(1, Math.min(65535, Number(row.bufferSize ?? 64)))}U;
    DMA_InitStructure.DMA_PeripheralInc = ${row.periphInc ? 'DMA_PeripheralInc_Enable' : 'DMA_PeripheralInc_Disable'};
    DMA_InitStructure.DMA_MemoryInc = ${row.memInc === false ? 'DMA_MemoryInc_Disable' : 'DMA_MemoryInc_Enable'};
    DMA_InitStructure.DMA_PeripheralDataSize = ${dmaWidth(row.periphDataWidth)};
    DMA_InitStructure.DMA_MemoryDataSize = ${dmaMemoryWidth(row.memDataWidth)};
    DMA_InitStructure.DMA_Mode = ${String(row.mode ?? 'normal') === 'circular' ? 'DMA_Mode_Circular' : 'DMA_Mode_Normal'};
    DMA_InitStructure.DMA_Priority = ${dmaPriority(row.priority)};
    DMA_InitStructure.DMA_M2M = DMA_M2M_Disable;
    DMA_Init(${unit}_Channel${channel}, &DMA_InitStructure);${it ? `\n    DMA_ITConfig(${unit}_Channel${channel}, ${it}, ENABLE);` : ''}
    DMA_Cmd(${unit}_Channel${channel}, ENABLE);`;
  }).join('\n');
  let result = '#include "stm32f0xx_dma.h"\n#include "stm32f0xx_syscfg.h"\n'+source;

  result = result.replace(/(void STL_[A-Za-z0-9_]+_Init\(void\)\n\{)/, `${buffers}\n$1`);
  return result.replace(/\n}\s*$/, `
    DMA_InitTypeDef DMA_InitStructure;
    RCC_AHBPeriphClockCmd(${[...new Set(rows.map(row=>String(row.stream).startsWith("DMA2")?"RCC_AHBPeriph_DMA2":"RCC_AHBPeriph_DMA1"))].join(" | ")}, ENABLE);
${inits}${afterDma ? '\n' + afterDma : ''}
}
`);
}

function dacWave(value: unknown): string {
  const key = String(value ?? 'none').toLowerCase();
  return key === 'noise'
    ? 'DAC_WaveGeneration_Noise'
    : key === 'triangle'
      ? 'DAC_WaveGeneration_Triangle'
      : 'DAC_WaveGeneration_None';
}

function renderMain(r: ResolvedProject, calls: string[], includes: string[]): string {
  return `/* HiCode generated STM32F0 application */
#include "stm32f0xx.h"
#include "main.h"
#include "stl_system_config.h"
${includes.map((name) => `#include "${name}"\n`).join('')}/* USER CODE BEGIN Includes */
/* USER CODE END Includes */
${calls.includes('STL_NVIC_Init') ? 'void STL_NVIC_Init(void);\n' : ''}
int main(void)
{
    /* USER CODE BEGIN 1 */
    /* USER CODE END 1 */
    STL_System_Init();
${calls.map((name) => `    ${name}();\n`).join('')}
    while (1)
    {
        /* USER CODE BEGIN 2 */
        for (volatile uint32_t i = 0; i < 500000U; ++i) { __NOP(); }
        /* USER CODE END 2 */
    }
}
`;
}

function renderConfig(r: ResolvedProject): string {
  const o = r.file.clocks?.overrides ?? {},
    c = r.clock,
    rcc = r.file.rcc;
  const f = r.f0Tree ?? f0Branches(
    r.device.id,
    o,
    rcc ?? {},
    r.file.peripherals?.RTC?.params?.clockSource,
    (id) => !!r.file.peripherals?.[id]?.mode,
  );
  const sys = f0Sys(o),
    lines: string[] = [];
  const emit = (s: string) => lines.push('    ' + s);
  const ready = (name: string) => emit('while (RCC_GetFlagStatus(RCC_FLAG_' + name + 'RDY) == RESET) { }');
  emit('RCC_DeInit();');
  if (f.hse) {
    emit('RCC_HSEConfig(' + (rcc?.hse === 'bypass' ? 'RCC_HSE_Bypass' : 'RCC_HSE_ON') + ');');
    emit('if (RCC_WaitForHSEStartUp() != SUCCESS) { while (1) { } }');
  }
  if (f.use48) {
    emit('RCC_HSI48Cmd(ENABLE);');
    ready('HSI48');
  }
  if (f.hsi14) {
    emit('RCC_HSI14Cmd(ENABLE);');
    ready('HSI14');
  }
  if (f.lsi) {
    emit('RCC_LSICmd(ENABLE);');
    ready('LSI');
  }
  if (f.lse || f.rtc) {
    emit('RCC_APB1PeriphClockCmd(RCC_APB1Periph_PWR, ENABLE);');
    emit('PWR_BackupAccessCmd(ENABLE);');
  }
  if (f.rtc) {
    const src = f.rtcSrc === 'hse' ? 'HSE_Div32' : f.rtcSrc === 'lsi' ? 'LSI' : 'LSE';
    emit('if ((RCC->BDCR & RCC_BDCR_RTCSEL) != 0U && (RCC->BDCR & RCC_BDCR_RTCSEL) != RCC_RTCCLKSource_' + src + ') {');
    emit('    RCC_BackupResetCmd(ENABLE);');
    emit('    RCC_BackupResetCmd(DISABLE);');
    emit('}');
  }
  if (f.lse) {
    emit('RCC_LSEConfig(' + (rcc?.lseBypass ? 'RCC_LSE_Bypass' : 'RCC_LSE_ON') + ');');
    ready('LSE');
  }
  if (f.rtc) {
    const src = f.rtcSrc === 'hse' ? 'HSE_Div32' : f.rtcSrc === 'lsi' ? 'LSI' : 'LSE';
    emit('RCC_RTCCLKConfig(RCC_RTCCLKSource_' + src + ');');
    emit('RCC_RTCCLKCmd(ENABLE);');
  }
  if (f.pll) {
    const fixed = c.source === 'HSI' && !f.prediv;
    if (!fixed) emit('RCC_PREDIV1Config(RCC_PREDIV1_Div' + c.pll.m + ');');
    emit('RCC_PLLConfig(RCC_PLLSource_' + (fixed ? 'HSI_Div2' : c.source) + ', RCC_PLLMul_' + c.pll.n + ');');
    emit('RCC_PLLCmd(ENABLE);');
    ready('PLL');
  }
  emit('FLASH_SetLatency(FLASH_Latency_' + c.flashLatency + ');');
  emit('FLASH_PrefetchBufferCmd(ENABLE);');
  emit('RCC_HCLKConfig(RCC_SYSCLK_Div' + c.ahbDiv + ');');
  emit('RCC_PCLKConfig(RCC_HCLK_Div' + c.apb1Div + ');');
  emit('RCC_SYSCLKConfig(RCC_SYSCLKSource_' + (sys === 'PLL' ? 'PLLCLK' : sys) + ');');
  const status = { HSI: '0x00', HSE: '0x04', PLL: '0x08', HSI48: '0x0C' }[sys];
  emit('while (RCC_GetSYSCLKSource() != ' + status + 'U) { }');
  // Older CMSIS system_stm32f0xx.c assumes HSE for all variable predividers.
  emit('SystemCoreClock = ' + Math.round(c.hclk) + 'U;');
  if (rcc?.css) emit('RCC_ClockSecuritySystemCmd(ENABLE);');
  if (f.usb && f.hsi48)
    emit('RCC_USBCLKConfig(RCC_USBCLK_' + (f0Usb(o) === 'pll' ? 'PLLCLK' : 'HSI48') + ');');
  if (f.i2c) emit('RCC_I2CCLKConfig(RCC_I2C1CLK_' + (o.i2c1Source === 'sysclk' ? 'SYSCLK' : 'HSI') + ');');
  if (f.cec) emit('RCC_CECCLKConfig(RCC_CECCLK_' + (o.cecSource === 'lse' ? 'LSE' : 'HSI_Div244') + ');');
  for (const u of f.serial)
    if (u.on) emit('RCC_USARTCLKConfig(RCC_' + u.name + 'CLK_' + u.source.toUpperCase() + ');');
  if (rcc && rcc.mco !== 'none') {
    const pin = r.file.pins?.PA9?.signal === 'RCC_MCO' ? 9 : 8;
    const pllDiv = f.mcoDiv && rcc.mcoPllDiv === 1 ? 'PLLCLK' : 'PLLCLK_Div2';
    const src = rcc.mco === 'pll' ? pllDiv : rcc.mco.toUpperCase();
    const div =
      f0DeviceMacro(r.device.id) === 'STM32F051' ? '' : ', RCC_MCOPrescaler_' + (f.mcoDiv ? rcc.mcoDiv : 1);
    emit('RCC_AHBPeriphClockCmd(RCC_AHBPeriph_GPIOA, ENABLE);');
    emit('GPIO_PinAFConfig(GPIOA, GPIO_PinSource' + pin + ', GPIO_AF_' + (pin === 8 ? 0 : 5) + ');');
    emit('{');
    emit('    GPIO_InitTypeDef mco;');
    emit('    GPIO_StructInit(&mco);');
    emit('    mco.GPIO_Pin = GPIO_Pin_' + pin + ';');
    emit('    mco.GPIO_Mode = GPIO_Mode_AF;');
    emit('    mco.GPIO_Speed = GPIO_Speed_50MHz;');
    emit('    GPIO_Init(GPIOA, &mco);');
    emit('}');
    emit('RCC_MCOConfig(RCC_MCOSource_' + src + div + ');');
  }
  const tick = r.file.sys?.systick,
    rtos = r.file.middleware?.freertos;
  if (tick?.enabled && !rtos?.enabled) {
    emit(
      'SysTick_Config(SystemCoreClock / ' +
        (o.tickDiv === 8 ? '8U / ' : '') +
        Math.max(1, Number(tick.freq ?? 1000)) +
        'U);',
    );
    if (o.tickDiv === 8) emit('SysTick_CLKSourceConfig(SysTick_CLKSource_HCLK_Div8);');
    if (tick.interrupt === false) emit('SysTick->CTRL &= ~SysTick_CTRL_TICKINT_Msk;');
    emit('NVIC_SetPriority(SysTick_IRQn, ' + Math.max(0, Math.min(3, Number(tick.preempt ?? 0))) + 'U);');
  }
  return `/* HiCode generated STM32F0 clock tree */
#include "stm32f0xx.h"
#include "stm32f0xx_misc.h"
#include "stm32f0xx_flash.h"
#include "stm32f0xx_pwr.h"
#include "stl_system_config.h"

void STL_System_Init(void)
{
${lines.join('\n')}
}
`;
}

function renderGpio(r: ResolvedProject): string {
  const pins = gpioPins(r);
  const ports = [...new Set(pins.map((pin) => pin.port))];
  const lines = pins.map((pin) => {
    const output = pin.signal === 'GPIO_Output';
    const mode = output ? 'GPIO_Mode_OUT' : pin.signal === 'GPIO_Analog' ? 'GPIO_Mode_AN' : 'GPIO_Mode_IN';
    const init =
      output && pin.initHigh !== undefined
        ? `\n    ${pin.initHigh ? 'GPIO_SetBits' : 'GPIO_ResetBits'}(GPIO${pin.port}, GPIO_Pin_${pin.index});`
        : '';
    return `    GPIO_InitStructure.GPIO_Pin = GPIO_Pin_${pin.index};
    GPIO_InitStructure.GPIO_Mode = ${mode};
    GPIO_InitStructure.GPIO_OType = ${gpioOType(pin)};
    GPIO_InitStructure.GPIO_PuPd = ${gpioPull(pin)};
    GPIO_InitStructure.GPIO_Speed = ${gpioSpeed(pin)};${init}
    GPIO_Init(GPIO${pin.port}, &GPIO_InitStructure);`;
  }).join('\n');
  return `#include "stm32f0xx.h"
#include "stl_gpio.h"

void STL_GPIO_Init(void)
{
    GPIO_InitTypeDef GPIO_InitStructure;
${ports.map((port) => `    RCC_AHBPeriphClockCmd(RCC_AHBPeriph_GPIO${port}, ENABLE);`).join('\n')}
    GPIO_StructInit(&GPIO_InitStructure);
${lines}
}
`;
}

function renderGpioHeader(): string {
  return `#ifndef STL_GPIO_H
#define STL_GPIO_H
void STL_GPIO_Init(void);
#endif
`;
}

type F0Job = {kind:string;instance:string;[key:string]:unknown};
export function f0Jobs(r:ResolvedProject):F0Job[]{
  const jobs:F0Job[]=[];
  for(const u of r.uarts) renderUartOne(r,u,undefined,jobs);
  f0Peripherals(r,undefined,jobs);
  return jobs;
}

function renderUartOne(r: ResolvedProject, u: ResolvedProject['uarts'][number],rendered?:Record<string,string>,jobs?:F0Job[]): string {
  const pins = pinsOf(r, u.instance);
  const gpio = gpioLines(pins, 'GPIO_Mode_AF');
  const flow =
    u.flowControl === 'rtscts'
      ? 'USART_HardwareFlowControl_RTS_CTS'
      : u.flowControl === 'rts'
        ? 'USART_HardwareFlowControl_RTS'
        : u.flowControl === 'cts'
          ? 'USART_HardwareFlowControl_CTS'
          : 'USART_HardwareFlowControl_None';
  const direction =
    u.dataDirection === 'rx'
      ? 'USART_Mode_Rx'
      : u.dataDirection === 'tx'
        ? 'USART_Mode_Tx'
        : 'USART_Mode_Rx | USART_Mode_Tx';
  const modeLines: string[] = [];
  if (u.overSampling === '8') modeLines.push(`    USART_OverSampling8Cmd(${u.instance}, ENABLE);`);
  if (u.oneBitMethod) modeLines.push(`    USART_OneBitMethodCmd(${u.instance}, ENABLE);`);
  if (u.mode === 'Modbus Communication') {
    const timeout = Number(r.file.peripherals?.[u.instance]?.params?.receiverTimeout ?? 0);
    modeLines.push(`    USART_SetReceiverTimeOut(${u.instance}, ${Math.min(0xffffff, Math.max(0, timeout))}U);
    USART_ReceiverTimeOutCmd(${u.instance}, ENABLE);`);
  }
  if (u.mode === 'Synchronous') {
    modeLines.push(`    USART_ClockInitTypeDef clock;
    USART_ClockStructInit(&clock);
    clock.USART_Clock = USART_Clock_Enable;
    clock.USART_CPOL = ${u.clockPolarity === 'high' ? 'USART_CPOL_High' : 'USART_CPOL_Low'};
    clock.USART_CPHA = ${u.clockPhase === '2edge' ? 'USART_CPHA_2Edge' : 'USART_CPHA_1Edge'};
    clock.USART_LastBit = ${u.lastBit === 'enable' ? 'USART_LastBit_Enable' : 'USART_LastBit_Disable'};
    USART_ClockInit(${u.instance}, &clock);`);
  }
  if (u.mode === 'Single Wire (Half-Duplex)') modeLines.push(`    USART_HalfDuplexCmd(${u.instance}, ENABLE);`);
  if (u.mode === 'Multiprocessor Communication') {
    modeLines.push(`    USART_SetAddress(${u.instance}, ${Math.max(0, Math.min(15, Number(u.address ?? 0)))}U);`);
    modeLines.push(`    USART_MuteModeWakeUpConfig(${u.instance}, ${u.wakeUp === 'idle' ? 'USART_WakeUp_IdleLine' : 'USART_WakeUp_AddressMark'});`);
  }
  if (u.mode === 'IrDA') {
    modeLines.push(`    USART_IrDAConfig(${u.instance}, ${u.irdaMode === 'lowpower' ? 'USART_IrDAMode_LowPower' : 'USART_IrDAMode_Normal'});`);
    modeLines.push(`    USART_IrDACmd(${u.instance}, ENABLE);`);
  }
  if (u.mode === 'LIN') {
    modeLines.push(`    USART_LINBreakDetectLengthConfig(${u.instance}, ${u.linBreak === '11b' ? 'USART_LINBreakDetectLength_11b' : 'USART_LINBreakDetectLength_10b'});`);
    modeLines.push(`    USART_LINCmd(${u.instance}, ENABLE);`);
  }
  if (u.mode === 'SmartCard') {
    modeLines.push(`    USART_SetGuardTime(${u.instance}, ${Math.max(0, Math.min(255, Number(u.guardTime ?? 0)))}U);`);
    modeLines.push(`    USART_SetPrescaler(${u.instance}, ${Math.max(0, Math.min(255, Number(u.prescaler ?? 0)))}U);`);
    modeLines.push(`    USART_SmartCardCmd(${u.instance}, ENABLE);`);
    if (u.smartcardNack === 'enable') modeLines.push(`    USART_SmartCardNACKCmd(${u.instance}, ENABLE);`);
  }
  const dmaRequests = (r.file.peripherals?.[u.instance]?.dma ?? []).map((row: any) => String(row.request ?? ''));
  const dmaMask = [
    dmaRequests.some((request) => request.endsWith('_TX')) ? 'USART_DMAReq_Tx' : '',
    dmaRequests.some((request) => request.endsWith('_RX')) ? 'USART_DMAReq_Rx' : '',
  ].filter(Boolean).join(' | ');
  const irqSources = (u.irqs ?? []).filter((entry) => entry.enabled && String(entry.source ?? '').startsWith('USART_IT_')).map((entry) => String(entry.source));
  const itMask = [...new Set(irqSources)].join(' | ');
  if (jobs) {
    jobs.push({kind:'uart',instance:u.instance,u,gpio,flow,direction,modeLines,itMask,dmaMask});
    return '';
  }
  const source = rendered?.[u.instance] ?? `#include "stm32f0xx.h"
#include "stl_uart.h"

void STL_${u.instance}_Init(void)
{
    GPIO_InitTypeDef GPIO_InitStructure;
    USART_InitTypeDef USART_InitStructure;
${gpio.clocks}
    ${u.bus === 'APB2' ? 'RCC_APB2PeriphClockCmd' : 'RCC_APB1PeriphClockCmd'}(RCC_${u.bus}Periph_${u.instance}, ENABLE);
    GPIO_StructInit(&GPIO_InitStructure);
${gpio.lines}
    USART_StructInit(&USART_InitStructure);
    USART_InitStructure.USART_BaudRate = ${u.baudRate}U;
    USART_InitStructure.USART_WordLength = ${u.wordLength === '9b' ? 'USART_WordLength_9b' : 'USART_WordLength_8b'};
    USART_InitStructure.USART_StopBits = ${u.stopBits === '2' ? 'USART_StopBits_2' : 'USART_StopBits_1'};
    USART_InitStructure.USART_Parity = ${u.parity === 'even' ? 'USART_Parity_Even' : u.parity === 'odd' ? 'USART_Parity_Odd' : 'USART_Parity_No'};
    USART_InitStructure.USART_HardwareFlowControl = ${flow};
    USART_InitStructure.USART_Mode = ${direction};
    USART_Init(${u.instance}, &USART_InitStructure);
${modeLines.join('\n')}
${itMask ? `    USART_ITConfig(${u.instance}, ${itMask}, ENABLE);\n` : ''}${dmaMask ? `    USART_DMACmd(${u.instance}, ${dmaMask}, ENABLE);\n` : ''}    USART_Cmd(${u.instance}, ENABLE);
}
`;
  return f0DmaSource(r, u.instance, source);
}

function renderUart(r: ResolvedProject,rendered?:Record<string,string>): string {
  if (r.uarts.length === 0) throw new GenerateError('F0 UART 未找到');
  return r.uarts.map((u) => renderUartOne(r, u,rendered)).join('\n');
}

function f0TimerTickSource(r: ResolvedProject, timer: string, tickRate: number, plan?: import('./backends.js').NativeSpl['tick']): string {
  const peripheral = r.device.peripherals.find((item) => item.instance === timer);
  const bus = peripheral?.bus === 'APB2' ? 'APB2' : 'APB1';
  const pclk = r.clock.pclk1;
  const divider = r.clock.apb1Div;
  const timerHz = divider > 1 ? pclk * 2 : pclk;
  const irq = plan?.irq ?? tickVector(r.device.id, timer);
  // The SPL F030x8 CMSIS header omits the TIM6 name at vector 17.
  const irqNumber = irq === 'TIM6_IRQn' && /STM32F030[CR]8/.test(r.device.id) ? '(IRQn_Type)17' : irq;
  if (tickRate * 2 > timerHz) throw new Error(timer + ' 时钟过低，请降低 FreeRTOS Tick Rate 或调整 APB 分频。');
  const tickHz = Math.max(1, tickRate);
  let ticks = plan?.ticks ?? Math.max(2, Math.round(timerHz / tickHz));
  let prescaler = plan?.prescaler ?? 0;
  while (ticks > 65536) {
    prescaler += 1;
    ticks = Math.max(2, Math.round(timerHz / ((prescaler + 1) * tickHz)));
  }
  const rccFunction = bus === 'APB2' ? 'RCC_APB2PeriphClockCmd' : 'RCC_APB1PeriphClockCmd';
  const rccMacro = bus === 'APB2' ? `RCC_APB2Periph_${timer}` : `RCC_APB1Periph_${timer}`;
  const irqHandler = irq.replace(/_IRQn$/, '_IRQHandler');
  return `/* HiCode: FreeRTOS system tick is generated by ${timer}. */
extern void xPortSysTickHandler(void);

void vPortSetupTimerInterrupt(void)
{
    SysTick->CTRL = 0U;
    ${rccFunction}(${rccMacro}, ENABLE);
    {
        TIM_TimeBaseInitTypeDef tim;
        TIM_TimeBaseStructInit(&tim);
        tim.TIM_Prescaler = ${prescaler}U;
        tim.TIM_Period = ${Math.max(1, Math.min(0xffff, ticks - 1))}U;
        tim.TIM_ClockDivision = TIM_CKD_DIV1;
        tim.TIM_CounterMode = TIM_CounterMode_Up;
        TIM_TimeBaseInit(${timer}, &tim);
    }
    TIM_ClearITPendingBit(${timer}, TIM_IT_Update);
    TIM_ITConfig(${timer}, TIM_IT_Update, ENABLE);
    NVIC_SetPriority(${irqNumber}, configLIBRARY_LOWEST_INTERRUPT_PRIORITY);
    NVIC_EnableIRQ(${irqNumber});
    TIM_Cmd(${timer}, ENABLE);
}

void ${irqHandler}(void)
{
    if (TIM_GetITStatus(${timer}, TIM_IT_Update) != RESET) {
        TIM_ClearITPendingBit(${timer}, TIM_IT_Update);
        xPortSysTickHandler();
    }
}
`;
}

function f0HeapScheme(r: ResolvedProject) {
  const scheme = String(r.file.middleware?.freertos?.options?.heapScheme ?? 'heap_4');
  return /^heap_[1-5]$/.test(scheme) ? scheme : 'heap_4';
}

function renderF0Freertos(r: ResolvedProject, plan?: import('./backends.js').NativeSpl['tick']): { header: string; source: string; config: string; tick: string } {
  const freertos = r.file.middleware?.freertos;
  const tickSource = String(freertos?.tickSource ?? 'systick');
  const timerTick = tickSource !== 'systick' ? f0TimerTickSource(r, tickSource, Number(freertos?.tickRate ?? 1000), plan) : '';
  const cmsis = freertos?.cmsisV2;
  const tasks = Array.isArray(freertos?.tasks) ? freertos.tasks : [];
  const taskDefs = tasks.length > 0 ? tasks : [
    { 'Task Name': 'defaultTask', Priority: 'osPriorityNormal', 'Stack Size (Words)': '128', 'Entry Function': 'StartDefaultTask' },
  ];
  const usedNames = new Set<string>();
  const taskCode = taskDefs.map((task, index) => {
    const rawEntry = String(task['Entry Function'] ?? `StartTask${index}`);
    const entry = usedNames.has(rawEntry) ? `${rawEntry}_${index}` : rawEntry;
    usedNames.add(entry);
    const name = String(task['Task Name'] ?? `task${index}`);
    const stack = Math.max(64, Number(task['Stack Size (Words)'] ?? 128)) * 4;
    const priority = String(task.Priority ?? 'osPriorityNormal');
    return { entry, name, stack, priority };
  });
  const priorityValue = (value: string): number => {
    if (value === 'osPriorityRealtime') return 6;
    if (value === 'osPriorityHigh') return 5;
    if (value === 'osPriorityAboveNormal') return 4;
    if (value === 'osPriorityNormal') return 3;
    if (value === 'osPriorityBelowNormal') return 2;
    if (value === 'osPriorityLow') return 1;
    const numeric = Number(value);
    return Number.isFinite(numeric) ? Math.max(0, Math.min(6, numeric)) : 3;
  };
  const functions = taskCode.map((task) => `static void ${task.entry}(void *argument)
{
    (void)argument;
    for (;;)
    {
        vTaskDelay(pdMS_TO_TICKS(1000));
    }
}`).join('\n');
  const objects: string[] = [];
  const objectCreates: string[] = [];
  const queueRows = Array.isArray(freertos?.queues) ? freertos.queues : [];
  queueRows.forEach((row, index) => {
    const size = Math.max(1, Number(row['Queue Size'] ?? 8));
    const item = String(row['Item Size'] ?? 'uint8_t');
    const itemSize = item === 'uint32_t' ? 4 : item === 'uint16_t' ? 2 : 1;
    objects.push(`static QueueHandle_t stl_queue_${index};`);
    objectCreates.push(`    stl_queue_${index} = xQueueCreate(${size}U, ${itemSize}U);`);
  });
  const binaryRows = Array.isArray(freertos?.binarySemaphores) ? freertos.binarySemaphores : [];
  binaryRows.forEach((_, index) => {
    objects.push(`static SemaphoreHandle_t stl_binary_${index};`);
    objectCreates.push(`    stl_binary_${index} = xSemaphoreCreateBinary();`);
  });
  const countingRows = Array.isArray(freertos?.countingSemaphores) ? freertos.countingSemaphores : [];
  countingRows.forEach((row, index) => {
    objects.push(`static SemaphoreHandle_t stl_counting_${index};`);
    objectCreates.push(`    stl_counting_${index} = xSemaphoreCreateCounting(${Math.max(1, Number(row['Max Count'] ?? 8))}U, ${Math.max(0, Number(row['Initial Count'] ?? 0))}U);`);
  });
  const mutexRows = Array.isArray(freertos?.mutexes) ? freertos.mutexes : [];
  mutexRows.forEach((_, index) => {
    objects.push(`static SemaphoreHandle_t stl_mutex_${index};`);
    objectCreates.push(`    stl_mutex_${index} = xSemaphoreCreateMutex();`);
  });
  const recursiveRows = Array.isArray(freertos?.recursiveMutexes) ? freertos.recursiveMutexes : [];
  recursiveRows.forEach((_, index) => {
    objects.push(`static SemaphoreHandle_t stl_recursive_${index};`);
    objectCreates.push(`    stl_recursive_${index} = xSemaphoreCreateRecursiveMutex();`);
  });
  const eventRows = Array.isArray(freertos?.events) ? freertos.events : [];
  eventRows.forEach((_, index) => {
    objects.push(`static EventGroupHandle_t stl_event_${index};`);
    objectCreates.push(`    stl_event_${index} = xEventGroupCreate();`);
  });
  const timerRows = Array.isArray(freertos?.timers) ? freertos.timers : [];
  const callbacks = new Map<string, string>();
  timerRows.forEach((row, index) => {
    const callback = timerCallbackName(row.Callback, index);
    const mode = String(row['Code Generation Option'] ?? 'Default');
    const period = Number(row.Period ?? 1000);
    const ticks = timerTicks(Number.isFinite(period) ? period : 1000);
    const reload = (row.Type ?? 'osTimerPeriodic') === 'osTimerPeriodic' ? 'pdTRUE' : 'pdFALSE';
    const name = JSON.stringify(String(row['Timer Name'] ?? `timer${index}`));
    objects.push(`static TimerHandle_t stl_timer_${index};`);
    if (!callbacks.has(callback) || callbacks.get(callback) === 'External') callbacks.set(callback, mode);
    objectCreates.push(`    stl_timer_${index} = xTimerCreate(${name}, ${ticks}, ${reload}, (void *)${String(row.Parameter || 'NULL')}, ${callback});`);
  });
  for (const [callback, mode] of callbacks) {
    const doc = '/* FreeRTOS software timer callback. Runs on expiry in the timer service task. Do not block. */';
    if (mode === 'External') {
      objects.push(`${doc}\nextern void ${callback}(TimerHandle_t xTimer);`);
      continue;
    }
    const weak = mode === 'Weak' ? '#if defined(__CC_ARM)\n__weak\n#else\n__attribute__((weak))\n#endif\n' : '';
    objects.push(`${doc}
${weak}void ${callback}(TimerHandle_t xTimer)
{
    (void)xTimer;
    /* USER CODE BEGIN TIMER_${callback} */
    /* USER CODE END TIMER_${callback} */
}`);
  }
  const creates = [
    ...taskCode.map((task) => `    xTaskCreate(${task.entry}, "${task.name}", ${Math.max(64, task.stack / 4)}U, NULL, ${priorityValue(task.priority)}U, NULL);`),
    ...objectCreates,
  ].join('\n');
  return {
    header: `#ifndef FREERTOS_APP_H
#define FREERTOS_APP_H

#include "FreeRTOS.h"
#include "task.h"

void FREERTOS_Init(void);

#endif
`,
    source: `#include "FreeRTOS.h"
#include "task.h"
#include "queue.h"
#include "semphr.h"
#include "event_groups.h"
#include "timers.h"
#include "stm32f0xx.h"
#include "stm32f0xx_tim.h"
#include "stm32f0xx_rcc.h"
#include "freertos_app.h"

${objects.join('\n')}
${objects.length > 0 ? '' : ''}
${functions}

${rtosHooks()}
void FREERTOS_Init(void)
{
${creates}
}

${timerTick}
`,
    config: `#ifndef FREERTOS_CONFIG_H
#define FREERTOS_CONFIG_H
#include "stm32f0xx.h"
#define CMSIS_device_header "stm32f0xx.h"
#define xPortPendSVHandler                      PendSV_Handler
#define vPortSVCHandler                         SVC_Handler
${!cmsis && tickSource === 'systick' ? '#define xPortSysTickHandler                     SysTick_Handler' : '#define SysTick_Handler                         xPortSysTickHandler'}
#define configUSE_PREEMPTION                    1
#define configUSE_IDLE_HOOK                     ${freertos?.useIdleHook ? 1 : 0}
#define configUSE_TICK_HOOK                     ${freertos?.useTickHook ? 1 : 0}
#define configCPU_CLOCK_HZ                      ${Math.round(r.clock.hclk)}U
#define configPRIO_BITS                         2U
#define configLIBRARY_LOWEST_INTERRUPT_PRIORITY 3U
#define configLIBRARY_MAX_SYSCALL_INTERRUPT_PRIORITY 1U
#define configKERNEL_INTERRUPT_PRIORITY         ( configLIBRARY_LOWEST_INTERRUPT_PRIORITY << (8 - configPRIO_BITS) )
#define configMAX_SYSCALL_INTERRUPT_PRIORITY    ( configLIBRARY_MAX_SYSCALL_INTERRUPT_PRIORITY << (8 - configPRIO_BITS) )
#define configTICK_RATE_HZ                      ${Math.max(1, Number(freertos?.tickRate ?? 1000))}U
#define configMAX_PRIORITIES                    ${cmsis ? 56 : Math.max(5, Number(freertos?.maxPriorities ?? 7))}U
#define configMINIMAL_STACK_SIZE                ${Math.max(64, Number(freertos?.minimalStackSize ?? 128))}U
#define configTOTAL_HEAP_SIZE                   ${freertos?.heapSize ?? Math.min(15360, Math.floor(r.device.memory.ram / 2))}U
#define configMAX_TASK_NAME_LEN                 ${Math.max(8, Number(freertos?.maxTaskNameLen ?? 16))}U
#define configUSE_16_BIT_TICKS                  0
#define configENABLE_MPU                        0
#define configUSE_TICKLESS_IDLE                 0
#define configUSE_MUTEXES                       ${cmsis || freertos?.useMutexes || mutexRows.length > 0 ? 1 : 0}
#define configUSE_RECURSIVE_MUTEXES              ${cmsis || freertos?.useRecursiveMutexes || recursiveRows.length > 0 ? 1 : 0}
#define configUSE_COUNTING_SEMAPHORES            ${cmsis || freertos?.useCountingSemaphores || countingRows.length > 0 ? 1 : 0}
#define configUSE_TIMERS                        ${cmsis || freertos?.useTimers || timerRows.length > 0 ? 1 : 0}
#define configTIMER_TASK_PRIORITY               2
#define configTIMER_QUEUE_LENGTH                10
#define configTIMER_TASK_STACK_DEPTH            256
#define configUSE_TASK_NOTIFICATIONS            1
#define configUSE_PORT_OPTIMISED_TASK_SELECTION 0
#define configUSE_TRACE_FACILITY                ${cmsis || freertos?.useTraceFacility ? 1 : 0}
#define configCHECK_FOR_STACK_OVERFLOW          ${freertos?.options?.checkStackOverflowMode === 'Option1' ? 1 : freertos?.options?.checkStackOverflowMode === 'Option2' ? 2 : freertos?.options?.checkStackOverflowMode || freertos?.checkStackOverflow === false ? 0 : 2}
#define configUSE_MALLOC_FAILED_HOOK            ${freertos?.useMallocFailedHook ? 1 : 0}
#define configSUPPORT_DYNAMIC_ALLOCATION        1
#define configSUPPORT_STATIC_ALLOCATION         0
#define configUSE_TIME_SLICING                  1
#define configUSE_NEWLIB_REENTRANT              0
#define configUSE_CO_ROUTINES                   0
#define configGENERATE_RUN_TIME_STATS           0
${cmsis ? `#define configUSE_CMSIS_RTOS_V2 1
#define USE_CMSIS_RTOS_V2 1
#define INCLUDE_xSemaphoreGetMutexHolder 1
#define INCLUDE_uxTaskGetStackHighWaterMark 1
#define INCLUDE_uxTaskPriorityGet 1
#define INCLUDE_vTaskPrioritySet 1
#define INCLUDE_eTaskGetState 1
#define INCLUDE_vTaskSuspend 1
#define INCLUDE_xTaskAbortDelay 1
#define INCLUDE_xTimerPendFunctionCall 1` : ''}
#define INCLUDE_vTaskDelay                      1
#define INCLUDE_xTaskDelayUntil                 1
#define INCLUDE_vTaskDelete                     1
#define INCLUDE_xTaskGetSchedulerState          1
#define INCLUDE_xTaskGetCurrentTaskHandle       1
#endif
`,
    tick: `#include "stm32f0xx.h"
#include "os_tick.h"

uint32_t OS_Tick_GetInterval(void)
{
    return SysTick->LOAD + 1U;
}

uint32_t OS_Tick_GetCount(void)
{
    return SysTick->LOAD - SysTick->VAL;
}

uint32_t OS_Tick_GetOverflow(void)
{
    return (SysTick->CTRL & SysTick_CTRL_COUNTFLAG_Msk) ? 1U : 0U;
}
`,
  };
}

function renderUartHeader(r: ResolvedProject): string {
  return `#ifndef STL_UART_H
#define STL_UART_H
${r.uarts.map((u) => `void STL_${u.instance}_Init(void);`).join('\n')}
#endif
`;
}

function renderCMake(r: ResolvedProject, sources: string[], freertos: boolean, usb: boolean): string {
  // Regeneration can leave disabled modules on disk. Keep discovering user sources,
  // but compile generator-owned optional modules only from the current configuration.
  const core = [...sources];
  if (usb) core.push('Core/Src/usb_bsp.c', 'Core/Src/usbd_desc.c', 'Core/Src/usbd_usr.c', 'Core/Src/usbd_pwr.c');
  const libraries = r.file.sdk.mode === 'reference'
    ? (r.file.sdk.path ?? '').replaceAll('\\', '/') + '/Libraries'
    : '${CMAKE_CURRENT_SOURCE_DIR}/Drivers';
  const startup = f0StartupFile(r.device.id);
  const structure = r.file.codegen?.structure ?? 'legacy';
  return `cmake_minimum_required(VERSION 3.22)
include(\${CMAKE_CURRENT_SOURCE_DIR}/cmake/arm-none-eabi.cmake)
project(${r.file.name || 'stm32f0_project'} C ASM)
set(CMAKE_C_STANDARD 11)
set(CMAKE_EXECUTABLE_SUFFIX ".elf")
set(SPL "${libraries}/STM32F0xx_StdPeriph_Driver")
set(CMSIS "${libraries}/CMSIS")
file(GLOB CORE_SOURCES CONFIGURE_DEPENDS "\${CMAKE_CURRENT_SOURCE_DIR}/Core/Src/*.c")
list(FILTER CORE_SOURCES EXCLUDE REGEX "/(usb_bsp|usbd_(desc|usr|pwr)|freertos|stl_(usb|gpio|uart|tsc|irtim|cec|dac|exti|rtc|iwdg|wwdg|crc|i2s_I2S[0-9]+|can_CAN[0-9]*|spi_SPI[0-9]+|i2c_I2C[0-9]+|tim_TIM[0-9]+|adc_ADC[0-9]*|comp_COMP[0-9]+))[.]c$")
${core.length ? 'list(APPEND CORE_SOURCES\n    ' + core.join('\n    ') + '\n)' : ''}
file(GLOB SPL_SOURCES CONFIGURE_DEPENDS "\${SPL}/src/*.c")
${structure === 'current' ? `file(GLOB BSP_SOURCES CONFIGURE_DEPENDS
    "\${CMAKE_CURRENT_SOURCE_DIR}/BSP/*.c"
    "\${CMAKE_CURRENT_SOURCE_DIR}/BSP/Board/*.c"
)` : ''}
${freertos ? `file(GLOB FREERTOS_SOURCES CONFIGURE_DEPENDS
    "\${CMAKE_CURRENT_SOURCE_DIR}/Middlewares/FreeRTOS/*.c"
    "\${CMAKE_CURRENT_SOURCE_DIR}/Middlewares/FreeRTOS/portable/GCC/ARM_CM0/*.c"
    ${r.file.middleware?.freertos?.options?.useFwPackHeap === 'Disabled' ? '' : `"\${CMAKE_CURRENT_SOURCE_DIR}/Middlewares/FreeRTOS/portable/MemMang/${f0HeapScheme(r)}.c"`}
)` : ''}
${usb ? `set(USB_SOURCES
    Drivers/STM32_USB_Device_Driver/src/usb_core.c
    Drivers/STM32_USB_Device_Driver/src/usb_dcd.c
    Drivers/STM32_USB_Device_Driver/src/usb_dcd_int.c
    Drivers/STM32_USB_Device_Library/Core/src/usbd_core.c
    Drivers/STM32_USB_Device_Library/Core/src/usbd_req.c
    Drivers/STM32_USB_Device_Library/Core/src/usbd_ioreq.c
    Drivers/STM32_USB_Device_Library/Class/hid/src/usbd_hid_core.c
)` : ''}
add_executable(\${PROJECT_NAME}
    \${CORE_SOURCES}
    \${CMSIS}/Device/ST/STM32F0xx/Source/Templates/system_stm32f0xx.c
    ${startup}
    \${SPL_SOURCES}
    ${freertos ? '${FREERTOS_SOURCES}' : ''}
    ${usb ? '${USB_SOURCES}' : ''}
    ${structure === 'current' ? '${BSP_SOURCES}' : ''}
)
${r.file.middleware?.lvgl?.enabled ? `file(GLOB_RECURSE LVGL_SOURCES CONFIGURE_DEPENDS "\${CMAKE_CURRENT_SOURCE_DIR}/Middlewares/LVGL/src/*.c")
target_sources(\${PROJECT_NAME} PRIVATE \${LVGL_SOURCES})
set_source_files_properties(\${LVGL_SOURCES} PROPERTIES COMPILE_OPTIONS "-Os;-ffunction-sections;-fdata-sections")
target_include_directories(\${PROJECT_NAME} PRIVATE Middlewares/LVGL)
target_compile_definitions(\${PROJECT_NAME} PRIVATE LV_CONF_INCLUDE_SIMPLE)` : ''}
target_include_directories(\${PROJECT_NAME} PRIVATE
    Core/Inc
    ${structure === 'current' ? 'BSP BSP/Board Interfaces Components App/Inc' : ''}
    \${CMSIS}/Include
    \${CMSIS}/Device/ST/STM32F0xx/Include
    \${SPL}/inc
    ${freertos ? 'Middlewares/FreeRTOS/include Middlewares/FreeRTOS/portable/GCC/ARM_CM0' : ''} ${freertos && r.file.middleware?.freertos?.cmsisV2?'Middlewares/FreeRTOS/CMSIS_RTOS_V2':''}
    ${usb ? 'Drivers/STM32_USB_Device_Driver/inc Drivers/STM32_USB_Device_Library/Core/inc Drivers/STM32_USB_Device_Library/Class/hid/inc' : ''}
)
target_compile_definitions(\${PROJECT_NAME} PRIVATE USE_STDPERIPH_DRIVER ${f0DeviceMacro(r.device.id)} HSE_VALUE=${r.file.clocks?.sources?.HSE?.freq ?? 8e6}UL)
target_compile_options(\${PROJECT_NAME} PRIVATE -mcpu=cortex-m0 -mthumb -Wall -Wextra -O0 -g3 -ffunction-sections -fdata-sections)
target_link_options(\${PROJECT_NAME} PRIVATE -mcpu=cortex-m0 -mthumb -T\${CMAKE_CURRENT_SOURCE_DIR}/${r.file.name || 'stm32f0'}_FLASH.ld -specs=nano.specs -specs=nosys.specs -Wl,--gc-sections)
`;
}

function renderLinker(r: ResolvedProject): string {
  const flash = Math.round(r.device.memory.flash / 1024);
  const ram = Math.round(r.device.memory.ram / 1024);
  const stackTop = (0x20000000 + r.device.memory.ram).toString(16).toUpperCase();
  const heap = Number.parseInt(r.file.toolchain.heapSize ?? '0x200', 16);
  const stack = Number.parseInt(r.file.toolchain.stackSize ?? '0x400', 16);
  return `/* HiCode generated STM32F0 linker script */
ENTRY(Reset_Handler)
MEMORY
{
  FLASH (rx) : ORIGIN = 0x08000000, LENGTH = ${flash}K
  RAM (rwx)  : ORIGIN = 0x20000000, LENGTH = ${ram}K
}
_estack = 0x${stackTop};
_Min_Heap_Size = 0x${heap.toString(16).toUpperCase()};
_Min_Stack_Size = 0x${stack.toString(16).toUpperCase()};
SECTIONS
{
  .isr_vector : { KEEP(*(.isr_vector)) } > FLASH
  .text : { *(.text*) *(.rodata*) } > FLASH
  .ARM.extab : { *(.ARM.extab* .gnu.linkonce.armextab.*) } > FLASH
  .ARM : { __exidx_start = .; *(.ARM.exidx*) __exidx_end = .; } > FLASH
  .preinit_array : { PROVIDE_HIDDEN(__preinit_array_start = .); KEEP(*(.preinit_array*)) PROVIDE_HIDDEN(__preinit_array_end = .); } > FLASH
  .init_array : { PROVIDE_HIDDEN(__init_array_start = .); KEEP(*(.init_array*)) PROVIDE_HIDDEN(__init_array_end = .); } > FLASH
  .fini_array : { PROVIDE_HIDDEN(__fini_array_start = .); KEEP(*(.fini_array*)) PROVIDE_HIDDEN(__fini_array_end = .); } > FLASH
  _sidata = LOADADDR(.data);
  .data : { _sdata = .; *(.data*) _edata = .; } > RAM AT > FLASH
  .bss : { _sbss = .; *(.bss*) *(COMMON) _ebss = .; } > RAM
  ._user_heap_stack : { . = ALIGN(8); PROVIDE(end = .); PROVIDE(_end = .); . = . + _Min_Heap_Size; . = . + _Min_Stack_Size; . = ALIGN(8); } > RAM
}
`;
}

function renderToolchain(): string {
  return `set(CMAKE_SYSTEM_NAME Generic)
set(CMAKE_SYSTEM_PROCESSOR arm)
set(CMAKE_C_COMPILER arm-none-eabi-gcc)
set(CMAKE_ASM_COMPILER arm-none-eabi-gcc)
set(CMAKE_OBJCOPY arm-none-eabi-objcopy)
set(CMAKE_SIZE arm-none-eabi-size)
set(CMAKE_EXECUTABLE_SUFFIX ".elf")
set(CMAKE_TRY_COMPILE_TARGET_TYPE STATIC_LIBRARY)
`;
}

function renderMdk(r: ResolvedProject, uarts: boolean, gpio: boolean, extraSources: string[] = [], freertos = false, usb = false): string {
  const base = join(r.templatesRoot, 'project/mdk.base.uvprojx');
  if (!existsSync(base)) throw new GenerateError('F0 MDK 模板不存在');
  let xml = readFileSync(base, 'utf8');
  const sdk = (r.file.sdk.path ?? '').replaceAll('\\', '/');
  const spl = existsSync(join(sdk, 'Libraries/STM32F0xx_StdPeriph_Driver/src'))
    ? readdirSync(join(sdk, 'Libraries/STM32F0xx_StdPeriph_Driver/src')).filter((name) => name.endsWith('.c')).map((name) => `..\\Drivers\\STM32F0xx_StdPeriph_Driver\\src\\${name}`)
    : [];
  const files = [
    '..\\Core\\Src\\main.c',
    '..\\Core\\Src\\stl_system_config.c',
    ...(gpio ? ['..\\Core\\Src\\stl_gpio.c'] : []),
    ...(uarts ? ['..\\Core\\Src\\stl_uart.c'] : []),
    ...extraSources.map((path) => `..\\${path.replaceAll('/', '\\')}`),
    '..\\Drivers\\CMSIS\\Device\\ST\\STM32F0xx\\Source\\Templates\\system_stm32f0xx.c',
    `..\\${f0StartupFile(r.device.id)}`,
    ...spl,
  ];
  const freertosPort = r.file.toolchain.id === 'mdk' ? 'RVDS\\ARM_CM0' : 'GCC\\ARM_CM0';
  const freertosPortFiles = r.file.toolchain.id === 'mdk' ? ['port.c'] : ['port.c', 'portasm.c'];
  const middlewareGroup = freertos
    ? `<Group><GroupName>FreeRTOS</GroupName><Files>${[
        '..\\Middlewares\\FreeRTOS\\tasks.c',
        '..\\Middlewares\\FreeRTOS\\queue.c',
        '..\\Middlewares\\FreeRTOS\\list.c',
        '..\\Middlewares\\FreeRTOS\\timers.c',
        '..\\Middlewares\\FreeRTOS\\event_groups.c',
        '..\\Middlewares\\FreeRTOS\\stream_buffer.c',
        ...(r.file.middleware?.freertos?.cmsisV2 ? ['..\\Middlewares\\FreeRTOS\\CMSIS_RTOS_V2\\cmsis_os2.c'] : []),
        ...freertosPortFiles.map((file) => `..\\Middlewares\\FreeRTOS\\portable\\${freertosPort}\\${file}`),
        ...(r.file.middleware?.freertos?.options?.useFwPackHeap === 'Disabled' ? [] : [`..\\Middlewares\\FreeRTOS\\portable\\MemMang\\${f0HeapScheme(r)}.c`]),
      ].map((path) => `<File><FileName>${path.split('\\').pop()}</FileName><FileType>1</FileType><FilePath>${path}</FilePath></File>`).join('')}</Files></Group>`
    : '';
  const includeDir = `${freertos && r.file.middleware?.freertos?.cmsisV2 ? ';..\\Middlewares\\FreeRTOS\\CMSIS_RTOS_V2' : ''}${freertos ? `;..\\Middlewares\\FreeRTOS\\include;..\\Middlewares\\FreeRTOS\\portable\\${freertosPort}` : ''}${usb ? ';..\\Drivers\\STM32_USB_Device_Driver\\inc;..\\Drivers\\STM32_USB_Device_Library\\Core\\inc;..\\Drivers\\STM32_USB_Device_Library\\Class\\hid\\inc' : ''}${(r.file.codegen?.structure ?? 'legacy') === 'current' ? ';..\\BSP;..\\BSP\\Board;..\\Interfaces;..\\Components;..\\App\\Inc' : ''}`;
  const usbGroup = usb
    ? `<Group><GroupName>USB</GroupName><Files>${[
        '..\\Drivers\\STM32_USB_Device_Driver\\src\\usb_core.c',
        '..\\Drivers\\STM32_USB_Device_Driver\\src\\usb_dcd.c',
        '..\\Drivers\\STM32_USB_Device_Driver\\src\\usb_dcd_int.c',
        '..\\Drivers\\STM32_USB_Device_Library\\Core\\src\\usbd_core.c',
        '..\\Drivers\\STM32_USB_Device_Library\\Core\\src\\usbd_req.c',
        '..\\Drivers\\STM32_USB_Device_Library\\Core\\src\\usbd_ioreq.c',
        '..\\Drivers\\STM32_USB_Device_Library\\Class\\hid\\src\\usbd_hid_core.c',
        '..\\Core\\Src\\usb_bsp.c',
        '..\\Core\\Src\\usbd_desc.c',
        '..\\Core\\Src\\usbd_usr.c',
        '..\\Core\\Src\\usbd_pwr.c',
      ].map((path) => `<File><FileName>${path.split('\\').pop()}</FileName><FileType>1</FileType><FilePath>${path}</FilePath></File>`).join('')}</Files></Group>`
    : '';
  const groups = `<Groups>
        <Group><GroupName>Core</GroupName><Files>${files.map((path) => `<File><FileName>${path.split('\\').pop()}</FileName><FileType>1</FileType><FilePath>${path}</FilePath></File>`).join('')}</Files></Group>
        ${middlewareGroup}
        ${usbGroup}
      </Groups>`;
  const ram = '0x' + r.device.memory.ram.toString(16);
  const flash = '0x' + r.device.memory.flash.toString(16);
  xml = withMdkMemory(xml, ram, flash)
    .replace(/<CreateHexFile>.*?<\/CreateHexFile>/, '<CreateHexFile>1</CreateHexFile>')
    .replace(/<Device>[\s\S]*?<\/Device>/, `<Device>${r.device.id.split('/')[1]}</Device>`)
    .replace(/<PackID>[\s\S]*?<\/PackID>/, '<PackID>Keil.STM32F0xx_DFP.1.0.1</PackID>')
    .replace(/<Define>[\s\S]*?<\/Define>/g, `<Define>USE_STDPERIPH_DRIVER,${f0DeviceMacro(r.device.id)},HSE_VALUE=${r.file.clocks?.sources?.HSE?.freq ?? 8e6}UL</Define>`)
    .replace(/<Cpu>[\s\S]*?<\/Cpu>/, `<Cpu>IRAM(0x20000000,${ram}) IROM(0x08000000,${flash}) CPUTYPE("Cortex-M0") CLOCK(8000000) ELITTLE</Cpu>`)
    .replace(/<OutputName>[\s\S]*?<\/OutputName>/, `<OutputName>${r.file.name || 'stm32f0_project'}</OutputName>`)
    .replace(/<OutputDirectory>[\s\S]*?<\/OutputDirectory>/, '<OutputDirectory>..\\build\\</OutputDirectory>')
    .replace(/<ListingPath>[\s\S]*?<\/ListingPath>/, '<ListingPath>..\\build\\</ListingPath>')
    .replace(/<FlashDriverDll>[\s\S]*?<\/FlashDriverDll>/, '<FlashDriverDll></FlashDriverDll>')
    .replace(/<RegisterFile>[\s\S]*?<\/RegisterFile>/, '<RegisterFile>..\\Drivers\\CMSIS\\Device\\ST\\STM32F0xx\\Include\\stm32f0xx.h</RegisterFile>')
    .replace(/<IncludePath>[\s\S]*?<\/IncludePath>/g, `<IncludePath>..\\Core\\Inc;..\\Drivers\\CMSIS\\Include;..\\Drivers\\CMSIS\\Device\\ST\\STM32F0xx\\Include;..\\Drivers\\STM32F0xx_StdPeriph_Driver\\inc${includeDir}</IncludePath>`)
    .replace(/<Groups>[\s\S]*?<\/Groups>/, groups);
  return xml;
}

function f0Peripherals(r: ResolvedProject, nativeSpl?: import('./backends.js').NativeSpl,jobs?:F0Job[]): { files: GeneratedFile[]; calls: string[]; includes: string[] } {
  const files: GeneratedFile[] = [];
  const calls: string[] = [];
  const includes: string[] = [];
  const add = (name: string, source: string, header: string, call: string, constants: { name: string; value: string }[] = [], api = '') => {
    const defines = constants.filter(c => /^[a-zA-Z_]\w*$/.test(c.name)).map(c => '#define ' + c.name + ' ' + c.value + '\n').join('');
    files.push({ path: `Core/Inc/${header}`, ownership: 'generated', content: `#ifndef ${header.replace(/[^A-Za-z0-9]/g, '_').toUpperCase()}\n#define ${header.replace(/[^A-Za-z0-9]/g, '_').toUpperCase()}\n${defines}${api}void ${call}(void);\n#endif\n` });
    files.push({ path: `Core/Src/${name}.c`, ownership: 'generated', content: source.replace(/#include "stl_[^"]+\.h"/, `#include "${header}"`) });
    includes.push(header);
    calls.push(call);
  };
  for (const [instance, cfg] of Object.entries(r.file.peripherals ?? {})) {
    if (jobs && !/^(?:CAN|SPI|I2C|I2S|ADC|DAC|TIM)\d*$/.test(instance)) continue;
    if (!cfg.mode || /^USART|^UART|^GPIO$/.test(instance)) continue;
    if (/^I2S\d+$/.test(instance)) {
      const pins = pinsOf(r, instance);
      const gpio = gpioLines(pins, 'GPIO_Mode_AF');
      const spi = instance === 'I2S2' ? 'SPI2' : 'SPI1';
      const bus = spi === 'SPI1' ? 'APB2' : 'APB1';
      const p = i2sParams(cfg.params);
      const i2sMode = p.i2sMode;
      const master = !i2sMode.includes('-slave');
      const receive = i2sMode.includes('-rx-');
      const modeMacro = master
        ? receive ? 'I2S_Mode_MasterRx' : 'I2S_Mode_MasterTx'
        : receive ? 'I2S_Mode_SlaveRx' : 'I2S_Mode_SlaveTx';
      const standard = String(p.standard ?? 'philips');
      const standardMacro =
        standard === 'msb' ? 'I2S_Standard_MSB'
          : standard === 'lsb' ? 'I2S_Standard_LSB'
            : standard === 'pcm-short' ? 'I2S_Standard_PCMShort'
              : standard === 'pcm-long' ? 'I2S_Standard_PCMLong'
                : 'I2S_Standard_Phillips';
      const format = String(p.dataFormat ?? '16-16');
      const formatMacro =
        format === '16-32' ? 'I2S_DataFormat_16bextended'
          : format === '24-32' ? 'I2S_DataFormat_24b'
            : format === '32-32' ? 'I2S_DataFormat_32b'
              : 'I2S_DataFormat_16b';
      if (jobs) { jobs.push({kind:'i2s',instance,gpio,bus,spi,modeMacro,standardMacro,formatMacro,p}); continue; }
      const source = nativeSpl?.f0?.[instance] ?? `#include "stm32f0xx.h"
#include "stl_i2s.h"

void STL_${instance}_Init(void)
{
    GPIO_InitTypeDef GPIO_InitStructure;
    I2S_InitTypeDef I2S_InitStructure;
${gpio.clocks}
    RCC_${bus}PeriphClockCmd(RCC_${bus}Periph_${spi}, ENABLE);
    GPIO_StructInit(&GPIO_InitStructure);
${gpio.lines}
    I2S_StructInit(&I2S_InitStructure);
    I2S_InitStructure.I2S_Mode = ${modeMacro};
    I2S_InitStructure.I2S_Standard = ${standardMacro};
    I2S_InitStructure.I2S_DataFormat = ${formatMacro};
    I2S_InitStructure.I2S_MCLKOutput = ${p.mclk ? 'I2S_MCLKOutput_Enable' : 'I2S_MCLKOutput_Disable'};
    I2S_InitStructure.I2S_AudioFreq = ${Math.max(8000, Math.min(192000, Number(p.audioFreq ?? 8000)))}U;
    I2S_InitStructure.I2S_CPOL = ${String(p.cpol ?? 'low') === 'high' ? 'I2S_CPOL_High' : 'I2S_CPOL_Low'};
    I2S_Init(${spi}, &I2S_InitStructure);
}
`;
      const request = receive ? 'SPI_I2S_DMAReq_Rx' : 'SPI_I2S_DMAReq_Tx';
      const dma = cfg.dma?.length ? '    SPI_I2S_DMACmd(' + spi + ', ' + request + ', ENABLE);\n' : '';
      const start = dma + '    I2S_Cmd(' + spi + ', ENABLE);';
      add(`stl_i2s_${instance}`, f0DmaSource(r, instance, source, start), `stl_i2s_${instance}.h`, `STL_${instance}_Init`, cfg.constants);
    } else if (/^CAN\d*$/.test(instance)) {
      const pins = pinsOf(r, instance);
      const gpio = gpioLines(pins, 'GPIO_Mode_AF');
      const p = canParams(cfg.params ?? {});
      const mode = String(p.operatingMode ?? 'normal');
      const modeMacro =
        mode === 'loopback' ? 'CAN_Mode_LoopBack'
          : mode === 'silent' ? 'CAN_Mode_Silent'
            : mode === 'silent-loopback' ? 'CAN_Mode_Silent_LoopBack'
              : 'CAN_Mode_Normal';
      const filterCode = canFilters(p, instance).map((filter, index) => {
        return `    CAN_FilterInitTypeDef filter${index};
    filter${index}.CAN_FilterNumber = ${Math.max(0, Math.min(13, Number(filter.bank ?? index)))};
    filter${index}.CAN_FilterMode = ${String(filter.mode ?? 'mask') === 'list' ? 'CAN_FilterMode_IdList' : 'CAN_FilterMode_IdMask'};
    filter${index}.CAN_FilterScale = ${String(filter.scale ?? '32') === '16' ? 'CAN_FilterScale_16bit' : 'CAN_FilterScale_32bit'};
    filter${index}.CAN_FilterIdHigh = ${filter.idHigh}U;
    filter${index}.CAN_FilterIdLow = ${filter.idLow}U;
    filter${index}.CAN_FilterMaskIdHigh = ${filter.maskHigh}U;
    filter${index}.CAN_FilterMaskIdLow = ${filter.maskLow}U;
    filter${index}.CAN_FilterFIFOAssignment = ${String(filter.fifo ?? 'fifo0') === 'fifo1' ? 'CAN_Filter_FIFO1' : 'CAN_Filter_FIFO0'};
    filter${index}.CAN_FilterActivation = ENABLE;
    CAN_FilterInit(&filter${index});`;
      }).join('\n');
      if (jobs) { jobs.push({kind:'can',instance,gpio,modeMacro,p,filterCode}); continue; }
      const source = nativeSpl?.f0?.[instance] ?? `#include "stm32f0xx.h"
#include "stm32f0xx_can.h"
#include "stl_can.h"

void STL_${instance}_Init(void)
{
    GPIO_InitTypeDef GPIO_InitStructure;
    CAN_InitTypeDef CAN_InitStructure;
${gpio.clocks}
    RCC_APB1PeriphClockCmd(RCC_APB1Periph_CAN, ENABLE);
    GPIO_StructInit(&GPIO_InitStructure);
${gpio.lines}
    CAN_StructInit(&CAN_InitStructure);
    CAN_InitStructure.CAN_Prescaler = ${Math.max(1, Math.min(1024, Number(p.prescaler ?? 16)))};
    CAN_InitStructure.CAN_Mode = ${modeMacro};
    CAN_InitStructure.CAN_SJW = CAN_SJW_${Math.max(1, Math.min(4, Number(p.sjw ?? 1)))}tq;
    CAN_InitStructure.CAN_BS1 = CAN_BS1_${Math.max(1, Math.min(16, Number(p.bs1 ?? 1)))}tq;
    CAN_InitStructure.CAN_BS2 = CAN_BS2_${Math.max(1, Math.min(8, Number(p.bs2 ?? 1)))}tq;
    CAN_InitStructure.CAN_TTCM = ${p.ttcm ? 'ENABLE' : 'DISABLE'};
    CAN_InitStructure.CAN_ABOM = ${p.abom ? 'ENABLE' : 'DISABLE'};
    CAN_InitStructure.CAN_AWUM = ${p.awum ? 'ENABLE' : 'DISABLE'};
    CAN_InitStructure.CAN_NART = ${p.nart === false ? 'DISABLE' : 'ENABLE'};
    CAN_InitStructure.CAN_RFLM = ${p.rflm ? 'ENABLE' : 'DISABLE'};
    CAN_InitStructure.CAN_TXFP = ${p.txfrq ? 'ENABLE' : 'DISABLE'};
    CAN_Init(CAN, &CAN_InitStructure);
${filterCode}
}
`;
      add(`stl_can_${instance}`, f0DmaSource(r, instance, source), `stl_can_${instance}.h`, `STL_${instance}_Init`);
    } else if (/^SPI\d+$/.test(instance)) {
      const pins = pinsOf(r, instance);
      const spi = gpioLines(pins, 'GPIO_Mode_AF');
      const bus = instance === 'SPI1' ? 'APB2' : 'APB1';
      const p = spiParams(cfg.params);
      const direction = 'SPI_Direction_' + p.direction;
      const slave = p.slave;
      const bits = Math.max(4, Math.min(16, Math.trunc(Number(p.dataSize)) || 8));
      const dataSize = 'SPI_DataSize_' + bits + 'b';
      const cpol = String(p.cpol ?? 'low') === 'high' ? 'SPI_CPOL_High' : 'SPI_CPOL_Low';
      const cpha = String(p.cpha ?? '1edge') === '2edge' ? 'SPI_CPHA_2Edge' : 'SPI_CPHA_1Edge';
      const nss = String(p.nss ?? 'soft') === 'hard' ? 'SPI_NSS_Hard' : 'SPI_NSS_Soft';
      const prescaler = p.baudRatePrescaler;
      const firstBit = String(p.firstBit ?? 'msb') === 'lsb' ? 'SPI_FirstBit_LSB' : 'SPI_FirstBit_MSB';
      const crc = Boolean(p.crc);
      const tiMode = Boolean(p.tiMode);
      const ssOutput = Boolean(p.ssOutput);
      const requests = (Array.isArray(cfg.dma) ? cfg.dma : []).map((row: any) => String(row.request ?? ''));
      const dmaTx = requests.some((request) => request.endsWith('_TX'));
      const dmaRx = requests.some((request) => request.endsWith('_RX'));
      const dmaMask = [dmaTx ? 'SPI_I2S_DMAReq_Tx' : '', dmaRx ? 'SPI_I2S_DMAReq_Rx' : ''].filter(Boolean).join(' | ');
      const dmaCode = dmaMask ? `    SPI_I2S_DMACmd(${instance}, ${dmaMask}, ENABLE);\n` : '';
      if (jobs) { jobs.push({kind:'spi',instance,spi,bus,direction,slave,dataSize,cpol,cpha,nss,prescaler,firstBit,p,bits,crc,tiMode,ssOutput}); continue; }
      const source = nativeSpl?.f0?.[instance] ?? `#include "stm32f0xx.h"
#include "stl_spi.h"

void STL_${instance}_Init(void)
{
    GPIO_InitTypeDef GPIO_InitStructure;
    SPI_InitTypeDef SPI_InitStructure;
${spi.clocks}
    RCC_${bus}PeriphClockCmd(RCC_${bus}Periph_${instance}, ENABLE);
    GPIO_StructInit(&GPIO_InitStructure);
${spi.lines}
    SPI_StructInit(&SPI_InitStructure);
    SPI_InitStructure.SPI_Direction = ${direction};
    SPI_InitStructure.SPI_Mode = ${slave ? 'SPI_Mode_Slave' : 'SPI_Mode_Master'};
    SPI_InitStructure.SPI_DataSize = ${dataSize};
    SPI_InitStructure.SPI_CPOL = ${cpol};
    SPI_InitStructure.SPI_CPHA = ${cpha};
    SPI_InitStructure.SPI_NSS = ${nss};
    SPI_InitStructure.SPI_BaudRatePrescaler = SPI_BaudRatePrescaler_${prescaler};
    SPI_InitStructure.SPI_FirstBit = ${firstBit};
    SPI_InitStructure.SPI_CRCPolynomial = ${Number(p.crcPolynomial ?? 7)}U;
    SPI_Init(${instance}, &SPI_InitStructure);
    SPI_RxFIFOThresholdConfig(${instance}, SPI_RxFIFOThreshold_${bits <= 8 ? 'QF' : 'HF'});
${crc ? `    SPI_CalculateCRC(${instance}, ENABLE);\n` : ''}${tiMode ? `    SPI_TIModeCmd(${instance}, ENABLE);\n` : ''}${ssOutput && nss === 'SPI_NSS_Hard' ? `    SPI_SSOutputCmd(${instance}, ENABLE);\n` : ''}
}
`;
      add(`stl_spi_${instance}`, f0DmaSource(r, instance, source,
        dmaCode + '    SPI_Cmd(' + instance + ', ENABLE);'), `stl_spi_${instance}.h`, `STL_${instance}_Init`);
    } else if (/^I2C\d+$/.test(instance)) {
      const pins = pinsOf(r, instance);
      const gpio = gpioLines(pins, 'GPIO_Mode_AF');
      const p = i2cRegisters(cfg.params);
      const mode = String(p.mode ?? 'i2c');
      const smbus = mode.startsWith('smbus');
      const i2cMode = smbus
        ? mode === 'smbus-alert'
          ? 'I2C_Mode_SMBusHost'
          : 'I2C_Mode_SMBusDevice'
        : 'I2C_Mode_I2C';
      const sourceHz = f0I2cClock(instance, r.file.clocks?.overrides?.i2c1Source, r.clock.sysclk, r.clock.pclk1);
      const timing = i2cTiming(sourceHz, p.clockSpeed, p);
      const analog = p.analogFilter === false ? 'I2C_AnalogFilter_Disable' : 'I2C_AnalogFilter_Enable';
      const digital = Math.max(0, Math.min(15, Number(p.digitalFilter ?? 0)));
      const ownAddress = p.ownAddress1;
      const ack = p.ack === false ? 'I2C_Ack_Disable' : 'I2C_Ack_Enable';
      const addressMode = String(p.addressingMode ?? '7') === '10'
        ? 'I2C_AcknowledgedAddress_10bit'
        : 'I2C_AcknowledgedAddress_7bit';
      const requests = (Array.isArray(cfg.dma) ? cfg.dma : []).map((row: any) => String(row.request ?? ''));
      const dmaTx = requests.some((request) => request.endsWith('_TX'));
      const dmaRx = requests.some((request) => request.endsWith('_RX'));
      const dmaMask = [dmaTx ? 'I2C_DMAReq_Tx' : '', dmaRx ? 'I2C_DMAReq_Rx' : ''].filter(Boolean).join(' | ');
      const extra = [
        String(p.noStretch) === 'true' ? `    I2C_StretchClockCmd(${instance}, DISABLE);` : '',
        p.dualAddress ? `    I2C_OwnAddress2Config(${instance}, ${p.ownAddress2}U, I2C_OA2_NoMask);\n    I2C_DualAddressCmd(${instance}, ENABLE);` : '',
        p.generalCall ? `    I2C_GeneralCallCmd(${instance}, ENABLE);` : '',
        smbus && p.packetErrorCheck ? `    I2C_CalculatePEC(${instance}, ENABLE);` : '',
      ].filter(Boolean).join('\n');
      if (jobs) { jobs.push({kind:'i2c',instance,gpio,i2cMode,analog,digital,ownAddress,ack,addressMode,timing,extra}); continue; }
      const source = nativeSpl?.f0?.[instance] ?? `#include "stm32f0xx.h"
#include "stl_i2c.h"

void STL_${instance}_Init(void)
{
    GPIO_InitTypeDef GPIO_InitStructure;
    I2C_InitTypeDef I2C_InitStructure;
${gpio.clocks}
    RCC_APB1PeriphClockCmd(RCC_APB1Periph_${instance}, ENABLE);
    GPIO_StructInit(&GPIO_InitStructure);
${gpio.lines}
    I2C_StructInit(&I2C_InitStructure);
    I2C_InitStructure.I2C_Mode = ${i2cMode};
    I2C_InitStructure.I2C_AnalogFilter = ${analog};
    I2C_InitStructure.I2C_DigitalFilter = ${digital}U;
    I2C_InitStructure.I2C_OwnAddress1 = ${ownAddress}U;
    I2C_InitStructure.I2C_Ack = ${ack};
    I2C_InitStructure.I2C_AcknowledgedAddress = ${addressMode};
    I2C_InitStructure.I2C_Timing = ${timing};
    I2C_Init(${instance}, &I2C_InitStructure);
${extra ? `${extra}\n` : ''}
}
`;
      const start = (dmaMask ? `    I2C_DMACmd(${instance}, ${dmaMask}, ENABLE);\n` : '') +
        `    I2C_Cmd(${instance}, ENABLE);`;
      add(`stl_i2c_${instance}`, f0DmaSource(r, instance, source, start), `stl_i2c_${instance}.h`, `STL_${instance}_Init`);
    } else if (/^TIM\d+$/.test(instance)) {
      const p = cfg.params ?? {};
      const pins = pinsOf(r, instance);
      const apb = /^TIM(1|15|16|17)$/.test(instance) ? 'APB2' : 'APB1';
      const gpio = gpioLines(pins, 'GPIO_Mode_AF').lines;
      const encoder = String(p.encoderMode ?? 'disable');
      const advancedTim = /^TIM(1|15|16|17)$/.test(instance);
      const channelCode = [1, 2, 3, 4].map((channel) => {
        const mode = String(p[`ch${channel}Mode`] ?? 'disable');
        if (mode === 'disable') return '';
        if ((channel === 1 && p.ch2Mode === 'pwmi') || (channel === 2 && p.ch1Mode === 'pwmi')) return '';
        if (mode === 'input' || mode === 'pwmi') {
          return `    TIM_ICInitTypeDef ic${channel};
    TIM_ICStructInit(&ic${channel});
    ic${channel}.TIM_Channel = TIM_Channel_${channel};
    ic${channel}.TIM_ICPolarity = ${timIcPolarity(p[`ch${channel}Polarity`])};
    ic${channel}.TIM_ICSelection = ${timIcSelection(p[`ch${channel}InputSelection`])};
    ic${channel}.TIM_ICPrescaler = ${timIcPrescaler(p[`ch${channel}InputPrescaler`])};
    ic${channel}.TIM_ICFilter = ${Number(p[`ch${channel}InputFilter`] ?? 0)}U;
    ${mode === 'pwmi' ? 'TIM_PWMIConfig' : 'TIM_ICInit'}(${instance}, &ic${channel});`;
        }
        const complementary = Boolean(p[`ch${channel}Complementary`]);
        const compare = p[`ch${channel}Compare`];
        const force = compare === 'forcedactive' || compare === 'forcedinactive'
          ? `\n    TIM_ForcedOC${channel}Config(${instance}, ${compare === 'forcedactive' ? 'TIM_ForcedAction_Active' : 'TIM_ForcedAction_InActive'});` : '';
        return `    TIM_OCInitTypeDef oc${channel};
    TIM_OCStructInit(&oc${channel});
    oc${channel}.TIM_OCMode = ${timOcMode(p[`ch${channel}Compare`], mode)};
    oc${channel}.TIM_OutputState = TIM_OutputState_Enable;
    oc${channel}.TIM_OutputNState = ${complementary ? 'TIM_OutputNState_Enable' : 'TIM_OutputNState_Disable'};
    oc${channel}.TIM_Pulse = ${Number(p[`ch${channel}Pulse`] ?? 0)}U;
    oc${channel}.TIM_OCPolarity = ${timPolarity(p[`ch${channel}Polarity`])};
    oc${channel}.TIM_OCNPolarity = ${p[`ch${channel}PolarityN`] === 'low' ? 'TIM_OCNPolarity_Low' : 'TIM_OCNPolarity_High'};
    oc${channel}.TIM_OCIdleState = ${String(p[`ch${channel}IdleState`] ?? 'reset') === 'set' ? 'TIM_OCIdleState_Set' : 'TIM_OCIdleState_Reset'};
    oc${channel}.TIM_OCNIdleState = ${String(p[`ch${channel}IdleStateN`] ?? 'reset') === 'set' ? 'TIM_OCNIdleState_Set' : 'TIM_OCNIdleState_Reset'};
    TIM_OC${channel}Init(${instance}, &oc${channel});${force}
    TIM_OC${channel}PreloadConfig(${instance}, ${p[`ch${channel}Preload`] ? 'TIM_OCPreload_Enable' : 'TIM_OCPreload_Disable'});${p[`ch${channel}FastMode`] ? `\n    TIM_OC${channel}FastConfig(${instance}, TIM_OCFast_Enable);` : ''}`;
      }).filter(Boolean).join('\n');
      const encoderCode = encoder !== 'disable'
        ? `    TIM_EncoderInterfaceConfig(${instance}, ${encoder === 'ti1' ? 'TIM_EncoderMode_TI1' : encoder === 'ti2' ? 'TIM_EncoderMode_TI2' : 'TIM_EncoderMode_TI12'}, ${timIcPolarity(p.ch1Polarity)}, ${timIcPolarity(p.ch2Polarity)});`
        : '';
      const breakCode = advancedTim
        ? `    TIM_BDTRInitTypeDef bdtr;
    TIM_BDTRStructInit(&bdtr);
    bdtr.TIM_OSSRState = ${p.ossr ? 'TIM_OSSRState_Enable' : 'TIM_OSSRState_Disable'};
    bdtr.TIM_OSSIState = ${p.ossi ? 'TIM_OSSIState_Enable' : 'TIM_OSSIState_Disable'};
    bdtr.TIM_LOCKLevel = TIM_LOCKLevel_OFF;
    bdtr.TIM_DeadTime = ${Number(p.deadTime ?? 0)}U;
    bdtr.TIM_Break = ${p.breakEnable ? 'TIM_Break_Enable' : 'TIM_Break_Disable'};
    bdtr.TIM_BreakPolarity = ${String(p.breakPolarity ?? 'low') === 'low' ? 'TIM_BreakPolarity_Low' : 'TIM_BreakPolarity_High'};
    bdtr.TIM_AutomaticOutput = ${p.automaticOutput ? 'TIM_AutomaticOutput_Enable' : 'TIM_AutomaticOutput_Disable'};
    TIM_BDTRConfig(${instance}, &bdtr);
    TIM_CtrlPWMOutputs(${instance}, ENABLE);`
        : '';
      const clockSetup = (() => {
        const lines: string[] = [];
        if (p.onePulse) lines.push(`    TIM_SelectOnePulseMode(${instance}, TIM_OPMode_Single);`);
        if (String(p.triggerOutput ?? 'disable') !== 'disable') lines.push(`    TIM_SelectOutputTrigger(${instance}, ${timTriggerOutput(p.triggerOutput)});`);
        if (p.masterSlaveMode === true || p.masterSlaveMode === 'enable') lines.push(`    TIM_SelectMasterSlaveMode(${instance}, TIM_MasterSlaveMode_Enable);`);
        if (p.triggerSource === 'etrf' && p.clockSource !== 'etr') {
          lines.push(`    TIM_ETRConfig(${instance}, ${timEtrPrescaler(p.etrPrescaler)}, ${timEtrPolarity(p.etrPolarity)}, ${Number(p.etrFilter ?? 0)}U);`);
        }
        if (p.triggerSource && p.triggerSource !== 'disable' && p.clockSource !== 'itr') {
          lines.push(`    TIM_SelectInputTrigger(${instance}, ${timInputTrigger(p.triggerSource)});`);
        }
        if (String(p.slaveMode ?? 'disable') !== 'disable') {
          lines.push(`    TIM_SelectSlaveMode(${instance}, ${timSlaveMode(p.slaveMode)});`);
        }
        if (String(p.clockSource ?? 'internal') === 'etr') {
          lines.push(`    TIM_ETRClockMode2Config(${instance}, ${timEtrPrescaler(p.etrPrescaler)}, ${timEtrPolarity(p.etrPolarity)}, ${Number(p.etrFilter ?? 0)}U);`);
        } else if (String(p.clockSource ?? 'internal') === 'itr') {
          lines.push(`    TIM_ITRxExternalClockConfig(${instance}, ${timInputTrigger(p.triggerSource)});`);
        }
        return lines.join('\n');
      })();
      const dmaSources = (Array.isArray(cfg.dma) ? cfg.dma : [])
        .map((row: any) => {
          const request = timerDmaRequest(String(row.request ?? ''), p);
          const cc = /_CH([1-4])$/.exec(request);
          if (cc) return `TIM_DMA_CC${cc[1]}`;
          if (request.endsWith('_UP')) return 'TIM_DMA_Update';
          if (request.endsWith('_TRIG')) return 'TIM_DMA_Trigger';
          if (request.endsWith('_COM')) return 'TIM_DMA_COM';
          return '';
        })
        .filter(Boolean);
      const dmaCode = [...new Set(dmaSources)].length > 0
        ? `    TIM_DMACmd(${instance}, ${[...new Set(dmaSources)].join(' | ')}, ENABLE);\n`
        : '';
      const itSources = (cfg.irqs ?? [])
        .filter((entry: any) => entry.enabled && String(entry.source ?? '').startsWith('TIM_IT_'))
        .map((entry: any) => String(entry.source));
      const itCode = [...new Set(itSources)].length > 0
        ? `    TIM_ITConfig(${instance}, ${[...new Set(itSources)].join(' | ')}, ENABLE);\n`
        : '';
      if (jobs) { jobs.push({kind:'tim',instance,ports:[...new Set(pins.map(pin=>pin.port))],apb,gpio,p,division:timClockDivision(p.clockDivision),counter:timCounterMode(p.counterMode),clockSetup,itCode,channelCode,encoderCode,breakCode}); continue; }
      const source = nativeSpl?.f0?.[instance] ?? `#include "stm32f0xx.h"
#include "stl_tim.h"

void STL_${instance}_Init(void)
{
    GPIO_InitTypeDef GPIO_InitStructure;
    TIM_TimeBaseInitTypeDef TIM_TimeBaseStructure;
${[...new Set(pins.map((pin) => pin.port))].map((port) => `    RCC_AHBPeriphClockCmd(RCC_AHBPeriph_GPIO${port}, ENABLE);`).join('\n')}
    RCC_${apb}PeriphClockCmd(RCC_${apb}Periph_${instance}, ENABLE);
    GPIO_StructInit(&GPIO_InitStructure);
${gpio}
    TIM_TimeBaseStructInit(&TIM_TimeBaseStructure);
    TIM_TimeBaseStructure.TIM_Prescaler = ${Number(p.prescaler ?? 0)}U;
    TIM_TimeBaseStructure.TIM_Period = ${Number(p.counterPeriod ?? p.period ?? 0)}U;
    TIM_TimeBaseStructure.TIM_ClockDivision = ${timClockDivision(p.clockDivision)};
    TIM_TimeBaseStructure.TIM_CounterMode = ${timCounterMode(p.counterMode)};
    TIM_TimeBaseStructure.TIM_RepetitionCounter = ${Number(p.repetitionCounter ?? 0)}U;
    TIM_TimeBaseInit(${instance}, &TIM_TimeBaseStructure);
    /* Apply PSC without dispatching a spurious first update interrupt. */
    TIM_ClearFlag(${instance}, TIM_FLAG_Update);
    TIM_ARRPreloadConfig(${instance}, ${p.autoReloadPreload ? 'ENABLE' : 'DISABLE'});
${clockSetup}
${itCode}${channelCode}
${encoderCode}
${breakCode}
}
`;
      const start = `${dmaCode}    TIM_Cmd(${instance}, ENABLE);`;
      add(`stl_tim_${instance}`, f0DmaSource(r, instance, source, start), `stl_tim_${instance}.h`, `STL_${instance}_Init`);
    } else if (/^ADC\d*$/.test(instance)) {
      const pins = pinsOf(r, instance);
      const p = cfg.params ?? {};
      const adc = instance === 'ADC' ? 'ADC1' : instance;
      const sourceKey = p.extTrigger ?? p.trigger ?? p.externalTrigger ?? 'software';
      const trigger = adcTrigger(sourceKey);
      if (sourceKey !== 'software') trigger.edge = 'ADC_ExternalTrigConvEdge_' + adcEdge(p.extTriggerEdge);
      const resolution = String(p.resolution ?? p.adcResolution ?? '12b');
      const resolutionMacro =
        resolution === '10b' ? 'ADC_Resolution_10b'
          : resolution === '8b' ? 'ADC_Resolution_8b'
            : resolution === '6b' ? 'ADC_Resolution_6b' : 'ADC_Resolution_12b';
      const align = String(p.dataAlign ?? 'right') === 'left' ? 'ADC_DataAlign_Left' : 'ADC_DataAlign_Right';
      const continuous = p.continuous === true || p.continuousConvMode === 'enable' ? 'ENABLE' : 'DISABLE';
      const scanDirection = String(p.scanDirection ?? 'upward') === 'backward' ? 'ADC_ScanDirection_Backward' : 'ADC_ScanDirection_Upward';
      const configured = Array.isArray(p.channels) ? (p.channels as Array<{ channel?: unknown; samplingTime?: unknown }>) : [];
      const fromPins = pins.map((pin) => ({ channel: pin.signal.match(/_IN(\d+)$/)?.[1], samplingTime: '6' }));
      const channels = (configured.length > 0 ? configured : fromPins)
        .map((entry) => ({ channel: String(entry.channel ?? ''), samplingTime: entry.samplingTime }))
        .filter((entry) => /^(?:\d+|temp|vrefint|vbat)$/.test(entry.channel));
      const internal: Record<string, string> = {temp:'ADC_TempSensorCmd',vrefint:'ADC_VrefintCmd',vbat:'ADC_VbatCmd'};
      const channelCode = channels
        .map(entry => (internal[entry.channel] ? '    ' + internal[entry.channel] + '(ENABLE);\n' : '') +
          `    ADC_ChannelConfig(${adc}, ${adcInput(entry.channel)}, ${adcSampleTime(channels[0]?.samplingTime)});`)
        .join('\n');
      const numbers: Record<string,number> = {temp:16,vrefint:17,vbat:18};
      const watchdogChannel = numbers[String(p.watchdogChannel)] ?? Math.max(0, Math.min(18, Number(p.watchdogChannel ?? 0)));
      const watchdogCode = p.analogWatchdog
        ? `    ADC_AnalogWatchdogThresholdsConfig(${adc}, ${Math.max(0, Math.min(4095, Number(p.watchdogHigh ?? 4095)))}, ${Math.max(0, Math.min(4095, Number(p.watchdogLow ?? 0)))});
${String(p.watchdogMode ?? 'single') === 'single' ? `    ADC_AnalogWatchdogSingleChannelConfig(${adc}, ADC_AnalogWatchdog_Channel_${watchdogChannel});
    ADC_AnalogWatchdogSingleChannelCmd(${adc}, ENABLE);
` : ''}    ADC_AnalogWatchdogCmd(${adc}, ENABLE);`
        : '';
      const gpio = gpioLines(pins, 'GPIO_Mode_AN');
      if (jobs) { jobs.push({kind:'adc',instance,gpio,adc,adcClock:r.file.clocks?.overrides?.adcSource==='pclk'?'SynClkDiv'+r.clock.adcDiv:'AsynClk',resolutionMacro,continuous,trigger,align,scanDirection,channelCode,watchdogCode}); continue; }
      const source = nativeSpl?.f0?.[instance] ?? `#include "stm32f0xx.h"
#include "stl_adc.h"

void STL_${instance}_Init(void)
{
    GPIO_InitTypeDef GPIO_InitStructure;
    ADC_InitTypeDef ADC_InitStructure;
${gpio.clocks}
    RCC_APB2PeriphClockCmd(RCC_APB2Periph_${adc}, ENABLE);
    GPIO_StructInit(&GPIO_InitStructure);
${gpio.lines}
    ADC_ClockModeConfig(${adc}, ADC_ClockMode_${r.file.clocks?.overrides?.adcSource==='pclk'?'SynClkDiv'+r.clock.adcDiv:'AsynClk'});
    ADC_StructInit(&ADC_InitStructure);
    ADC_InitStructure.ADC_Resolution = ${resolutionMacro};
    ADC_InitStructure.ADC_ContinuousConvMode = ${continuous};
    ADC_InitStructure.ADC_ExternalTrigConvEdge = ${trigger.edge};
    ADC_InitStructure.ADC_ExternalTrigConv = ${trigger.source};
    ADC_InitStructure.ADC_DataAlign = ${align};
    ADC_InitStructure.ADC_ScanDirection = ${scanDirection};
    ADC_Init(${adc}, &ADC_InitStructure);
${channelCode}
${watchdogCode}
    (void)ADC_GetCalibrationFactor(${adc});
    ADC_Cmd(${adc}, ENABLE);
    while (ADC_GetFlagStatus(${adc}, ADC_FLAG_ADRDY) == RESET) { }
}
`;
      // ADSTART arms an external trigger too. Set up the DMA channel before enabling requests.
      const start = [
        ...adcInterrupts(r).map(it => `    ADC_ITConfig(${adc}, ${it}, ENABLE);`),
        ...(cfg.dma?.length ? [
          `    ADC_DMARequestModeConfig(${adc}, ${cfg.dma.some(d=>d.mode==='circular') ? 'ADC_DMAMode_Circular' : 'ADC_DMAMode_OneShot'});`,
          `    ADC_DMACmd(${adc}, ENABLE);`,
        ] : []),
        `    ADC_StartOfConversion(${adc});`,
      ].join('\n');
      add(`stl_adc_${instance}`, f0DmaSource(r, instance, source, start), `stl_adc_${instance}.h`, `STL_${instance}_Init`);
    } else if (instance === 'USB') {
      const shared = /^(TSSOP20|UFQFPN28)$/.test(r.file.device.package);
      const source = `#include "stm32f0xx.h"
#include "usbd_core.h"
#include "usbd_desc.h"
#include "usbd_usr.h"
#include "usbd_hid_core.h"
#include "stl_usb.h"

USB_CORE_HANDLE USB_Device_dev;

void STL_USB_Init(void)
{
${shared ? `    /* Small packages share the PA9/10 pads with the USB data pair. */
    RCC_APB2PeriphClockCmd(RCC_APB2Periph_SYSCFG, ENABLE);
    SYSCFG->CFGR1 |= SYSCFG_CFGR1_PA11_PA12_RMP;
` : ''}    USBD_Init(&USB_Device_dev, &USR_desc, &USBD_HID_cb, &USR_cb);
}

uint8_t STL_USB_SendReport(uint8_t *report, uint16_t length)
{
    if (!report || length != 4U || USB_Device_dev.dev.device_status != USB_CONFIGURED) return 1U;
    return USBD_HID_SendReport(&USB_Device_dev, report, length);
}
`;
      add('stl_usb', source, 'stl_usb.h', 'STL_USB_Init');
      const header = files.find(f => f.path === 'Core/Inc/stl_usb.h')!;
      header.content = header.content.replace('#endif', `#include <stdint.h>
/* HiCode HID mouse: buttons, signed X, signed Y, signed wheel.
 * Zero means submitted, not transfer completion. Keep the buffer valid until the next poll. */
uint8_t STL_USB_SendReport(uint8_t *report, uint16_t length);
#endif`);
    } else if (instance === 'TSC' || instance === 'TOUCHSENSING') {
      const pins=pinsOf(r,'TSC');
      const {source,api}=touchSource(cfg,pins,gpioLines(pins,'GPIO_Mode_AF'));
      add('stl_tsc',source,'stl_tsc.h','STL_TSC_Init',[],api);
    } else if (instance === 'IRTIM') {
      const gpio = gpioLines(r.pins.filter(pin => pin.signal === 'IR_OUT'), 'GPIO_Mode_AF');
      const env = cfg.params?.envelope;
      const source = env === 'USART1' || env === 'USART4' ? env : 'TIM16';
      add('stl_irtim', `#include "stm32f0xx.h"
#include "stm32f0xx_syscfg.h"
#include "stl_irtim.h"
void STL_IRTIM_Init(void)
{
    GPIO_InitTypeDef GPIO_InitStructure;
    RCC_APB2PeriphClockCmd(RCC_APB2Periph_SYSCFG, ENABLE);
${gpio.clocks}
    GPIO_StructInit(&GPIO_InitStructure);
${gpio.lines}
    /* Configure TIM17 CH1 carrier and the envelope generator separately. */
${hasIrMux(r.device.id) ? '    SYSCFG_IRDAEnvSelection(SYSCFG_IRDA_ENV_SEL_' + source + ');' : '    /* TIM16 CH1 is the fixed envelope source on this device. */'}
}
`, 'stl_irtim.h', 'STL_IRTIM_Init');
    } else if (instance === 'HDMI_CEC' || instance === 'CEC') {
      const cecPins = r.pins.filter((pin) => pin.signal === 'CEC');
      const gpio = gpioLines(cecPins, 'GPIO_Mode_AF');
      const p = cfg.params ?? {};
      const cecInterrupt = cfg.irqs?.some(q=>q.enabled&&q.irq.startsWith('CEC'));
      const sft =
        p.signalFreeTime === '1T' ? 'CEC_SignalFreeTime_1T'
          : p.signalFreeTime === '2T' ? 'CEC_SignalFreeTime_2T'
            : p.signalFreeTime === '3T' ? 'CEC_SignalFreeTime_3T'
              : p.signalFreeTime === '4T' ? 'CEC_SignalFreeTime_4T'
                : p.signalFreeTime === '5T' ? 'CEC_SignalFreeTime_5T'
                  : p.signalFreeTime === '6T' ? 'CEC_SignalFreeTime_6T'
                    : p.signalFreeTime === '7T' ? 'CEC_SignalFreeTime_7T'
                      : 'CEC_SignalFreeTime_Standard';
      const source = `#include "stm32f0xx.h"
#include "stm32f0xx_cec.h"
#include "stl_cec.h"

void STL_HDMI_CEC_Init(void)
{
    GPIO_InitTypeDef GPIO_InitStructure;
    CEC_InitTypeDef CEC_InitStructure;
${gpio.clocks}
    RCC_APB1PeriphClockCmd(RCC_APB1Periph_CEC, ENABLE);
    GPIO_StructInit(&GPIO_InitStructure);
${gpio.lines}
    CEC_StructInit(&CEC_InitStructure);
    CEC_InitStructure.CEC_SignalFreeTime = ${sft};
    CEC_InitStructure.CEC_RxTolerance = ${p.tolerance === 'extended' ? 'CEC_RxTolerance_Extended' : 'CEC_RxTolerance_Standard'};
    CEC_InitStructure.CEC_StopReception = ${!p.listen && p.stopReception ? 'CEC_StopReception_On' : 'CEC_StopReception_Off'};
    CEC_InitStructure.CEC_BitRisingError = ${!p.listen && p.bitRisingError ? 'CEC_BitRisingError_On' : 'CEC_BitRisingError_Off'};
    CEC_InitStructure.CEC_LongBitPeriodError = ${!p.listen && p.longBitPeriodError ? 'CEC_LongBitPeriodError_On' : 'CEC_LongBitPeriodError_Off'};
    CEC_InitStructure.CEC_BRDNoGen = ${p.brdNoGen ? 'CEC_BRDNoGen_On' : 'CEC_BRDNoGen_Off'};
    CEC_InitStructure.CEC_SFTOption = ${p.sftOption ? 'CEC_SFTOption_On' : 'CEC_SFTOption_Off'};
    CEC_Init(&CEC_InitStructure);
    CEC_OwnAddressConfig(${Math.max(0, Math.min(14, Number(p.ownAddress ?? 0)))}U);
    CEC_ListenModeCmd(${p.listen ? 'ENABLE' : 'DISABLE'});
${cecInterrupt ? '    CEC_ITConfig(CEC_IT_RXEND | CEC_IT_TXEND, ENABLE);\n' : ''}    CEC_Cmd(ENABLE);
}
`;
      add('stl_cec', source, 'stl_cec.h', 'STL_HDMI_CEC_Init');
    } else if (/^COMP\d*$/.test(instance)) {
      const pins = pinsOf(r, instance);
      const outPins = pins.filter((pin) => pin.signal?.endsWith('_OUT'));
      const inPins = pins.filter((pin) => !pin.signal?.endsWith('_OUT'));
      const gpioOut = gpioLines(outPins, 'GPIO_Mode_AF');
      const gpioIn = gpioLines(inPins, 'GPIO_Mode_AN');
      const p = cfg.params ?? {};
      const inverting =
        p.inverting === '1_2vref' ? 'COMP_InvertingInput_1_2VREFINT'
          : p.inverting === '3_4vref' ? 'COMP_InvertingInput_3_4VREFINT'
            : p.inverting === 'vref' ? 'COMP_InvertingInput_VREFINT'
              : p.inverting === 'dac1' ? 'COMP_InvertingInput_DAC1'
                : p.inverting === 'dac2' ? 'COMP_InvertingInput_DAC2'
                  : p.inverting === 'io' ? 'COMP_InvertingInput_IO'
                    : 'COMP_InvertingInput_1_4VREFINT';
      const output =
        p.output === 'tim1bkin' ? 'COMP_Output_TIM1BKIN'
          : p.output === 'tim1ic1' ? 'COMP_Output_TIM1IC1'
            : p.output === 'tim1ocrefclr' ? 'COMP_Output_TIM1OCREFCLR'
              : p.output === 'tim2ic4' ? 'COMP_Output_TIM2IC4'
                : p.output === 'tim2ocrefclr' ? 'COMP_Output_TIM2OCREFCLR'
                  : p.output === 'tim3ic1' ? 'COMP_Output_TIM3IC1'
                    : p.output === 'tim3ocrefclr' ? 'COMP_Output_TIM3OCREFCLR'
                      : 'COMP_Output_None';
      const hysteresis =
        p.hysteresis === 'low' ? 'COMP_Hysteresis_Low'
          : p.hysteresis === 'medium' ? 'COMP_Hysteresis_Medium'
            : p.hysteresis === 'high' ? 'COMP_Hysteresis_High'
              : 'COMP_Hysteresis_No';
      const speed =
        p.speed === 'ultra' ? 'COMP_Mode_UltraLowPower'
          : p.speed === 'low' ? 'COMP_Mode_LowPower'
          : p.speed === 'high' ? 'COMP_Mode_HighSpeed'
            : 'COMP_Mode_MediumSpeed';
      const line = instance.endsWith('2') ? 22 : 21;
      const edge = p.edge === 'both' ? 'Rising_Falling' : p.edge === 'falling' ? 'Falling' : 'Rising';
      const exti = cfg.irqs?.some(q=>q.enabled&&q.irq==='ADC1_COMP_IRQn') ? `
    EXTI_InitTypeDef exti;
    exti.EXTI_Line = EXTI_Line${line};
    exti.EXTI_Mode = EXTI_Mode_Interrupt;
    exti.EXTI_Trigger = EXTI_Trigger_${edge};
    exti.EXTI_LineCmd = ENABLE;
    EXTI_ClearITPendingBit(EXTI_Line${line});
    EXTI_Init(&exti);` : '';
      const selection = instance.endsWith('2') ? 'COMP_Selection_COMP2' : 'COMP_Selection_COMP1';
      const source = `#include "stm32f0xx.h"
#include "stm32f0xx_comp.h"
#include "stl_comp_${instance}.h"

void STL_${instance}_Init(void)
{
    GPIO_InitTypeDef GPIO_InitStructure;
    COMP_InitTypeDef COMP_InitStructure;
${gpioOut.clocks}
${gpioIn.clocks}
    RCC_APB2PeriphClockCmd(RCC_APB2Periph_SYSCFG, ENABLE);
    GPIO_StructInit(&GPIO_InitStructure);
${gpioOut.lines}
${gpioIn.lines}
    COMP_StructInit(&COMP_InitStructure);
    COMP_InitStructure.COMP_InvertingInput = ${inverting};
    COMP_InitStructure.COMP_Output = ${output};
    COMP_InitStructure.COMP_OutputPol = ${p.polarity === 'inverted' ? 'COMP_OutputPol_Inverted' : 'COMP_OutputPol_NonInverted'};
    COMP_InitStructure.COMP_Hysteresis = ${hysteresis};
    COMP_InitStructure.COMP_Mode = ${speed};
    COMP_Init(${selection}, &COMP_InitStructure);
    COMP_Cmd(${selection}, ENABLE);${exti}
}
`;
      add(`stl_comp_${instance}`, f0DmaSource(r, instance, source), `stl_comp_${instance}.h`, `STL_${instance}_Init`);
    } else if (instance === 'DAC' || instance === 'DAC1') {
      const p: Record<string, unknown> = dacParams(r.device.id, r.device.peripherals.map(p => p.instance), cfg.params);
      const channels = [1,2].filter(n => p['out'+n]);
      const gpio = gpioLines(pinsOf(r, instance).filter(pin => channels.some(n => pin.signal === instance + '_OUT' + n)), 'GPIO_Mode_AN');
      const outputs = channels.map(n => {
        const key = 'out'+n;
        const underrun = p[key+'Underrun'] && cfg.irqs?.some(q => q.enabled && q.irq === 'TIM6_DAC_IRQn');
        return `    DAC_InitTypeDef dac${n};
    DAC_StructInit(&dac${n});
    dac${n}.DAC_Trigger = ${p[key+'Trigger']};
    dac${n}.DAC_WaveGeneration = ${dacWave(p[key+'Wave'])};
    dac${n}.DAC_LFSRUnmask_TriangleAmplitude = ${p[key+'Mask']};
    dac${n}.DAC_OutputBuffer = ${p[key+'Buffer'] === false ? 'DAC_OutputBuffer_Disable' : 'DAC_OutputBuffer_Enable'};
    DAC_Init(DAC_Channel_${n}, &dac${n});
    DAC_Cmd(DAC_Channel_${n}, ENABLE);${underrun ? '\n    DAC_ITConfig(DAC_Channel_'+n+', DAC_IT_DMAUDR, ENABLE);' : ''}`;
      }).join('\n');
      const requests = channels.filter(n => cfg.dma?.some(row => row.request.endsWith(String(n))))
        .map(n => '    DAC_DMACmd(DAC_Channel_'+n+', ENABLE);').join('\n');
      if (jobs) { jobs.push({kind:'dac',instance,gpio,outputs}); continue; }
      const source = nativeSpl?.f0?.[instance] ?? `#include "stm32f0xx.h"
#include "stl_dac.h"

void STL_DAC_Init(void)
{
    GPIO_InitTypeDef GPIO_InitStructure;
${gpio.clocks}
    RCC_APB1PeriphClockCmd(RCC_APB1Periph_DAC, ENABLE);
    GPIO_StructInit(&GPIO_InitStructure);
${gpio.lines}
${outputs}
}
`;
      add('stl_dac', f0DmaSource(r, instance, source, requests), 'stl_dac.h', 'STL_DAC_Init');
    }
  }
  if (jobs) return {files,calls,includes};
  const extiPins = r.pins.filter((pin) => pin.extiMode && pin.extiLine !== undefined);
  if (extiPins.length > 0) {
    const lines = extiPins.map((pin) => {
      const line = Number(pin.extiLine ?? pin.index);
      const trigger = pin.extiEdge === 'falling' ? 'EXTI_Trigger_Falling' : pin.extiEdge === 'both' ? 'EXTI_Trigger_Rising_Falling' : 'EXTI_Trigger_Rising';
      const mode = pin.extiMode === 'event' ? 'EXTI_Mode_Event' : 'EXTI_Mode_Interrupt';
      return `    SYSCFG_EXTILineConfig(EXTI_PortSourceGPIO${pin.port}, EXTI_PinSource${pin.index});
    EXTI_InitStructure.EXTI_Line = EXTI_Line${line};
    EXTI_InitStructure.EXTI_Mode = ${mode};
    EXTI_InitStructure.EXTI_Trigger = ${trigger};
    EXTI_InitStructure.EXTI_LineCmd = ENABLE;
    EXTI_Init(&EXTI_InitStructure);`;
    }).join('\n');
    const source = `#include "stm32f0xx.h"
#include "stm32f0xx_syscfg.h"
#include "stm32f0xx_exti.h"
#include "stl_exti.h"
void STL_EXTI_Init(void)
{
    EXTI_InitTypeDef EXTI_InitStructure;
    RCC_APB2PeriphClockCmd(RCC_APB2Periph_SYSCFG, ENABLE);
    EXTI_StructInit(&EXTI_InitStructure);
${lines}
}
`;
    add('stl_exti', source, 'stl_exti.h', 'STL_EXTI_Init');
  }
  const rtc = r.file.peripherals?.RTC;
  if (rtc?.mode === 'Enabled') {
    const code = rtcCode(rtc,r.device.id,r.file.clocks?.sources?.HSE?.freq);
    add('stl_rtc', `#include "stm32f0xx.h"
#include "stm32f0xx_rtc.h"
#include "stm32f0xx_exti.h"
#include "stl_rtc.h"

void STL_RTC_Init(void)
{
${code.init}
}
`, 'stl_rtc.h', 'STL_RTC_Init');
  }
  const iwdg = r.file.peripherals?.IWDG;
  if (iwdg?.mode === 'Enabled') {
    const p = iwdg.params ?? {};
    const windowed = Number(p.window) < 4095;
    add('stl_iwdg', `#include "stm32f0xx.h"
#include "stm32f0xx_iwdg.h"
#include "stl_iwdg.h"
void STL_IWDG_Init(void)
{
${nativeSpl?.iwdg ?? `${windowed ? '    IWDG_Enable();' : '    RCC_LSICmd(ENABLE);\n    while (RCC_GetFlagStatus(RCC_FLAG_LSIRDY) == RESET) {\n    }'}
    IWDG_WriteAccessCmd(IWDG_WriteAccess_Enable);
    IWDG_SetPrescaler(IWDG_Prescaler_${p.prescaler});
    IWDG_SetReload(${p.reload}U);
    while (IWDG_GetFlagStatus(IWDG_FLAG_PVU) != RESET ||
           IWDG_GetFlagStatus(IWDG_FLAG_RVU) != RESET) {
    }
${windowed ? '    /* Writing WINR reloads the counter. Do not refresh again here. */\n    IWDG_SetWindowValue('+p.window+'U);' : '    IWDG_ReloadCounter();\n    IWDG_Enable();'}`}
}
`, 'stl_iwdg.h', 'STL_IWDG_Init');
  }
  const wwdg = r.file.peripherals?.WWDG;
  if (wwdg?.mode === 'Enabled') {
    const p = wwdg.params ?? {};
    add('stl_wwdg', `#include "stm32f0xx.h"
#include "stm32f0xx_wwdg.h"
#include "stl_wwdg.h"
void STL_WWDG_Init(void)
{
${nativeSpl?.wwdg ?? `    RCC_APB1PeriphClockCmd(RCC_APB1Periph_WWDG, ENABLE);
    WWDG_SetPrescaler(WWDG_Prescaler_${p.prescaler});
    WWDG_SetWindowValue(${p.window}U);
${p.ewi ? '    WWDG_ClearFlag();\n    WWDG_EnableIT();\n' : ''}    WWDG_Enable(${p.counter}U);`}
}
`, 'stl_wwdg.h', 'STL_WWDG_Init');
  }
  const crc = r.file.peripherals?.CRC;
  if (crc?.mode === 'Enabled') {
    const p = crcSettings(r.device.id,crc.params);
    const {width,reverseIn:reverse} = p;
    const polynomial = p.programmable
      ? `    CRC_PolynomialSizeSelect(CRC_PolSize_${width});
    CRC_SetPolynomial(${p.polynomial}U);\n` : '';
    add('stl_crc', nativeSpl?.crc ?? `#include "stm32f0xx.h"
#include "stm32f0xx_crc.h"
#include "stl_crc.h"
void STL_CRC_Init(void)
{
    RCC_AHBPeriphClockCmd(RCC_AHBPeriph_CRC, ENABLE);
${polynomial}    CRC_SetInitRegister(${p.initial}U);
    CRC_ReverseInputDataSelect(CRC_ReverseInputData_${reverse});
    CRC_ReverseOutputDataCmd(${p.reverseOut === 'on' ? 'ENABLE' : 'DISABLE'});
    CRC_ResetDR();
}
`, 'stl_crc.h', 'STL_CRC_Init');
  }
  return { files, calls, includes };
}

type F0Irq = { irq: string; preempt: number };

function f0Irqs(r: ResolvedProject): F0Irq[] {
  const irqs = new Map<string, number>();
  const add = (irq: string, preempt: number) => {
    const value = Math.max(0, Math.min(3, Number(preempt) || 0));
    if (!irqs.has(irq) || value < irqs.get(irq)!) irqs.set(irq, value);
  };
  for (const cfg of Object.values(r.file.peripherals ?? {})) {
    for (const entry of cfg.irqs ?? []) {
      if (entry.enabled) add(String(entry.irq), Number(entry.preempt ?? 0));
    }
  }
  if (r.file.peripherals?.USB?.mode && !irqs.has('USB_IRQn')) add('USB_IRQn', 1);
  for (const pin of r.pins) {
    if (pin.extiMode !== 'interrupt' || pin.extiLine === undefined) continue;
    const line = Number(pin.extiLine);
    if (line <= 1) add('EXTI0_1_IRQn', Number(pin.extiPreempt ?? 0));
    else if (line <= 3) add('EXTI2_3_IRQn', Number(pin.extiPreempt ?? 0));
    else add('EXTI4_15_IRQn', Number(pin.extiPreempt ?? 0));
  }
  return [...irqs.entries()].map(([irq, preempt]) => ({ irq, preempt }));
}

function renderNvic(irqs: F0Irq[], id: string): string {
  if (irqs.length === 0) return '#include "stm32f0xx.h"\n#include "stl_nvic.h"\nvoid STL_NVIC_Init(void) { }\n';
  const body = irqs.map((entry) => `    nvic.NVIC_IRQChannel = ${entry.irq === 'TIM6_IRQn' && /STM32F030[CR]8/.test(id) ? '17U /* TIM6 */' : entry.irq};
    nvic.NVIC_IRQChannelPriority = ${entry.preempt}U;
    nvic.NVIC_IRQChannelCmd = ENABLE;
    NVIC_Init(&nvic);`).join('\n');
  return `#include "stm32f0xx.h"
#include "stl_nvic.h"
void STL_NVIC_Init(void)
{
    NVIC_InitTypeDef nvic;
${body}
}
`;
}

function renderInterrupts(r:ResolvedProject, irqs: F0Irq[], freertos = false, usb = false, adcSources: string[] = [], dacChannels: number[] = [], tim6Update = false, rtcBody = ''): string {
  const compBody = ['COMP1','COMP2'].flatMap((id,index) => {
    const cfg = r.file.peripherals?.[id];
    if (!cfg?.mode || !cfg.irqs?.some(q=>q.enabled&&q.irq==='ADC1_COMP_IRQn')) return [];
    const line='EXTI_Line'+(21+index);
    return ['    if (EXTI_GetITStatus('+line+') != RESET) {\n        EXTI_ClearITPendingBit('+line+');\n    }\n'];
  }).join('');
  const cec = r.file.peripherals?.HDMI_CEC ?? r.file.peripherals?.CEC;
  const cecBody = cec?.mode && cec.irqs?.some(q=>q.enabled&&q.irq.startsWith('CEC'))
    ? ['CEC_IT_RXEND','CEC_IT_TXEND'].map(it=>'    if (CEC_GetITStatus('+it+') != RESET) {\n        CEC_ClearITPendingBit('+it+');\n    }\n').join('') : '';
  const handlers = irqs.filter(entry => !/^DMA[12]_/.test(entry.irq)).map((entry) => {
    const sharedTimer = entry.irq === 'TIM6_DAC_IRQn' && tim6Update
      ? '    if (TIM_GetITStatus(TIM6, TIM_IT_Update) != RESET) {\n        TIM_ClearITPendingBit(TIM6, TIM_IT_Update);\n    }\n' : '';
    const body = /^ADC/.test(entry.irq) ? adcSources.map(it =>
      `    if (ADC_GetITStatus(ADC1, ${it}) != RESET) {\n        ADC_ClearITPendingBit(ADC1, ${it});\n    }\n`).join('')
        + compBody
      : /^TSC?_IRQn$/.test(entry.irq) ? '    STL_TSC_SaveEvents();\n'
      : entry.irq.startsWith('CEC') ? cecBody
      : entry.irq === 'TIM6_DAC_IRQn' ? dacChannels.map(n =>
        `    if (DAC_GetITStatus(DAC_Channel_${n}, DAC_IT_DMAUDR) != RESET) {\n        DAC_ClearITPendingBit(DAC_Channel_${n}, DAC_IT_DMAUDR);\n    }\n`).join('')
      : entry.irq === 'RTC_IRQn' ? rtcBody
      : entry.irq === 'WWDG_IRQn' ? '    WWDG_ClearFlag();\n' : usb && entry.irq === 'USB_IRQn' ? '    USB_Istr();\n' : '';
    return `void ${entry.irq.replace(/_IRQn$/, '_IRQHandler')}(void)
{
${sharedTimer}${body}}
`;
  }).join('\n');
  return `#include "stm32f0xx.h"
${irqs.some(q=>/^TSC?_IRQn$/.test(q.irq)) ? '#include "stl_tsc.h"\n' : ''}${cecBody ? '#include "stm32f0xx_cec.h"\n' : ''}${irqs.some(q=>q.irq==='WWDG_IRQn') ? '#include "stm32f0xx_wwdg.h"\n' : ''}${usb ? '#include "usb_dcd_int.h"\n' : ''}
void NMI_Handler(void) {}
void HardFault_Handler(void) { while (1) {} }
${freertos ? '' : `void SVC_Handler(void) {}
void PendSV_Handler(void) {}
void SysTick_Handler(void) {}
`}${handlers}`;
}

function pinObjectGroup(label: string): string {
  const stripped = label.trim().replace(/_(PIN|GPIO_PORT|PORT|TX|RX|SCL|SDA|MOSI|MISO|SCK|CS|NSS|IN|OUT|EN|ENABLE)$/i, '').trim();
  return stripped || label.trim();
}

function f0BspPinMap(r: ResolvedProject): string {
  const used = new Set<string>();
  const groups = new Map<string, ResolvedProject['pins']>();
  for (const pin of r.pins.filter((entry) => entry.label?.trim())) {
    const group = pinObjectGroup(pin.label!);
    const entries = groups.get(group) ?? [];
    entries.push(pin);
    groups.set(group, entries);
  }
  const sections = [...groups.entries()].map(([title, pins]) =>
    [`/* ${title} */`, ...pins.flatMap((pin) => {
      const base = sanitizeMacro(pin.label!.trim().replace(/_PIN$/i, '')) || 'PIN';
      let macro = /^[0-9]/.test(base) ? `_${base}` : base;
      let suffix = 2;
      while (used.has(macro)) macro = `${base}_${suffix++}`;
      used.add(macro);
      return [`#define ${macro}_Pin GPIO_Pin_${pin.index}`, `#define ${macro}_GPIO_Port GPIO${pin.port}`];
    })].join('\n'),
  ).join('\n\n');
  return `/* HiCode generated file: BSP/bsp_pin_map.h */
#ifndef BSP_PIN_MAP_H
#define BSP_PIN_MAP_H

#include "stm32f0xx.h"

${sections || '/* No labeled pins. */'}

#endif /* BSP_PIN_MAP_H */
`;
}

function f0BspDelaySource(r: ResolvedProject): string {
  if (r.file.middleware?.freertos?.enabled) {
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
  const delay = Boolean(r.file.sys?.systick?.enabled && r.file.sys.systick.delay);
  if (!delay) {
    return `/* HiCode generated file: BSP/bsp_delay.c */
#include "stm32f0xx.h"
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
#include "stm32f0xx.h"
#include "bsp_delay.h"

void BSP_DelayUs(uint32_t us)
{
    uint32_t ticks = (uint32_t)(((uint64_t)us * SystemCoreClock + 999999U) / 1000000U);
    if ((SysTick->CTRL & SysTick_CTRL_CLKSOURCE_Msk) == 0U) ticks = (ticks + 7U) / 8U;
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

export function renderF0(r: ResolvedProject, nativeSpl?: import('./backends.js').NativeSpl): GeneratedFile[] {
  const linkerName = `${r.file.name || 'stm32f0'}_FLASH.ld`;
  const gpio = gpioPins(r);
  const uarts = r.uarts.length > 0;
  const freertos = Boolean(r.file.middleware?.freertos?.enabled);
  const usb = Boolean(r.file.peripherals?.USB?.mode);
  const structure = r.file.codegen?.structure ?? 'legacy';
  const peripheral = f0Peripherals(r, nativeSpl);
  const irqs = f0Irqs(r);
  const rtc = r.file.peripherals?.RTC;
  const rtcBody = rtc?.mode==='Enabled' ? rtcCode(rtc,r.device.id).sharedHandler : '';
  const dac = r.file.peripherals?.DAC ?? r.file.peripherals?.DAC1;
  const tim6Update = r.file.peripherals?.TIM6?.irqs?.some(q =>
    q.enabled && q.irq === 'TIM6_DAC_IRQn' && (!q.source || q.source === 'TIM_IT_Update'));
  const dacChannels = [1,2].filter(n => dac?.params?.['out'+n+'Underrun'] &&
    (n === 1 ? dac.params.out1 !== false : dac.params.out2));
  const order=r.file.nvic?.order??[];
  const rank=(irq:string)=>order.indexOf(irq);
  const initIrqs=irqs.filter(x=>r.file.nvic?.initEnabled?.[x.irq]!==false).sort((a,b)=>rank(a.irq)-rank(b.irq));
  const cmsis = freertos && !!r.file.middleware?.freertos?.cmsisV2;
  const calls = [
    ...(gpio.length > 0 ? ['STL_GPIO_Init'] : []),
    ...r.uarts.map((u) => `STL_${u.instance}_Init`),
    ...peripheral.calls.filter(name => !/^STL_[IW]WDG_Init$/.test(name)),
    'STL_NVIC_Init',
    ...peripheral.calls.filter(name => /^STL_[IW]WDG_Init$/.test(name)),
    ...(cmsis ? ['osKernelInitialize','FREERTOS_Init','osKernelStart'] : freertos ? ['FREERTOS_Init', 'vTaskStartScheduler'] : []),
  ];
  const includes = [
    ...(gpio.length > 0 ? ['stl_gpio.h'] : []),
    ...(uarts ? ['stl_uart.h'] : []),
    ...peripheral.includes,
    ...(freertos ? ['freertos_app.h'] : []),
  ];
  const pinDefines = r.pins
    .filter((pin) => Boolean(pin.label?.trim()))
    .map((pin) => {
      const macro = sanitizeMacro(pin.label!.trim().replace(/_PIN$/i, '')) || 'PIN';
      return `#define ${macro}_Pin GPIO_Pin_${pin.index}\n#define ${macro}_GPIO_Port GPIO${pin.port}`;
    })
    .join('\n');
  const files: GeneratedFile[] = [
    { path: 'Core/Inc/main.h', ownership: 'managed', content: `/* HiCode generated STM32F0 main header */
#ifndef MAIN_H
#define MAIN_H
#include "stm32f0xx.h"
/* USER CODE BEGIN Private defines */
${structure === 'legacy' ? pinDefines : ''}
/* USER CODE END Private defines */
#endif
` },
    { path: 'Core/Inc/stl_system_config.h', ownership: 'generated', content: '/* HiCode generated STM32F0 system header */\n#ifndef STL_SYSTEM_CONFIG_H\n#define STL_SYSTEM_CONFIG_H\nvoid STL_System_Init(void);\n#endif\n' },
    ...(structure === 'current'
      ? [
          { path: 'BSP/Board/board.h', ownership: 'generated' as const, content: `/* HiCode generated file: BSP/Board/board.h */
#ifndef BSP_BOARD_H
#define BSP_BOARD_H
#include "stm32f0xx.h"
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
` },
          { path: 'BSP/Board/board.c', ownership: 'generated' as const, content: `/* HiCode generated file: BSP/Board/board.c */
#include "board.h"
void Board_Init(void)
{
    /* USER CODE BEGIN Board_Init */
    /* USER CODE END Board_Init */
}
` },
          { path: 'BSP/bsp_pin_map.h', ownership: 'generated' as const, content: f0BspPinMap(r) },
          { path: 'BSP/bsp_delay.h', ownership: 'generated' as const, content: `/* HiCode generated file: BSP/bsp_delay.h */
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
` },
          { path: 'BSP/bsp_delay.c', ownership: 'generated' as const, content: f0BspDelaySource(r) },
          { path: 'App/.gitkeep', ownership: 'generated' as const, content: '' },
          { path: 'Interfaces/.gitkeep', ownership: 'generated' as const, content: '' },
          { path: 'Components/.gitkeep', ownership: 'generated' as const, content: '' },
        ]
      : []),
    { path: 'Core/Src/main.c', ownership: 'managed', content: renderMain(r, calls, includes) },
    { path: 'Core/Src/stl_system_config.c', ownership: 'generated', content: renderConfig(r) },
    { path: 'Core/Inc/stm32f0xx_conf.h', ownership: 'generated', content: '#ifndef STM32F0XX_CONF_H\n#define STM32F0XX_CONF_H\n#define assert_param(expr) ((void)0)\n#include "stm32f0xx_rcc.h"\n#include "stm32f0xx_gpio.h"\n#include "stm32f0xx_usart.h"\n#include "stm32f0xx_spi.h"\n#include "stm32f0xx_i2c.h"\n#include "stm32f0xx_tim.h"\n#include "stm32f0xx_adc.h"\n#include "stm32f0xx_dac.h"\n#include "stm32f0xx_dma.h"\n#include "stm32f0xx_misc.h"\n#include "stm32f0xx_rtc.h"\n#include "stm32f0xx_exti.h"\n#include "stm32f0xx_flash.h"\n#endif\n' },
    { path: 'Core/Src/stm32f0xx_it.c', ownership: 'managed', content: renderInterrupts(r,irqs, freertos, usb, adcInterrupts(r), dacChannels, tim6Update, rtcBody) },
    { path: 'Core/Inc/stl_nvic.h', ownership: 'generated', content: '#ifndef STL_NVIC_H\n#define STL_NVIC_H\nvoid STL_NVIC_Init(void);\n#endif\n' },
    { path: 'Core/Src/stl_nvic.c', ownership: 'generated', content: renderNvic(initIrqs, r.device.id) },
    { path: 'MDK-ARM/Project.uvprojx', ownership: 'managed', content: renderMdk(r, uarts, gpio.length > 0, [...peripheral.files.filter((file) => file.path.startsWith('Core/Src/')).map((file) => file.path), 'Core/Src/stl_nvic.c', 'Core/Src/stm32f0xx_it.c', ...(freertos ? ['Core/Src/freertos.c'] : []), ...(cmsis ? ['Core/Src/stl_os_tick.c'] : []), ...(structure === 'current' ? ['BSP/Board/board.c', 'BSP/bsp_delay.c'] : [])], freertos, usb) },
    { path: linkerName, ownership: 'generated', content: renderLinker(r) },
    { path: 'cmake/arm-none-eabi.cmake', ownership: 'generated', content: renderToolchain() },
  ];
  if (gpio.length > 0) {
    files.push(
      { path: 'Core/Inc/stl_gpio.h', ownership: 'generated', content: renderGpioHeader() },
      { path: 'Core/Src/stl_gpio.c', ownership: 'generated', content: renderGpio(r) },
    );
  }
  if (uarts) {
    files.push(
      { path: 'Core/Inc/stl_uart.h', ownership: 'generated', content: renderUartHeader(r) },
      { path: 'Core/Src/stl_uart.c', ownership: 'generated', content: renderUart(r,nativeSpl?.f0) },
    );
  }
  if (freertos) {
    const rtos = renderF0Freertos(r, nativeSpl?.tick);
    if (cmsis) {
      const fr=r.file.middleware!.freertos!;
      const timer=fr.tickSource && fr.tickSource!=='systick' ? fr.tickSource : '';
      const app=renderFreeRtos(r,timer ? f0TimerTickSource(r,timer,Number(fr.tickRate??1000),nativeSpl?.tick) : '');
      rtos.source=app.source+rtosHooks();
      rtos.header=app.header;
      const ratio=r.clock.apb1Div>1?r.clock.apb1Div/2:1;
      const cycles=timer ? `((${timer}->PSC + 1U) * ${ratio}U)` : '';
      files.push(
        {path:'Core/Inc/cmsis_compiler.h',ownership:'generated',content:`#pragma once
#include "stm32f0xx.h"
#ifndef __WEAK
#define __WEAK __attribute__((weak))
#endif
#ifndef __NO_RETURN
#define __NO_RETURN __attribute__((noreturn))
#endif
`},
        {path:'Core/Inc/os_tick.h',ownership:'generated',content:`#pragma once
#include <stdint.h>
uint32_t OS_Tick_GetInterval(void);
uint32_t OS_Tick_GetCount(void);
uint32_t OS_Tick_GetOverflow(void);
`},
        {path:'Core/Src/stl_os_tick.c',ownership:'generated',content:timer?`#include "stm32f0xx.h"
#include "os_tick.h"
uint32_t OS_Tick_GetInterval(void) { return (${timer}->ARR + 1U) * ${cycles}; }
uint32_t OS_Tick_GetCount(void) { return ${timer}->CNT * ${cycles}; }
uint32_t OS_Tick_GetOverflow(void) { return (${timer}->SR & TIM_SR_UIF) ? 1U : 0U; }
`:rtos.tick});
    }
    files.push(
      { path: 'Core/Inc/freertos_app.h', ownership: 'managed', content: rtos.header },
      { path: 'Core/Src/freertos.c', ownership: 'managed', content: rtos.source },
      { path: 'Core/Inc/FreeRTOSConfig.h', ownership: 'generated', content: rtos.config },
    );
  }
  const optionalSources = peripheral.files.filter(f => f.path.startsWith('Core/Src/') && f.path.endsWith('.c')).map(f => f.path);
  if (gpio.length) optionalSources.push('Core/Src/stl_gpio.c');
  if (uarts) optionalSources.push('Core/Src/stl_uart.c');
  if (freertos) optionalSources.push('Core/Src/freertos.c');
  if (cmsis) optionalSources.push('Core/Src/stl_os_tick.c','Middlewares/FreeRTOS/CMSIS_RTOS_V2/cmsis_os2.c');
  files.push({ path: 'CMakeLists.txt', ownership: 'managed', content: renderCMake(r, optionalSources, freertos, usb) });
  files.push(...peripheral.files);
  return files;
}

// The SPL F030 startup file shares a reserved entry with the smaller x6 parts.
// Patch only the generated copy, and only for x8 projects which use TIM6.
export function f0TimerVector(text: string, id: string, enabled: boolean) {
  if (!enabled || !/STM32F030[CR]8/.test(id) || /TIM6_IRQHandler/.test(text)) return text;
  const slot = /((?:DCD|\.word)\s+TIM3_IRQHandler[^\n]*\n[ \t]*(?:DCD|\.word)[ \t]+)0\b[^\n]*/;
  if (!slot.test(text)) throw new GenerateError('STM32F030x8 TIM6 vector slot missing');
  return text.replace(slot, '$1TIM6_IRQHandler').replace(/^(\s*)DCD\s+TIM6_IRQHandler/m,
    '$1IMPORT  TIM6_IRQHandler\n$1DCD     TIM6_IRQHandler');
}

export function f0VendorFiles(r: ResolvedProject): VendorFile[] {
  const sdk = (r.file.sdk.path ?? '').replaceAll('\\', '/');
  if (!sdk) throw new GenerateError('F0 SDK 路径未配置');
  const startupDir = r.file.toolchain.id === 'mdk' ? 'arm' : 'TrueSTUDIO';
  const startupFile = f0StartupFile(r.device.id);
  const startupFrom = join(sdk, `Libraries/CMSIS/Device/ST/STM32F0xx/Source/Templates/${startupDir}/${startupFile}`);
  const files: VendorFile[] = [
    { path: startupFile, from: startupFrom, content: patchF0Startup(f0TimerVector(readFileSync(startupFrom, 'utf8'), r.device.id, f0Irqs(r).some(x=>x.irq==='TIM6_IRQn') ||
      Boolean(r.file.middleware?.freertos?.enabled && r.file.middleware.freertos.tickSource === 'TIM6')), r.file.toolchain.heapSize, r.file.toolchain.stackSize) },
    { path: 'Drivers/CMSIS/Device/ST/STM32F0xx/Source/Templates/system_stm32f0xx.c', from: join(sdk, 'Libraries/CMSIS/Device/ST/STM32F0xx/Source/Templates/system_stm32f0xx.c') },
    ...['Include/stm32f0xx.h', 'Include/system_stm32f0xx.h'].map((name) => ({ path: `Drivers/CMSIS/Device/ST/STM32F0xx/${name}`, from: join(sdk, `Libraries/CMSIS/Device/ST/STM32F0xx/${name}`) })),
    ...readdirSync(join(sdk, 'Libraries/STM32F0xx_StdPeriph_Driver/src')).map((name) => ({ path: `Drivers/STM32F0xx_StdPeriph_Driver/src/${name}`, from: join(sdk, 'Libraries/STM32F0xx_StdPeriph_Driver/src', name) })),
    ...readdirSync(join(sdk, 'Libraries/STM32F0xx_StdPeriph_Driver/inc')).map((name) => ({ path: `Drivers/STM32F0xx_StdPeriph_Driver/inc/${name}`, from: join(sdk, 'Libraries/STM32F0xx_StdPeriph_Driver/inc', name) })),
    ...readdirSync(join(sdk, 'Libraries/CMSIS/Include')).map((name) => ({ path: `Drivers/CMSIS/Include/${name}`, from: join(sdk, 'Libraries/CMSIS/Include', name) })),
  ];
  if (r.file.peripherals?.USB?.mode) {
    const usbPkg = join(repoRoot, 'packages/st.usb-fs.f0');
    const libDirs: Array<[string, string]> = [
      ['Libraries/STM32_USB_Device_Driver/inc', 'Drivers/STM32_USB_Device_Driver/inc'],
      ['Libraries/STM32_USB_Device_Driver/src', 'Drivers/STM32_USB_Device_Driver/src'],
      ['Libraries/STM32_USB_Device_Library/Core/inc', 'Drivers/STM32_USB_Device_Library/Core/inc'],
      ['Libraries/STM32_USB_Device_Library/Core/src', 'Drivers/STM32_USB_Device_Library/Core/src'],
      ['Libraries/STM32_USB_Device_Library/Class/hid/inc', 'Drivers/STM32_USB_Device_Library/Class/hid/inc'],
      ['Libraries/STM32_USB_Device_Library/Class/hid/src', 'Drivers/STM32_USB_Device_Library/Class/hid/src'],
    ];
    for (const [fromDir, toDir] of libDirs) {
      for (const name of readdirSync(join(usbPkg, fromDir))) {
        files.push({ path: `${toDir}/${name}`, from: join(usbPkg, fromDir, name) });
      }
    }
    const crs = f0Usb(r.file.clocks?.overrides ?? {}) === 'hsi48';
    const priority = f0Irqs(r).find(row => row.irq === 'USB_IRQn')?.preempt ?? 1;
    const templateHeaders = ['usb_conf.h', 'usbd_conf.h', 'usbd_desc.h'];
    for (const name of templateHeaders) {
      const from = join(usbPkg, 'templates/hid', name);
      // The demo's STOP recovery forcibly changes SYSCLK. Keep the project clock tree in suspend.
      let content = readFileSync(from, 'utf8').replace('#define USB_DEVICE_LOW_PWR_MGMT_SUPPORT', '');
      if (!crs) content = content.replace('#define USB_CLOCK_SOURCE_CRS', '');
      files.push({ path: `Core/Inc/${name}`, from, content });
    }
    const usb = r.file.peripherals.USB.params ?? {};
    const vid = String(usb.vid ?? '0x0483').replace(/^0x/i, '');
    const pid = String(usb.pid ?? '0x5710').replace(/^0x/i, '');
    for (const name of ['usbd_desc.c', 'usbd_usr.c', 'usbd_pwr.c', 'usb_bsp.c']) {
      let content = readFileSync(join(usbPkg, 'templates/hid', name), 'utf8');
      if (name === 'usb_bsp.c') {
        content = content.replace(/  \/\* USB clock: HSI48[\s\S]*?  CRS_Config\(\);/,
          '  /* Clock source selected by STL_System_Init. */\n  RCC_APB1PeriphClockCmd(RCC_APB1Periph_USB, ENABLE);' +
          (crs ? '\n  CRS_Config();' : ''))
          .replace('NVIC_IRQChannelPriority = 1;', `NVIC_IRQChannelPriority = ${priority};`);
      }
      if (name === 'usbd_desc.c') {
        const label = (value: unknown, fallback: string) => JSON.stringify(String(value || fallback).slice(0, 31));
        content = content.replace(/#define USBD_PRODUCT_FS_STRING[^\r\n]*/, () => '#define USBD_PRODUCT_FS_STRING ' + label(usb.product, 'HiCode HID Mouse'))
          .replace(/#define USBD_MANUFACTURER_STRING[^\r\n]*/, () => '#define USBD_MANUFACTURER_STRING ' + label(usb.manufacturer, 'STMicroelectronics'));
        content = content
          .replace(/#define USBD_VID\s+0x[0-9A-Fa-f]+/, `#define USBD_VID                     0x${vid.toUpperCase()}`)
          .replace(/#define USBD_PID\s+0x[0-9A-Fa-f]+/, `#define USBD_PID                     0x${pid.toUpperCase()}`);
      }
      files.push({ path: `Core/Src/${name}`, from: join(usbPkg, 'templates/hid', name), content });
    }
  }
  return files;
}

registerCodegenBackend({ id: 'st-spl-f0', render: renderF0, vendorFiles: f0VendorFiles });

