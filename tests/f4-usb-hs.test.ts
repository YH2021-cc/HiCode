import { describe, expect, it } from 'vitest';
import { loadProjectFile, resolveProject } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';

describe('STM32F4 USB OTG HS 代码生成', () => {
  it('F407 生成 HS ULPI 引脚、核心和中断', async () => {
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
      PC0: { signal: 'USB_OTG_HS_ULPI_STP' },
      PC2: { signal: 'USB_OTG_HS_ULPI_DIR' },
      PC3: { signal: 'USB_OTG_HS_ULPI_NXT' },
      PA3: { signal: 'USB_OTG_HS_ULPI_D0' },
      PA5: { signal: 'USB_OTG_HS_ULPI_CK' },
      PB0: { signal: 'USB_OTG_HS_ULPI_D1' },
      PB1: { signal: 'USB_OTG_HS_ULPI_D2' },
      PB10: { signal: 'USB_OTG_HS_ULPI_D3' },
      PB11: { signal: 'USB_OTG_HS_ULPI_D4' },
      PB12: { signal: 'USB_OTG_HS_ULPI_D5' },
      PB13: { signal: 'USB_OTG_HS_ULPI_D6' },
      PB5: { signal: 'USB_OTG_HS_ULPI_D7' },
    };
    project.peripherals = {
      USB_OTG_HS: { mode: 'Enabled', params: { usbRole: 'device' } },
    };
    const resolved = await resolveProject(project);
    expect(resolved.diagnostics.filter((item) => item.severity === 'error')).toEqual([]);
    const files = renderProject(resolved);
    const source = (path: string) => files.find((file) => file.path === path)?.content ?? '';
    expect(source('Core/Inc/usb_conf.h')).toContain('USB_OTG_HS_CORE');
    expect(source('Core/Src/usb_bsp.c')).toContain('GPIO_AF_OTG2_HS');
    expect(source('Core/Src/usb_bsp.c')).toContain('RCC_AHB1Periph_OTG_HS');
    expect(source('Core/Src/stl_usb.c')).toContain('USB_OTG_HS_CORE_ID');
    expect(source('Core/Src/stl_usb_irq.c')).toContain('OTG_HS_IRQHandler');
    expect(source('CMakeLists.txt')).toContain('STM32_USB_OTG_Driver');
  });
});
