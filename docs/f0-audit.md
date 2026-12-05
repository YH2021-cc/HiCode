# STM32F0 全量一致性审计

## 数据源

- STM32CubeMX 本地数据库：`DB.6.0.121` / `stm32cube_db_v60121.zip`
- STM32F0 标准外设库 1.6.0
- STM32F0x2 USB-FS-Device Library 1.0.0
- STM32F051 / STM32F091 数据手册 AF 表

## 器件包审计

审计脚本：[scripts/enrich-f0-pack.ts](../scripts/enrich-f0-pack.ts)

运行：

```bash
F0_AUDIT=1 npx tsx scripts/enrich-f0-pack.ts
```

结果：

```text
devices: 111
unmatched: 0
afMissing: 0
audit:
  afMismatch: 0
  irqMismatch: 0
  dmaMismatch: 0
  baseMismatch: 0
  busMismatch: 0
  coreMismatch: 0
  flashMismatch: 0
  memoryMismatch: 0
  pinCountMismatch: 0
  peripheralCountMismatch: 0
  clockMaxMismatch: 0
```

111 型号编译结果：

```text
MDK:   { total: 111, built: 111, failed: 0 }
CMake: { total: 111, built: 111, failed: 0 }
```

覆盖内容：

- 每个封装的引脚数和引脚定义
- 每个信号的 AF 编号
- 每个外设的 IRQ 向量
- DMA 请求、通道、方向
- 外设基地址、总线
- Flash / RAM
- NVIC 优先级位数
- 外设实例集合（排除 CubeMX 的中间件节点）
- 芯片最大 SYSCLK

### 已修复的审计问题

- 26 个缺失 AF：`TSC_G3_IO1`、`USART6_DE`、`USART7_DE`、`USART8_DE`
  - `TSC_G3_IO1` = AF0
  - `USARTx_DE` = AF2
- 变体 Flash 容量错误：`C4/F4/G4/K4` 16 KB、`C6/F6` 32 KB、`C8` 64 KB、`CB` 128 KB、`CC` 256 KB
- 85 个器件重复的 `TOUCHSENSING` 实例已删除，统一为 `TSC`
- CEC/USB/TSC 基地址修正

## 时钟审计

测试：[tests/f0-clock.test.ts](../tests/f0-clock.test.ts)

- 111/111 型号以 HSE 8 MHz 达到各自 SYSCLK 上限
- 111/111 型号 ADC ≤ 14 MHz
- 111/111 型号 APB1/APB2 ≤ 48 MHz
- Flash Latency：≤24 MHz 为 0 WS，>24 MHz 为 1 WS
- F0 没有 APB2 预分频器，已强制 `APB2 = HCLK`，UI 中 APB2 固定 `/1`
- ADC 时钟基于 PCLK2 计算，而不是 HCLK

## 代码生成审计

- 111/111 型号使用自身 USART1 引脚生成
- 外设矩阵覆盖 ADC/DAC/CAN/I2S/COMP/CEC/TSC/SPI/I2C/TIM/USART
- ADC 模拟看门狗（阈值、单通道/全规则通道）已生成并编译
- 111/111 型号 MDK 编译
- 111/111 型号 CMake 编译
- F072/F042 的 USB HID、F072 的 FreeRTOS/TSC/COMP/CEC 单独编译
- F072 的 HSI48 时钟源工程 MDK 和 CMake 均编译通过

## UI 审计

- F0 外设树不再出现 `TSC`/`TOUCHSENSING` 重复项
- ADC 隐藏 F1/F4 专属字段，保留 F0 的 Scan Direction、通道和采样时间
- RTC 隐藏 Alarm B
- DAC 单通道隐藏 OUT2
- DMA 使用 F0 Channel 表，隐藏 FIFO/Burst
- 时钟页可滚动，MCO/CSS 可访问
- USB 面板只生成 HID，VID/PID 进入描述符

## 审计结论

在本次可自动化的检查范围内，未再发现器件包与 CubeMX/数据手册/SPL 的已知不一致：

- 111 个器件全部匹配 CubeMX 型号文件
- AF/IRQ/DMA/base/bus/Flash/RAM/引脚数/外设实例/最大时钟审计均为 0 mismatch
- 111/111 型号 MDK 与 CMake 编译通过
- 111 型号时钟矩阵、外设代码生成矩阵、SPL API 内容检查通过
- UI 已逐屏检查并修复 F0 专属字段

## 剩余风险

- 电气/时序验证仍需要真机示波器/逻辑分析仪；当前证据是数据、代码和编译级验证。
- USB HID 只验证到编译，未做 USB 枚举/主机通信真机测试。
- TSC 触摸灵敏度、电荷转移时序需要按实际 PCB 触摸电极调参。
- F0 DMA remap 已开放每个通道的 SPL remap 选项并生成 `DMA_RemapConfig`。
