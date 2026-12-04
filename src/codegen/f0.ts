import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ResolvedProject } from '../core/types.js';
import type { GeneratedFile } from './generate.js';
import { GenerateError } from './generate.js';
import type { VendorFile } from './sdk.js';
import { registerCodegenBackend } from './backends.js';

const family = 'STM32F0';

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

function renderMain(r: ResolvedProject, uarts: boolean, gpio: boolean, gpioInit: boolean): string {
  return `/* MGCODE generated STM32F0 application */
#include "stm32f0xx.h"
#include "main.h"
#include "mg_system_config.h"
${gpioInit ? '#include "mg_gpio.h"\n' : ''}${uarts ? '#include "mg_uart.h"\n' : ''}
int main(void)
{
    MG_System_Init();
${gpioInit ? '    MG_GPIO_Init();\n' : ''}${uarts ? '    MG_UART1_Init();\n' : ''}
    while (1)
    {
        for (volatile uint32_t i = 0; i < 500000U; ++i) { __NOP(); }
    }
}
`;
}

function renderConfig(r: ResolvedProject): string {
  const source = r.clock.source;
  const pll = Math.max(2, Math.min(16, Math.round(r.clock.pll.n)));
  const ahb = r.clock.ahbDiv;
  const apb1 = r.clock.apb1Div;
  const apb2 = r.clock.apb2Div;
  const latency = r.clock.flashLatency;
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
    RCC_HCLKConfig(RCC_SYSCLK_Div${ahb});
    RCC_PCLKConfig(RCC_HCLK_Div${apb1});
    RCC_SYSCLKConfig(RCC_SYSCLKSource_PLLCLK);
    while (RCC_GetSYSCLKSource() != 0x08U) { }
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
project(${r.file.name || 'stm32f0_project'} C ASM)
set(CMAKE_C_STANDARD 11)
set(SPL "${sdk}/Libraries/STM32F0xx_StdPeriph_Driver")
set(CMSIS "${sdk}/Libraries/CMSIS")
add_executable(\${PROJECT_NAME}
    Core/Src/main.c
    Core/Src/stm32f0xx_it.c
    Core/Src/mg_system_config.c
${gpio ? '    Core/Src/mg_gpio.c\n' : ''}${uarts ? '    Core/Src/mg_uart.c\n' : ''}    \${CMSIS}/Device/ST/STM32F0xx/Source/Templates/system_stm32f0xx.c
    ${startup}
    \${SPL}/src/stm32f0xx_rcc.c
    \${SPL}/src/stm32f0xx_gpio.c
    \${SPL}/src/stm32f0xx_usart.c
    \${SPL}/src/stm32f0xx_misc.c
    \${SPL}/src/stm32f0xx_flash.c
)
target_include_directories(\${PROJECT_NAME} PRIVATE
    Core/Inc
    \${CMSIS}/Include
    \${CMSIS}/Device/ST/STM32F0xx/Include
    \${SPL}/inc
)
target_compile_definitions(\${PROJECT_NAME} PRIVATE USE_STDPERIPH_DRIVER STM32F0XX HSE_VALUE=${r.clock.inputHz}UL)
target_compile_options(\${PROJECT_NAME} PRIVATE -mcpu=cortex-m0 -mthumb -Wall -Wextra -O0 -g3)
target_link_options(\${PROJECT_NAME} PRIVATE -mcpu=cortex-m0 -mthumb -T\${CMAKE_CURRENT_SOURCE_DIR}/${r.file.name || 'stm32f0'}_FLASH.ld -specs=nano.specs -specs=nosys.specs -Wl,--gc-sections)
`;
}

function renderMdk(r: ResolvedProject, uarts: boolean, gpio: boolean): string {
  const base = join(r.templatesRoot, 'project/mdk.base.uvprojx');
  if (!existsSync(base)) throw new GenerateError('F0 MDK 模板不存在');
  let xml = readFileSync(base, 'utf8');
  const files = [
    '..\\Core\\Src\\main.c',
    '..\\Core\\Src\\mg_system_config.c',
    ...(gpio ? ['..\\Core\\Src\\mg_gpio.c'] : []),
    ...(uarts ? ['..\\Core\\Src\\mg_uart.c'] : []),
    '..\\startup_stm32f0xx.s',
  ];
  const groups = `<Groups>
        <Group><GroupName>Core</GroupName><Files>${files.map((path) => `<File><FileName>${path.split('\\\\').pop()}</FileName><FileType>1</FileType><FilePath>${path}</FilePath></File>`).join('')}</Files></Group>
      </Groups>`;
  xml = xml.replace(/<Device>[\s\S]*?<\/Device>/, `<Device>${r.device.id.split('/')[1]}</Device>`)
    .replace(/<Cpu>[\s\S]*?<\/Cpu>/, `<Cpu>IRAM(0x20000000,${Math.round(r.device.memory.ram / 1024)}) IROM(0x08000000,${Math.round(r.device.memory.flash / 1024)}) CPUTYPE("Cortex-M0") CLOCK(8000000) ELITTLE</Cpu>`)
    .replace(/<OutputName>[\s\S]*?<\/OutputName>/, `<OutputName>${r.file.name || 'stm32f0_project'}</OutputName>`)
    .replace(/<OutputDirectory>[\s\S]*?<\/OutputDirectory>/, '<OutputDirectory>..\\build\\</OutputDirectory>')
    .replace(/<ListingPath>[\s\S]*?<\/ListingPath>/, '<ListingPath>..\\build\\</ListingPath>')
    .replace(/<IncludePath>[\s\S]*?<\/IncludePath>/g, '<IncludePath>..\\Core\\Inc;..\\Drivers\\CMSIS\\Include;..\\Drivers\\CMSIS\\Device\\ST\\STM32F0xx\\Include;..\\Drivers\\STM32F0xx_StdPeriph_Driver\\inc</IncludePath>')
    .replace(/<Groups>[\s\S]*?<\/Groups>/, groups);
  return xml;
}

export function renderF0(r: ResolvedProject): GeneratedFile[] {
  const gpio = gpioPins(r);
  const uarts = r.uarts.length > 0;
  if (r.uarts.length > 1) throw new GenerateError('F0 当前只支持一个 UART 实例');
  const unsupported = Object.entries(r.file.peripherals ?? {}).filter(([instance, cfg]) => cfg.mode && !/^USART|^UART/.test(instance) && instance !== 'GPIO').map(([instance]) => instance);
  if (unsupported.length > 0) throw new GenerateError(`F0 当前模板尚未支持：${unsupported.join(', ')}`);
  const files: GeneratedFile[] = [
    { path: 'Core/Inc/main.h', ownership: 'managed', content: '/* MGCODE generated STM32F0 main header */\n#ifndef MAIN_H\n#define MAIN_H\n#include "stm32f0xx.h"\n#endif\n' },
    { path: 'Core/Inc/mg_system_config.h', ownership: 'generated', content: '/* MGCODE generated STM32F0 system header */\n#ifndef MG_SYSTEM_CONFIG_H\n#define MG_SYSTEM_CONFIG_H\nvoid MG_System_Init(void);\n#endif\n' },
    { path: 'Core/Src/main.c', ownership: 'managed', content: renderMain(r, uarts, gpio.length > 0, gpio.length > 0) },
    { path: 'Core/Src/mg_system_config.c', ownership: 'generated', content: renderConfig(r) },
    { path: 'Core/Inc/stm32f0xx_conf.h', ownership: 'generated', content: '#ifndef STM32F0XX_CONF_H\n#define STM32F0XX_CONF_H\n#include "stm32f0xx_rcc.h"\n#include "stm32f0xx_gpio.h"\n#include "stm32f0xx_usart.h"\n#include "stm32f0xx_misc.h"\n#include "stm32f0xx_flash.h"\n#endif\n' },
    { path: 'Core/Src/stm32f0xx_it.c', ownership: 'managed', content: '#include "stm32f0xx.h"\nvoid NMI_Handler(void) {}\nvoid HardFault_Handler(void) { while (1) {} }\nvoid SVC_Handler(void) {}\nvoid PendSV_Handler(void) {}\nvoid SysTick_Handler(void) {}\n' },
    { path: 'MDK-ARM/Project.uvprojx', ownership: 'managed', content: renderMdk(r, uarts, gpio.length > 0) },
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
    ...['stm32f0xx_rcc.c', 'stm32f0xx_gpio.c', 'stm32f0xx_usart.c', 'stm32f0xx_misc.c', 'stm32f0xx_flash.c'].map((name) => ({ path: `Drivers/STM32F0xx_StdPeriph_Driver/src/${name}`, from: join(sdk, `Libraries/STM32F0xx_StdPeriph_Driver/src/${name}`) })),
    ...['stm32f0xx_rcc.h', 'stm32f0xx_gpio.h', 'stm32f0xx_usart.h', 'stm32f0xx_misc.h', 'stm32f0xx_flash.h'].map((name) => ({ path: `Drivers/STM32F0xx_StdPeriph_Driver/inc/${name}`, from: join(sdk, `Libraries/STM32F0xx_StdPeriph_Driver/inc/${name}`) })),
    ...readdirSync(join(sdk, 'Libraries/CMSIS/Include')).map((name) => ({ path: `Drivers/CMSIS/Include/${name}`, from: join(sdk, 'Libraries/CMSIS/Include', name) })),
  ];
}

registerCodegenBackend({ id: 'st-spl-f0', render: renderF0, vendorFiles: f0VendorFiles });
