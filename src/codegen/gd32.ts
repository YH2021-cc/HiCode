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

function pinsOf(r: ResolvedProject): Array<{ name: string; port: string; index: number; label?: string }> {
  return r.pins.map((pin) => ({ name: pin.name, port: pin.port, index: pin.index, label: pin.label }));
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
  return `/* MGCODE generated: Core/Src/main.c */
#include "gd32f10x.h"
#include "main.h"

int main(void)
{
    rcu_periph_clock_enable(RCU_GPIO${port});
    gpio_init(GPIO${port}, GPIO_MODE_OUT_PP, GPIO_OSPEED_50MHZ, GPIO_PIN_${pin});
    for (;;) {
        gpio_bit_set(GPIO${port}, GPIO_PIN_${pin});
        for (volatile uint32_t i = 0; i < 500000U; ++i) { __NOP(); }
        gpio_bit_reset(GPIO${port}, GPIO_PIN_${pin});
        for (volatile uint32_t i = 0; i < 500000U; ++i) { __NOP(); }
    }
}
`;
}

export function renderGd32Project(r: ResolvedProject): GeneratedFile[] {
  const target = (r.file.name || 'mgcode_gd32').replace(/[^A-Za-z0-9_]/g, '_');
  return [
    { path: 'Core/Inc/main.h', ownership: 'managed', content: mainHeader(r) },
    { path: 'Core/Src/main.c', ownership: 'managed', content: mainSource(r) },
    { path: 'Core/Inc/gd32f10x_libopt.h', ownership: 'generated', content: '#include "gd32f10x_gpio.h"\n#include "gd32f10x_rcu.h"\n#include "gd32f10x_misc.h"\n' },
    { path: 'Core/Src/startup_gd32f10x_md.s', ownership: 'generated', content: STARTUP },
    { path: 'GD32F103C8Tx_FLASH.ld', ownership: 'generated', content: LINKER },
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
set(CMAKE_C_FLAGS "-mcpu=cortex-m3 -mthumb -O2 -ffunction-sections -fdata-sections -DGD32F10X_MD -DUSE_STDPERIPH_DRIVER")
set(CMAKE_ASM_FLAGS "-mcpu=cortex-m3 -mthumb")
include_directories(Core/Inc Drivers/GD32F10x/Include Drivers/GD32F10x/Firmware/inc Drivers/CMSIS/Include)
add_executable(${target}
  Core/Src/main.c Core/Src/startup_gd32f10x_md.s Drivers/GD32F10x/Source/system_gd32f10x.c
  Drivers/GD32F10x/Firmware/src/gd32f10x_gpio.c
  Drivers/GD32F10x/Firmware/src/gd32f10x_rcu.c
  Drivers/GD32F10x/Firmware/src/gd32f10x_misc.c)
target_link_options(${target} PRIVATE -T\${CMAKE_SOURCE_DIR}/GD32F103C8Tx_FLASH.ld -specs=nosys.specs -specs=nano.specs -Wl,--gc-sections -mcpu=cortex-m3 -mthumb)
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
    ['Device/Firmware/Peripherals/src/gd32f10x_misc.c', 'Drivers/GD32F10x/Firmware/src/gd32f10x_misc.c'],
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
