import type { DeviceDescriptor, PackManifest } from '../core/types.js';

/**
 * 厂商适配层契约。
 *
 * 一个品牌只需要实现：
 * 1. DeviceSource：发现/导入器件；
 * 2. ClockAdapter：时钟图；
 * 3. CodegenBackend：SDK 与工程文件；
 * 4. ProjectBackend：CMake/MDK/IAR。
 *
 * UI、引脚求解和工程解析不感知厂商。
 */
export interface VendorAdapter {
  id: string;
  vendor: string;
  displayName: string;
  /** 包 ID 或厂商 ID 匹配 */
  matches(packId: string, vendor?: string): boolean;
  /** 用于导入器写出 pack.json 的模板 */
  defaultSdkAdapter: string;
  /** 厂商特有代码生成后端 */
  codegenBackend: string;
}

export interface ImportedDevice {
  name: string;
  family: string;
  subFamily?: string;
  vendor: string;
  core: DeviceDescriptor['core'];
  memory: DeviceDescriptor['memory'];
  packages: Array<{ name: string; pinCount?: number }>;
  source: string;
}

export interface VendorPackDraft {
  manifest: PackManifest;
  devices: DeviceDescriptor[];
  warnings: string[];
}
