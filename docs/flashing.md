# 真机烧录指南（STM32F407ZGT6 / ST-Link）

> 适用：`examples/blinky`、`examples/auto-pin`，以及任何用 HiCode 生成的 STM32F4 工程。
> STM32F0 工程：`STM32_Programmer_CLI` 自动识别；OpenOCD 使用 `target/stm32f0x.cfg`。
> 烧录方式：SWD + ST-Link（STM32CubeProgrammer CLI / OpenOCD），CLI 与 GUI 均可。

---

## 0. 本次实测记录（2026-11-03）

| 项目 | 结果 |
|---|---|
| ST-Link | SN `36FF6D065250303514342443`，FW `V2J46S7` |
| 目标芯片 | `Device ID 0x413`，`STM32F405xx/F407xx/F415xx/F417xx`，1 MB Flash，Cortex-M4（Rev 2.0） |
| 电压 | 3.26 V |
| 烧录 | `Download verified successfully`，`MCU Reset` |
| 运行 | `GPIOF_ODR (0x40021414)` 采样交替 `0x00000400 / 0x00000000` → PF10 翻转；`GPIOF_MODER=0x00100000` 确认 PF10 为输出 |
| 时钟 | `RCC_PLLCFGR=0x07405408`（M=8/N=336/P=2/Q=7，HSE）；`RCC_CFGR=0x0000940A`（PLL、AHB/1、APB1/4、APB2/2） |

> 串口：板载 CH340 在 `COM6`，但当前固件只初始化 USART1（PA9/PA10），不发送数据。

---

## 1. 接线

| ST-Link | 板子 | 说明 |
|---|---|---|
| SWDIO | **PA13** | 数据线，必须接 |
| SWCLK | **PA14** | 时钟线，必须接 |
| GND | GND | 必须共地 |
| 3.3V | 3.3V | 板子已 USB 供电时可不接；不要同时接 5V |
| NRST（可选） | NRST | 连接不稳定时接上，配合 `--under-reset` |

- **BOOT0 接地**（BOOT0 = 0 才从 Flash 启动）；
- ST-Link 的 3.3V 只做参考/小电流供电，核心板建议独立 USB 供电；
- 烧录时不要同时打开 STM32CubeIDE / Keil 的调试会话，ST-Link 会被占用。

---

## 2. 一条命令烧录（推荐）

```bash
# 编译 + 烧录 + 校验 + 复位运行
npm run hicode -- flash -p examples/blinky/blinky.mgproj --build
```

`flash` 会依次执行：

1. 解析工程、找到 `generated/build/blinky.elf`；
2. 调用 `STM32_Programmer_CLI -c port=SWD -w blinky.elf -v -rst`；
3. 校验并复位运行。

只检测烧录器（不烧录）：

```bash
npm run hicode -- flash -p examples/blinky/blinky.mgproj --probe
```

常见选项：

| 选项 | 作用 |
|---|---|
| `--build` | 烧录前先编译 |
| `--probe` | 只检测 ST-Link / OpenOCD，不烧录 |
| `--runner stlink` / `openocd` | 指定烧录后端 |
| `--under-reset` | 连接时使用 under-reset（板子跑飞/连不上时） |
| `--artifact <file>` | 指定 ELF / HEX / BIN |
| `--addr 0x08000000` | BIN 文件的烧录地址 |

如果未安装 STM32CubeProgrammer，会自动尝试 OpenOCD。

---

## 3. 从 GUI 烧录

界面上「生成代码」右侧有「**烧录**」按钮：

1. 先点「生成代码」；
2. 点「烧录」；
3. Toast 显示“烧录完成，板卡已复位运行”或具体错误。

GUI 烧录的是 `<输出目录>/build/<工程名>.elf`，所以需要先用 `mgcode build` 编译过一次（GUI 的“生成代码”只生成源码，不编译）。

---

## 4. 不用命令行：STM32CubeProgrammer GUI

1. 打开 `STM32CubeProgrammer`；
2. 右上角选择 **ST-LINK**，Port = **SWD**；
3. 连不上时把 Reset mode 改成 **Under reset**，并接上 NRST；
4. 点 **Connect**；
5. 左侧 **Erasing & Programming** → 选择 `examples/blinky/generated/build/blinky.elf`；
6. 勾选 **Verify programming** 与 **Run after programming** → **Start Programming**。

---

## 5. OpenOCD 方式（备用）

```bash
openocd ^
  -s D:/EmbeddedTool/openocd/openocd/scripts ^
  -f interface/stlink.cfg ^
  -f target/stm32f4x.cfg ^
  -c "program examples/blinky/generated/build/blinky.elf verify reset exit"
```

`mgcode flash --runner openocd` 会自动拼出这条命令。

---

## 6. 怎么确认烧录成功

### 6.1 板载 LED

当前 `blinky` 生成的 `main()` 会翻转 **PF10**（工程里标签为 `LED` 的引脚）：

```c
for (;;) {
    GPIO_ToggleBits(GPIOF, GPIO_Pin_10);
    for (volatile uint32_t i = 0; i < 2000000U; ++i) { __NOP(); }
}
```

> **不同 ZGT6 核心板的板载 LED 引脚不同**（常见 PA8 / PB0 / PC13 / PF10）。如果 PF10 上没有灯：
> 1. 查原理图确认 LED 引脚；
> 2. 在 GUI 里先解除 PF10，再把目标引脚设为 `GPIO_Output`（没有标签时，生成器默认取第一个 GPIO 输出作为闪烁引脚）；
> 3. 重新生成、编译、烧录。

### 6.2 不用看 LED 的验证方式

用 OpenOCD 采样 `GPIOF_ODR`（偏移 0x14，地址 `0x40021414`）：

```bash
openocd -s <scripts> -f interface/stlink.cfg -c "transport select swd" -f target/stm32f4x.cfg \
  -c "init" -c "reset run" \
  -c "sleep 200" -c "mdw 0x40021414" \
  -c "sleep 200" -c "mdw 0x40021414" \
  -c "shutdown"
```

若输出在 `0x00000400` 与 `0x00000000` 之间交替，说明程序在跑且 PF10 在翻转（本次实测即如此）。`GPIOF_MODER`（`0x40021400`）应为 `0x00100000`（PF10 输出模式）。

也可以读时钟寄存器确认配置生效：

- `0x40023804`（RCC_PLLCFGR）应为 `0x07405408`（M=8/N=336/P=2/Q=7）；
- `0x40023808`（RCC_CFGR）应为 `0x0000940A`（PLL、AHB/1、APB1/4、APB2/2）。

### 6.3 串口

当前生成代码只初始化 USART1（PA9/PA10，115200 8N1），**不发送任何数据**，所以串口不能直接用来验证。后续可加“启动打印”模板或用户自己在主循环里 `USART_SendData`。

---

## 7. 常见问题

| 现象 | 原因 / 处理 |
|---|---|
| `No ST-Link detected` | USB 线是充电线、驱动未装、线序错、ST-Link 固件过旧 |
| `Error: No debug probe detected` | ST-Link 被 CubeIDE / Keil / CubeProgrammer GUI 占用，全部关闭后重试 |
| Connect 失败 / 目标无响应 | 用 `--under-reset` 并接 NRST；检查 BOOT0 是否为 0；确认 3.3V 供电 |
| 烧录成功但 LED 不闪 | ① LED 引脚不对；② 板子没有 8 MHz 晶振，代码卡在 `RCC_WaitForHSEStartUp()`；③ BOOT0 被拉高 |
| 读保护 / 芯片锁死 | STM32CubeProgrammer → Full chip erase；或 `--under-reset` 连接后擦除 |
| 电压显示 0 V | 板子没供电，或 ST-Link 的 3.3V 未接（仅参考） |

### 关于 HSE 晶振

生成的 `STL_Clock_Init()` 固定等待 **HSE 8 MHz** 起振：

```c
RCC_HSEConfig(RCC_HSE_ON);
if (RCC_WaitForHSEStartUp() != SUCCESS) { for (;;) { } }
```

- F407ZGT6 核心板一般带 8 MHz 晶振，可直接用；
- 若板子没有晶振，或晶振不是 8 MHz，需要把工程 `clocks.sources.HSE.freq` 改成实际值；当前版本尚未提供“使用 HSI”的模板分支（S1 补齐）。

---

## 8. 当前限制

- 仅支持 **SWD**，未实现 UART / DFU 烧录（STM32CubeProgrammer 本身支持，可后续扩展）；
- 不做选项字节、读保护、写保护配置；
- `flash` 只烧录 ELF/HEX/BIN，不负责生成；
- GUI 的「烧录」按钮不会自动编译，需要先 `mgcode build`。
