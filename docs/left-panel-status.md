# 左侧外设与 System Core 完成度

## System Core

| 项目 | UI | 代码生成 | 未完成 |
|---|---|---|---|
| GPIO | 完成 | `stl_gpio.c/h` | - |
| DMA | 面板、聚合显示 | `stl_dma.c/h` 统一时钟；通道初始化仍在外设 | 统一通道初始化/冲突检测 |
| NVIC | 完成 | `stl_nvic.c/h`、`stl_it.c` | 仅生成使能，不含业务中断处理 |
| IWDG | 有配置面板 | `stl_wdg.c/h` | 喂狗与 EWI 中断业务 |
| WWDG | 有配置面板 | `stl_wdg.c/h` | EWI 中断业务 |

## Analog

| 项目 | UI | 代码生成 | 未完成 |
|---|---|---|---|
| ADC | 完成基础面板 | `stl_adc.c/h` + DMA + 注入/看门狗/触发 | ADC 中断业务 |
| DAC | 完成基础面板 | `stl_dac.c/h` + DMA + 触发映射 | 中断处理 |

## Timers

| 项目 | UI | 代码生成 | 未完成 |
|---|---|---|---|
| TIM | PWM、输入捕获、Slave、Trigger、BDTR、DMA | `stl_tim.c/h` | 编码器模式、单脉冲、互补输出、ETR 完整配置、全部输出比较模式 |
| RTC | F1/F4 分开 | `stl_rtc.c/h` | F4 WakeUp、Output、Calibration、Timestamp 代码；Alarm B 代码；中断处理 |

## Connectivity

| 项目 | UI | 代码生成 | 未完成 |
|---|---|---|---|
| USART/UART | 异步、半双工、多机、IrDA、LIN、SmartCard | `stl_uart.c/h` + DMA + 中断 | 业务层协议栈 |
| SPI | 有面板 | `stl_spi.c/h` + GPIO + DMA | 中断 |
| I2C | 有面板 | `stl_i2c.c/h` + GPIO + DMA | 中断 |
| CAN | 有面板 | `stl_can.c/h` | 中断处理、多组滤波器、FIFO 业务 |
| ETH | **不支持** | **无** | 当前 F1/F4 SPL 包中没有 `stm32f10x_eth.c/h` 或 `stm32f4xx_eth.c/h`，已从左侧目录移除 ETH |
| USB | 仅通用面板 | **无** | 设备/主机代码与中间件 |
| SDIO | 完成基础面板 | `stl_sdio.c/h` + DMA + 命令/块读写 | 文件系统/协议层 |
| FSMC | 完成面板 | `stl_fsmc.c/h`（NOR/NAND/PC Card 时序） | 高级寄存器选项逐项核对 |

## Computing

| 项目 | 状态 |
|---|---|
| CRC | 已接入 | `stl_crc.c/h` | 具体校验调用业务 |
| RNG / CRYP / HASH | 未实现 | 无 | 全部 |

## Middleware

| 项目 | 状态 |
|---|---|
| FreeRTOS | 仅占位 |
| FatFS | 仅占位 |
| LwIP | 仅占位 |
| USB_Device | 仅占位 |

## 说明

- “有面板”不等于代码生成完成。
- 当前 125 个 F1 型号的编译验证覆盖：USART、TIM、ADC、DAC、CAN、SDIO、RTC、FSMC。
- SPI、I2C、ETH、USB、IWDG、WWDG、CRC 等仍未进入代码生成验证。
