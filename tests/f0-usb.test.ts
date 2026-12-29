import { describe, expect, it } from 'vitest';
import { loadProjectFile, resolveProject } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';
import { f0VendorFiles } from '../src/codegen/f0.js';

describe('STM32F0 USB HID 生成', () => {
  it('生成 USB HID 设备工程并从 ST USB-FS-Device 库拷贝驱动', async () => {
    const project = await loadProjectFile('workspace/STM32F103C8Tx/STM32F103C8Tx.mgproj');
    project.device = { id: 'st.stm32f0/STM32F072CBTx', package: 'LQFP48', pack: 'st.stm32f0@0.1.0' };
    project.clocks = { sources: { HSE: { enabled: true, freq: 8_000_000 } }, targets: { SYSCLK: 48_000_000 } };
    project.pins = {
      PA11: { signal: 'USB_DM' },
      PA12: { signal: 'USB_DP' },
    };
    project.peripherals = {
      USB: {
        mode: 'Enabled',
        params: { usbClass: 'hid', vid: '0x1234', pid: '0x5678' },
        irqs: [{ name: 'USB', irq: 'USB_IRQn', enabled: true, preempt: 1, sub: 0 }],
      },
    };
    project.sdk = { adapter: 'st-spl-f0', path: 'packages/st.spl.f0', mode: 'copy' };
    project.toolchain = { id: 'cmake-gcc', compiler: 'gcc', generateUnderRoot: false, heapSize: '0x200', stackSize: '0x400' };
    const resolved = await resolveProject(project, { packsRoot: 'packs' });
    const files = renderProject(resolved);
    expect(files.find((file) => file.path === 'Core/Src/stl_usb.c')?.content).toContain('USBD_Init');
    expect(files.find((file) => file.path === 'Core/Src/stl_usb.c')?.content).toContain('USBD_HID_SendReport');
    expect(files.find((file) => file.path === 'Core/Src/stm32f0xx_it.c')?.content).toContain('USB_Istr()');
    const vendor = f0VendorFiles(resolved).map((file) => file.path);
    expect(vendor).toContain('Drivers/STM32_USB_Device_Driver/src/usb_core.c');
    expect(vendor).toContain('Drivers/STM32_USB_Device_Library/Class/hid/src/usbd_hid_core.c');
    expect(vendor).toContain('Core/Src/usbd_desc.c');
    const desc = f0VendorFiles(resolved).find((file) => file.path === 'Core/Src/usbd_desc.c')?.content ?? '';
    expect(desc).toContain('0x1234');
    expect(desc).toContain('0x5678');
    const cmake = files.find(f => f.path === 'CMakeLists.txt')!.content;
    expect(cmake).toContain('Core/Src/usb_bsp.c');
    expect(cmake).toContain('Core/Src/stl_usb.c');
    project.pins = {};
    project.peripherals = {};
    const disabled = renderProject(await resolveProject(project, { packsRoot: 'packs' }))
      .find(f => f.path === 'CMakeLists.txt')!.content;
    expect(disabled).toContain('list(FILTER CORE_SOURCES EXCLUDE REGEX');
    expect(disabled).not.toMatch(/Core\/Src\/(usb_bsp|usbd_desc|stl_usb|freertos)\.c/);
  });
});
