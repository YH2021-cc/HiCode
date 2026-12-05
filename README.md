> ⚠️ **重要声明：本项目全部内容没有经过测试。** 不保证功能正确、生成代码可靠、时序/电气行为安全；请勿直接用于量产、医疗、安全或其他高风险场景，使用风险自负。

# HiCode

STM32CubeMX 的标准外设库版本：面向 STM32 的图形化配置与标准库代码生成工具。

> **v1.0.0** · Electron + React + TypeScript · STM32F0 / STM32F1 / STM32F4 · CMake / MDK · SPL / FreeRTOS

HiCode 采用类似 STM32CubeMX 的工作流：选择芯片 → 配置引脚与外设 → 配置时钟 → 设置工程 → 生成可直接编译的工程。生成工程自带 CMSIS、标准外设库和启动文件，不依赖本机 SDK 路径。

---

## 功能

### 芯片与引脚

- 支持 STM32F0 全系列 111 颗、STM32F1 全系列 125 颗、STM32F4 全系列 104 颗，共 **340 颗**器件
- STM32F0 引脚复用号、IRQ 向量与 DMA 通道数据由 STM32CubeMX 官方数据库补齐
- 支持 LQFP、UFQFPN、VFQFPN、BGA、WLCSP 等封装图形
- 引脚搜索支持大小写，命中引脚持续闪烁
- 按芯片上/下/左/右方向显示已开启引脚功能文本
- 引脚标签以 CubeMX 风格宏写入 `Core/Inc/main.h`

```c
#define LED_Pin          GPIO_Pin_10
#define LED_GPIO_Port    GPIOF
```

### 时钟与外设

- 图形化时钟树：HSE/HSI/LSE、PLL、SYSCLK、HCLK、PCLK1、PCLK2、ADC、USB、RTC
- 实时计算与约束检查
- GPIO、USART、TIM、ADC、DAC、SPI、I2C、CAN、DMA、NVIC、RTC、IWDG、WWDG 等配置
- FreeRTOS / CMSIS-RTOS v2：任务、队列、定时器、信号量、互斥量、事件组

### 代码生成

- 生成 `Core/`, `Drivers/`, `startup_*.s`, `Project.uvprojx` 或 `CMakeLists.txt`
- CMake + arm-none-eabi-gcc
- MDK / ARMCC
- 自动生成 `main.h`、`FreeRTOSConfig.h`、`stl_freertos.c/h`
- 堆栈大小写入 MDK 启动文件
- 重复生成保留 `USER CODE` 用户代码和用户文件
- 生成目录按项目名创建，结构接近 CubeMX

### 界面

- 三套主题：Aurora / Porcelain / Graphite
- 无边框窗口与自绘标题栏
- 引脚配置、时钟配置、项目管理
- 禁止长按鼠标选中界面文本；输入框仍可编辑

---

## 快速开始

### 环境

- Node.js ≥ 20
- npm
- 编译生成工程时需要：
  - CMake
  - Ninja
  - arm-none-eabi-gcc
  - 或 Keil MDK / UV4

### 安装与运行

```bash
npm install
npm run app:build
npm run app
```

### CLI

```bash
# 校验工程
npm run hicode -- validate -p examples/blinky/blinky.mgproj

# 时钟求解
npm run hicode -- clock -p examples/blinky/blinky.mgproj

# 引脚分配
npm run hicode -- pin -p examples/blinky/blinky.mgproj

# 生成代码
npm run hicode -- gen -p examples/blinky/blinky.mgproj

# CMake 编译
npm run hicode -- build -p examples/blinky/blinky.mgproj

# 烧录
npm run hicode -- flash -p examples/blinky/blinky.mgproj --build
```

### 测试

```bash
npm test
npx tsc --noEmit
```

---

## 固件包与中间件

本仓库**不包含**以下内容，需要用户自行准备：

- `packages/`：STM32F0/F1/F4 标准外设库固件包；`st.usb-fs.f0` 为 ST USB FS Device 库（寄存器级，非 HAL）
- `middleware/`：FreeRTOS、CMSIS-RTOS 等下载内容
- 厂商手册、CHM/PDF 文档
- `node_modules/`、构建产物、生成工程、工作区

`packs/` 目录只包含 HiCode 使用的芯片描述、引脚复用、时钟模型和代码模板，不包含 ST 固件库源码。

生成工程时，固件包内容会被复制到项目的 `Drivers/` 下，因此生成工程是自包含的。

---

## 生成结构

CMake 工程示例：

```text
<ProjectName>/
├─ <ProjectName>.mgproj
├─ CMakeLists.txt
├─ cmake/
├─ Core/
│  ├─ Inc/
│  └─ Src/
├─ Drivers/
│  ├─ CMSIS/
│  └─ STM32F10x_StdPeriph_Driver/
├─ startup_stm32f10x_md.s
└─ STM32F103C8Tx_FLASH.ld
```

MDK 工程不生成 CMake 文件：

```text
<ProjectName>/
├─ Project.uvprojx
├─ Core/
├─ Drivers/
├─ RTE/
├─ DebugConfig/
└─ startup_stm32f10x_md.s
```

---

## 项目结构

```text
app/                Electron 主进程、preload、React 渲染进程
src/core/           器件包、工程解析、类型、路径
src/solver/         引脚求解、时钟求解
src/codegen/        代码生成、SDK 文件规划、写入与合并
src/toolchain/      构建、烧录
packs/              芯片包（器件/引脚/时钟/模板）
packs-registry/     本地包注册表
schemas/            JSON Schema
examples/           示例工程
tests/              Vitest 测试
docs/               设计与使用文档
scripts/            构建、验证、导入与截图脚本
```

---

## 开发状态

- F0：111 颗器件，代码生成与 111 型号 Keil MDK 编译通过；已接入 GPIO/AF、ADC、DAC/DAC1、SPI、I2C、TIM、USART、CAN、I2S、COMP、HDMI-CEC、TSC、USB FS Device HID、DMA、NVIC、EXTI、RTC、IWDG、WWDG、CRC、FreeRTOS（任务/队列/定时器/信号量）
- F0 USB 使用 ST `STM32F0x2_USB-FS-Device_Lib` 标准库驱动，不是 HAL；当前生成 HID 类
- F1：125 颗器件，代码生成与 FreeRTOS 全量检查通过
- F4：104 颗器件，代码生成与 FreeRTOS 全量检查通过
- F1/F4 代表工程已通过 CMake 与 Keil MDK 实际编译
- 重复生成保护：`USER CODE` 区间与用户自定义文件不会丢失
- 主进程与 CLI 共用同一套解析、求解、生成代码

---

## 其他品牌接入

第一阶段已提供 CMSIS-Pack 器件导入：

```bash
npm run hicode -- import-cmsis-pack \
  --pdsc path/to/Vendor.pdsc \
  --svd path/to/Vendor.svd \
  --pinmux path/to/Vendor.pinmux.json \
  --pack-id vendor.family \
  --name "Vendor Family" \
  --out packs/vendor.family
```

自动生成器件包、器件目录和基础元数据；更多厂商后端按阶段补齐，详见 [厂商适配路线](docs/vendor-adaptation.md)。

## 相关文档

- [STM32F0 支持状态](docs/f0-status.md)
- [STM32F0 全量一致性审计](docs/f0-audit.md)
- [厂商适配路线](docs/vendor-adaptation.md)
- [设计说明书](docs/HiCode-多品牌MCU标准库图形化配置软件-设计说明书.md)
- [实施路线图](docs/HiCode-实施路线图.md)
- [烧录说明](docs/flashing.md)

## 许可证

本项目使用 **MIT License**，详见 [LICENSE](LICENSE)。

## 版本

```text
v1.0.0
```

> STM32、CMSIS、FreeRTOS 等名称和代码版权归各自厂商所有。使用固件包时请遵守对应厂商许可。
