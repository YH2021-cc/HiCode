export interface MiddlewareEntry {
  id: string;
  category: 'FreeRTOS' | 'LVGL' | 'lwIP' | 'FatFs' | 'mbedTLS';
  name: string;
  version: string;
  url: string;
  description: string;
  cmsis?: boolean;
}

export const MIDDLEWARE_CATALOG: MiddlewareEntry[] = [
  {
    id: 'freertos-202604-01-cmsis-v2',
    category: 'FreeRTOS',
    name: 'FreeRTOS LTS + CMSIS-RTOS v2',
    version: '202604.01 LTS',
    url: 'https://github.com/FreeRTOS/FreeRTOS-Kernel/archive/refs/tags/V11.3.1.zip',
    description: '使用 CMSIS-RTOS v2 封装层，API 与 STM32Cube 中间件一致。',
    cmsis: true,
  },
  {
    id: 'freertos-202406-05-cmsis-v2',
    category: 'FreeRTOS',
    name: 'FreeRTOS LTS + CMSIS-RTOS v2',
    version: '202406.05 LTS',
    url: 'https://github.com/FreeRTOS/FreeRTOS-Kernel/archive/refs/tags/V11.1.0.zip',
    description: '使用 CMSIS-RTOS v2 封装层，API 与 STM32Cube 中间件一致。',
    cmsis: true,
  },
  {
    id: 'freertos-202210-01-cmsis-v2',
    category: 'FreeRTOS',
    name: 'FreeRTOS LTS + CMSIS-RTOS v2',
    version: '202210.01 LTS',
    url: 'https://github.com/FreeRTOS/FreeRTOS-Kernel/archive/refs/tags/V10.5.1.zip',
    description: '使用 CMSIS-RTOS v2 封装层，API 与 STM32Cube 中间件一致。',
    cmsis: true,
  },
  {
    id: 'freertos-202012-05-cmsis-v2',
    category: 'FreeRTOS',
    name: 'FreeRTOS LTS + CMSIS-RTOS v2',
    version: '202012.05 LTS',
    url: 'https://github.com/FreeRTOS/FreeRTOS-Kernel/archive/refs/tags/V10.4.3.zip',
    description: '使用 CMSIS-RTOS v2 封装层，API 与 STM32Cube 中间件一致。',
    cmsis: true,
  },
  {
    id: 'lvgl-7.11.0',
    category: 'LVGL',
    name: 'LVGL',
    version: 'v7.11.0',
    url: 'https://github.com/lvgl/lvgl/archive/refs/tags/v7.11.0.zip',
    description: '旧版 LVGL，适合小资源 F1 工程和已有 v7 代码。',
  },
  {
    id: 'lvgl-8.4.0',
    category: 'LVGL',
    name: 'LVGL',
    version: 'v8.4.0',
    url: 'https://github.com/lvgl/lvgl/archive/refs/tags/v8.4.0.zip',
    description: '稳定的 v8 LTS 分支，组件和文档完善。',
  },
  {
    id: 'lvgl-9.3.0',
    category: 'LVGL',
    name: 'LVGL',
    version: 'v9.3.0',
    url: 'https://github.com/lvgl/lvgl/archive/refs/tags/v9.3.0.zip',
    description: 'LVGL v9 新版渲染架构，支持新控件与矢量图形。',
  },
  {
    id: 'lvgl-9.6.0',
    category: 'LVGL',
    name: 'LVGL',
    version: 'v9.6.0',
    url: 'https://github.com/lvgl/lvgl/archive/refs/tags/v9.6.0.zip',
    description: 'LVGL v9.6 维护版本，继续使用 v9 API。',
  },
  {
    id: 'lvgl-9.5.0',
    category: 'LVGL',
    name: 'LVGL',
    version: 'v9.5.0',
    url: 'https://github.com/lvgl/lvgl/archive/refs/tags/v9.5.0.zip',
    description: 'LVGL v9.5 维护版本，继续使用 v9 API。',
  },
  {
    id: 'lvgl-9.4.0',
    category: 'LVGL',
    name: 'LVGL',
    version: 'v9.4.0',
    url: 'https://github.com/lvgl/lvgl/archive/refs/tags/v9.4.0.zip',
    description: 'LVGL v9.4 维护版本，继续使用 v9 API。',
  },
  {
    id: 'lwip-2.1.3',
    category: 'lwIP',
    name: 'lwIP',
    version: '2.1.3',
    url: 'https://download.savannah.nongnu.org/releases/lwip/lwip-2.1.3.zip',
    description: '经典稳定版 lwIP，适合 ENC28J60 等轻量以太网方案。',
  },
  {
    id: 'lwip-2.2.0',
    category: 'lwIP',
    name: 'lwIP',
    version: '2.2.0',
    url: 'https://download.savannah.nongnu.org/releases/lwip/lwip-2.2.0.zip',
    description: 'lwIP 2.2 稳定版，支持 IPv4/IPv6、DHCP、DNS、TCP/UDP。',
  },
  {
    id: 'fatfs-r0.15',
    category: 'FatFs',
    name: 'FatFs',
    version: 'R0.15',
    url: 'http://elm-chan.org/fsw/ff/archives/ff15.zip',
    description: '通用 FAT/exFAT 文件系统，可用于 SD 卡和 SPI Flash。',
  },
  {
    id: 'mbedtls-3.6.0',
    category: 'mbedTLS',
    name: 'Mbed TLS',
    version: '3.6.0 LTS',
    url: 'https://github.com/Mbed-TLS/mbedtls/archive/refs/tags/mbedtls-3.6.0.zip',
    description: 'TLS/SSL 与加密算法库，用于 HTTPS、MQTT over TLS。',
  },
];
