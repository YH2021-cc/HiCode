import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { repoRoot } from '../src/core/paths.js';
import { resolveProjectFile } from '../src/core/resolve.js';
import { expandEnv, renderProject } from '../src/codegen/generate.js';
import { planSdkFiles } from '../src/codegen/sdk.js';

const projectFile = join(repoRoot, 'examples', 'blinky', 'blinky.mgproj');

describe('工程解析与代码生成', () => {
  it('解析 blinky 工程：3 个引脚、1 个串口、168MHz', async () => {
    const resolved = await resolveProjectFile(projectFile);
    expect(resolved.diagnostics.filter((d) => d.severity === 'error')).toHaveLength(0);
    expect(resolved.pins.map((p) => p.name).sort()).toEqual(['PA10', 'PA9', 'PF10']);
    expect(resolved.uarts).toHaveLength(1);
    expect(resolved.uarts[0]!.instance).toBe('USART1');
    expect(resolved.uarts[0]!.baudRate).toBe(115200);
    expect(resolved.clock.sysclk).toBe(168_000_000);
  });

  it('生成文件集合包含时钟、GPIO、串口与 CMake', async () => {
    const resolved = await resolveProjectFile(projectFile);
    const files = renderProject(resolved);
    const byPath = new Map(files.map((f) => [f.path, f]));

    expect(byPath.get('Core/Src/main.c')!.ownership).toBe('managed');
    expect(byPath.get('Core/Src/main.c')!.content).toContain('USER CODE BEGIN 3');

    expect(byPath.has('Core/Src/stl_system_config.c')).toBe(true);
    expect(byPath.has('Core/Src/stl_clock.c')).toBe(false);
    expect(byPath.has('Core/Src/stl_nvic.c')).toBe(false);
    expect(byPath.has('Core/Src/stl_dma.c')).toBe(false);
    expect(byPath.get('Core/Src/main.c')!.content).toContain('STL_System_Init();');
    expect(byPath.get('Core/Src/stl_system_config.c')!.content).toContain('NVIC_PriorityGroupConfig');
    expect(byPath.get('Core/Src/stl_gpio.c')!.content).toContain('GPIO_Pin_10');
    expect(byPath.get('Core/Src/stl_gpio.c')!.content).toContain('GPIOF');
    expect(byPath.get('Core/Src/stl_uart.c')!.content).toContain('GPIO_AF_USART1');
    expect(byPath.get('Core/Src/stl_uart.c')!.content).toContain('STL_UART1_Init');
    expect(byPath.get('Core/Src/main.c')!.content).toContain('STL_UART1_Init();');
    expect(byPath.get('Core/Src/stl_uart.c')!.content).toContain('USART_BaudRate            = 115200U');

    const cmake = byPath.get('CMakeLists.txt')!.content;
    expect(cmake).toContain('stm32f4xx_usart.c');
    expect(cmake).toContain('Drivers/STM32F4xx_StdPeriph_Driver');
    expect(cmake).toContain('startup_stm32f40_41xxx.s');
    expect(cmake).not.toContain('CACHE PATH "STM32F4 Standard Peripheral Library root"');
    expect(byPath.get('cmake/arm-none-eabi.cmake')!.content).toContain('arm-none-eabi-gcc');
    expect(byPath.get('STM32F407ZGT6_FLASH.ld')!.content).toContain('LENGTH = 1024K');
  });

  it('main.h 生成所有引脚标签宏', async () => {
    const resolved = await resolveProjectFile(projectFile);
    const files = renderProject(resolved);
    const mainH = files.find((file) => file.path === 'Core/Inc/main.h');
    const mainC = files.find((file) => file.path === 'Core/Src/main.c');
    expect(mainH?.content).toContain('#define LED_Pin GPIO_Pin_10');
    expect(mainH?.content).toContain('#define LED_GPIO_Port GPIOF');
    expect(mainC?.content).toContain('#include "main.h"');
  });

  it('MDK 工程不生成 CMake 文件', async () => {
    const resolved = await resolveProjectFile(projectFile);
    resolved.file.toolchain.id = 'mdk';
    const files = renderProject(resolved);
    expect(files.some((file) => file.path === 'MDK-ARM/Project.uvprojx')).toBe(true);
    expect(files.some((file) => file.path === 'CMakeLists.txt')).toBe(false);
    expect(files.some((file) => file.path.startsWith('cmake/'))).toBe(false);
  });

  it('SDK copy 模式：规划出 CMSIS、SPL 源码与启动文件', async () => {
    const resolved = await resolveProjectFile(projectFile);
    resolved.file.sdk.path = process.env.MGCODE_SDK_F4 || join(repoRoot, 'packages', 'st.spl.f4');
    const vendor = await planSdkFiles(resolved);
    const paths = vendor.map((v) => v.path);
    expect(paths).toContain('startup_stm32f40_41xxx.s');
    expect(paths).toContain('Drivers/CMSIS/Device/ST/STM32F4xx/Include/stm32f4xx.h');
    expect(paths).toContain('Drivers/STM32F4xx_StdPeriph_Driver/src/stm32f4xx_rcc.c');
    expect(paths.length).toBeGreaterThan(60);
  });

  it('MDK 启动文件写入项目堆栈大小', async () => {
    const resolved = await resolveProjectFile(projectFile);
    resolved.file.toolchain.id = 'mdk';
    resolved.file.toolchain.heapSize = '0x600';
    resolved.file.toolchain.stackSize = '0x1000';
    resolved.file.sdk.path = process.env.MGCODE_SDK_F4 || join(repoRoot, 'packages', 'st.spl.f4');
    const vendor = await planSdkFiles(resolved);
    const startup = vendor.find((file) => /^startup_.*\.s$/.test(file.path));
    expect(startup?.content).toContain('Heap_Size       EQU     0x00000600');
    expect(startup?.content).toContain('Stack_Size      EQU     0x00001000');
  });

  it('F1 MDK 启动文件写入项目堆栈大小', async () => {
    const resolved = await resolveProjectFile(join(repoRoot, 'workspace', 'STM32F103C8Tx', 'STM32F103C8Tx.mgproj'));
    resolved.file.toolchain.id = 'mdk';
    resolved.file.toolchain.heapSize = '0x300';
    resolved.file.toolchain.stackSize = '0x600';
    const vendor = await planSdkFiles(resolved);
    const startup = vendor.find((file) => /^startup_stm32f10x_.*\.s$/.test(file.path));
    expect(startup?.content).toContain('Heap_Size       EQU     0x00000300');
    expect(startup?.content).toContain('Stack_Size      EQU     0x00000600');
  });

  it('生成是确定性的：两次渲染字节一致', async () => {
    const resolved = await resolveProjectFile(projectFile);
    const a = renderProject(resolved);
    const b = renderProject(resolved);
    expect(a.map((f) => [f.path, f.content])).toEqual(b.map((f) => [f.path, f.content]));
  });

  it('展开 sdk.path 中的环境变量引用', () => {
    process.env.MGCODE_TEST_SDK = 'C:/fake/sdk';
    expect(expandEnv('${MGCODE_TEST_SDK}/lib')).toBe('C:/fake/sdk/lib');
    expect(expandEnv('${NOT_DEFINED_XYZ}/lib')).toBe('/lib');
  });
});
