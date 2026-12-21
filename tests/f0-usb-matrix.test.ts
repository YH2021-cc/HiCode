import { expect, it } from 'vitest';
import { loadPack } from '../src/core/pack.js';
import { resolveProject } from '../src/core/resolve.js';
import { renderProject } from '../src/codegen/generate.js';
import { planSdkFiles } from '../src/codegen/sdk.js';

it('generates F0 USB Device FS only for the 40 USB-capable models', async () => {
  const pack = 'st.stm32f0';
  const { devices } = await loadPack('packs/' + pack);
  let count = 0;
  for (const [id, device] of devices) {
    const capable = device.peripherals.some(p => p.instance === 'USB');
    expect(capable, id).toBe(/STM32F0(42|48|70|72|78)/.test(id));
    if (!capable) continue;
    count++;
    const pkg = device.packages[0]!;
    const project = await resolveProject({
      schema: 'mgcode.project/v1', name: 'usb', device: { id, pack, package: pkg.name },
      sdk: { adapter: 'st-spl-f0', mode: 'copy', path: 'packages/st.spl.f0' },
      toolchain: { id: 'mdk', compiler: 'armcc' },
      clocks: { sources: { HSE: { enabled: true, freq: 8000000 } }, targets: { SYSCLK: 48000000 } },
      pins: { PA11: { signal: 'USB_DM' }, PA12: { signal: 'USB_DP' } },
      peripherals: { USB: { mode: 'Enabled', params: { product: 'Demo HID', vid: '0x1234', pid: '0x4567' } } },
      codegen: { outputDir: 'out', generateProject: true, structure: 'current' },
    });
    expect(project.clock.usbHz, id).toBe(48000000);
    const files = renderProject(project);
    const get = (suffix: string) => files.find(f => f.path.endsWith('/' + suffix))!.content;
    expect(get('Project.uvprojx')).toContain('usbd_hid_core.c');
    expect(get('stl_usb.h')).toContain('STL_USB_SendReport');
    expect(get('stm32f0xx_it.c')).toContain('USB_Istr();');
    expect(get('stl_usb.c').includes('SYSCFG_CFGR1_PA11_PA12_RMP')).toBe(/^(TSSOP20|UFQFPN28)$/.test(pkg.name));
    const vendor = await planSdkFiles(project);
    const desc = vendor.find(f => f.path.endsWith('usbd_desc.c'))!.content;
    expect(desc).toContain('Demo HID');
    expect(desc).toContain('0x1234');
    expect(desc).toContain('0x4567');
    expect(vendor.find(f => f.path.endsWith('usb_bsp.c'))!.content).not.toContain('RCC_USBCLKConfig(');
  }
  expect(count).toBe(40);
}, 45000);
