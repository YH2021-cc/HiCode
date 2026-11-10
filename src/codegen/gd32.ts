import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { GeneratedFile } from './generate.js';
import type { VendorFile } from './sdk.js';
import type { ResolvedProject } from '../core/types.js';
import { repoRoot } from '../core/paths.js';
import { isAbsolute } from 'node:path';
import { registerCodegenBackend } from './backends.js';

const STARTUP = `/* MGCODE generated GD32 startup */
  .syntax unified
  .cpu cortex-m3
  .thumb

.global g_pfnVectors
.global Reset_Handler

.section .isr_vector,"a",%progbits
g_pfnVectors:
  .word _estack
  .word Reset_Handler
  .word NMI_Handler
  .word HardFault_Handler
  .word MemManage_Handler
  .word BusFault_Handler
  .word UsageFault_Handler
  .word 0
  .word 0
  .word 0
  .word 0
  .word SVC_Handler
  .word DebugMon_Handler
  .word 0
  .word PendSV_Handler
  .word SysTick_Handler
  .rept 60
    .word Default_Handler
  .endr

.section .text.Reset_Handler,"ax",%progbits
.thumb_func
Reset_Handler:
  bl SystemInit
  bl main
1:
  b 1b

.section .text.Default_Handler,"ax",%progbits
.thumb_func
Default_Handler:
  b Default_Handler

.weak NMI_Handler
.thumb_set NMI_Handler,Default_Handler
.weak HardFault_Handler
.thumb_set HardFault_Handler,Default_Handler
.weak MemManage_Handler
.thumb_set MemManage_Handler,Default_Handler
.weak BusFault_Handler
.thumb_set BusFault_Handler,Default_Handler
.weak UsageFault_Handler
.thumb_set UsageFault_Handler,Default_Handler
.weak SVC_Handler
.thumb_set SVC_Handler,Default_Handler
.weak DebugMon_Handler
.thumb_set DebugMon_Handler,Default_Handler
.weak PendSV_Handler
.thumb_set PendSV_Handler,Default_Handler
.weak SysTick_Handler
.thumb_set SysTick_Handler,Default_Handler
`;

const LINKER = `/* MGCODE generated GD32F103 linker script */
ENTRY(Reset_Handler)
_estack = ORIGIN(RAM) + LENGTH(RAM);
MEMORY
{
  FLASH (rx) : ORIGIN = 0x08000000, LENGTH = 64K
  RAM (xrw)  : ORIGIN = 0x20000000, LENGTH = 20K
}
SECTIONS
{
  .isr_vector : { KEEP(*(.isr_vector)) } >FLASH
  .text : { *(.text*) *(.rodata*) } >FLASH
  .data : { *(.data*) } >RAM AT>FLASH
  _sidata = LOADADDR(.data);
  .bss : { _sbss = .; *(.bss*) *(COMMON) _ebss = .; } >RAM
}
`;

function startupForF1(r: ResolvedProject): string {
  const flash = r.device?.memory?.flash ?? 64 * 1024;
  if (flash > 512 * 1024) return 'startup_gd32f10x_xd.s';
  if (flash > 128 * 1024) return 'startup_gd32f10x_hd.s';
  return 'startup_gd32f10x_md.s';
}

function linkerForF1(r: ResolvedProject): string {
  const flash = Math.max(1, Math.round((r.device?.memory?.flash ?? 64 * 1024) / 1024));
  const ram = Math.max(1, Math.round((r.device?.memory?.ram ?? 20 * 1024) / 1024));
  return LINKER.replace('LENGTH = 64K', `LENGTH = ${flash}K`).replace('LENGTH = 20K', `LENGTH = ${ram}K`);
}

function pinsOf(r: ResolvedProject): Array<{ name: string; port: string; index: number; label?: string }> {
  return r.pins.map((pin) => ({ name: pin.name, port: pin.port, index: pin.index, label: pin.label }));
}

function gpioFiles(r: ResolvedProject): GeneratedFile[] {
  const output = pinsOf(r).find((pin) => pin.label) ?? pinsOf(r)[0];
  const port = output?.port ?? 'A';
  const pin = output?.index ?? 0;
  return [
    {
      path: 'Core/Inc/mg_gpio.h',
      ownership: 'generated',
      content: '#ifndef MG_GPIO_H\n#define MG_GPIO_H\nvoid MG_GPIO_Init(void);\nvoid MG_GPIO_Toggle(void);\n#endif\n',
    },
    {
      path: 'Core/Src/mg_gpio.c',
      ownership: 'managed',
      content: `#include "gd32f10x.h"
#include "mg_gpio.h"

void MG_GPIO_Init(void)
{
    rcu_periph_clock_enable(RCU_GPIO${port});
    gpio_init(GPIO${port}, GPIO_MODE_OUT_PP, GPIO_OSPEED_50MHZ, GPIO_PIN_${pin});
    gpio_bit_reset(GPIO${port}, GPIO_PIN_${pin});
}

void MG_GPIO_Toggle(void)
{
    if (gpio_output_bit_get(GPIO${port}, GPIO_PIN_${pin})) {
        gpio_bit_reset(GPIO${port}, GPIO_PIN_${pin});
    } else {
        gpio_bit_set(GPIO${port}, GPIO_PIN_${pin});
    }
}
`,
    },
  ];
}

function mainHeader(r: ResolvedProject): string {
  const used = new Set<string>();
  const macros = pinsOf(r).filter((pin) => pin.label).flatMap((pin) => {
    const base = pin.label!.replace(/[^A-Za-z0-9_]/g, '_').toUpperCase();
    let name = /^[0-9]/.test(base) ? `_${base}` : base;
    let n = 2;
    while (used.has(name)) name = `${base}_${n++}`;
    used.add(name);
    return [`#define ${name}_Pin GPIO_PIN_${pin.index}`, `#define ${name}_GPIO_Port GPIO${pin.port}`];
  });
  return `/* MGCODE generated: Core/Inc/main.h */
#ifndef __MAIN_H
#define __MAIN_H
#include "gd32f10x.h"
${macros.join('\n')}
#endif
`;
}

function mainSource(r: ResolvedProject): string {
  const output = pinsOf(r).find((pin) => pin.label) ?? pinsOf(r)[0];
  const port = output?.port ?? 'A';
  const pin = output?.index ?? 0;
  const hasUart = (r.uarts ?? []).length > 0;
  const timerEntry = Object.entries(r.file.peripherals ?? {}).find(([name, cfg]) => /^(TIM|TIMER)\d+$/.test(name) && cfg.mode === 'Enabled');
  const hasTimer = Boolean(timerEntry);
  const timerName = timerEntry ? (/^TIMER/.test(timerEntry[0]) ? timerEntry[0] : `TIMER${Number(timerEntry[0].slice(3)) - 1}`) : '';
  const hasNvic = (r.file.nvic?.core ?? []).some((entry) => entry.enabled);
  const hasAdc = Object.entries(r.file.peripherals ?? {}).some(([name, cfg]) => /^ADC\d+$/.test(name) && cfg.mode === 'Enabled');
  const hasDma = Object.entries(r.file.peripherals ?? {}).some(([, cfg]) => Array.isArray(cfg.dma) && cfg.dma.length > 0);
  const hasDac = Object.entries(r.file.peripherals ?? {}).some(([name, cfg]) => /^DAC/.test(name) && cfg.mode === 'Enabled');
  const hasSpi = Object.entries(r.file.peripherals ?? {}).some(([name, cfg]) => /^SPI\d+$/.test(name) && cfg.mode === 'Enabled');
  const hasWdg = r.file.peripherals?.IWDG?.mode === 'Enabled' || r.file.peripherals?.WWDG?.mode === 'Enabled';
  const hasI2c = Object.entries(r.file.peripherals ?? {}).some(([name, cfg]) => /^I2C\d+$/.test(name) && cfg.mode === 'Enabled');
  const hasRtc = r.file.peripherals?.RTC?.mode === 'Enabled';
  const hasClock = r.clock?.sysclk === 108_000_000;
  const includes = [
    '#include "gd32f10x.h"',
    '#include "main.h"',
    '#include "mg_gpio.h"',
    ...(hasUart ? ['#include "mg_uart.h"'] : []),
    ...(hasTimer ? ['#include "mg_timer.h"'] : []),
    ...(hasNvic ? ['#include "mg_nvic.h"'] : []),
    ...(hasAdc ? ['#include "mg_adc.h"'] : []),
    ...(hasDma ? ['#include "mg_dma.h"'] : []),
    ...(hasDac ? ['#include "mg_dac.h"'] : []),
    ...(hasSpi ? ['#include "mg_spi.h"'] : []),
    ...(hasWdg ? ['#include "mg_wdg.h"'] : []),
    ...(hasI2c ? ['#include "mg_i2c.h"'] : []),
    ...(hasRtc ? ['#include "mg_rtc.h"'] : []),
    ...(hasClock ? ['#include "mg_clock.h"'] : []),
  ].join('\n');
  const calls = [
    ...(hasUart ? ['    MG_UART1_Init();'] : []),
    ...(hasTimer ? [`    MG_${timerName}_Init();`] : []),
    ...(hasNvic ? ['    MG_NVIC_Init();'] : []),
    ...(hasAdc ? ['    MG_ADC0_Init();'] : []),
    ...(hasDma ? ['    MG_DMA_Init();'] : []),
    ...(hasDac ? ['    MG_DAC_Init();'] : []),
    ...(hasSpi ? ['    MG_SPI0_Init();'] : []),
    ...(hasWdg ? ['    MG_WDG_Init();'] : []),
    ...(hasI2c ? ['    MG_I2C0_Init();'] : []),
    ...(hasRtc ? ['    MG_RTC_Init();'] : []),
    ...(hasClock ? ['    MG_Clock_Init();'] : []),
  ].join('\n');
  return `/* MGCODE generated: Core/Src/main.c */
${includes}

int main(void)
{
    MG_GPIO_Init();
${calls ? calls + '\n' : ''}    for (;;) {
        MG_GPIO_Toggle();
        for (volatile uint32_t i = 0; i < 500000U; ++i) { __NOP(); }
        MG_GPIO_Toggle();
        for (volatile uint32_t i = 0; i < 500000U; ++i) { __NOP(); }
    }
}
`;
}

function remapLines(instance: string, pins: Array<{ port: string; index: number } | undefined>): string {
  const has = (port: string, index: number) => pins.some((pin) => pin?.port === port && pin?.index === index);
  if (instance === 'USART0' && (has('B', 6) || has('B', 7))) {
    return '    rcu_periph_clock_enable(RCU_AF);\n    gpio_pin_remap_config(GPIO_USART0_REMAP, ENABLE);\n';
  }
  if (instance === 'USART1' && (has('D', 5) || has('D', 6))) {
    return '    rcu_periph_clock_enable(RCU_AF);\n    gpio_pin_remap_config(GPIO_USART1_REMAP, ENABLE);\n';
  }
  if (instance === 'SPI0' && (has('B', 3) || has('B', 4) || has('B', 5))) {
    return '    rcu_periph_clock_enable(RCU_AF);\n    gpio_pin_remap_config(GPIO_SPI0_REMAP, ENABLE);\n';
  }
  if (instance === 'I2C0' && (has('B', 8) || has('B', 9))) {
    return '    rcu_periph_clock_enable(RCU_AF);\n    gpio_pin_remap_config(GPIO_I2C0_REMAP, ENABLE);\n';
  }
  return '';
}

function uartFiles(r: ResolvedProject): GeneratedFile[] {
  const uarts = r.uarts ?? [];
  if (uarts.length === 0) return [];
  const uart = uarts[0]!;
  const tx = r.pins.find((pin) => pin.signal === `${uart.instance}_TX`);
  const rx = r.pins.find((pin) => pin.signal === `${uart.instance}_RX`);
  if (!tx || !rx) return [];
  const bits = /^9/.test(uart.wordLength) ? 'USART_WL_9BIT' : 'USART_WL_8BIT';
  const parity = /even/i.test(uart.parity) ? 'USART_PM_EVEN' : /odd/i.test(uart.parity) ? 'USART_PM_ODD' : 'USART_PM_NONE';
  const stop = /2/.test(uart.stopBits) ? 'USART_STB_2BIT' : 'USART_STB_1BIT';
  return [
    {
      path: 'Core/Inc/mg_uart.h',
      ownership: 'generated',
      content: '#ifndef MG_UART_H\n#define MG_UART_H\nvoid MG_UART1_Init(void);\n#endif\n',
    },
    {
      path: 'Core/Src/mg_uart.c',
      ownership: 'managed',
      content: `#include "gd32f10x.h"
#include "mg_uart.h"

void MG_UART1_Init(void)
{
    rcu_periph_clock_enable(RCU_GPIO${tx.port});
    rcu_periph_clock_enable(RCU_GPIO${rx.port});
    rcu_periph_clock_enable(RCU_${uart.instance});
${remapLines(uart.instance, [tx, rx])}
    gpio_init(GPIO${tx.port}, GPIO_MODE_AF_PP, GPIO_OSPEED_50MHZ, GPIO_PIN_${tx.index});
    gpio_init(GPIO${rx.port}, GPIO_MODE_IN_FLOATING, GPIO_OSPEED_50MHZ, GPIO_PIN_${rx.index});
    usart_deinit(${uart.instance});
    usart_baudrate_set(${uart.instance}, ${uart.baudRate}U);
    usart_word_length_set(${uart.instance}, ${bits});
    usart_parity_config(${uart.instance}, ${parity});
    usart_stop_bit_set(${uart.instance}, ${stop});
    usart_transmit_config(${uart.instance}, USART_TRANSMIT_ENABLE);
    usart_receive_config(${uart.instance}, USART_RECEIVE_ENABLE);
    usart_enable(${uart.instance});
}
`,
    },
  ];
}

function timerFiles(r: ResolvedProject): GeneratedFile[] {
  const entries = Object.entries(r.file.peripherals ?? {}).filter(
    ([instance, cfg]) => /^(TIM|TIMER)\d+$/.test(instance) && cfg.mode === 'Enabled',
  );
  if (entries.length === 0) return [];
  const [instance, cfg] = entries[0]!;
  const params = (cfg.params ?? {}) as Record<string, unknown>;
  const prescaler = Number(params.prescaler ?? 0);
  const period = Number(params.counterPeriod ?? 999);
  const timer = /^TIMER/.test(instance) ? instance : `TIMER${Number(instance.slice(3)) - 1}`;
  const timerPin = r.pins.find((pin) => pin.signal === `${timer}_CH0`) ?? r.pins.find((pin) => new RegExp(`^${timer}_CH`).test(pin.signal ?? ''));
  const timerRemap = timer === 'TIMER3' && timerPin?.port === 'D' && [12, 13, 14, 15].includes(timerPin.index)
    ? '    rcu_periph_clock_enable(RCU_AF);\n    gpio_pin_remap_config(GPIO_TIMER3_REMAP, ENABLE);\n'
    : '';
  return [
    {
      path: 'Core/Inc/mg_timer.h',
      ownership: 'generated',
      content: `#ifndef MG_TIMER_H\n#define MG_TIMER_H\nvoid MG_${timer}_Init(void);\n#endif\n`,
    },
    {
      path: 'Core/Src/mg_timer.c',
      ownership: 'managed',
      content: `#include "gd32f10x.h"
#include "mg_timer.h"

void MG_${timer}_Init(void)
{
    timer_parameter_struct initpara;
    timer_oc_parameter_struct ocpara;
    rcu_periph_clock_enable(RCU_${timer});
${timerRemap}${timerPin ? `    rcu_periph_clock_enable(RCU_GPIO${timerPin.port});\n    gpio_init(GPIO${timerPin.port}, GPIO_MODE_AF_PP, GPIO_OSPEED_50MHZ, GPIO_PIN_${timerPin.index});\n` : ''}
    timer_struct_para_init(&initpara);
    initpara.prescaler = ${prescaler}U;
    initpara.alignedmode = TIMER_COUNTER_EDGE;
    initpara.counterdirection = TIMER_COUNTER_UP;
    initpara.period = ${period}U;
    initpara.clockdivision = TIMER_CKDIV_DIV1;
    initpara.repetitioncounter = 0U;
    timer_init(${timer}, &initpara);
    timer_channel_output_struct_para_init(&ocpara);
    ocpara.outputstate = TIMER_CCX_ENABLE;
    ocpara.ocpolarity = TIMER_OC_POLARITY_HIGH;
    timer_channel_output_config(${timer}, TIMER_CH_0, &ocpara);
    timer_channel_output_pulse_value_config(${timer}, TIMER_CH_0, 500U);
    timer_channel_output_mode_config(${timer}, TIMER_CH_0, TIMER_OC_MODE_PWM0);
    timer_auto_reload_shadow_enable(${timer});
    timer_enable(${timer});
}
`,
    },
  ];
}

function nvicFiles(r: ResolvedProject): GeneratedFile[] {
  const entries = (r.file.nvic?.core ?? []).filter((entry) => entry.enabled);
  if (entries.length === 0) return [];
  return [
    {
      path: 'Core/Inc/mg_nvic.h',
      ownership: 'generated',
      content: '#ifndef MG_NVIC_H\n#define MG_NVIC_H\nvoid MG_NVIC_Init(void);\n#endif\n',
    },
    {
      path: 'Core/Src/mg_nvic.c',
      ownership: 'managed',
      content: `#include "gd32f10x.h"
#include "mg_nvic.h"

void MG_NVIC_Init(void)
{
    nvic_priority_group_set(NVIC_PRIGROUP_PRE4_SUB0);
${entries.map((entry) => `    nvic_irq_enable(${entry.irq}, ${entry.preempt}U, ${entry.sub}U);`).join('\n')}
}
`,
    },
  ];
}

function adcFiles(r: ResolvedProject): GeneratedFile[] {
  const entries = Object.entries(r.file.peripherals ?? {}).filter(
    ([instance, cfg]) => /^ADC\d+$/.test(instance) && cfg.mode === 'Enabled',
  );
  if (entries.length === 0) return [];
  const [instance] = entries[0]!;
  const adc = instance.replace(/^ADC/, 'ADC');
  const pin = r.pins.find((candidate) => new RegExp(`^${instance}_IN\\d+$`).test(candidate.signal ?? ''))
    ?? r.pins.find((candidate) => /ADC\d*_IN/.test(candidate.signal ?? ''));
  if (!pin) return [];
  const channel = Number(pin.signal?.match(/IN(\d+)$/)?.[1] ?? pin.index ?? 0);
  return [
    {
      path: 'Core/Inc/mg_adc.h',
      ownership: 'generated',
      content: '#ifndef MG_ADC_H\n#define MG_ADC_H\nvoid MG_ADC0_Init(void);\n#endif\n',
    },
    {
      path: 'Core/Src/mg_adc.c',
      ownership: 'managed',
      content: `#include "gd32f10x.h"
#include "mg_adc.h"

void MG_ADC0_Init(void)
{
    rcu_periph_clock_enable(RCU_GPIO${pin.port});
    rcu_periph_clock_enable(RCU_${adc});
    gpio_init(GPIO${pin.port}, GPIO_MODE_AIN, 0U, GPIO_PIN_${pin.index});
    adc_deinit(${adc});
    adc_mode_config(ADC_MODE_FREE);
    adc_special_function_config(${adc}, ADC_SCAN_MODE, DISABLE);
    adc_data_alignment_config(${adc}, ADC_DATAALIGN_RIGHT);
    adc_channel_length_config(${adc}, ADC_REGULAR_CHANNEL, 1U);
    adc_regular_channel_config(${adc}, 0U, ADC_CHANNEL_${channel}, ADC_SAMPLETIME_55POINT5);
    adc_external_trigger_config(${adc}, ADC_REGULAR_CHANNEL, DISABLE);
    adc_enable(${adc});
    for (volatile uint32_t i = 0; i < 1000U; ++i) { __NOP(); }
    adc_calibration_enable(${adc});
}
`,
    },
  ];
}

function dmaFiles(r: ResolvedProject): GeneratedFile[] {
  const uartEntry = Object.entries(r.file.peripherals ?? {}).find(
    ([, cfg]) => Array.isArray(cfg.dma) && cfg.dma.length > 0,
  );
  if (!uartEntry) return [];
  const [instance, cfg] = uartEntry;
  const row = (cfg.dma as unknown as Array<Record<string, unknown>>)[0] ?? {};
  const stream = String(row.stream ?? 'DMA1 Channel5');
  const controller = /DMA2/i.test(stream) ? 'DMA1' : 'DMA0';
  const channel = Number(stream.match(/Channel\s*(\d+)/i)?.[1] ?? 5);
  return [
    {
      path: 'Core/Inc/mg_dma.h',
      ownership: 'generated',
      content: '#ifndef MG_DMA_H\n#define MG_DMA_H\nvoid MG_DMA_Init(void);\n#endif\n',
    },
    {
      path: 'Core/Src/mg_dma.c',
      ownership: 'managed',
      content: `#include "gd32f10x.h"
#include "mg_dma.h"

static uint8_t uart_rx_buffer[64];

void MG_DMA_Init(void)
{
    dma_parameter_struct dma_init_struct;
    rcu_periph_clock_enable(RCU_DMA${controller.endsWith('1') ? '1' : '0'});
    dma_deinit(${controller}, DMA_CH${channel});
    dma_struct_para_init(&dma_init_struct);
    dma_init_struct.direction = DMA_PERIPHERAL_TO_MEMORY;
    dma_init_struct.memory_addr = (uint32_t)uart_rx_buffer;
    dma_init_struct.memory_inc = DMA_MEMORY_INCREASE_ENABLE;
    dma_init_struct.memory_width = DMA_MEMORY_WIDTH_8BIT;
    dma_init_struct.number = sizeof(uart_rx_buffer);
    dma_init_struct.periph_addr = (uint32_t)&USART_DATA(${instance});
    dma_init_struct.periph_inc = DMA_PERIPH_INCREASE_DISABLE;
    dma_init_struct.periph_width = DMA_PERIPHERAL_WIDTH_8BIT;
    dma_init_struct.priority = DMA_PRIORITY_LOW;
    dma_init(${controller}, DMA_CH${channel}, &dma_init_struct);
    dma_circulation_disable(${controller}, DMA_CH${channel});
    dma_memory_to_memory_disable(${controller}, DMA_CH${channel});
    dma_channel_enable(${controller}, DMA_CH${channel});
}
`,
    },
  ];
}

function dacFiles(r: ResolvedProject): GeneratedFile[] {
  const entry = Object.entries(r.file.peripherals ?? {}).find(([name, cfg]) => /^DAC/.test(name) && cfg.mode === 'Enabled');
  if (!entry) return [];
  const pin = r.pins.find((candidate) => /DAC0?_OUT/.test(candidate.signal ?? ''));
  if (!pin) return [];
  return [
    {
      path: 'Core/Inc/mg_dac.h',
      ownership: 'generated',
      content: '#ifndef MG_DAC_H\n#define MG_DAC_H\nvoid MG_DAC_Init(void);\n#endif\n',
    },
    {
      path: 'Core/Src/mg_dac.c',
      ownership: 'managed',
      content: `#include "gd32f10x.h"
#include "mg_dac.h"

void MG_DAC_Init(void)
{
    rcu_periph_clock_enable(RCU_GPIO${pin.port});
    rcu_periph_clock_enable(RCU_DAC);
    gpio_init(GPIO${pin.port}, GPIO_MODE_AIN, 0U, GPIO_PIN_${pin.index});
    dac_deinit();
    dac_output_buffer_enable(DAC0);
    dac_trigger_disable(DAC0);
    dac_enable(DAC0);
    dac_data_set(DAC0, DAC_ALIGN_12B_R, 0U);
}
`,
    },
  ];
}

function spiFiles(r: ResolvedProject): GeneratedFile[] {
  const entry = Object.entries(r.file.peripherals ?? {}).find(([name, cfg]) => /^SPI\d+$/.test(name) && cfg.mode === 'Enabled');
  if (!entry) return [];
  const [instance] = entry;
  const spi = instance.replace(/^SPI/, 'SPI');
  const pins = ['SCK', 'MISO', 'MOSI'].map((suffix) => r.pins.find((pin) => pin.signal === `${instance}_${suffix}`));
  if (pins.some((pin) => !pin)) return [];
  return [
    { path: 'Core/Inc/mg_spi.h', ownership: 'generated', content: '#ifndef MG_SPI_H\n#define MG_SPI_H\nvoid MG_SPI0_Init(void);\n#endif\n' },
    {
      path: 'Core/Src/mg_spi.c',
      ownership: 'managed',
      content: `#include "gd32f10x.h"
#include "mg_spi.h"

void MG_SPI0_Init(void)
{
    spi_parameter_struct initpara;
${pins.map((pin) => `    rcu_periph_clock_enable(RCU_GPIO${pin!.port});\n    gpio_init(GPIO${pin!.port}, GPIO_MODE_AF_PP, GPIO_OSPEED_50MHZ, GPIO_PIN_${pin!.index});`).join('\n')}
    rcu_periph_clock_enable(RCU_${spi});
${remapLines(spi, pins)}
    spi_struct_para_init(&initpara);
    initpara.device_mode = SPI_MASTER;
    initpara.trans_mode = SPI_TRANSMODE_FULLDUPLEX;
    initpara.frame_size = SPI_FRAMESIZE_8BIT;
    initpara.nss = SPI_NSS_SOFT;
    initpara.endian = SPI_ENDIAN_MSB;
    initpara.clock_polarity_phase = SPI_CK_PL_LOW_PH_1EDGE;
    initpara.prescale = SPI_PSC_8;
    spi_init(${spi}, &initpara);
    spi_enable(${spi});
}
`,
    },
  ];
}

function watchdogFiles(r: ResolvedProject): GeneratedFile[] {
  const iwdg = r.file.peripherals?.IWDG?.mode === 'Enabled';
  const wwdg = r.file.peripherals?.WWDG?.mode === 'Enabled';
  if (!iwdg && !wwdg) return [];
  return [
    { path: 'Core/Inc/mg_wdg.h', ownership: 'generated', content: '#ifndef MG_WDG_H\n#define MG_WDG_H\nvoid MG_WDG_Init(void);\n#endif\n' },
    {
      path: 'Core/Src/mg_wdg.c',
      ownership: 'managed',
      content: `#include "gd32f10x.h"
#include "mg_wdg.h"

void MG_WDG_Init(void)
{
${iwdg ? `    fwdgt_config(625U, FWDGT_PSC_DIV64);\n    fwdgt_enable();\n` : ''}${wwdg ? `    rcu_periph_clock_enable(RCU_WWDGT);\n    wwdgt_config(127U, 80U, WWDGT_PSC_DIV8);\n    wwdgt_enable();\n` : ''}}
`,
    },
  ];
}

function i2cFiles(r: ResolvedProject): GeneratedFile[] {
  const entry = Object.entries(r.file.peripherals ?? {}).find(([name, cfg]) => /^I2C\d+$/.test(name) && cfg.mode === 'Enabled');
  if (!entry) return [];
  const [instance] = entry;
  const i2c = instance.replace(/^I2C/, 'I2C');
  const scl = r.pins.find((pin) => pin.signal === `${instance}_SCL`);
  const sda = r.pins.find((pin) => pin.signal === `${instance}_SDA`);
  if (!scl || !sda) return [];
  return [
    { path: 'Core/Inc/mg_i2c.h', ownership: 'generated', content: '#ifndef MG_I2C_H\n#define MG_I2C_H\nvoid MG_I2C0_Init(void);\n#endif\n' },
    {
      path: 'Core/Src/mg_i2c.c',
      ownership: 'managed',
      content: `#include "gd32f10x.h"
#include "mg_i2c.h"

void MG_I2C0_Init(void)
{
    rcu_periph_clock_enable(RCU_GPIO${scl.port});
    rcu_periph_clock_enable(RCU_GPIO${sda.port});
    rcu_periph_clock_enable(RCU_${i2c});
${remapLines(i2c, [scl, sda])}
    gpio_init(GPIO${scl.port}, GPIO_MODE_AF_OD, GPIO_OSPEED_50MHZ, GPIO_PIN_${scl.index});
    gpio_init(GPIO${sda.port}, GPIO_MODE_AF_OD, GPIO_OSPEED_50MHZ, GPIO_PIN_${sda.index});
    i2c_clock_config(${i2c}, 100000U, I2C_DTCY_2);
    i2c_mode_addr_config(${i2c}, I2C_I2CMODE_ENABLE, I2C_ADDFORMAT_7BITS, 0x00U);
    i2c_enable(${i2c});
}
`,
    },
  ];
}

function rtcFiles(r: ResolvedProject): GeneratedFile[] {
  if (r.file.peripherals?.RTC?.mode !== 'Enabled') return [];
  return [
    { path: 'Core/Inc/mg_rtc.h', ownership: 'generated', content: '#ifndef MG_RTC_H\n#define MG_RTC_H\nvoid MG_RTC_Init(void);\n#endif\n' },
    {
      path: 'Core/Src/mg_rtc.c',
      ownership: 'managed',
      content: `#include "gd32f10x.h"
#include "mg_rtc.h"

void MG_RTC_Init(void)
{
    rcu_periph_clock_enable(RCU_BKPI);
    rcu_periph_clock_enable(RCU_PMU);
    pmu_backup_write_enable();
    rcu_osci_on(RCU_LXTAL);
    rcu_osci_stab_wait(RCU_LXTAL);
    rcu_rtc_clock_config(RCU_RTCSRC_LXTAL);
    rcu_periph_clock_enable(RCU_RTC);
    rtc_register_sync_wait();
    rtc_configuration_mode_enter();
    rtc_prescaler_set(32767U);
    rtc_configuration_mode_exit();
}
`,
    },
  ];
}

function clockFiles(r: ResolvedProject): GeneratedFile[] {
  return [
    { path: 'Core/Inc/mg_clock.h', ownership: 'generated', content: '#ifndef MG_CLOCK_H\n#define MG_CLOCK_H\nvoid MG_Clock_Init(void);\n#endif\n' },
    {
      path: 'Core/Src/mg_clock.c',
      ownership: 'managed',
      content: `#include "gd32f10x.h"
#include "mg_clock.h"

void MG_Clock_Init(void)
{
    rcu_osci_on(RCU_HXTAL);
    rcu_osci_stab_wait(RCU_HXTAL);
    rcu_predv0_config(RCU_PREDV0_DIV2);
    rcu_pll_config(RCU_PLLSRC_HXTAL, RCU_PLL_MUL27);
    rcu_osci_on(RCU_PLL_CK);
    rcu_osci_stab_wait(RCU_PLL_CK);
    rcu_system_clock_source_config(RCU_CKSYSSRC_PLL);
    rcu_ahb_clock_config(RCU_AHB_CKSYS_DIV1);
    rcu_apb1_clock_config(RCU_APB1_CKAHB_DIV2);
    rcu_apb2_clock_config(RCU_APB2_CKAHB_DIV1);
}
`,
    },
  ];
}

function mdkProject(r: ResolvedProject, startupName: string, deviceName: string, density: string): string {
  const template = readFileSync(join(repoRoot, 'packs/st.stm32f1/templates/project/mdk.base.uvprojx'), 'utf8');
  const target = (r.file.name || 'gd32_demo').replace(/[^A-Za-z0-9_]/g, '_');
  const include = '.\\Core\\Inc;.\\Drivers\\GD32F10x\\Include;.\\Drivers\\GD32F10x\\Firmware\\inc;.\\Drivers\\CMSIS\\Include';
  const groups = `      <Groups>
        <Group><GroupName>Application</GroupName><Files>
          <File><FileName>main.c</FileName><FileType>1</FileType><FilePath>.\\Core\\Src\\main.c</FilePath></File>
          <File><FileName>system_gd32f10x.c</FileName><FileType>1</FileType><FilePath>.\\Drivers\\GD32F10x\\Source\\system_gd32f10x.c</FilePath></File>
          <File><FileName>${startupName}</FileName><FileType>2</FileType><FilePath>.\\${startupName}</FilePath></File>
        </Files></Group>
        <Group><GroupName>GD32</GroupName><Files>
          <File><FileName>gd32f10x_gpio.c</FileName><FileType>1</FileType><FilePath>.\\Drivers\\GD32F10x\\Firmware\\src\\gd32f10x_gpio.c</FilePath></File>
          <File><FileName>gd32f10x_rcu.c</FileName><FileType>1</FileType><FilePath>.\\Drivers\\GD32F10x\\Firmware\\src\\gd32f10x_rcu.c</FilePath></File>
          <File><FileName>gd32f10x_misc.c</FileName><FileType>1</FileType><FilePath>.\\Drivers\\GD32F10x\\Firmware\\src\\gd32f10x_misc.c</FilePath></File>
          <File><FileName>gd32f10x_usart.c</FileName><FileType>1</FileType><FilePath>.\\Drivers\\GD32F10x\\Firmware\\src\\gd32f10x_usart.c</FilePath></File>
          <File><FileName>gd32f10x_timer.c</FileName><FileType>1</FileType><FilePath>.\\Drivers\\GD32F10x\\Firmware\\src\\gd32f10x_timer.c</FilePath></File>
          <File><FileName>mg_timer.c</FileName><FileType>1</FileType><FilePath>.\\Core\\Src\\mg_timer.c</FilePath></File>
          <File><FileName>mg_uart.c</FileName><FileType>1</FileType><FilePath>.\\Core\\Src\\mg_uart.c</FilePath></File>
          <File><FileName>mg_gpio.c</FileName><FileType>1</FileType><FilePath>.\\Core\\Src\\mg_gpio.c</FilePath></File>
          <File><FileName>mg_nvic.c</FileName><FileType>1</FileType><FilePath>.\\Core\\Src\\mg_nvic.c</FilePath></File>
          <File><FileName>gd32f10x_adc.c</FileName><FileType>1</FileType><FilePath>.\\Drivers\\GD32F10x\\Firmware\\src\\gd32f10x_adc.c</FilePath></File>
          <File><FileName>mg_adc.c</FileName><FileType>1</FileType><FilePath>.\\Core\\Src\\mg_adc.c</FilePath></File>
          <File><FileName>gd32f10x_dma.c</FileName><FileType>1</FileType><FilePath>.\\Drivers\\GD32F10x\\Firmware\\src\\gd32f10x_dma.c</FilePath></File>
          <File><FileName>mg_dma.c</FileName><FileType>1</FileType><FilePath>.\\Core\\Src\\mg_dma.c</FilePath></File>
          <File><FileName>gd32f10x_dac.c</FileName><FileType>1</FileType><FilePath>.\\Drivers\\GD32F10x\\Firmware\\src\\gd32f10x_dac.c</FilePath></File>
          <File><FileName>mg_dac.c</FileName><FileType>1</FileType><FilePath>.\\Core\\Src\\mg_dac.c</FilePath></File>
          <File><FileName>gd32f10x_spi.c</FileName><FileType>1</FileType><FilePath>.\\Drivers\\GD32F10x\\Firmware\\src\\gd32f10x_spi.c</FilePath></File>
          <File><FileName>mg_spi.c</FileName><FileType>1</FileType><FilePath>.\\Core\\Src\\mg_spi.c</FilePath></File>
          <File><FileName>gd32f10x_fwdgt.c</FileName><FileType>1</FileType><FilePath>.\\Drivers\\GD32F10x\\Firmware\\src\\gd32f10x_fwdgt.c</FilePath></File>
          <File><FileName>gd32f10x_wwdgt.c</FileName><FileType>1</FileType><FilePath>.\\Drivers\\GD32F10x\\Firmware\\src\\gd32f10x_wwdgt.c</FilePath></File>
          <File><FileName>mg_wdg.c</FileName><FileType>1</FileType><FilePath>.\\Core\\Src\\mg_wdg.c</FilePath></File>
          <File><FileName>gd32f10x_i2c.c</FileName><FileType>1</FileType><FilePath>.\\Drivers\\GD32F10x\\Firmware\\src\\gd32f10x_i2c.c</FilePath></File>
          <File><FileName>mg_i2c.c</FileName><FileType>1</FileType><FilePath>.\\Core\\Src\\mg_i2c.c</FilePath></File>
          <File><FileName>gd32f10x_rtc.c</FileName><FileType>1</FileType><FilePath>.\\Drivers\\GD32F10x\\Firmware\\src\\gd32f10x_rtc.c</FilePath></File>
          <File><FileName>gd32f10x_pmu.c</FileName><FileType>1</FileType><FilePath>.\\Drivers\\GD32F10x\\Firmware\\src\\gd32f10x_pmu.c</FilePath></File>
          <File><FileName>mg_rtc.c</FileName><FileType>1</FileType><FilePath>.\\Core\\Src\\mg_rtc.c</FilePath></File>
          <File><FileName>mg_clock.c</FileName><FileType>1</FileType><FilePath>.\\Core\\Src\\mg_clock.c</FilePath></File>
        </Files></Group>
      </Groups>`;
  return template
    .replace('<TargetName>Target 1</TargetName>', `<TargetName>${target}</TargetName>`)
    .replace('<Device>STM32F103C8</Device>', `<Device>${deviceName}</Device>`)
    .replace('<Vendor>STMicroelectronics</Vendor>', '<Vendor>GigaDevice</Vendor>')
    .replace('<PackID>Keil.STM32F1xx_DFP.2.2.0</PackID>', '<PackID>GigaDevice.GD32F10x_DFP.2.0.2</PackID>')
    .replace('<PackURL>http://www.keil.com/pack/</PackURL>', '<PackURL>https://www.keil.com/pack/</PackURL>')
    .replace(/<RegisterFile>[^<]*<\/RegisterFile>/, '<RegisterFile>Device\\Include\\gd32f10x.h</RegisterFile>')
    .replace(/<SFDFile>[^<]*<\/SFDFile>/, '<SFDFile>SVD\\GD32F10x\\GD32F10x_MD.svd</SFDFile>')
    .replace('<OutputName>Project</OutputName>', `<OutputName>${target}</OutputName>`)
    .replace('<Define>USE_STDPERIPH_DRIVER</Define>', `<Define>USE_STDPERIPH_DRIVER,${density}</Define>`)
    .replace(/<IncludePath>[^<]*<\/IncludePath>/g, `<IncludePath>${include}</IncludePath>`)
    .replace(/\s*<Groups>[\s\S]*?<\/Groups>/, `\n${groups}`);
}

export function renderGd32Project(r: ResolvedProject): GeneratedFile[] {
  const target = (r.file.name || 'mgcode_gd32').replace(/[^A-Za-z0-9_]/g, '_');
  const startupName = startupForF1(r);
  const deviceName = (r.device?.id ?? 'GD32F103C8').split('/').pop() ?? 'GD32F103C8';
  const linkerName = `${deviceName}_FLASH.ld`;
  const linker = linkerForF1(r);
  const density = (r.device?.memory?.flash ?? 64 * 1024) > 512 * 1024 ? 'GD32F10X_XD' : (r.device?.memory?.flash ?? 64 * 1024) > 128 * 1024 ? 'GD32F10X_HD' : 'GD32F10X_MD';
  const common: GeneratedFile[] = [
    { path: 'Core/Inc/main.h', ownership: 'managed', content: mainHeader(r) },
    { path: 'Core/Src/main.c', ownership: 'managed', content: mainSource(r) },
    { path: 'Core/Inc/gd32f10x_libopt.h', ownership: 'generated', content: '#include "gd32f10x_gpio.h"\n#include "gd32f10x_rcu.h"\n#include "gd32f10x_misc.h"\n#include "gd32f10x_usart.h"\n#include "gd32f10x_timer.h"\n#include "gd32f10x_adc.h"\n#include "gd32f10x_dma.h"\n#include "gd32f10x_dac.h"\n#include "gd32f10x_spi.h"\n#include "gd32f10x_fwdgt.h"\n#include "gd32f10x_wwdgt.h"\n#include "gd32f10x_i2c.h"\n#include "gd32f10x_rtc.h"\n#include "gd32f10x_pmu.h"\n' },
    ...uartFiles(r),
    ...timerFiles(r),
    ...nvicFiles(r),
    ...adcFiles(r),
    ...dmaFiles(r),
    ...dacFiles(r),
    ...spiFiles(r),
    ...watchdogFiles(r),
    ...i2cFiles(r),
    ...rtcFiles(r),
    ...clockFiles(r),
    ...gpioFiles(r),
  ];
  const present = new Set(common.map((file) => file.path));
  for (const name of ['uart','timer','nvic','adc','dma','dac','spi','wdg','i2c','rtc','clock']) {
    if (!present.has(`Core/Src/mg_${name}.c`)) {
      common.push({ path: `Core/Src/mg_${name}.c`, ownership: 'generated', content: `void MG_${name.toUpperCase()}_Init(void) {}\n` });
    }
  }
  const generated = new Set(common.map((file) => file.path));
  const moduleDrivers: Record<string, string[]> = {
    uart: ['gd32f10x_usart.c'], timer: ['gd32f10x_timer.c'], nvic: [], adc: ['gd32f10x_adc.c'],
    dma: ['gd32f10x_dma.c'], dac: ['gd32f10x_dac.c'], spi: ['gd32f10x_spi.c'],
    wdg: ['gd32f10x_fwdgt.c', 'gd32f10x_wwdgt.c'], i2c: ['gd32f10x_i2c.c'],
    rtc: ['gd32f10x_rtc.c', 'gd32f10x_pmu.c'],
  };
  const sourceList = [
    'Core/Src/main.c', `Core/Src/${startupName}`, 'Drivers/GD32F10x/Source/system_gd32f10x.c',
    'Core/Src/mg_gpio.c',
    'Drivers/GD32F10x/Firmware/src/gd32f10x_gpio.c',
    'Drivers/GD32F10x/Firmware/src/gd32f10x_rcu.c',
    'Drivers/GD32F10x/Firmware/src/gd32f10x_misc.c',
    ...Object.entries(moduleDrivers).filter(([name]) => generated.has(`Core/Src/mg_${name}.c`)).flatMap(([name, drivers]) => [
      ...drivers.map((driver) => `Drivers/GD32F10x/Firmware/src/${driver}`),
      `Core/Src/mg_${name}.c`,
    ]),
    ...(generated.has('Core/Src/mg_clock.c') ? ['Core/Src/mg_clock.c'] : []),
  ].join('\n  ');

  if (r.file.toolchain.id === 'mdk') {
    return [
      ...common,
      { path: 'Project.uvprojx', ownership: 'managed', content: mdkProject(r, startupName, deviceName, density) },
    ];
  }
  return [
    ...common,
    { path: `Core/Src/${startupName}`, ownership: 'generated', content: STARTUP },
    { path: linkerName, ownership: 'generated', content: linker },
    { path: 'cmake/arm-none-eabi.cmake', ownership: 'generated', content: 'set(CMAKE_SYSTEM_NAME Generic)\nset(CMAKE_C_COMPILER arm-none-eabi-gcc)\nset(CMAKE_ASM_COMPILER arm-none-eabi-gcc)\nset(CMAKE_TRY_COMPILE_TARGET_TYPE STATIC_LIBRARY)\n' },
    {
      path: 'CMakeLists.txt',
      ownership: 'managed',
      content: `cmake_minimum_required(VERSION 3.20)
set(CMAKE_SYSTEM_NAME Generic)
set(CMAKE_C_COMPILER arm-none-eabi-gcc)
set(CMAKE_ASM_COMPILER arm-none-eabi-gcc)
set(CMAKE_TRY_COMPILE_TARGET_TYPE STATIC_LIBRARY)
project(${target} C ASM)
set(CMAKE_C_STANDARD 11)
set(CMAKE_C_FLAGS "-mcpu=cortex-m3 -mthumb -O2 -ffunction-sections -fdata-sections -D${density} -DUSE_STDPERIPH_DRIVER")
set(CMAKE_ASM_FLAGS "-mcpu=cortex-m3 -mthumb")
include_directories(Core/Inc Drivers/GD32F10x/Include Drivers/GD32F10x/Firmware/inc Drivers/CMSIS/Include)
add_executable(${target}
  ${sourceList})
target_link_options(${target} PRIVATE -T\${CMAKE_SOURCE_DIR}/${linkerName} -specs=nosys.specs -specs=nano.specs -Wl,--gc-sections -mcpu=cortex-m3 -mthumb)
set_target_properties(${target} PROPERTIES OUTPUT_NAME "${r.file.name}" SUFFIX ".elf")
`,
    },
  ];
}

export function planGd32SdkFiles(r: ResolvedProject): VendorFile[] {
  const sdk = r.file.sdk.path ?? '';
  if (!sdk) return [];
  const pairs: Array<[string, string]> = [
    ['Device/Include/gd32f10x.h', 'Drivers/GD32F10x/Include/gd32f10x.h'],
    ['Device/Include/system_gd32f10x.h', 'Drivers/GD32F10x/Include/system_gd32f10x.h'],
    ['Device/Source/system_gd32f10x.c', 'Drivers/GD32F10x/Source/system_gd32f10x.c'],
    ['Device/Firmware/Peripherals/inc/gd32f10x_gpio.h', 'Drivers/GD32F10x/Firmware/inc/gd32f10x_gpio.h'],
    ['Device/Firmware/Peripherals/inc/gd32f10x_rcu.h', 'Drivers/GD32F10x/Firmware/inc/gd32f10x_rcu.h'],
    ['Device/Firmware/Peripherals/inc/gd32f10x_misc.h', 'Drivers/GD32F10x/Firmware/inc/gd32f10x_misc.h'],
    ['Device/Firmware/Peripherals/src/gd32f10x_gpio.c', 'Drivers/GD32F10x/Firmware/src/gd32f10x_gpio.c'],
    ['Device/Firmware/Peripherals/src/gd32f10x_rcu.c', 'Drivers/GD32F10x/Firmware/src/gd32f10x_rcu.c'],
    ['Device/Firmware/Peripherals/inc/gd32f10x_usart.h', 'Drivers/GD32F10x/Firmware/inc/gd32f10x_usart.h'],
    ['Device/Firmware/Peripherals/inc/gd32f10x_timer.h', 'Drivers/GD32F10x/Firmware/inc/gd32f10x_timer.h'],
    ['Device/Firmware/Peripherals/src/gd32f10x_usart.c', 'Drivers/GD32F10x/Firmware/src/gd32f10x_usart.c'],
    ['Device/Firmware/Peripherals/src/gd32f10x_timer.c', 'Drivers/GD32F10x/Firmware/src/gd32f10x_timer.c'],
    ['Device/Firmware/Peripherals/inc/gd32f10x_adc.h', 'Drivers/GD32F10x/Firmware/inc/gd32f10x_adc.h'],
    ['Device/Firmware/Peripherals/inc/gd32f10x_dma.h', 'Drivers/GD32F10x/Firmware/inc/gd32f10x_dma.h'],
    ['Device/Firmware/Peripherals/src/gd32f10x_adc.c', 'Drivers/GD32F10x/Firmware/src/gd32f10x_adc.c'],
    ['Device/Firmware/Peripherals/inc/gd32f10x_dac.h', 'Drivers/GD32F10x/Firmware/inc/gd32f10x_dac.h'],
    ['Device/Firmware/Peripherals/inc/gd32f10x_spi.h', 'Drivers/GD32F10x/Firmware/inc/gd32f10x_spi.h'],
    ['Device/Firmware/Peripherals/inc/gd32f10x_fwdgt.h', 'Drivers/GD32F10x/Firmware/inc/gd32f10x_fwdgt.h'],
    ['Device/Firmware/Peripherals/inc/gd32f10x_wwdgt.h', 'Drivers/GD32F10x/Firmware/inc/gd32f10x_wwdgt.h'],
    ['Device/Firmware/Peripherals/src/gd32f10x_fwdgt.c', 'Drivers/GD32F10x/Firmware/src/gd32f10x_fwdgt.c'],
    ['Device/Firmware/Peripherals/inc/gd32f10x_i2c.h', 'Drivers/GD32F10x/Firmware/inc/gd32f10x_i2c.h'],
    ['Device/Firmware/Peripherals/inc/gd32f10x_rtc.h', 'Drivers/GD32F10x/Firmware/inc/gd32f10x_rtc.h'],
    ['Device/Firmware/Peripherals/inc/gd32f10x_pmu.h', 'Drivers/GD32F10x/Firmware/inc/gd32f10x_pmu.h'],
    ['Device/Firmware/Peripherals/src/gd32f10x_rtc.c', 'Drivers/GD32F10x/Firmware/src/gd32f10x_rtc.c'],
    ['Device/Firmware/Peripherals/src/gd32f10x_pmu.c', 'Drivers/GD32F10x/Firmware/src/gd32f10x_pmu.c'],
    ['Device/Firmware/Peripherals/src/gd32f10x_i2c.c', 'Drivers/GD32F10x/Firmware/src/gd32f10x_i2c.c'],
    ['Device/Firmware/Peripherals/src/gd32f10x_wwdgt.c', 'Drivers/GD32F10x/Firmware/src/gd32f10x_wwdgt.c'],
    ['Device/Firmware/Peripherals/src/gd32f10x_spi.c', 'Drivers/GD32F10x/Firmware/src/gd32f10x_spi.c'],
    ['Device/Firmware/Peripherals/src/gd32f10x_dac.c', 'Drivers/GD32F10x/Firmware/src/gd32f10x_dac.c'],
    ['Device/Firmware/Peripherals/src/gd32f10x_dma.c', 'Drivers/GD32F10x/Firmware/src/gd32f10x_dma.c'],
    ['Device/Firmware/Peripherals/src/gd32f10x_misc.c', 'Drivers/GD32F10x/Firmware/src/gd32f10x_misc.c'],
    ['Device/Source/ARM/startup_gd32f10x_md.s', 'startup_gd32f10x_md.s'],
    ['Device/Source/ARM/startup_gd32f10x_hd.s', 'startup_gd32f10x_hd.s'],
    ['Device/Source/ARM/startup_gd32f10x_xd.s', 'startup_gd32f10x_xd.s'],
    ['Device/Source/ARM/startup_gd32f10x_cl.s', 'startup_gd32f10x_cl.s'],
  ];
  const cmsis = `${repoRoot}/packages/st.spl.f1/Libraries/CMSIS/Include`;
  pairs.push(
    [`${cmsis}/core_cm3.h`, 'Drivers/CMSIS/Include/core_cm3.h'],
    [`${cmsis}/core_cmFunc.h`, 'Drivers/CMSIS/Include/core_cmFunc.h'],
    [`${cmsis}/core_cmInstr.h`, 'Drivers/CMSIS/Include/core_cmInstr.h'],
    [`${cmsis}/core_cm4.h`, 'Drivers/CMSIS/Include/core_cm4.h'],
  );
  return pairs.map(([from, path]) => ({ path, from: isAbsolute(from) ? from : `${sdk}/${from}` }));
}

registerCodegenBackend({
  id: 'gd32-spl',
  render: renderGd32Project,
  vendorFiles: planGd32SdkFiles,
});
