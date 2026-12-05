import { describe, expect, it } from 'vitest';
import { loadProjectFile, resolveProject } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';

describe('STM32F4 USB OTG 代码生成', () => {
  it('F407 生成 F4 专用 USB OTG 设备 BSP', async () => {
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
      PA11: { signal: 'USB_OTG_FS_DM' },
      PA12: { signal: 'USB_OTG_FS_DP' },
    };
    project.peripherals = {
      USB_OTG_FS: { mode: 'Enabled', params: { usbRole: 'device' } },
    };
    const resolved = await resolveProject(project);
    expect(resolved.diagnostics.filter((item) => item.severity === 'error')).toEqual([]);
    const files = renderProject(resolved);
    const source = (path: string) => files.find((file) => file.path === path)?.content ?? '';
    expect(source('Core/Src/usb_bsp.c')).toContain('RCC_AHB2Periph_OTG_FS');
    expect(source('Core/Src/usb_bsp.c')).toContain('GPIO_AF_OTG1_FS');
    expect(source('Core/Src/usb_bsp.c')).toContain('OTG_FS_IRQn');
    expect(source('Core/Src/stl_usb.c')).toContain('USBD_Init');
    expect(source('Core/Src/stl_usb.c')).toContain('USB_OTG_FS_CORE_ID');
    expect(source('Core/Src/stl_usb_irq.c')).toContain('USBD_OTG_ISR_Handler');
    expect(source('Core/Inc/usb_conf.h')).toContain('stm32f4xx.h');
    expect(source('CMakeLists.txt')).toContain('STM32_USB_OTG_Driver');
  });
});
