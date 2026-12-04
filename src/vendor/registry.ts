import type { VendorAdapter } from './types.js';

/**
 * 内置厂商适配器。
 * 新品牌加入时只注册这里，不改 UI、引脚求解或工程解析。
 */
export const ST_SPL_ADAPTERS: VendorAdapter[] = [
  {
    id: 'st.stm32f1',
    vendor: 'STMicroelectronics',
    displayName: 'STM32F1 SPL',
    matches: (packId) => packId.startsWith('st.stm32f1'),
    defaultSdkAdapter: 'st-spl-f1',
    codegenBackend: 'st-spl',
  },
  {
    id: 'gd.gd32f10x',
    vendor: 'GigaDevice',
    displayName: 'GD32F10x SPL',
    matches: (packId) => packId.startsWith('gd.gd32f10x'),
    defaultSdkAdapter: 'gd32-spl',
    codegenBackend: 'gd32-spl',
  },
  {
    id: 'gd.gd32f4xx',
    vendor: 'GigaDevice',
    displayName: 'GD32F4xx SPL',
    matches: (packId) => packId.startsWith('gd.gd32f4xx'),
    defaultSdkAdapter: 'gd32f4-spl',
    codegenBackend: 'gd32f4-spl',
  },
  {
    id: 'st.stm32f0',
    vendor: 'STMicroelectronics',
    displayName: 'STM32F0 SPL',
    matches: (packId) => packId.startsWith('st.stm32f0'),
    defaultSdkAdapter: 'st-spl-f0',
    codegenBackend: 'st-spl-f0',
  },
  {
    id: 'st.stm32f4',
    vendor: 'STMicroelectronics',
    displayName: 'STM32F4 SPL',
    matches: (packId) => packId.startsWith('st.stm32f4'),
    defaultSdkAdapter: 'st-spl-f4',
    codegenBackend: 'st-spl',
  },
];

const adapters: VendorAdapter[] = [...ST_SPL_ADAPTERS];

export function registerVendorAdapter(adapter: VendorAdapter): void {
  const index = adapters.findIndex((item) => item.id === adapter.id);
  if (index >= 0) adapters[index] = adapter;
  else adapters.push(adapter);
}

export function resolveVendorAdapter(packId: string, vendor?: string): VendorAdapter | undefined {
  return adapters.find((adapter) => adapter.matches(packId, vendor));
}

export function listVendorAdapters(): VendorAdapter[] {
  return [...adapters];
}
