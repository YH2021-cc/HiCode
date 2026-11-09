# F1 审计状态

## 已自动化验证

| 项目 | 脚本 | 结果 |
|---|---|---|
| 中断向量 | `scripts/audit-f1-irq.ts` | 2462 项，0 缺失 |
| 外设引脚 | `scripts/audit-f1-pins.ts` | 2101 项，0 缺失 |
| DMA 能力 | `scripts/audit-f1-dma-capability.ts` | 5466 项，0 失败 |
| 最大主频 | `scripts/audit-f1-clock.ts` | 125 项，0 错误 |
| 全外设编译 | `scripts/validate-f1.ts` | 125/125 |
| USART 六模式 | `scripts/validate-f1.ts` | 各 125/125 |
| RTC LSE | `scripts/validate-f1.ts` | 125/125 |
| RTC LSI | `scripts/validate-f1.ts` | 125/125 |
| RTC HSE/128 | `scripts/validate-f1.ts` | 125/125 |

## 已实现的外设属性

- ADC：常规/注入通道、采样时间、扫描、连续、间断、看门狗、触发源、DMA、EOC 中断
- DAC：双通道、触发源、波形、输出缓冲、DMA、F100 Underrun 中断
- TIM：PWM/输入捕获、从模式、触发、BDTR、DMA、更新中断
- USART/UART：异步、硬件流控、多机、LIN、IrDA、SmartCard、半双工、DMA、RXNE 中断
- SPI/I2C：主机/从机、数据格式、DMA、事件/错误中断
- CAN：多滤波器、FIFO、RX0/RX1 中断
- SDIO：初始化、DMA、命令/读写块封装
- FSMC：NOR/NAND/PC Card、NE/NCE 过滤、数据宽度、地址线
- RTC：LSE/LSI/HSE/128、预分频、计数、闹钟
- IWDG/WWDG/CRC/DMA

## 已阻止的冲突

- 引脚被多个功能占用
- 同一信号分配多个引脚
- 同一 EXTI 线分配多个引脚
- 同一 DMA 通道/Stream 被多个请求占用
- 无 DMA2 的 F1 使用 DMA2 请求
- 外设修改后无法求解引脚

## 尚未逐字段完成

- ADC 看门狗通道选择在部分子系列的边界情况
- DAC 双通道同时 DMA 的缓冲区分离
- RTC 闹钟中断 NVIC 面板
- 每个字段与 RM0008 表格的一一对照文档
- 中断优先级分组对实际抢占行为的运行时验证

## F4

未开始，等待用户明确指示。
