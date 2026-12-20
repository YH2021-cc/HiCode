import { describe, expect, it } from 'vitest';
import { loadProjectFile, resolveProject } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';

import { fsLayout, otgSignals } from '../src/core/f1Usb.js';
import { planActivation } from '../app/shared/activation.js';

describe('F1 USB resource planning', () => {
  it('allocates aligned PMA buffers for CDC and odd-sized custom HID reports', () => {
    const cdc = fsLayout({ usbClass: 'cdc' });
    expect(cdc.rows.map(x => x.offset)).toEqual([32, 96, 160, 224, 232]);
    expect(cdc.used).toBe(296);
    const custom = fsLayout({ usbClass: 'custom', reportIn: 7, reportOut: 63 });
    expect(custom.rows[3]?.offset).toBe(152);
    expect(custom.used).toBe(216);
    expect(fsLayout({ usbClass: 'keyboard' }).tx).toBe(8);
  });

  it('reserves ID only for dual role and respects VBUS sensing', () => {
    expect(otgSignals({ usbRole: 'host', vbusSensing: false })).toEqual(['USB_OTG_FS_DM','USB_OTG_FS_DP']);
    expect(otgSignals({ usbRole: 'otg' })).toContain('USB_OTG_FS_ID');
  });

  it('blocks remapped CAN and USB together before changing pins', async () => {
    const project = await loadProjectFile('workspace/STM32F103C8Tx/STM32F103C8Tx.mgproj');
    project.peripherals = { CAN1: { mode: 'Enabled' } };
    project.pins = { PB8: { signal: 'CAN1_RX' } };
    const state = { pins: [], objectConfigs: {} } as unknown as Parameters<typeof planActivation>[1];
    expect(() => planActivation(project, state, { instance: 'USB', mode: 'Enabled' })).toThrow(/SRAM/);
    expect(project.pins.PB8?.signal).toBe('CAN1_RX');
  });

  it('renders CDC descriptors and diagnoses a disabled stack IRQ', async () => {
    const project = await loadProjectFile('workspace/STM32F103C8Tx/STM32F103C8Tx.mgproj');
    project.pins = { PA11: { signal: 'USB_DM' }, PA12: { signal: 'USB_DP' } };
    project.peripherals = { USB: { mode: 'Enabled', params: { usbClass: 'cdc' } } };
    const files = renderProject(await resolveProject(project));
    expect(files.find(f => f.path === 'Core/Inc/usb_desc.h')?.content).toMatch(/SIZ_CONFIG_DESC\s+67/);
    expect(files.find(f => f.path === 'Core/Inc/stl_usb.h')?.content).toContain('USB_CDC_Transmit');
    project.peripherals.USB!.irqs = [{ name: 'USB LP', irq: 'USB_LP_CAN1_RX0_IRQn', enabled: false, preempt: 0, sub: 0 }];
    expect((await resolveProject(project)).diagnostics.some(d => d.code === 'USB_IRQ')).toBe(true);
  });
});

describe('STM32F1 USB Device FS 代码生成', () => {
  it('F103C8 生成 USB HID、时钟、GPIO 和中断', async () => {
    const project = await loadProjectFile('workspace/STM32F103C8Tx/STM32F103C8Tx.mgproj');
    project.device.id = 'st.stm32f1/STM32F103C8Tx';
    project.device.package = 'LQFP48';
    project.pins = {
      PA11: { signal: 'USB_DM' },
      PA12: { signal: 'USB_DP' },
    };
    project.peripherals = {
      USB: {
        mode: 'Enabled',
        params: { vid: '0x1234', pid: '0x5678', manufacturer: 'Demo', product: 'Demo HID', maxPower: 100 },
      },
    };
    const files = renderProject(await resolveProject(project));
    const source = (path: string) => files.find((file) => file.path === path)?.content ?? '';
    expect(source('Core/Src/stl_usb.c')).toContain('USB_Init');
    expect(source('Core/Src/stl_usb.c')).toContain('GPIO_Pin_11 | GPIO_Pin_12');
    expect(source('Core/Src/stl_usb.c')).toContain('USB_LP_CAN1_RX0_IRQn');
    expect(source('Core/Src/stl_usb_irq.c')).toContain('USB_Istr');
    expect(source('Core/Src/usb_desc.c')).toContain('0x34, 0x12');
    expect(source('Core/Src/usb_desc.c')).toContain('0x78, 0x56');
    expect(source('Core/Inc/usb_desc.h')).toContain('JOYSTICK_SIZ_STRING_PRODUCT             18');
    expect(files.some((file) => file.path === 'Core/Src/usb_prop.c')).toBe(true);
  });


  it('125 个 F1 型号的 USB 能力和引脚与 CubeMX 一致', async () => {
    const { readdirSync, readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const dir = join('packs', 'st.stm32f1', 'devices');
    let fsCount = 0;
    let otgCount = 0;
    for (const name of readdirSync(dir).filter((file) => file.endsWith('.json'))) {
      const device = JSON.parse(readFileSync(join(dir, name), 'utf8')) as {
        usb?: string | null;
        packages: { pins: { name: string; mux?: { signal: string }[] }[] }[];
      };
      const signals = new Set(
        device.packages[0]!.pins.flatMap((pin) => (pin.mux ?? []).map((mux) => mux.signal)),
      );
      if (device.usb === 'fs') {
        fsCount += 1;
        expect(signals.has('USB_DM')).toBe(true);
        expect(signals.has('USB_DP')).toBe(true);
        expect(signals.has('USB_OTG_FS_DM')).toBe(false);
      } else if (device.usb === 'otg') {
        otgCount += 1;
        expect(signals.has('USB_OTG_FS_DM')).toBe(true);
        expect(signals.has('USB_OTG_FS_DP')).toBe(true);
        expect(signals.has('USB_OTG_FS_VBUS')).toBe(true);
        expect(signals.has('USB_OTG_FS_ID')).toBe(true);
      } else {
        expect(signals.has('USB_DM')).toBe(false);
        expect(signals.has('USB_OTG_FS_DM')).toBe(false);
      }
    }
    expect(fsCount).toBe(57);
    expect(otgCount).toBe(13);
  });

  it('没有 USB 能力的 F100 不生成 USB', async () => {
    const project = await loadProjectFile('workspace/STM32F103C8Tx/STM32F103C8Tx.mgproj');
    project.device.id = 'st.stm32f1/STM32F100C8Tx';
    project.device.package = 'LQFP48';
    const files = renderProject(await resolveProject(project));
    expect(files.some((file) => file.path === 'Core/Src/stl_usb.c')).toBe(false);
  });
});
