# STM32F0 支持状态

> 数据来源：STM32CubeMX 官方数据库（GPIO AF / NVIC / DMA）与 STM32F0 标准外设库 1.6.0。

## 已支持

| 模块 | 状态 |
|---|---|
| 器件 | 111 个 F0 型号，LQFP/UFQFPN/BGA 等封装 |
| 引脚 | 真实 AF 编号、上下拉/速度/输出类型/初始电平、EXTI |
| 时钟 | HSE/HSI/HSI48/LSE/LSI、PLL、AHB/APB、ADC 分频、USB 时钟、MCO、CSS、SysTick |
| GPIO | 输入/输出/模拟、AF、标签宏写入 `main.h` |
| USART | 多实例、异步/同步/半双工/多机/IrDA/LIN/SmartCard、流控、DMA |
| SPI | 主从/方向/8/16 位/CPOL/CPHA/NSS/分频/First Bit/CRC/TI/NSS 输出/DMA |
| I2C | TIMINGR 计算、标准/快速模式、双地址、GC、NoStretch、模拟/数字滤波、SMBus |
| TIM | 高级/通用/基本定时器、时基、通道 PWM/输入捕获、编码器、触发/主从、BDTR、DMA/中断 |
| ADC | 分辨率、数据对齐、连续转换、触发、通道采样时间、模拟看门狗、DMA |
| COMP | 反相输入、输出路由、极性、迟滞、速度/功耗模式 |
| HDMI-CEC | 本机地址、监听模式、SFT/容差/错误生成选项、收发中断 |
| TSC | 触摸通道/组、电荷转移时序、扩频、脉冲发生器、最大计数、采集中断 |
| USB | USB FS Device HID（ST USB-FS-Device Library，非 HAL） |
| DAC/DAC1 | 输出、缓冲、触发、噪声/三角波、幅度、underrun、DMA |
| CAN | 位时序、工作模式、TTCM/ABOM/AWUM/NART/RFLM/TXFP、滤波器 |
| I2S | 主从收发、Philips/MSB/LSB/PCM、数据格式、MCLK、音频频率 |
| DMA | DMA1 通道、外设地址、方向、宽度、增量、循环/普通、优先级、TC/HT/TE、通道 remap |
| NVIC | F0 共享向量、2 位抢占优先级、外设 IRQ |
| RTC | 时钟源、异步/同步预分频、时间日期、Alarm A、WakeUp、中断 |
| IWDG/WWDG | 预分频、重装载、窗口、EWI |
| CRC | 复位/基础初始化 |
| FreeRTOS | 默认任务、任务、队列、定时器、二值/计数信号量、互斥量、递归互斥量、事件组 |
| 工程 | MDK（器件专用 startup、`stm32f0xx_it.c`、堆栈）、CMake（TrueSTUDIO GCC startup） |
| 烧录 | STM32CubeProgrammer / OpenOCD `target/stm32f0x.cfg` |

## 明确未支持

- **USB 类**：当前只生成 HID；CDC/MSC/DFU 等类尚未接入面板。

## 验证

```bash
# 111 型号 Keil MDK
npx tsx scripts/validate-f0-mdk.ts

# 111 型号 CMake
$env:F0_TOOLCHAIN='cmake'; npx tsx scripts/validate-f0-mdk.ts

# 单元测试
npm test
```

目前已记录：111/111 型号 MDK 编译通过；111/111 型号 CMake 编译通过；F072/F042 的 USB HID 工程 MDK 编译通过；F072 的 USB HID CMake、FreeRTOS、TSC、COMP、CEC 工程编译通过。
