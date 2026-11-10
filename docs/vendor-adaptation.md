# 其他品牌自动适配路线

MGCode 不再按品牌写 UI，也不按型号逐颗补代码。新品牌通过 **Vendor Adapter + Pack** 接入。

## 总体分层

```text
CMSIS-Pack / 厂商 XML / SVD
              ↓
        Device Importer
              ↓
    Pack（器件 / 引脚 / 时钟 / 模板）
              ↓
    Pin Solver + Clock Solver
              ↓
        Codegen Model
              ↓
 SDK Backend + Project Backend
              ↓
      CMake / MDK / IAR
```

## 阶段 1：器件目录自动导入（已完成）

新增：

```text
src/vendor/types.ts         厂商适配契约
src/vendor/cmsis-pack.ts    .pdsc 解析器
src/vendor/import.ts        器件包写出
```

命令：

```bash
npm run mg -- import-cmsis-pack \
  --pdsc path/to/Vendor.pdsc \
  --pack-id vendor.family \
  --name "Vendor Family" \
  --out packs/vendor.family
```

自动生成：

```text
packs/vendor.family/
├─ pack.json
├─ devices/
│  ├─ DEVICE1.json
│  └─ DEVICE2.json
└─ clock/generic.json
```

已解析：

- 器件名
- 厂商
- 系列 / 子系列
- Cortex 内核
- 最高频率
- Flash / RAM
- 封装名与引脚数

当前导入结果标记为：

```json
"coverage": "partial"
```

原因是 CMSIS-Pack 本身不包含完整引脚复用表，也不包含厂商时钟树的全部语义。

## 阶段 2：引脚复用与时钟适配（基础已完成）

已实现：

- `--svd` 解析外设基地址与中断
- `--pinmux <json>` 导入引脚与复用表
- 导入的器件包可被 `loadPack` 和 `resolveProject` 加载
- 新品牌安装后会自动出现在开始页品牌列表（按 pack ID 前缀动态生成）
- `generic` 时钟图求解器（固定源 / mux / div，PLL 暂需厂商 adapter）

完整命令：

```bash
npm run mg -- import-cmsis-pack \
  --pdsc Vendor.pdsc \
  --svd Vendor.svd \
  --pinmux Vendor.pinmux.json \
  --pack-id vendor.family \
  --out packs/vendor.family
```

尚未实现：

1. SVD 寄存器/位域与外设驱动的自动生成。
2. 厂商 clock graph 和 PLL 语义；当前 generic solver 只支持固定源、mux、div。
3. 厂商 SDK 的启动文件、链接脚本和源文件布局。

## 真实品牌验证（GD32F10x）

GD32 USART、TIM、NVIC、ADC、DMA、DAC、SPI、IWDG/WWDG、I2C、RTC、时钟初始化已生成；全部通过 CMake 编译。

GD32 已完成 CMake 与 MDK 最小工程编译：

```text
CMake: gd32-demo.elf (824 bytes)
MDK:   gd32_mdk_demo.axf (0 Error(s))
```

使用 `GigaDevice.GD32F10x_DFP.2.0.2.pack` 验证阶段 1/2：

```text
.pdsc 导入：106 个 GD32F10x 器件
SVD：37 个外设/中断
pinmux：GD32F103C8 LQFP48 共 48 引脚
工程 resolve：通过
```

该器件的 `sdk.adapter` 为 `gd32-spl`；目前能完成器件/引脚/时钟解析，但代码生成仍需要 GD32 SDK Backend。

## 阶段 3：SDK 与工程后端

待实现（当前 `renderProject` 会在没有 Vendor Adapter 时明确拒绝，避免误用 ST 模板）：

```text
StSplBackend
VendorSplBackend
HalBackend
LlBackend
```

以及：

```text
CmakeProjectBackend
MdkProjectBackend
IarProjectBackend
```

新品牌只实现自己的 SDK Backend，不再修改通用生成器。

## 阶段 4：第二个品牌端到端验证

选择一个 CMSIS-Pack 品牌：

- 导入 `.pdsc`
- 导入 SVD
- 导入 pinmux
- 提供 clock graph
- 实现 SDK backend
- 跑通：

```text
选择芯片
→ 引脚配置
→ 时钟配置
→ 生成代码
→ CMake
→ MDK
→ 编译
```

通过后再复制到第三个品牌。

## 当前边界

- 阶段 1 只保证器件目录和基础元数据可自动导入。
- CMSIS-Pack 不能单独提供引脚复用与厂商时钟树语义。
- 在阶段 2/3 完成前，导入的器件不能直接用于完整代码生成。
- STM32F1/F4 现有流程不受影响。

## 第三品牌基线：ABOV A31G1

使用 Keil 缓存中的 `ABOV.A31G1xx_Series.pdsc` 验证通用导入链路：

```text
导入器件：4
封装：4
引脚：0（该 pdsc 无 pinmux）
时钟描述：4
SDK adapter：4
```

新增通用验收命令：

```bash
npm run mg -- vendor-audit --pack packs/vendor.family
```

它会检查：

- 器件数量
- 封装数量
- 引脚数量
- 时钟描述
- SDK adapter
- 模板目录
- 缺失项警告

ABOV 目前只完成导入基线；需要供应商 pinmux、SVD 和 SDK backend 才能进入代码生成。


## GD32F4 官方文档核验（2026-11）

来源：

- [AN056 GD32F4xx Hardware Development Guide Rev1.0](https://www.gd32mcu.com/data/documents/userManual/AN056_GD32F4xx_Hardware_Development_Guide_Rev1.0_CN.pdf)
- [GD32F407xx Datasheet Rev2.9](https://www.gigadevice.com.cn/Public/Uploads/uploadfile/files/20250315/GD32F407xxDatasheet_Rev2.9.pdf)
- [GD32F403xx Datasheet Rev1.5](https://www.gd32mcu.com/data/documents/datasheet/GD32F403xx_Datasheet_Rev1.5.pdf)

已核验并修正：

| 项目 | 官方结论 | 代码处理 |
| --- | --- | --- |
| GD32F405/F407 最高主频 | 168 MHz | 导入时覆盖 `maxClockHz` |
| GD32F425/F427/F450 最高主频 | 200 MHz | 导入时覆盖 `maxClockHz` |
| GD32F470 最高主频 | 240 MHz | 导入时覆盖 `maxClockHz` |
| APB1 上限 | 50 MHz | PLL/APB 分频约束 |
| APB2 上限 | 100 MHz | PLL/APB 分频约束 |
| GD32F403 封装 R/V/Z | LQFP64 / LQFP100 / LQFP144 | 按器件后缀解析 |
| GD32F407I | BGA176 | 按器件后缀解析 |

PLL 公式按官方示例：HXTAL=8 MHz、PLLM=4，PLLIN=2 MHz，VCO=PLLIN×PLLN，SYSCLK=VCO/PLLP。当前生成 PLLP=2，因此：

```text
168 MHz → PLLN=168
200 MHz → PLLN=200
```

封装后缀解析规则调整为“最后两位字母中取封装位”，例如 `GD32F407IG` → `I`（BGA176），`GD32F450ZG` → `Z`（LQFP144）。


### 补充核验：SRAM 与 F1 主频

- [GD32F405xx Datasheet Rev2.7](https://www.gigadevice.com.cn/Public/Uploads/uploadfile/files/20250315/GD32F405xxDatasheet_Rev2.7.pdf)
- [GD32F407xx Datasheet Rev2.9](https://www.gigadevice.com.cn/Public/Uploads/uploadfile/files/20250315/GD32F407xxDatasheet_Rev2.9.pdf)
- [GD32F10x 产品页](https://www.gd32mcu.com/cn/product/m3)

核验结果：

| 项目 | 官方值 | 修正 |
| --- | --- | --- |
| GD32F405/407 SRAM | 192 KB | 导入时覆盖为 196608 字节 |
| GD32F450 SRAM | 192 KB | 保持 196608 字节 |
| GD32F10x 最高主频 | 108 MHz | 与 Pack 默认值一致 |

生成链接脚本已随之更新，例如：

```text
GD32F407IG_FLASH.ld → RAM LENGTH = 192K
GD32F450ZG_FLASH.ld → RAM LENGTH = 192K
```


## GD32F10x 官方文档核验

来源：

- [GD32F103xx Datasheet Rev3.1](https://www.gigadevice.com.cn/Public/Uploads/uploadfile/files/20250315/GD32F103xxDatasheet_Rev3.1.pdf)

核验结果：

| 项目 | 官方值 |
| --- | --- |
| HCLK | 108 MHz |
| APB1 | 54 MHz |
| APB2 | 108 MHz |
| GD32F103C8 | 64 KB Flash / 20 KB SRAM / LQFP48 |
| GD32F103RC | 256 KB Flash / 48 KB SRAM / LQFP64 |
| GD32F103ZE | 512 KB Flash / 64 KB SRAM / LQFP144 |

### 外设编号

官方 AF 表使用 GD32 编号：

```text
PA9  → USART0_TX
PA10 → USART0_RX
PA2  → USART1_TX
PA3  → USART1_RX
PB10 → USART2_TX
PB11 → USART2_RX
```

STM32 风格侧车数据导入 GD32F10x Pack 时会自动转换：

```text
USART1 → USART0
USART2 → USART1
USART3 → USART2
SPI1 → SPI0
I2C1 → I2C0
TIM2 → TIMER1
```

### 启动文件与链接脚本

```text
64/128 KB → startup_gd32f10x_md.s
256/512 KB → startup_gd32f10x_hd.s
>512 KB → startup_gd32f10x_xd.s
```

链接脚本按器件 memory 生成：

```text
GD32F103C8 → 64K/20K
GD32F103RC → 256K/48K
```

MDK 器件与密度宏也按实际器件生成：

```text
GD32F103C8 + GD32F10X_MD
GD32F103RC + GD32F10X_HD
```

已实际编译：

```text
GD32F103C8 CMake/MDK：通过
GD32F103RC CMake/MDK：通过
```


### GD32F1 全外设验证（官方命名）

工程使用 GD32 官方编号：

```text
USART0
TIMER1
SPI0
I2C0
ADC0
DAC
IWDG
RTC
```

生成结果：

```text
mg_uart.c  → USART0
mg_timer.c → TIMER1
mg_spi.c   → SPI0
```

CMake 全模块编译通过；MDK 全模块：

```text
Code=6072
RO-data=276
RW-data=0
ZI-data=16544
0 Error(s)
```


### GD32F103ZE 验证

官方：512 KB Flash / 64 KB SRAM / LQFP144。

生成：

```text
startup_gd32f10x_hd.s
GD32F103ZE_FLASH.ld → FLASH 512K / RAM 64K
GD32F10X_HD
```

CMake 编译通过；MDK：

```text
Code=928
RO-data=320
RW-data=0
ZI-data=16480
0 Error(s)
```

说明：512 KB 属于高密度器件，使用 hd 启动文件；xd 用于更大容量器件。


### GD32F1 重映射

已支持常见 AFIO 重映射：

```text
PB6/PB7 USART0 → GPIO_USART0_REMAP
PB3/PB4/PB5 SPI0 → GPIO_SPI0_REMAP
PB8/PB9 I2C0 → GPIO_I2C0_REMAP
```

实际生成：

```c
rcu_periph_clock_enable(RCU_AF);
gpio_pin_remap_config(GPIO_USART0_REMAP, ENABLE);
```

USART0、SPI0、I2C0 重映射工程均已通过 CMake 编译。


### F1 补充：ADC/DAC 官方命名与 USART1 重映射

- `ADC1_INx` / `ADC2_INx` 统一转换为官方 `ADC012_INx`
- PA4 → `DAC0_OUT0`
- PA5 → `DAC0_OUT1`
- USART1 重映射支持 PD5/PD6 → `GPIO_USART1_REMAP`

已验证：

```text
GD32F103C8 全外设 ADC012/DAC0 命名 CMake：通过
GD32F103ZE USART1 PD5/PD6 重映射 CMake：通过
GD32F103ZE LQFP144 引脚数据：已导入
```


### F1 重映射 MDK 验证

```text
GD32F103ZE USART1 PD5/PD6 重映射：
Code=1952，0 Error(s)

GD32F103ZE TIMER3 PD12 重映射：
Code=2160，0 Error(s)
```

STM32F103ZET6 硬件测试固件已生成，但当前无 ST-LINK，未执行烧录。
