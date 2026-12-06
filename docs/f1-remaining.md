# F1 尚未完成/未覆盖内容

## P0：已修复

以下问题已在后续提交修复：

- TIM 的 `clockSource`、`triggerOutput`、`masterSlaveMode`、`onePulse`、`autoReloadPreload`、`repetitionCounter`、`breakFilter`、`automaticOutput`、ETR 配置已生成
- ADC3 的 `t3cc1/t2cc3/t8cc1/t8trgo/t5cc1/t5cc3` 已映射
- ADC3 DMA 已补充为 DMA2 Channel1

历史问题保留在 `docs/f1-audit.md` 的验证记录中。

## P1：功能不完整

### TIM 高级输出

- TIM1/TIM8 的互补输出 `CH1N–CH3N` 未暴露
- 互补输出极性、空闲状态、OSSR/OSSI 未配置
- 编码器接口模式未实现

### ADC

- 模拟看门狗目前只支持单个规则通道
- 多通道/注入通道看门狗未实现
- ADC 外部触发只覆盖常规触发，注入触发 `JEXTSEL` 未暴露

### CAN

- 16 位滤波器只填了一个 ID
- 16 位列表模式需要两个 ID，当前只支持单 ID
- CAN2 从机过滤器起始 Bank 未暴露

### FSMC NAND/PC Card

- 自动引脚分配已实现
- 时序独立字段已实现
- 但 NAND/PC Card 的 `FSMC_AccessMode` 未暴露
- PC Card 的完整控制信号仍依赖当前封装候选

### 时钟树

F1 时钟树尚未覆盖：

- PLL XTPRE（HSE/2）
- PLL 小数倍频（6.5/7.5/8.5 等）
- USB 48 MHz 时钟
- MCO 输出
- HSE 旁路配置未接入模板
- LSE 驱动能力/旁路
- CSS 面板（生成代码已有开关，但没有界面）

### 工具链

- GCC/CMake 已用 125 型号验证
- MDK/ARMCC 工程尚未做同等编译验证

### RTC

- 闹钟 NVIC 已能生成，但优先级固定 0/0，没有面板配置
- 唤醒、时间戳、输出、校准等 F1 不支持，UI 已隐藏

## P2：未实现模块

### 中间件

左侧目录有：

- FreeRTOS
- FatFS
- LwIP
- USB_Device

但 F1 没有对应配置面板和生成模板，属于占位。

### 不支持外设

当前 F1 SPL 包没有：

- ETH
- USB Device/Host 驱动

因此目录中已移除这些外设，不能生成。

## 验证边界

现有 125/125 是“初始化代码编译通过”，不等价于：

- 中断运行时行为
- DMA 数据搬运正确性
- 外设时序实测
- 低功耗唤醒
- 中断优先级抢占实测
- 启动文件与链接脚本的实际板级验证

## 已完成的审计

- 中断向量：2462 项，0 缺失
- NVIC IRQ 名称：2462 项，0 缺失
- 外设引脚：2101 项，0 缺失
- 外设总线：2630 项，0 错误
- DMA 能力：5466 项，0 失败
- 最大主频：125 项，0 错误
- 全外设编译：125/125
- ADC3：26 个型号 26/26
- RTC LSE/LSI/HSE：各 125/125
- PWM/输入捕获/高级定时器：已编译验证
- CAN 16 位滤波器：已编译验证
- F1 时钟初始化：按型号条件调用

## 建议顺序

1. 补 TIM 互补输出/编码器
2. 补 ADC 注入触发与多通道看门狗
3. 补 CAN 16 位列表双 ID / CAN2 Bank
4. 做 MDK 工具链验证
5. 再做 FreeRTOS/FatFS 等中间件
6. 最后做板级运行验证
