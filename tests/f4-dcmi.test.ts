import { describe, expect, it } from 'vitest';
import { loadProjectFile, resolveProject } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';

describe('STM32F4 DCMI 代码生成', () => {
  it('F407 生成 DCMI 引脚、初始化与中断', async () => {
    const project = await loadProjectFile('workspace/STM32F407ZGTx/stm32f407zgtx.mgproj');
    project.device = {
      id: 'st.stm32f4/STM32F407ZGTx',
      package: 'LQFP144',
      pack: 'st.stm32f4@0.2.0',
    };
    project.toolchain = {
      id: 'cmake-gcc',
      compiler: 'gcc',
      generateUnderRoot: false,
      heapSize: '0x200',
      stackSize: '0x400',
    };
    project.pins = {
      PA4: { signal: 'DCMI_HSYNC' },
      PA6: { signal: 'DCMI_PIXCLK' },
      PB7: { signal: 'DCMI_VSYNC' },
      PC6: { signal: 'DCMI_D0' },
      PC7: { signal: 'DCMI_D1' },
    };
    project.peripherals = {
      DCMI: { mode: 'Enabled', params: { captureMode: 'continuous', dataWidth: '8', interrupt: true, useDma: true, doubleBuffer: true } },
    };
    const resolved = await resolveProject(project);
    expect(resolved.diagnostics.filter((item) => item.severity === 'error')).toEqual([]);
    const files = renderProject(resolved);
    const source = (path: string) => files.find((file) => file.path === path)?.content ?? '';
    expect(source('Core/Src/stl_dcmi.c')).toContain('stm32f4xx_dcmi.h');
    expect(source('Core/Src/stl_dcmi.c')).toContain('GPIO_AF_DCMI');
    expect(source('Core/Src/stl_dcmi.c')).toContain('RCC_AHB2Periph_DCMI');
    expect(source('Core/Src/stl_dcmi.c')).toContain('DCMI_IRQHandler');
    expect(source('Core/Src/stl_dcmi.c')).toContain('DMA2_Stream1_IRQHandler');
    expect(source('Core/Src/stl_dcmi.c')).toContain('DMA_DoubleBufferModeConfig');
    expect(source('CMakeLists.txt')).toContain('stm32f4xx_dcmi.c');
  });
});
