import { ethDriverConfig } from './eth.js';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { ResolvedProject } from '../core/types.js';
import { expandEnv } from './generate.js';
import { getCodegenBackend } from './backends.js';
import { resolveVendorAdapter } from '../vendor/registry.js';

export interface VendorFile {
  /** 相对工程根目录的目标路径 */
  path: string;
  /** SDK 中的源文件绝对路径 */
  from: string;
  /** 覆盖写入内容（用于补丁启动文件） */
  content?: string;
}

function patchStartup(text: string, heap?: string, stack?: string): string {
  const hex = (value: string | undefined, fallback: string) => {
    const parsed = Number.parseInt(value ?? '', 16);
    return Number.isFinite(parsed) ? `0x${parsed.toString(16).toUpperCase().padStart(8, '0')}` : fallback;
  };
  const heapValue = hex(heap, '0x00000200');
  const stackValue = hex(stack, '0x00000400');
  return text
    .replace(/(Stack_Size\s+EQU\s+)0x[0-9A-Fa-f]+/, `$1${stackValue}`)
    .replace(/(Heap_Size\s+EQU\s+)0x[0-9A-Fa-f]+/, `$1${heapValue}`);
}

/**
 * SDK copy 模式：把生成工程需要的厂商文件复制到工程内，使其自包含。
 * reference 模式返回空数组，由 CMake 直接引用 SDK 路径。
 */
export async function planSdkFiles(
  r: ResolvedProject,
  neededSources?: ReadonlySet<string>,
  neededHeaders?: ReadonlySet<string>,
): Promise<VendorFile[]> {
  const adapter = resolveVendorAdapter(r.file.device.pack.split('@')[0]!, r.device.vendor);
  const backend = adapter ? getCodegenBackend(adapter.codegenBackend) : undefined;
  if (backend) return backend.vendorFiles(r);
  const mode = r.file.sdk.mode ?? 'copy';
  const files: VendorFile[] = [];
  // The optional SPL Ethernet driver is separate from the referenced MCU SDK.
  if (r.file.peripherals?.ETH?.mode && r.file.peripherals.ETH.mode!=='Disabled') {
    const f1=r.device.family==='STM32F1';
    const driver=f1?'STM32_ETH_Driver':'STM32F4x7_ETH_Driver';
    const base=(f1?process.env.MGCODE_ETH_PACKAGE:process.env.MGCODE_ETH_F4_PACKAGE)??
      join(process.cwd(),f1?'packages/st.eth.f107':'packages/st.eth.f4','Libraries',driver);
    const config=f1?'stm32_eth.h':'stm32f4x7_eth_conf.h';
    for(const dir of ['inc','src']){
      for(const name of (await readdir(join(base,dir))).sort()){
        const from=join(base,dir,name);
        files.push({path:'Drivers/'+driver+'/'+dir+'/'+name,from,
          content:name===config?ethDriverConfig(r,await readFile(from,'utf8')):undefined});
      }
    }
  }
  if (mode === 'reference') return files;

  const sdk = expandEnv(r.file.sdk.path ?? process.env.MGCODE_SDK_F4 ?? '').replaceAll('\\', '/');
  if (!sdk) {
    throw new Error('SDK copy 模式需要 sdk.path 或环境变量 MGCODE_SDK_F4');
  }

  const pushStartup = async (targetPath: string, from: string) => {
    if (r.file.toolchain.id === 'mdk') {
      const content = patchStartup(await readFile(from, 'utf8'), r.file.toolchain.heapSize, r.file.toolchain.stackSize);
      files.push({ path: targetPath, from, content });
    } else {
      files.push({ path: targetPath, from });
    }
  };

  const necessary = r.file.sdk.copyAll !== true && neededSources && neededSources.size > 0;
  const addDir = async (fromDir: string, toDir: string, filter?: (name: string) => boolean): Promise<void> => {
    let entries: string[];
    try {
      entries = await readdir(fromDir);
    } catch {
      throw new Error(`SDK 目录不存在: ${fromDir}`);
    }
    for (const name of [...entries].sort()) {
      if (filter && !filter(name)) continue;
      files.push({ path: `${toDir}/${name}`, from: join(fromDir, name) });
    }
  };

  await addDir(join(sdk, 'Libraries/CMSIS/Include'), 'Drivers/CMSIS/Include');

  if (r.device.family.startsWith('STM32F1')) {
    await addDir(
      join(sdk, 'Libraries/CMSIS/Device/ST/STM32F10x/Include'),
      'Drivers/CMSIS/Device/ST/STM32F10x/Include',
    );
    files.push({
      path: 'Drivers/CMSIS/Device/ST/STM32F10x/Source/Templates/system_stm32f10x.c',
      from: join(
        sdk,
        'Libraries/CMSIS/Device/ST/STM32F10x/Source/Templates/system_stm32f10x.c',
      ),
    });
    const chip = r.device.id.split('/')[1] ?? '';
    const flashK = Math.floor(r.device.memory.flash / 1024);
    const valueLine = chip.startsWith('STM32F100');
    const connectivity = /^STM32F10[57]/.test(chip);
    let density: string;
    if (valueLine) {
      density = flashK <= 32 ? 'ld_vl' : flashK <= 128 ? 'md_vl' : flashK <= 512 ? 'hd_vl' : 'xl_vl';
    } else if (connectivity) {
      density = 'cl';
    } else {
      density = flashK <= 32 ? 'ld' : flashK <= 128 ? 'md' : flashK <= 512 ? 'hd' : 'xl';
    }
    const startupDir = r.file.toolchain.id === 'mdk' ? 'arm' : 'gcc_ride7';
    await pushStartup(
      `startup_stm32f10x_${density}.s`,
      join(sdk, `Libraries/CMSIS/Device/ST/STM32F10x/Source/Templates/${startupDir}/startup_stm32f10x_${density}.s`),
    );
    await addDir(
      join(sdk, 'Libraries/STM32F10x_StdPeriph_Driver/inc'),
      'Drivers/STM32F10x_StdPeriph_Driver/inc',
      necessary && neededHeaders ? (name) => neededHeaders.has(name) : undefined,
    );
    await addDir(
      join(sdk, 'Libraries/STM32F10x_StdPeriph_Driver/src'),
      'Drivers/STM32F10x_StdPeriph_Driver/src',
      necessary ? (name) => neededSources!.has(name) : undefined,
    );
    if (r.file.peripherals?.USB?.mode) {
      const usbPackage =
        process.env.MGCODE_USB_PACKAGE ??
        join(process.cwd(), 'packages/st.usb-fs.f1/Libraries/STM32_USB-FS-Device_Driver');
      await addDir(join(usbPackage, 'inc'), 'Drivers/STM32_USB-FS-Device_Driver/inc');
      await addDir(join(usbPackage, 'src'), 'Drivers/STM32_USB-FS-Device_Driver/src');
    }
    if (r.file.peripherals?.USB_OTG_FS?.mode || r.file.peripherals?.USB_OTG_HS?.mode) {
      const otgPackage =
        process.env.MGCODE_USB_OTG_PACKAGE ??
        join(process.cwd(), 'packages/st.usb-otg.f1/Libraries');
      await addDir(join(otgPackage, 'STM32_USB_OTG_Driver/inc'), 'Drivers/STM32_USB_OTG_Driver/inc');
      await addDir(join(otgPackage, 'STM32_USB_OTG_Driver/src'), 'Drivers/STM32_USB_OTG_Driver/src');
      await addDir(join(otgPackage, 'STM32_USB_Device_Library/Core/Inc'), 'Drivers/STM32_USB_Device_Library/Core/Inc');
      await addDir(join(otgPackage, 'STM32_USB_Device_Library/Core/Src'), 'Drivers/STM32_USB_Device_Library/Core/Src');
      await addDir(join(otgPackage, 'STM32_USB_Device_Library/Class/HID/Inc'), 'Drivers/STM32_USB_Device_Library/Class/HID/Inc');
      await addDir(join(otgPackage, 'STM32_USB_Device_Library/Class/HID/Src'), 'Drivers/STM32_USB_Device_Library/Class/HID/Src');
      await addDir(join(otgPackage, 'STM32_USB_HOST_Library/Core/Inc'), 'Drivers/STM32_USB_HOST_Library/Core/Inc');
      await addDir(join(otgPackage, 'STM32_USB_HOST_Library/Core/Src'), 'Drivers/STM32_USB_HOST_Library/Core/Src');
      await addDir(join(otgPackage, 'STM32_USB_HOST_Library/Class/HID/Inc'), 'Drivers/STM32_USB_HOST_Library/Class/HID/Inc');
      await addDir(join(otgPackage, 'STM32_USB_HOST_Library/Class/HID/Src'), 'Drivers/STM32_USB_HOST_Library/Class/HID/Src');
    }
    return files;
  }

  await addDir(
    join(sdk, 'Libraries/CMSIS/Device/ST/STM32F4xx/Include'),
    'Drivers/CMSIS/Device/ST/STM32F4xx/Include',
  );

  files.push({
    path: 'Drivers/CMSIS/Device/ST/STM32F4xx/Source/Templates/system_stm32f4xx.c',
    from: join(sdk, 'Libraries/CMSIS/Device/ST/STM32F4xx/Source/Templates/system_stm32f4xx.c'),
  });
  const f4chip = r.device.id.split('/')[1] ?? '';
  const f4series = /^STM32F(\d{3})/.exec(f4chip)?.[1] ?? '';
  const f4startup = f4series === '401'
    ? 'startup_stm32f401xx.s'
    : f4series === '411'
      ? 'startup_stm32f411xe.s'
      : f4series === '446'
        ? 'startup_stm32f446xx.s'
        : f4series === '427' || f4series === '437'
          ? 'startup_stm32f427_437xx.s'
          : f4series === '429' || f4series === '439'
            ? 'startup_stm32f429_439xx.s'
            : 'startup_stm32f40_41xxx.s';
  const f4startupDir = r.file.toolchain.id === 'mdk' ? 'arm' : 'gcc_ride7';
  await pushStartup(
    f4startup,
    join(sdk, `Libraries/CMSIS/Device/ST/STM32F4xx/Source/Templates/${f4startupDir}/${f4startup}`),
  );

  await addDir(
    join(sdk, 'Libraries/STM32F4xx_StdPeriph_Driver/inc'),
    'Drivers/STM32F4xx_StdPeriph_Driver/inc',
    necessary && neededHeaders ? (name) => neededHeaders.has(name) : undefined,
  );
  await addDir(
    join(sdk, 'Libraries/STM32F4xx_StdPeriph_Driver/src'),
    'Drivers/STM32F4xx_StdPeriph_Driver/src',
    necessary ? (name) => neededSources!.has(name) : undefined,
  );

  if (r.file.peripherals?.USB_OTG_FS?.mode || r.file.peripherals?.USB_OTG_HS?.mode) {
    const otgPackage = process.env.MGCODE_USB_OTG_PACKAGE ?? join(process.cwd(), 'packages/st.usb-otg.f1/Libraries');
    await addDir(join(otgPackage, 'STM32_USB_OTG_Driver/inc'), 'Drivers/STM32_USB_OTG_Driver/inc');
    await addDir(join(otgPackage, 'STM32_USB_OTG_Driver/src'), 'Drivers/STM32_USB_OTG_Driver/src');
    await addDir(join(otgPackage, 'STM32_USB_Device_Library/Core/Inc'), 'Drivers/STM32_USB_Device_Library/Core/Inc');
    await addDir(join(otgPackage, 'STM32_USB_Device_Library/Core/Src'), 'Drivers/STM32_USB_Device_Library/Core/Src');
    await addDir(join(otgPackage, 'STM32_USB_Device_Library/Class/HID/Inc'), 'Drivers/STM32_USB_Device_Library/Class/HID/Inc');
    await addDir(join(otgPackage, 'STM32_USB_Device_Library/Class/HID/Src'), 'Drivers/STM32_USB_Device_Library/Class/HID/Src');
    await addDir(join(otgPackage, 'STM32_USB_HOST_Library/Core/Inc'), 'Drivers/STM32_USB_HOST_Library/Core/Inc');
    await addDir(join(otgPackage, 'STM32_USB_HOST_Library/Core/Src'), 'Drivers/STM32_USB_HOST_Library/Core/Src');
    await addDir(join(otgPackage, 'STM32_USB_HOST_Library/Class/HID/Inc'), 'Drivers/STM32_USB_HOST_Library/Class/HID/Inc');
    await addDir(join(otgPackage, 'STM32_USB_HOST_Library/Class/HID/Src'), 'Drivers/STM32_USB_HOST_Library/Class/HID/Src');
  }


  for (const license of ['Package_license.md', 'Package_license.html']) {
    const from = join(sdk, license);
    try {
      await stat(from);
      files.push({ path: `Drivers/${license}`, from });
    } catch {
      // 没有该许可文件时跳过
    }
  }

  return files;
}

export function filterConfIncludes(text: string, headers: ReadonlySet<string>): string {
  return text
    .split('\n')
    .filter((line) => {
      const match = /^#include "(stm32f10x_|stm32f4xx_|misc\.)[^"]+\.h"/.exec(line.trim());
      return !match || headers.has(line.trim().match(/"([^"]+)"/)?.[1] ?? '');
    })
    .join('\n');
}
