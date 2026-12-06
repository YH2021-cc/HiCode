# HiCode 全功能审计（第一轮）

日期：2026-12-05

## 范围

- 产品名、图标、免费开源定位与 STM32 标准库定位
- F0 / F1 / F4：器件选型、引脚、时钟、外设面板、工程结构
- 结构 1 / 结构 2
- 代码生成：`stl_*.c/h`、`STL_*` 函数、SPL 源文件、MDK / CMake
- 主界面、选型、配置、时钟、工程、包管理
- GigaDevice 移除后的目录和品牌残留

## 已修复

### 代码生成

- 所有生成的 `mg_*.c/h` 改为 `stl_*.c/h`
- 所有生成函数 `MG_*` 改为 `STL_*`
- 模板文件从 `mg_*.njk` 改为 `stl_*.njk`
- 旧工程的 `mg_*` 文件仍会被清理
- F0 DMA 保持外设内联，不生成 `stl_dma.c/h`
- F1 / F4 / F0 的 DMA 缓冲区统一为用户定义缓冲区；生成代码只声明 `extern`
- 编译验证脚本临时在 `main.c` 中注入测试缓冲区，编译完成后删除，不写回用户工程
- F0 / F1 / F4 的结构 2 BSP 文件保持 `BSP/Board/board.*`、`BSP/bsp_pin_map.h`、`BSP/bsp_delay.*`

### UI

- 项目结构预览按 F0 / F1 / F4 显示正确的 CMSIS、StdPeriph 路径
- F0 UART / ADC 的 DMA 表改为 Channel 显示，不再显示 Stream
- F0 UART 的 DMA 请求可以从 F0 DMA 表添加
- F0 ADC 隐藏 FIFO / Threshold / Burst 等 F4 专属字段
- F0 CAN 使用单个 `CEC_CAN_IRQn`，滤波器 bank 限制为 0–13
- F0 GPIO 输出速度不再提供 Very High
- F0 外设时钟页使用 `AHB`、40 kHz LSI、F0 RCC 使能宏
- F0 I2S DMA 使用 F0 请求表
- F0 集中 DMA 页面只显示 DMA1，并使用 Channel 列
- F0 RTC LSI 显示 40 kHz，摘要不显示 Alarm B

## 验证

- `npm test`：39 个测试文件、102 个测试通过
- `npx tsc --noEmit`：通过
- `npm run app:build`：通过
- F0 111/111 型号 CMake 编译通过
- F0 111/111 型号 MDK 编译通过
- F1 全部 125/125 型号 MDK 编译通过
- F4 全部 104/104 型号 MDK 编译通过
- F1 / F4 结构 2 代表型号 MDK 编译通过
- F0 111/111 用户 DMA 缓冲区版本 MDK / CMake 编译通过

## 剩余风险

- DMA 缓冲区由用户提供；生成工程不会自动分配缓冲区，未定义时链接会失败，这是有意的用户配置约束
- 电气时序、USB 枚举、TSC 触摸灵敏度、ADC 实际精度仍需真机验证
- 包管理器只保留 ST 器件包；GigaDevice 品牌和固件条目已移除
