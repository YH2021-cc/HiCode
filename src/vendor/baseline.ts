import { loadPack } from '../core/pack.js';

export interface VendorAudit {
  packId: string;
  vendor: string;
  devices: number;
  packages: number;
  pins: number;
  withClock: number;
  withSdkAdapter: number;
  templates: boolean;
  warnings: string[];
}

/** 通用厂商包验收：不依赖具体品牌，也不要求代码生成后端。 */
export async function auditVendorPack(dir: string): Promise<VendorAudit> {
  const pack = await loadPack(dir);
  const deviceList = [...pack.devices.values()];
  const warnings: string[] = [];
  let packages = 0;
  let pins = 0;
  let withClock = 0;
  let withSdkAdapter = 0;
  for (const device of deviceList) {
    packages += device.packages.length;
    pins += device.packages.reduce((sum, pkg) => sum + pkg.pins.length, 0);
    if (pack.clocks.has(device.clock)) withClock += 1;
    else warnings.push(`${device.id}: 缺少时钟描述 ${device.clock}`);
    if (device.sdk?.adapter) withSdkAdapter += 1;
  }
  if (deviceList.length === 0) warnings.push('器件包没有 device');
  if (pins === 0) warnings.push('没有任何引脚数据，需要 pinmux 导入');
  if (withClock === 0) warnings.push('没有可解析的时钟描述');
  const templates = Boolean(pack.templatesRoot);
  return {
    packId: pack.manifest.id,
    vendor: pack.manifest.vendor ?? '',
    devices: deviceList.length,
    packages,
    pins,
    withClock,
    withSdkAdapter,
    templates,
    warnings,
  };
}
