# STM32F103ZET6 硬件测试

## 测试固件

工程：`stm32f103zet6-hw`

```text
器件：STM32F103ZETx
封装：LQFP144
SYSCLK：72 MHz
HSE：8 MHz
```

外设：

```text
PB0  → GPIO 输出，周期翻转
PA9  → USART1_TX，115200 8N1
PA10 → USART1_RX
```

生成物：

```text
.audit/stm32f103zet6-hw-build/build/stm32f103zet6-hw.elf
.audit/stm32f103zet6-hw.bin
```

## 烧录

连接 ST-LINK 到开发板 SWD：

```text
SWDIO → PA13
SWCLK → PA14
GND   → GND
3.3V  → 3.3V
```

命令：

```powershell
& 'C:\Program Files (x86)\STMicroelectronics\STM32 ST-LINK Utility\ST-LINK Utility\ST-LINK_CLI.exe' `
  -c SWD UR `
  -P .audit\stm32f103zet6-hw.bin 0x08000000 `
  -V after_programming `
  -Rst -Run
```

## 预期结果

1. 程序运行后 PB0 周期性翻转，可用 LED 或示波器观察。
2. USART1 PA9/PA10 115200 8N1 启动后发送：

```text
MGCode STM32F103ZET6 OK
```

## 当前状态

自动检测结果：

```text
No ST-LINK detected!
```

需要连接 ST-LINK 后才能执行烧录与硬件验证。


## 一键烧录脚本

```powershell
powershell -NoProfile -File scripts/flash-stm32f103zet6.ps1
```

脚本会先检测 ST-LINK；未连接时直接退出并提示。
