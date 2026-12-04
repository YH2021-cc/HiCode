import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ResolvedProject } from '../core/types.js';
import type { GeneratedFile } from './generate.js';
import { GenerateError } from './generate.js';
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
  if (chip.includes('STM32F070xB')) return 'STM32F070xB';
  if (chip.includes('STM32F070x6')) return 'STM32F070x6';
  if (chip.includes('STM32F070')) return 'STM32F070x6';
  if (chip.includes('STM32F031') || chip.includes('STM32F038')) return 'STM32F031';
  if (chip.includes('STM32F042') || chip.includes('STM32F048')) return 'STM32F042';
  if (chip.includes('STM32F051') || chip.includes('STM32F058')) return 'STM32F051';
  if (chip.includes('STM32F091') || chip.includes('STM32F098')) return 'STM32F091';
  if (chip.includes('STM32F071') || chip.includes('STM32F072') || chip.includes('STM32F078')) return 'STM32F072';
  return 'STM32F051';
}

function hz(value: number): string {
  return `${(value / 1_000_000).toFixed(value % 1_000_000 === 0 ? 0 : 2)} MHz`;
}

function pinsOf(r: ResolvedProject, instance: string) {
  return r.pins.filter((pin) => pin.signal.startsWith(`${instance}_`));
}

function afFor(signal: string, instance: string): number {
  // F0 alternate functions are numeric. These are the common STM32F0 mappings.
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

function gpioPins(r: ResolvedProject) {
  return r.pins.filter((pin) => /^GPIO_(Output|Input|Analog)$/.test(pin.signal));
}

function renderMain(r: ResolvedProject, calls: string[], includes: string[]): string {
  return `/* MGCODE generated STM32F0 application */
#include "stm32f0xx.h"
#include "main.h"
#include "mg_system_config.h"
${includes.map((name) => `#include "${name}"\n`).join('')}${calls.includes('MG_NVIC_Init') ? 'void MG_NVIC_Init(void);\n' : ''}
int main(void)
{
    MG_System_Init();
${calls.map((name) => `    ${name}();\n`).join('')}
    while (1)
    {
        for (volatile uint32_t i = 0; i < 500000U; ++i) { __NOP(); }
    }
}
`;
}

function renderConfig(r: ResolvedProject): string {
  const source = r.clock.source;
  if (source === 'HSI48') return renderHsi48Config(r);
  const pll = Math.max(2, Math.min(16, Math.round(r.clock.pll.n)));
  const ahb = r.clock.ahbDiv;
  const apb1 = r.clock.apb1Div;
  const apb2 = r.clock.apb2Div;
  const latency = r.clock.flashLatency;
  const lse = r.file.clocks?.sources?.LSE?.enabled === true;
  const adcDiv = r.clock.adcDiv ?? 4;
  const usb = r.clock.usbHz !== null && r.clock.usbHz !== undefined;
  const usbSource = r.clock.usbSource ?? 'pll';
  const rtc = r.clock.rtcHz !== undefined;
  return `/* MGCODE generated STM32F0 clock tree */
#include "stm32f0xx.h"
#include "stm32f0xx_misc.h"
#include "stm32f0xx_flash.h"
#include "mg_system_config.h"

void MG_System_Init(void)
{
    RCC_DeInit();
${source === 'HSI' ? `    RCC_HSICmd(ENABLE);
    while (RCC_GetFlagStatus(RCC_FLAG_HSIRDY) == RESET) { }
    RCC_PLLConfig(RCC_PLLSource_HSI_Div2, RCC_PLLMul_${pll});` : `    RCC_HSEConfig(RCC_HSE_ON);
    if (RCC_WaitForHSEStartUp() != SUCCESS) { while (1) { } }
    RCC_PLLConfig(RCC_PLLSource_HSE, RCC_PLLMul_${pll});`}
    RCC_PLLCmd(ENABLE);
    while (RCC_GetFlagStatus(RCC_FLAG_PLLRDY) == RESET) { }
    FLASH_SetLatency(FLASH_Latency_${latency});
    FLASH_PrefetchBufferCmd(ENABLE);
    RCC_ADCCLKConfig(RCC_ADCCLK_PCLK_Div${adcDiv});
${usb ? `    RCC_USBCLKConfig(${usbSource === 'hsi48' ? 'RCC_USBCLK_HSI48' : 'RCC_USBCLK_PLLCLK'});\n` : ''}${lse ? '    RCC_LSEConfig(RCC_LSE_ON);\n    while (RCC_GetFlagStatus(RCC_FLAG_LSERDY) == RESET) { }\n' : '    RCC_LSICmd(ENABLE);\n    while (RCC_GetFlagStatus(RCC_FLAG_LSIRDY) == RESET) { }\n'}    RCC_RTCCLKConfig(${lse ? 'RCC_RTCCLKSource_LSE' : 'RCC_RTCCLKSource_LSI'});
    RCC_RTCCLKCmd(ENABLE);
    RCC_HCLKConfig(RCC_SYSCLK_Div${ahb});
    RCC_PCLKConfig(RCC_HCLK_Div${apb1});
    RCC_SYSCLKConfig(RCC_SYSCLKSource_PLLCLK);
    while (RCC_GetSYSCLKSource() != 0x08U) { }
    SystemCoreClockUpdate();
}
`;
}

function renderHsi48Config(r: ResolvedProject): string {
  const adcDiv = r.clock.adcDiv ?? 4;
  return `#include "stm32f0xx.h"
#include "stm32f0xx_misc.h"
#include "stm32f0xx_flash.h"
#include "stm32f0xx_pwr.h"
#include "mg_system_config.h"

void MG_System_Init(void)
{
    RCC_DeInit();
    RCC_HSI48Cmd(ENABLE);
    while (RCC_GetFlagStatus(RCC_FLAG_HSI48RDY) == RESET) { }
    RCC_HCLKConfig(RCC_SYSCLK_Div${r.clock.ahbDiv});
    RCC_PCLKConfig(RCC_HCLK_Div${r.clock.apb1Div});
    RCC_ADCCLKConfig(RCC_ADCCLK_PCLK_Div${adcDiv});
    RCC_USBCLKConfig(RCC_USBCLK_HSI48);
    RCC_SYSCLKConfig(RCC_SYSCLKSource_HSI48);
    while (RCC_GetSYSCLKSource() != 0x04U) { }
    FLASH_SetLatency(FLASH_Latency_${r.clock.flashLatency});
    FLASH_PrefetchBufferCmd(ENABLE);
    RCC_RTCCLKConfig(RCC_RTCCLKSource_LSI);
    RCC_RTCCLKCmd(ENABLE);
    SystemCoreClockUpdate();
}
`;
}

function renderGpio(r: ResolvedProject): string {
  const pins = gpioPins(r);
  const ports = [...new Set(pins.map((pin) => pin.port))];
  const lines = pins.map((pin) => {
    const output = pin.signal === 'GPIO_Output';
    const mode = output ? 'GPIO_Mode_OUT' : pin.signal === 'GPIO_Analog' ? 'GPIO_Mode_AN' : 'GPIO_Mode_IN';
    return `    GPIO_InitStructure.GPIO_Pin = GPIO_Pin_${pin.index};
    GPIO_InitStructure.GPIO_Mode = ${mode};
    GPIO_InitStructure.GPIO_OType = GPIO_OType_PP;
    GPIO_InitStructure.GPIO_PuPd = GPIO_PuPd_NOPULL;
    GPIO_InitStructure.GPIO_Speed = GPIO_Speed_Level_2;
    GPIO_Init(GPIO${pin.port}, &GPIO_InitStructure);`;
  }).join('\n');
  return `#include "stm32f0xx.h"
#include "mg_gpio.h"

void MG_GPIO_Init(void)
{
    GPIO_InitTypeDef GPIO_InitStructure;
${ports.map((port) => `    RCC_AHBPeriphClockCmd(RCC_AHBPeriph_GPIO${port}, ENABLE);`).join('\n')}
    GPIO_StructInit(&GPIO_InitStructure);
${lines}
}
`;
}

function renderGpioHeader(): string {
  return `#ifndef MG_GPIO_H
#define MG_GPIO_H
void MG_GPIO_Init(void);
#endif
`;
}

function renderUart(r: ResolvedProject): string {
  const u = r.uarts[0];
  if (!u) throw new GenerateError('F0 UART 未找到');
  const pins = pinsOf(r, u.instance);
  const ports = [...new Set(pins.map((pin) => pin.port))];
  const rx = pins.find((pin) => /_RX$/.test(pin.signal));
  const gpio = pins.map((pin) => `    GPIO_InitStructure.GPIO_Pin = GPIO_Pin_${pin.index};
    GPIO_InitStructure.GPIO_Mode = GPIO_Mode_AF;
    GPIO_InitStructure.GPIO_OType = GPIO_OType_PP;
    GPIO_InitStructure.GPIO_PuPd = ${rx?.index === pin.index ? 'GPIO_PuPd_UP' : 'GPIO_PuPd_NOPULL'};
    GPIO_InitStructure.GPIO_Speed = GPIO_Speed_Level_2;
    GPIO_Init(GPIO${pin.port}, &GPIO_InitStructure);
    GPIO_PinAFConfig(GPIO${pin.port}, GPIO_PinSource${pin.index}, GPIO_AF_${afFor(pin.signal, u.instance)});`).join('\n');
  return `#include "stm32f0xx.h"
#include "mg_uart.h"

void MG_UART1_Init(void)
{
    GPIO_InitTypeDef GPIO_InitStructure;
    USART_InitTypeDef USART_InitStructure;
${ports.map((port) => `    RCC_AHBPeriphClockCmd(RCC_AHBPeriph_GPIO${port}, ENABLE);`).join('\n')}
    ${u.bus === 'APB2' ? 'RCC_APB2PeriphClockCmd' : 'RCC_APB1PeriphClockCmd'}(RCC_${u.bus}Periph_${u.instance}, ENABLE);
    GPIO_StructInit(&GPIO_InitStructure);
${gpio}
    USART_StructInit(&USART_InitStructure);
    USART_InitStructure.USART_BaudRate = ${u.baudRate}U;
    USART_InitStructure.USART_WordLength = ${u.wordLength === '9b' ? 'USART_WordLength_9b' : 'USART_WordLength_8b'};
    USART_InitStructure.USART_StopBits = ${u.stopBits === '2' ? 'USART_StopBits_2' : 'USART_StopBits_1'};
    USART_InitStructure.USART_Parity = ${u.parity === 'even' ? 'USART_Parity_Even' : u.parity === 'odd' ? 'USART_Parity_Odd' : 'USART_Parity_No'};
    USART_InitStructure.USART_HardwareFlowControl = USART_HardwareFlowControl_None;
    USART_InitStructure.USART_Mode = USART_Mode_Rx | USART_Mode_Tx;
    USART_Init(${u.instance}, &USART_InitStructure);
    USART_Cmd(${u.instance}, ENABLE);
}
`;
}

function renderUartHeader(): string {
  return `#ifndef MG_UART_H
#define MG_UART_H
void MG_UART1_Init(void);
#endif
`;
}

function renderCMake(r: ResolvedProject, sources: string[], uarts: boolean, gpio: boolean): string {
  const sdk = (r.file.sdk.path ?? '').replaceAll('\\', '/');
  const startup = r.file.toolchain.id === 'mdk' ? 'startup_stm32f0xx.s' : 'startup_stm32f0xx.s';
  return `cmake_minimum_required(VERSION 3.22)
include(\${CMAKE_CURRENT_SOURCE_DIR}/cmake/arm-none-eabi.cmake)
project(${r.file.name || 'stm32f0_project'} C ASM)
set(CMAKE_C_STANDARD 11)
set(SPL "${sdk}/Libraries/STM32F0xx_StdPeriph_Driver")
set(CMSIS "${sdk}/Libraries/CMSIS")
file(GLOB CORE_SOURCES CONFIGURE_DEPENDS "\${CMAKE_CURRENT_SOURCE_DIR}/Core/Src/*.c")
file(GLOB SPL_SOURCES CONFIGURE_DEPENDS "\${SPL}/src/*.c")
add_executable(\${PROJECT_NAME}
    \${CORE_SOURCES}
    \${CMSIS}/Device/ST/STM32F0xx/Source/Templates/system_stm32f0xx.c
    ${startup}
    \${SPL_SOURCES}
)
target_include_directories(\${PROJECT_NAME} PRIVATE
    Core/Inc
    \${CMSIS}/Include
    \${CMSIS}/Device/ST/STM32F0xx/Include
    \${SPL}/inc
)
target_compile_definitions(\${PROJECT_NAME} PRIVATE USE_STDPERIPH_DRIVER ${f0DeviceMacro(r.device.id)} HSE_VALUE=${r.clock.inputHz}UL)
target_compile_options(\${PROJECT_NAME} PRIVATE -mcpu=cortex-m0 -mthumb -Wall -Wextra -O0 -g3 -ffunction-sections -fdata-sections)
target_link_options(\${PROJECT_NAME} PRIVATE -mcpu=cortex-m0 -mthumb -T\${CMAKE_CURRENT_SOURCE_DIR}/${r.file.name || 'stm32f0'}_FLASH.ld -specs=nano.specs -specs=nosys.specs -Wl,--gc-sections)
`;
}

function renderLinker(r: ResolvedProject): string {
  const flash = Math.round(r.device.memory.flash / 1024);
  const ram = Math.round(r.device.memory.ram / 1024);
  const stackTop = (0x20000000 + r.device.memory.ram).toString(16).toUpperCase();
  return `/* MGCODE generated STM32F0 linker script */
ENTRY(Reset_Handler)
MEMORY
{
  FLASH (rx) : ORIGIN = 0x08000000, LENGTH = ${flash}K
  RAM (rwx)  : ORIGIN = 0x20000000, LENGTH = ${ram}K
}
_estack = 0x${stackTop};
_Min_Heap_Size = 0x200;
_Min_Stack_Size = 0x400;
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

function renderMdk(r: ResolvedProject, uarts: boolean, gpio: boolean, extraSources: string[] = []): string {
  const base = join(r.templatesRoot, 'project/mdk.base.uvprojx');
  if (!existsSync(base)) throw new GenerateError('F0 MDK 模板不存在');
  let xml = readFileSync(base, 'utf8');
  const sdk = (r.file.sdk.path ?? '').replaceAll('\\', '/');
  const spl = existsSync(join(sdk, 'Libraries/STM32F0xx_StdPeriph_Driver/src'))
    ? readdirSync(join(sdk, 'Libraries/STM32F0xx_StdPeriph_Driver/src')).filter((name) => name.endsWith('.c')).map((name) => `..\\Drivers\\STM32F0xx_StdPeriph_Driver\\src\\${name}`)
    : [];
  const files = [
    '..\\Core\\Src\\main.c',
    '..\\Core\\Src\\mg_system_config.c',
    ...(gpio ? ['..\\Core\\Src\\mg_gpio.c'] : []),
    ...(uarts ? ['..\\Core\\Src\\mg_uart.c'] : []),
    ...extraSources.map((path) => `..\\${path.replaceAll('/', '\\')}`),
    '..\\Drivers\\CMSIS\\Device\\ST\\STM32F0xx\\Source\\Templates\\system_stm32f0xx.c',
    '..\\startup_stm32f0xx.s',
    ...spl,
  ];
  const groups = `<Groups>
        <Group><GroupName>Core</GroupName><Files>${files.map((path) => `<File><FileName>${path.split('\\').pop()}</FileName><FileType>1</FileType><FilePath>${path}</FilePath></File>`).join('')}</Files></Group>
      </Groups>`;
  xml = xml.replace(/<Device>[\s\S]*?<\/Device>/, `<Device>${r.device.id.split('/')[1]}</Device>`)
    .replace(/<PackID>[\s\S]*?<\/PackID>/, '<PackID>Keil.STM32F0xx_DFP.1.0.1</PackID>')
    .replace(/<Define>[\s\S]*?<\/Define>/g, `<Define>USE_STDPERIPH_DRIVER,${f0DeviceMacro(r.device.id)}</Define>`)
    .replace(/<Cpu>[\s\S]*?<\/Cpu>/, `<Cpu>IRAM(0x20000000,${Math.round(r.device.memory.ram / 1024)}) IROM(0x08000000,${Math.round(r.device.memory.flash / 1024)}) CPUTYPE("Cortex-M0") CLOCK(8000000) ELITTLE</Cpu>`)
    .replace(/<OutputName>[\s\S]*?<\/OutputName>/, `<OutputName>${r.file.name || 'stm32f0_project'}</OutputName>`)
    .replace(/<OutputDirectory>[\s\S]*?<\/OutputDirectory>/, '<OutputDirectory>..\\build\\</OutputDirectory>')
    .replace(/<ListingPath>[\s\S]*?<\/ListingPath>/, '<ListingPath>..\\build\\</ListingPath>')
    .replace(/<FlashDriverDll>[\s\S]*?<\/FlashDriverDll>/, '<FlashDriverDll></FlashDriverDll>')
    .replace(/<RegisterFile>[\s\S]*?<\/RegisterFile>/, '<RegisterFile>..\\Drivers\\CMSIS\\Device\\ST\\STM32F0xx\\Include\\stm32f0xx.h</RegisterFile>')
    .replace(/<IncludePath>[\s\S]*?<\/IncludePath>/g, '<IncludePath>..\\Core\\Inc;..\\Drivers\\CMSIS\\Include;..\\Drivers\\CMSIS\\Device\\ST\\STM32F0xx\\Include;..\\Drivers\\STM32F0xx_StdPeriph_Driver\\inc</IncludePath>')
    .replace(/<Groups>[\s\S]*?<\/Groups>/, groups);
  return xml;
}

function f0Peripherals(r: ResolvedProject): { files: GeneratedFile[]; calls: string[]; includes: string[] } {
  const files: GeneratedFile[] = [];
  const calls: string[] = [];
  const includes: string[] = [];
  const add = (name: string, source: string, header: string, call: string) => {
    files.push({ path: `Core/Inc/${header}`, ownership: 'generated', content: `#ifndef ${header.replace(/[^A-Za-z0-9]/g, '_').toUpperCase()}\n#define ${header.replace(/[^A-Za-z0-9]/g, '_').toUpperCase()}\nvoid ${call}(void);\n#endif\n` });
    files.push({ path: `Core/Src/${name}.c`, ownership: 'generated', content: source.replace(/#include "mg_[^"]+\.h"/, `#include "${header}"`) });
    includes.push(header);
    calls.push(call);
  };
  const gpioLines = (pins: ReturnType<typeof pinsOf>, mode: string) => {
    const ports = [...new Set(pins.map((pin) => pin.port))];
    return {
      clocks: ports.map((port) => `    RCC_AHBPeriphClockCmd(RCC_AHBPeriph_GPIO${port}, ENABLE);`).join('\n'),
      lines: pins.map((pin) => `    GPIO_InitStructure.GPIO_Pin = GPIO_Pin_${pin.index};
    GPIO_InitStructure.GPIO_Mode = ${mode};
    GPIO_InitStructure.GPIO_OType = GPIO_OType_PP;
    GPIO_InitStructure.GPIO_PuPd = GPIO_PuPd_NOPULL;
    GPIO_InitStructure.GPIO_Speed = GPIO_Speed_Level_2;
    GPIO_Init(GPIO${pin.port}, &GPIO_InitStructure);`).join('\n'),
    };
  };
  for (const [instance, cfg] of Object.entries(r.file.peripherals ?? {})) {
    if (!cfg.mode || /^USART|^UART|^GPIO$/.test(instance)) continue;
    if (/^SPI\d+$/.test(instance)) {
      const pins = pinsOf(r, instance);
      const spi = gpioLines(pins, 'GPIO_Mode_AF');
      const bus = instance === 'SPI1' ? 'APB2' : 'APB1';
      const p = cfg.params ?? {};
      const source = `#include "stm32f0xx.h"
#include "mg_spi.h"

void MG_${instance}_Init(void)
{
    GPIO_InitTypeDef GPIO_InitStructure;
    SPI_InitTypeDef SPI_InitStructure;
${spi.clocks}
    RCC_${bus}PeriphClockCmd(RCC_${bus}Periph_${instance}, ENABLE);
    GPIO_StructInit(&GPIO_InitStructure);
${spi.lines}
    SPI_StructInit(&SPI_InitStructure);
    SPI_InitStructure.SPI_Direction = SPI_Direction_2Lines_FullDuplex;
    SPI_InitStructure.SPI_Mode = SPI_Mode_Master;
    SPI_InitStructure.SPI_DataSize = SPI_DataSize_8b;
    SPI_InitStructure.SPI_CPOL = SPI_CPOL_Low;
    SPI_InitStructure.SPI_CPHA = SPI_CPHA_1Edge;
    SPI_InitStructure.SPI_NSS = SPI_NSS_Soft;
    SPI_InitStructure.SPI_BaudRatePrescaler = SPI_BaudRatePrescaler_8;
    SPI_InitStructure.SPI_FirstBit = SPI_FirstBit_MSB;
    SPI_InitStructure.SPI_CRCPolynomial = 7;
    SPI_Init(${instance}, &SPI_InitStructure);
    SPI_Cmd(${instance}, ENABLE);
${Array.isArray(cfg.dma) && cfg.dma.length > 0 ? '    SPI_I2S_DMACmd(' + instance + ', SPI_I2S_DMAReq_Tx | SPI_I2S_DMAReq_Rx, ENABLE);\n' : ''}
}
`;
      add(`mg_spi_${instance}`, source, `mg_spi_${instance}.h`, `MG_${instance}_Init`);
    } else if (/^I2C\d+$/.test(instance)) {
      const pins = pinsOf(r, instance);
      const ports = [...new Set(pins.map((pin) => pin.port))];
      const lines = pins.map((pin) => `    GPIO_InitStructure.GPIO_Pin = GPIO_Pin_${pin.index};
    GPIO_InitStructure.GPIO_Mode = GPIO_Mode_AF;
    GPIO_InitStructure.GPIO_OType = GPIO_OType_OD;
    GPIO_InitStructure.GPIO_PuPd = GPIO_PuPd_UP;
    GPIO_InitStructure.GPIO_Speed = GPIO_Speed_Level_2;
    GPIO_Init(GPIO${pin.port}, &GPIO_InitStructure);
    GPIO_PinAFConfig(GPIO${pin.port}, GPIO_PinSource${pin.index}, GPIO_AF_1);`).join('\n');
      const source = `#include "stm32f0xx.h"
#include "mg_i2c.h"

void MG_${instance}_Init(void)
{
    GPIO_InitTypeDef GPIO_InitStructure;
    I2C_InitTypeDef I2C_InitStructure;
${ports.map((port) => `    RCC_AHBPeriphClockCmd(RCC_AHBPeriph_GPIO${port}, ENABLE);`).join('\n')}
    RCC_APB1PeriphClockCmd(RCC_APB1Periph_${instance}, ENABLE);
    GPIO_StructInit(&GPIO_InitStructure);
${lines}
    I2C_StructInit(&I2C_InitStructure);
    I2C_InitStructure.I2C_Mode = I2C_Mode_I2C;
    I2C_InitStructure.I2C_AnalogFilter = I2C_AnalogFilter_Enable;
    I2C_InitStructure.I2C_DigitalFilter = 0;
    I2C_InitStructure.I2C_OwnAddress1 = 0;
    I2C_InitStructure.I2C_Ack = I2C_Ack_Enable;
    I2C_InitStructure.I2C_AcknowledgedAddress = I2C_AcknowledgedAddress_7bit;
    I2C_InitStructure.I2C_Timing = 0x00201D2B;
    I2C_Init(${instance}, &I2C_InitStructure);
    I2C_Cmd(${instance}, ENABLE);
${Array.isArray(cfg.dma) && cfg.dma.length > 0 ? '    I2C_DMACmd(' + instance + ', I2C_DMAReq_Tx | I2C_DMAReq_Rx, ENABLE);\n' : ''}
}
`;
      add(`mg_i2c_${instance}`, source, `mg_i2c_${instance}.h`, `MG_${instance}_Init`);
    } else if (/^TIM\d+$/.test(instance)) {
      const p = cfg.params ?? {};
      const pins = pinsOf(r, instance);
      const apb = /^TIM(1|15|16|17)$/.test(instance) ? 'APB2' : 'APB1';
      const gpio = pins.map((pin) => `    GPIO_InitStructure.GPIO_Pin = GPIO_Pin_${pin.index};
    GPIO_InitStructure.GPIO_Mode = GPIO_Mode_AF;
    GPIO_InitStructure.GPIO_OType = GPIO_OType_PP;
    GPIO_InitStructure.GPIO_PuPd = GPIO_PuPd_UP;
    GPIO_InitStructure.GPIO_Speed = GPIO_Speed_Level_2;
    GPIO_Init(GPIO${pin.port}, &GPIO_InitStructure);
    GPIO_PinAFConfig(GPIO${pin.port}, GPIO_PinSource${pin.index}, GPIO_AF_${/^TIM1$/.test(instance) ? 2 : 1});`).join('\n');
      const encoder = String(p.encoderMode ?? 'disable');
      const channelCode = [1, 2, 3, 4].map((channel) => {
        const mode = String(p[`ch${channel}Mode`] ?? (channel === 1 ? p.ch1Mode : 'disable') ?? 'disable');
        if (mode === 'disable') return '';
        if (mode === 'input') {
          return `    TIM_ICInitTypeDef ic${channel};
    TIM_ICStructInit(&ic${channel});
    ic${channel}.TIM_Channel = TIM_Channel_${channel};
    ic${channel}.TIM_ICPolarity = TIM_ICPolarity_Rising;
    ic${channel}.TIM_ICSelection = ${channel <= 2 ? 'TIM_ICSelection_DirectTI' : 'TIM_ICSelection_IndirectTI'};
    ic${channel}.TIM_ICPrescaler = TIM_ICPSC_DIV1;
    ic${channel}.TIM_ICFilter = ${Number(p[`ch${channel}InputFilter`] ?? 0)}U;
    TIM_ICInit(${instance}, &ic${channel});`;
        }
        return `    TIM_OCInitTypeDef oc${channel};
    TIM_OCStructInit(&oc${channel});
    oc${channel}.TIM_OCMode = ${String(p[`ch${channel}Compare`] ?? '') === 'pwm2' || mode === 'pwm2' ? 'TIM_OCMode_PWM2' : 'TIM_OCMode_PWM1'};
    oc${channel}.TIM_OutputState = TIM_OutputState_Enable;
    oc${channel}.TIM_Pulse = ${Number(p[`ch${channel}Pulse`] ?? 0)}U;
    oc${channel}.TIM_OCPolarity = TIM_OCPolarity_High;
    TIM_OC${channel}Init(${instance}, &oc${channel});
    TIM_OC${channel}PreloadConfig(${instance}, TIM_OCPreload_Enable);`;
      }).filter(Boolean).join('\n');
      const encoderCode = encoder !== 'disable'
        ? `    TIM_EncoderInterfaceConfig(${instance}, ${encoder === 'ti1' ? 'TIM_EncoderMode_TI1' : encoder === 'ti2' ? 'TIM_EncoderMode_TI2' : 'TIM_EncoderMode_TI12'}, TIM_ICPolarity_Rising, TIM_ICPolarity_Rising);`
        : '';
      const breakCode = /^TIM1$/.test(instance)
        ? `    TIM_BDTRInitTypeDef bdtr;
    TIM_BDTRStructInit(&bdtr);
    bdtr.TIM_OSSRState = TIM_OSSRState_Enable;
    bdtr.TIM_OSSIState = TIM_OSSIState_Enable;
    bdtr.TIM_LOCKLevel = TIM_LOCKLevel_OFF;
    bdtr.TIM_DeadTime = ${Number(p.deadTime ?? 0)}U;
    bdtr.TIM_Break = ${p.breakEnable ? 'TIM_Break_Enable' : 'TIM_Break_Disable'};
    bdtr.TIM_BreakPolarity = TIM_BreakPolarity_High;
    bdtr.TIM_AutomaticOutput = TIM_AutomaticOutput_Enable;
    TIM_BDTRConfig(${instance}, &bdtr);
    TIM_CtrlPWMOutputs(${instance}, ENABLE);`
        : '';
      const source = `#include "stm32f0xx.h"
#include "mg_tim.h"

void MG_${instance}_Init(void)
{
    GPIO_InitTypeDef GPIO_InitStructure;
    TIM_TimeBaseInitTypeDef TIM_TimeBaseStructure;
${[...new Set(pins.map((pin) => pin.port))].map((port) => `    RCC_AHBPeriphClockCmd(RCC_AHBPeriph_GPIO${port}, ENABLE);`).join('\n')}
    RCC_${apb}PeriphClockCmd(RCC_${apb}Periph_${instance}, ENABLE);
    GPIO_StructInit(&GPIO_InitStructure);
${gpio}
    TIM_TimeBaseStructInit(&TIM_TimeBaseStructure);
    TIM_TimeBaseStructure.TIM_Prescaler = ${Number(p.prescaler ?? 0)}U;
    TIM_TimeBaseStructure.TIM_Period = ${Number(p.period ?? p.counterPeriod ?? 0)}U;
    TIM_TimeBaseStructure.TIM_ClockDivision = TIM_CKD_DIV1;
    TIM_TimeBaseStructure.TIM_CounterMode = TIM_CounterMode_Up;
    TIM_TimeBaseInit(${instance}, &TIM_TimeBaseStructure);
    TIM_ARRPreloadConfig(${instance}, ENABLE);
${channelCode}
${encoderCode}
${breakCode}
    TIM_Cmd(${instance}, ENABLE);
}
`;
      add(`mg_tim_${instance}`, source, `mg_tim_${instance}.h`, `MG_${instance}_Init`);
    } else if (/^ADC\d+$/.test(instance)) {
      const pins = pinsOf(r, instance);
      const p = cfg.params ?? {};
      const trigger = String(p.trigger ?? p.externalTrigger ?? 'none');
      const trig = trigger === 'none' ? 'ADC_ExternalTrigConvEdge_None' : 'ADC_ExternalTrigConvEdge_Rising';
      const trigSrc = trigger.includes('T3') ? 'ADC_ExternalTrigConv_T3_TRGO' : trigger.includes('T2') ? 'ADC_ExternalTrigConv_T2_TRGO' : 'ADC_ExternalTrigConv_T1_TRGO';
      const continuous = p.continuous === true || p.continuousConvMode === 'enable' ? 'ENABLE' : 'DISABLE';
      const scan = p.scan === true || p.scanConvMode === 'enable' ? 'ENABLE' : 'DISABLE';
      const channels = pins.map((pin) => {
        const match = pin.signal.match(/_IN(\d+)$/);
        return match ? Number(match[1]) : null;
      }).filter((value): value is number => value !== null);
      const channelCode = [...new Set(channels)].map((channel) => `    ADC_ChannelConfig(${instance}, ADC_Channel_${channel}, ADC_SampleTime_55_5Cycles);`).join('\n');
      const source = `#include "stm32f0xx.h"
#include "mg_adc.h"

void MG_${instance}_Init(void)
{
    GPIO_InitTypeDef GPIO_InitStructure;
    ADC_InitTypeDef ADC_InitStructure;
${[...new Set(pins.map((pin) => pin.port))].map((port) => `    RCC_AHBPeriphClockCmd(RCC_AHBPeriph_GPIO${port}, ENABLE);`).join('\n')}
    RCC_APB2PeriphClockCmd(RCC_APB2Periph_${instance}, ENABLE);
    GPIO_StructInit(&GPIO_InitStructure);
${pins.map((pin) => `    GPIO_InitStructure.GPIO_Pin = GPIO_Pin_${pin.index};
    GPIO_InitStructure.GPIO_Mode = GPIO_Mode_AN;
    GPIO_InitStructure.GPIO_PuPd = GPIO_PuPd_NOPULL;
    GPIO_Init(GPIO${pin.port}, &GPIO_InitStructure);`).join('\n')}
    ADC_StructInit(&ADC_InitStructure);
    ADC_InitStructure.ADC_Resolution = ADC_Resolution_12b;
    ADC_InitStructure.ADC_ContinuousConvMode = ${continuous};
    ADC_InitStructure.ADC_ExternalTrigConvEdge = ${trig};
    ADC_InitStructure.ADC_ExternalTrigConv = ${trigSrc};
    ADC_InitStructure.ADC_DataAlign = ADC_DataAlign_Right;
    ADC_InitStructure.ADC_ScanDirection = ${scan === 'ENABLE' ? 'ADC_ScanDirection_Upward' : 'ADC_ScanDirection_Upward'};
    ADC_Init(${instance}, &ADC_InitStructure);
${channelCode}
    ADC_Cmd(${instance}, ENABLE);
${Array.isArray(cfg.dma) && cfg.dma.length > 0 ? '    ADC_DMACmd(' + instance + ', ENABLE);' : ''}
${trigger === 'software' ? '    ADC_StartOfConversion(' + instance + ');' : ''}
}
`;
      add(`mg_adc_${instance}`, source, `mg_adc_${instance}.h`, `MG_${instance}_Init`);
    } else if (instance === 'DAC') {
      const p = cfg.params ?? {};
      const trigger = String(p.trigger ?? 'none');
      const dacTrigger = trigger.includes('T3') ? 'DAC_Trigger_T3_TRGO' : trigger.includes('T6') ? 'DAC_Trigger_T6_TRGO' : trigger.includes('T2') ? 'DAC_Trigger_T2_TRGO' : 'DAC_Trigger_None';
      const dacPins = pinsOf(r, 'DAC');
      const has2 = dacPins.some((pin) => /OUT2/.test(pin.signal));
      const source = `#include "stm32f0xx.h"
#include "mg_dac.h"

void MG_DAC_Init(void)
{
    DAC_InitTypeDef DAC_InitStructure;
    RCC_APB1PeriphClockCmd(RCC_APB1Periph_DAC, ENABLE);
    DAC_StructInit(&DAC_InitStructure);
    DAC_InitStructure.DAC_Trigger = ${dacTrigger};
    DAC_InitStructure.DAC_WaveGeneration = DAC_WaveGeneration_None;
    DAC_InitStructure.DAC_LFSRUnmask_TriangleAmplitude = DAC_LFSRUnmask_Bit0;
    DAC_InitStructure.DAC_OutputBuffer = DAC_OutputBuffer_Enable;
    DAC_Init(DAC_Channel_1, &DAC_InitStructure);
    DAC_Cmd(DAC_Channel_1, ENABLE);
${has2 ? '    DAC_Init(DAC_Channel_2, &DAC_InitStructure);\n    DAC_Cmd(DAC_Channel_2, ENABLE);' : ''}
}
`;
      add('mg_dac', source, 'mg_dac.h', 'MG_DAC_Init');
    }
  }
  const dmaRows = Object.values(r.file.peripherals ?? {}).flatMap((cfg) => Array.isArray(cfg.dma) ? cfg.dma : []);
  if (dmaRows.length > 0) {
    const row = dmaRows[0] as unknown as Record<string, unknown>;
    const match = String(row.stream ?? '').match(/DMA1[ _]Channel(\d+)/);
    const channel = Number(match?.[1] ?? 1);
    const source = `#include "stm32f0xx.h"
#include "stm32f0xx_dma.h"\n#include "stm32f0xx_exti.h"\n#include "stm32f0xx_syscfg.h"\n#include "stm32f0xx_pwr.h"\n#include "stm32f0xx_rtc.h"\n#include "stm32f0xx_iwdg.h"\n#include "stm32f0xx_wwdg.h"\n#include "stm32f0xx_crc.h"
#include "mg_dma.h"
static uint8_t MG_DMA_BUFFER[64];
void MG_DMA_Init(void)
{
    DMA_InitTypeDef DMA_InitStructure;
    RCC_AHBPeriphClockCmd(RCC_AHBPeriph_DMA1, ENABLE);
    DMA_DeInit(DMA1_Channel${channel});
    DMA_StructInit(&DMA_InitStructure);
    DMA_InitStructure.DMA_PeripheralBaseAddr = 0U;
    DMA_InitStructure.DMA_MemoryBaseAddr = (uint32_t)MG_DMA_BUFFER;
    DMA_InitStructure.DMA_DIR = ${String(row.direction ?? 'p2m') === 'm2p' ? 'DMA_DIR_PeripheralDST' : 'DMA_DIR_PeripheralSRC'};
    DMA_InitStructure.DMA_BufferSize = 64U;
    DMA_InitStructure.DMA_PeripheralInc = DMA_PeripheralInc_Disable;
    DMA_InitStructure.DMA_MemoryInc = DMA_MemoryInc_Enable;
    DMA_InitStructure.DMA_PeripheralDataSize = DMA_PeripheralDataSize_Byte;
    DMA_InitStructure.DMA_MemoryDataSize = DMA_MemoryDataSize_Byte;
    DMA_InitStructure.DMA_Mode = DMA_Mode_Normal;
    DMA_InitStructure.DMA_Priority = DMA_Priority_Low;
    DMA_InitStructure.DMA_M2M = DMA_M2M_Disable;
    DMA_Init(DMA1_Channel${channel}, &DMA_InitStructure);
    DMA_Cmd(DMA1_Channel${channel}, ENABLE);
}
`;
    add('mg_dma', source, 'mg_dma.h', 'MG_DMA_Init');
  }
  if (dmaRows.length > 1) {
    for (let index = 1; index < dmaRows.length; index += 1) {
      const row = dmaRows[index] as unknown as Record<string, unknown>;
      const match = String(row.stream ?? '').match(/DMA1[ _]Channel(\d+)/);
      const channel = Number(match?.[1] ?? index + 1);
      const source = `#include "stm32f0xx.h"
#include "stm32f0xx_dma.h"
#include "mg_dma_${index}.h"
static uint8_t MG_DMA_BUFFER_${index}[64];
void MG_DMA_Init_${index}(void)
{
    DMA_InitTypeDef DMA_InitStructure;
    RCC_AHBPeriphClockCmd(RCC_AHBPeriph_DMA1, ENABLE);
    DMA_DeInit(DMA1_Channel${channel});
    DMA_StructInit(&DMA_InitStructure);
    DMA_InitStructure.DMA_PeripheralBaseAddr = 0U;
    DMA_InitStructure.DMA_MemoryBaseAddr = (uint32_t)MG_DMA_BUFFER_${index};
    DMA_InitStructure.DMA_DIR = ${String(row.direction ?? 'p2m') === 'm2p' ? 'DMA_DIR_PeripheralDST' : 'DMA_DIR_PeripheralSRC'};
    DMA_InitStructure.DMA_BufferSize = 64U;
    DMA_InitStructure.DMA_PeripheralInc = DMA_PeripheralInc_Disable;
    DMA_InitStructure.DMA_MemoryInc = DMA_MemoryInc_Enable;
    DMA_InitStructure.DMA_PeripheralDataSize = DMA_PeripheralDataSize_Byte;
    DMA_InitStructure.DMA_MemoryDataSize = DMA_MemoryDataSize_Byte;
    DMA_InitStructure.DMA_Mode = DMA_Mode_Normal;
    DMA_InitStructure.DMA_Priority = DMA_Priority_Low;
    DMA_InitStructure.DMA_M2M = DMA_M2M_Disable;
    DMA_Init(DMA1_Channel${channel}, &DMA_InitStructure);
    DMA_Cmd(DMA1_Channel${channel}, ENABLE);
}
`;
      add(`mg_dma_${index}`, source, `mg_dma_${index}.h`, `MG_DMA_Init_${index}`);
    }
  }
  const extiPins = r.pins.filter((pin) => pin.extiMode && pin.extiLine !== undefined);
  if (extiPins.length > 0) {
    const lines = extiPins.map((pin) => {
      const line = Number(pin.extiLine ?? pin.index);
      const trigger = pin.extiEdge === 'falling' ? 'EXTI_Trigger_Falling' : pin.extiEdge === 'both' ? 'EXTI_Trigger_Rising_Falling' : 'EXTI_Trigger_Rising';
      return `    SYSCFG_EXTILineConfig(EXTI_PortSourceGPIO${pin.port}, EXTI_PinSource${pin.index});
    EXTI_InitStructure.EXTI_Line = EXTI_Line${line};
    EXTI_InitStructure.EXTI_Mode = EXTI_Mode_Interrupt;
    EXTI_InitStructure.EXTI_Trigger = ${trigger};
    EXTI_InitStructure.EXTI_LineCmd = ENABLE;
    EXTI_Init(&EXTI_InitStructure);`;
    }).join('\n');
    const source = `#include "stm32f0xx.h"
#include "stm32f0xx_syscfg.h"
#include "stm32f0xx_exti.h"
#include "mg_exti.h"
void MG_EXTI_Init(void)
{
    EXTI_InitTypeDef EXTI_InitStructure;
    RCC_APB2PeriphClockCmd(RCC_APB2Periph_SYSCFG, ENABLE);
    EXTI_StructInit(&EXTI_InitStructure);
${lines}
}
`;
    add('mg_exti', source, 'mg_exti.h', 'MG_EXTI_Init');
  }
  const rtc = r.file.peripherals?.RTC;
  if (rtc?.mode) {
    const source = `#include "stm32f0xx.h"
#include "stm32f0xx_pwr.h"
#include "stm32f0xx_rtc.h"
#include "mg_rtc.h"
void MG_RTC_Init(void)
{
    RTC_InitTypeDef RTC_InitStructure;
    RCC_APB1PeriphClockCmd(RCC_APB1Periph_PWR, ENABLE);
    PWR_BackupAccessCmd(ENABLE);
    RTC_StructInit(&RTC_InitStructure);
    RTC_Init(&RTC_InitStructure);
    RTC_WriteProtectionCmd(DISABLE);
}
`;
    add('mg_rtc', source, 'mg_rtc.h', 'MG_RTC_Init');
  }
  const iwdg = r.file.peripherals?.IWDG;
  if (iwdg?.mode) {
    add('mg_iwdg', `#include "stm32f0xx.h"
#include "stm32f0xx_iwdg.h"
#include "mg_iwdg.h"
void MG_IWDG_Init(void)
{
    IWDG_WriteAccessCmd(IWDG_WriteAccess_Enable);
    IWDG_SetPrescaler(IWDG_Prescaler_64);
    IWDG_SetReload(4095);
    IWDG_ReloadCounter();
    IWDG_Enable();
}
`, 'mg_iwdg.h', 'MG_IWDG_Init');
  }
  const wwdg = r.file.peripherals?.WWDG;
  if (wwdg?.mode) {
    add('mg_wwdg', `#include "stm32f0xx.h"
#include "stm32f0xx_wwdg.h"
#include "mg_wwdg.h"
void MG_WWDG_Init(void)
{
    RCC_APB1PeriphClockCmd(RCC_APB1Periph_WWDG, ENABLE);
    WWDG_SetPrescaler(WWDG_Prescaler_8);
    WWDG_SetWindowValue(80);
    WWDG_Enable(127);
}
`, 'mg_wwdg.h', 'MG_WWDG_Init');
  }
  const crc = r.file.peripherals?.CRC;
  if (crc?.mode) {
    add('mg_crc', `#include "stm32f0xx.h"
#include "stm32f0xx_crc.h"
#include "mg_crc.h"
void MG_CRC_Init(void)
{
    RCC_AHBPeriphClockCmd(RCC_AHBPeriph_CRC, ENABLE);
    CRC_ResetDR();
}
`, 'mg_crc.h', 'MG_CRC_Init');
  }
  return { files, calls, includes };
}

function f0Irqs(r: ResolvedProject): string[] {
  const irqs = new Set<string>();
  for (const cfg of Object.values(r.file.peripherals ?? {})) {
    for (const entry of cfg.irqs ?? []) {
      if (entry.enabled && !entry.irq.startsWith('DMA')) irqs.add(String(entry.irq));
    }
  }
  for (const pin of r.pins) {
    if (!pin.extiMode || pin.extiLine === undefined) continue;
    const line = Number(pin.extiLine);
    if (line <= 1) irqs.add('EXTI0_1_IRQn');
    else if (line <= 3) irqs.add('EXTI2_3_IRQn');
    else irqs.add('EXTI4_15_IRQn');
  }
  return [...irqs];
}

function renderNvic(irqs: string[]): string {
  if (irqs.length === 0) return '#include "stm32f0xx.h"\n#include "mg_nvic.h"\nvoid MG_NVIC_Init(void) { }\n';
  const body = irqs.map((irq) => `    nvic.NVIC_IRQChannel = ${irq};
    nvic.NVIC_IRQChannelPriority = 1;
    nvic.NVIC_IRQChannelCmd = ENABLE;
    NVIC_Init(&nvic);`).join('\n');
  return `#include "stm32f0xx.h"
#include "mg_nvic.h"
void MG_NVIC_Init(void)
{
    NVIC_InitTypeDef nvic;
${body}
}
`;
}

function renderInterrupts(irqs: string[]): string {
  const handlers = irqs.map((irq) => `void ${irq.replace(/_IRQn$/, '_IRQHandler')}(void)
{
}
`).join('\n');
  return `#include "stm32f0xx.h"

void NMI_Handler(void) {}
void HardFault_Handler(void) { while (1) {} }
void SVC_Handler(void) {}
void PendSV_Handler(void) {}
void SysTick_Handler(void) {}
${handlers}`;
}

export function renderF0(r: ResolvedProject): GeneratedFile[] {
  const linkerName = `${r.file.name || 'stm32f0'}_FLASH.ld`;
  const gpio = gpioPins(r);
  const uarts = r.uarts.length > 0;
  if (r.uarts.length > 1) throw new GenerateError('F0 当前只支持一个 UART 实例');
  const peripheral = f0Peripherals(r);
  const irqs = f0Irqs(r);
  const calls = [
    ...(gpio.length > 0 ? ['MG_GPIO_Init'] : []),
    ...(uarts ? ['MG_UART1_Init'] : []),
    ...peripheral.calls,
    'MG_NVIC_Init',
  ];
  const includes = [
    ...(gpio.length > 0 ? ['mg_gpio.h'] : []),
    ...(uarts ? ['mg_uart.h'] : []),
    ...peripheral.includes,
  ];
  const files: GeneratedFile[] = [
    { path: 'Core/Inc/main.h', ownership: 'managed', content: '/* MGCODE generated STM32F0 main header */\n#ifndef MAIN_H\n#define MAIN_H\n#include "stm32f0xx.h"\n#endif\n' },
    { path: 'Core/Inc/mg_system_config.h', ownership: 'generated', content: '/* MGCODE generated STM32F0 system header */\n#ifndef MG_SYSTEM_CONFIG_H\n#define MG_SYSTEM_CONFIG_H\nvoid MG_System_Init(void);\n#endif\n' },
    { path: 'Core/Src/main.c', ownership: 'managed', content: renderMain(r, calls, includes) },
    { path: 'Core/Src/mg_system_config.c', ownership: 'generated', content: renderConfig(r) },
    { path: 'Core/Inc/stm32f0xx_conf.h', ownership: 'generated', content: '#ifndef STM32F0XX_CONF_H\n#define STM32F0XX_CONF_H\n#define assert_param(expr) ((void)0)\n#include "stm32f0xx_rcc.h"\n#include "stm32f0xx_gpio.h"\n#include "stm32f0xx_usart.h"\n#include "stm32f0xx_spi.h"\n#include "stm32f0xx_i2c.h"\n#include "stm32f0xx_tim.h"\n#include "stm32f0xx_adc.h"\n#include "stm32f0xx_dac.h"\n#include "stm32f0xx_dma.h"\n#include "stm32f0xx_misc.h"\n#include "stm32f0xx_flash.h"\n#endif\n' },
    { path: 'Core/Src/stm32f0xx_it.c', ownership: 'managed', content: renderInterrupts(irqs) },
    { path: 'Core/Inc/mg_nvic.h', ownership: 'generated', content: '#ifndef MG_NVIC_H\n#define MG_NVIC_H\nvoid MG_NVIC_Init(void);\n#endif\n' },
    { path: 'Core/Src/mg_nvic.c', ownership: 'generated', content: renderNvic(irqs) },
    { path: 'MDK-ARM/Project.uvprojx', ownership: 'managed', content: renderMdk(r, uarts, gpio.length > 0, [...peripheral.files.filter((file) => file.path.startsWith('Core/Src/')).map((file) => file.path), 'Core/Src/mg_nvic.c']) },
    { path: linkerName, ownership: 'generated', content: renderLinker(r) },
    { path: 'cmake/arm-none-eabi.cmake', ownership: 'generated', content: renderToolchain() },
    { path: 'CMakeLists.txt', ownership: 'managed', content: renderCMake(r, [], uarts, gpio.length > 0) },
  ];
  if (gpio.length > 0) {
    files.push(
      { path: 'Core/Inc/mg_gpio.h', ownership: 'generated', content: renderGpioHeader() },
      { path: 'Core/Src/mg_gpio.c', ownership: 'generated', content: renderGpio(r) },
    );
  }
  if (uarts) {
    files.push(
      { path: 'Core/Inc/mg_uart.h', ownership: 'generated', content: renderUartHeader() },
      { path: 'Core/Src/mg_uart.c', ownership: 'generated', content: renderUart(r) },
    );
  }
  files.push(...peripheral.files);
  return files;
}

export function f0VendorFiles(r: ResolvedProject): VendorFile[] {
  const sdk = (r.file.sdk.path ?? '').replaceAll('\\', '/');
  if (!sdk) throw new GenerateError('F0 SDK 路径未配置');
  const startupDir = r.file.toolchain.id === 'mdk' ? 'arm' : 'gcc_ride7';
  return [
    { path: 'startup_stm32f0xx.s', from: join(sdk, `Libraries/CMSIS/Device/ST/STM32F0xx/Source/Templates/${startupDir}/startup_stm32f0xx.s`) },
    { path: 'Drivers/CMSIS/Device/ST/STM32F0xx/Source/Templates/system_stm32f0xx.c', from: join(sdk, 'Libraries/CMSIS/Device/ST/STM32F0xx/Source/Templates/system_stm32f0xx.c') },
    ...['Include/stm32f0xx.h', 'Include/system_stm32f0xx.h'].map((name) => ({ path: `Drivers/CMSIS/Device/ST/STM32F0xx/${name}`, from: join(sdk, `Libraries/CMSIS/Device/ST/STM32F0xx/${name}`) })),
    ...readdirSync(join(sdk, 'Libraries/STM32F0xx_StdPeriph_Driver/src')).map((name) => ({ path: `Drivers/STM32F0xx_StdPeriph_Driver/src/${name}`, from: join(sdk, 'Libraries/STM32F0xx_StdPeriph_Driver/src', name) })),
    ...readdirSync(join(sdk, 'Libraries/STM32F0xx_StdPeriph_Driver/inc')).map((name) => ({ path: `Drivers/STM32F0xx_StdPeriph_Driver/inc/${name}`, from: join(sdk, 'Libraries/STM32F0xx_StdPeriph_Driver/inc', name) })),
    ...readdirSync(join(sdk, 'Libraries/CMSIS/Include')).map((name) => ({ path: `Drivers/CMSIS/Include/${name}`, from: join(sdk, 'Libraries/CMSIS/Include', name) })),
  ];
}

registerCodegenBackend({ id: 'st-spl-f0', render: renderF0, vendorFiles: f0VendorFiles });
