# HiCode 2.0 · GPUI 开发版

Windows x64，Rust 2024，GPUI 0.3。Rust 负责 v2 工程初始化、文件读写和基础结构检查、F0/F1/F4 工程主时钟求解、F0 外设时钟分支、F4 音频与显示 PLL、目标 HCLK 搜索、部分引脚资源校验、CRC 和看门狗、内存复制 DMA、FreeRTOS 时基计算及 LVGL 模板配置。便携版打包和更新安装使用 Rust。GPUI 运行时不加载 React、React DOM 或 Electron。Rust 还负责工程设置合并、DMA 中断联动、F1/F4 SPL 模板渲染、F0 的 UART、SPI、I2S、I2C、CAN、ADC、DAC 和 TIM 主体模板渲染，以及 FreeRTOS 和 LVGL 源码筛选与复制。Rust 负责常规外设的启停和参数合并、引脚分配、ADC/DAC 和定时器引脚变更、时钟树选项、DMA 分配和缓冲校验、NVIC 向量视图和共享中断同步。工程解析、专用外设配置和自动布线、部分时钟和引脚联动、模板数据准备、F0 的部分代码片段和工程输出流程仍由 Node 工程服务处理，便携版仍需要 native/node.exe 和 native/target/engine.cjs。

## 本机运行

在仓库根目录使用 PowerShell 7、Node.js 20 或更新版本、项目 npm 依赖、Rust GNU 和 MinGW-w64 GCC。首次安装依赖可运行以下命令。

```powershell
npm.cmd ci
rustup toolchain install stable-x86_64-pc-windows-gnu
pwsh -NoProfile -File native/build.ps1 -Verify -Run
```

脚本会构建工程服务与内置升级功能的 GPUI 程序。去掉 -Verify 跳过测试，去掉 -Run 只构建。修改 TypeScript 后也要重新构建工程服务。node native/engine.mjs 同时生成开发对照版 engine.cjs 和便携版 engine-portable.cjs。后者不包含 Nunjucks，打包时改名为 engine.cjs。若仅修改 Rust，可以运行以下命令。

```powershell
pwsh -NoProfile -File native/gnu.ps1 build --locked
& .\native\target\debug\hicode-gpui.exe
```

开发版依赖仓库中的 packs、模板、运行时资源和 native/target/engine.cjs，不能单独复制 exe 分发。默认新建工程和最近记录在 workspace/native。可将 .mgproj 拖到 exe 上打开。参数编辑自动保存到当前工程，测试已有工程时建议先复制整个工程目录。避免从其他进程同时写入同一工程。

## Windows 便携版和更新

运行 `pwsh -NoProfile -File native/build.ps1 -Portable` 后，脚本会在 `native/target/portable-*` 下创建独立的 `HiCode` 目录与更新 ZIP。便携版从 `HiCode/HiCode.exe` 启动，内含独立的 Node 运行时和工程服务。首次安装需要完整的 HiCode 目录。更新 ZIP 只包含替换程序所需的文件，不能独立启动。该脚本沿用开发构建，不会上传或发布文件。

工具栏的刷新按钮可检查更新。便携版启动时在后台检查，发现新版本后会显示下载图标。源码开发版仅查看版本。下载、校验和安装分别执行，关闭弹窗可继续后台下载。下载完成后点击“立即重启”，更新助手会等待当前程序退出，替换文件并执行 `--check-runtime` 自检，成功后重新打开原工程。

- GPUI 使用 `YH2021-cc/HiCode` 的 GitHub Releases，标签格式为 `gpui-v<语义版本>`，附件名为 `HiCode-GPUI-win-x64.zip`。版本应与 `native/Cargo.toml`、包内 `gpui.json` 一致。只检查最近 100 条发布记录。稳定版忽略预发布，开发预览版可接收预发布。
- 只接受同仓库对应标签的下载链接，要求 GitHub 提供 SHA-256 摘要。校验失败不会安装。替换范围限于 `HiCode.exe`、`gpui.json`、`native/target`、`packs`、`packs-registry` 和 `schemas`。请把自定义文件保存在这些程序目录之外。`packages`、`workspace`、SDK 路径记录和 `native/node.exe` 均保留。更新 Node 运行时需要更换便携版。
- 文件替换或重启前自检失败时，助手尝试恢复原文件。若恢复受阻，请保留 `native/.pending-*` 下的备份并查看 `native/update-error.txt`。运行中的程序和工程目录都需要写入权限。
- `native/build.ps1 -Verify` 在构建后用 Rust 打包工具在临时目录执行离线升级测试。检查摘要、越界路径、占用文件回滚、启动失败回滚、进程退出等待和数据保留。自检在独立工作区创建 F072CB、F103C8、F407ZG 工程，不修改用户工程。

## 当前范围

- 首页、芯片检索、最近工程、封装与引脚列表、外设启用、引脚分配、标注与撤销。封装图复用原版 SVG，支持 BGA 球位和引脚列表。
- RCC、SYS、SysTick、EXTI 与全局 GPIO 使用原生属性页。SYS 根据封装列出调试接口。EXTI 按 0 到 15 号线选择引脚、模式和边沿。在右侧电气参数中也可以配置空闲脚或 GPIO 输入脚的 EXTI。释放时保留用户预先配置的 GPIO 输入。
- RCC、GPIO、EXTI、DMA 和 NVIC 的侧栏开关控制编辑权限，关闭时保留已有配置。SYS 和 SysTick 开关会修改工程。
- F4 按芯片提供 SAI1、DMA2D、LTDC、RNG、HASH、CRYP。SAI1 支持 A 块、具备独立时钟引脚的 B 块以及与 A 同步的 B 块，各块可独立分配 DMA，实际音频采样率需在硬件上核对。LTDC 双层输出需要自行配置可用的帧缓冲内存。生成器检查每行的字节数能否写入硬件寄存器。
- 通用参数及部分专用配置、定时器通道、DMA 请求、外设与全局 NVIC。点击外设后从右侧进入配置。DMA 中断在 NVIC 修改。
- 全局 DMA 按芯片显示控制器和 MemToMem 页签。控制器页与外设页共用请求配置，已占用的通道或数据流不可重复分配。F4 内存复制使用 DMA2 和 FIFO。生成后包含 `stl_dma_memory.h` 即可调用对应通道的异步复制函数。长度以源数据项为单位，传输结束前请保留缓冲区并避免复用通道。
- F4 外设双缓冲使用循环模式。请确保两个缓冲区位于 DMA 可访问的内存，按传输宽度对齐且互不重叠。SDIO 的第一缓冲区总是由调用方提供。开启双缓冲后，若未设置第二地址，调用 `STL_SDIO_PrepareRxDMA` 或 `STL_SDIO_PrepareTxDMA` 时需把第二缓冲区作为第三个参数传入。
- FreeRTOS 在 F0、F1、F4 上均可选择原生 API 或 CMSIS-RTOS v2。小容量芯片需要按工程实际用量调整堆栈。USB 的 User Constants 输出到 `Core/Inc/stl_usb.h`，同一工程的多个 USB 控制器共享宏定义。
- 时钟树复用原版 F0、F1、F4 的几何布局和连线，GPUI 绘制并处理选源、分频和缩放。时钟参数页可输入目标 HCLK（Hz）求解，并编辑主 PLL、总线、SysTick、RTC 和 MCO。F0 按型号显示串口等时钟源，F105/F107 提供 PLL2 和 PLL3，F4 按启用状态提供音频与显示时钟。先在芯片配置启用所需外设。
- DCMI、FSMC 和 FMC 在 GPUI 窗口内直接配置。DCMI 模式按封装过滤，切换同步方式和位宽会重新分配引脚。DMA 传输中断在 NVIC 页设置。未指定 DMA 缓冲区时，生成器分配静态缓冲区，默认只接收一个字，完整帧采集需要按传感器输出配置缓冲区和传输长度。
- FSMC 和 FMC 支持按存储区配置 LCD、NOR、SRAM、PSRAM、NAND、PC Card 和 SDRAM，选项取决于封装。SDRAM 生成控制器配置，默认四个内部 Bank、SDCLK 二分频、无读流水线延迟。使用前需按实际存储器配置上电命令、刷新计数及总线时序。
- Windows 版用六种短音效区分普通按钮、主操作、页签、选项和两个开关方向。GPUI 和兼容编辑器共用本地 WAV 资源。设置环境变量 HICODE_TEST_AUDIO=1 后运行 Rust 测试可验证 WinMM 播放。
- F107 和带 ETH 的 F4 可在通信接口中启用 ETH。RMII 需要 9 个信号，MII 需要 17 个。F107 的部分封装可整组重映射接收引脚。切换接口前请确认 PHY 型号、外部时钟和复位接线。全零 MAC 地址在生成时使用 02:00:00:00:00:01，每块联网设备应设置独立的单播地址。
- ETH 初始化配置 PHY、MAC、收发描述符和缓冲区。项目中的以太网驱动副本随 PHY 和描述符设置更新。STL_ETH_Initialized 只表示初始化成功，不跟踪后续链路变化。中断在 NVIC 页设置，唤醒使用 EXTI 19。应用程序负责收发处理、进入低功耗和网络协议栈。
- F1 和 F4 的 SDIO 支持 SD 1/4 位及 MMC 1/4/8 位。新启用时默认为 SD 4 位，切换模式会同步调整引脚。STL_SDIO_Init 从单线低速开始，应用程序完成卡识别、选卡和位宽协商后，在总线空闲时调用 STL_SDIO_ApplyTransferSettings。生成器提供主机接口，卡协议和文件系统由应用程序实现。
- 轮询读写一次传输 512 字节，words 传 128。STL_SDIO_LastStatus 返回主机侧状态，应用程序还需检查卡响应。选用 DMA 时，按配置的方向调用 STL_SDIO_PrepareRxDMA 或 STL_SDIO_PrepareTxDMA，传入 DMA 可访问且按 4 字节对齐的有效缓冲区和 32 位字数。返回 1 后由应用程序配置数据通路和命令。DMA 中断在 NVIC 页设置。
- F0 的 TSC 在 Touch Channels 中按组选择采样电容和触摸电极。新工程默认使用 PA3 作为采样电容、PA0 作为电极。每组至少需要两个引脚。
- 同组的多个电极按 IO 编号分次采集。应用程序应在空闲时调用 STL_TSC_SelectBank，从 0 到 STL_TSC_BANK_COUNT − 1 逐次切换。等待外部电容放电后调用 STL_TSC_Start，通过 STL_TSC_Status 检查完成和最大计数错误，切换前用 STL_TSC_Read 读取当前组。第 1 组的参数为 0。SPL 包未提供独立的 TSC 驱动，生成代码通过标准库配置 GPIO 和时钟，通过包内 CMSIS 寄存器访问 TSC。
- F0 的 COMP1、COMP2 可配置反相输入、功耗、迟滞、输出和中断。切换到内部参考时释放反相输入脚。ADC 和两个比较器共用一个中断入口，各自的事件可单独关闭。
- IRTIM 优先使用 PB9。改用 PA13 会占用 SWDIO，可能影响调试。载波需另行配置并启动 TIM17 通道 1。包络默认来自 TIM16 通道 1，F091、F098 还可按型号选择 USART1 或 USART4。
- HDMI_CEC 在 F0 上支持监听、空闲时间和错误处理，在 F100 上按 APB1 时钟计算 50 µs 的默认分频。生成代码负责初始化和中断标志处理，应用层仍需实现消息收发。
- CRC 在 F0 上可配置初值、输入和输出位反转，F071、F072、F078、F091 和 F098 另提供多项式大小与系数。F1、F4 显示固定的硬件参数。CRC 没有独立引脚或中断页。
- RTC 按芯片区分 F1 计数器和 F0、F4 日历。可设置时钟源、预分频、闹钟、输出与校准，支持的型号还提供唤醒、时间戳和闹钟 B。事件共享同一中断向量时在 NVIC 中统一设置优先级。更换硬件 RTC 时钟源会复位备份域并清空备份寄存器。F1 再次启动保留计数器，F0、F4 启动时写入配置的日期和时间。
- IWDG 和 WWDG 使用专用参数页，显示标称超时、刷新窗口与时钟。F0 提供 IWDG 窗口值，WWDG 提前唤醒与 NVIC 双向同步。生成的中断处理函数只清除标志，应用程序需在有效窗口内自行刷新看门狗。
- DAC 按封装显示模拟输出通道、缓冲、触发源、波形和幅度。EXTI9 可选引脚和边沿，支持 TIM6 共享中断和高容量 F100 的 DMA 重映射。需要另行配置触发定时器的 TRGO 和应用程序的 DMA 缓冲区。
- I²C 支持时钟、双地址、应答、通用呼叫和时钟延展。7 位地址按未左移的数值输入。F0 显示 TIMINGR，F1 和 F4 显示标准库分频后的速率，并按封装提供 SMBus 报警与两线模式。
- SPI 和 I²S 共用串行接口的参数布局。SPI 支持八种主从与传输模式、分频和硬件片选，半双工可选初始方向。I²S 支持音频格式、主时钟输出和采样率误差估算。切换方向会移除不再适用的 DMA 请求。F4 的 SPI、I²S、I²C 和串口 DMA 未指定地址时会生成对齐缓冲区。指定外部数组名时，应用程序需提供对应定义。
- 定时器使用可折叠的 Time Base、Trigger & Sync、Advanced 和 Channels 面板，根据封装和定时器类型显示参数。支持 PWM 输入配对、互补输出、编码器、刹车和外部触发引脚联动，F1 的 TIM1 至 TIM4 按 AFIO 重映射组匹配。
- ADC 配置按型号显示通道、触发源、采样时间和模拟看门狗。F0 在引脚页添加扫描通道，按扫描方向排序并共用采样时间。F1 和 F4 支持规则组和注入组，修改通道时同步分配或释放引脚。
- CAN 配置包含位时序图、基本与高级参数、滤波器组列表及寄存器编辑。切换位宽后会按标识符重新计算寄存器。关闭滤波器会保留参数，删除最后一组会关闭过滤。
- NVIC 使用与原版共享的中断表。支持外设和 DMA 共享向量、优先级分组、搜索、筛选、排序以及中断入口与使能顺序设置。总 NVIC 页面按 Ctrl+F 搜索。
- USART / UART 使用双栏参数页，支持模式联动、波特率步进与误差显示、用户常量、NVIC、DMA、GPIO 和重置。审计逐型号检查串口选项模型，在三个代表型号上实际修改并回读工程。
- USB 配置复用原版选项与帮助。开启控制器后在其参数页编辑硬件和描述符，F1/F4 的 USB_DEVICE 和 USB_HOST 依角色显示在中间件分组。
- 左侧中间件分组可启用并编辑 FreeRTOS 和 LVGL。支持内核、任务及同步对象、堆估算、版本相关宏、源目录和 lv_conf.h 预览。可从首页或工程工具栏打开包管理器。
- 工程信息、生成选项、文件预览和生成。数值输入按 Enter 确认，Esc 取消。
- 主导航、参数页签、开关、缩放与悬停已有动效。输入框接入系统输入法，支持中文组词、选择和剪贴板。芯片页支持 Ctrl+F 搜索引脚或信号、上下键选择及回车定位。时钟页可锁定 HCLK 并撤销最近 20 次修改。工程设置提供工程信息、生成选项、工程结构与代码三个页面。工具栏、更新对话框和公共按钮提供悬浮、点击和进场动画。完整视觉和动画一致性仍需逐页核对。

包管理器可搜索和筛选固件及中间件。从 ST 官网获取标准库 ZIP 后使用“导入 ZIP”。仅开放 FreeRTOS 和 LVGL 中间件。安装先在临时目录完成，替换和删除需确认。

## 验证边界

- 运行 `node native/engine.mjs` 后可分别执行 `node native/audit.mjs` 的专项检查。使用 `--complex-serial` 检查各串口模式和方向切换，`--complex-wire` 检查 I²C、SPI 和 I²S，`--complex-network` 检查 CAN、USB、SDIO 和 ETH，`--complex-analog` 检查 ADC、DAC 和定时器输出，`--complex-timers` 逐项验证封装支持的编码器、外部时钟、刹车和互补输出，`--complex-aux` 检查 RTC、SAI、TSC、COMP、IRTIM 和 HDMI CEC。每次指定一个专项，可用 `--devices=STM32F103C8Tx,STM32F407ZGTx` 限定型号。
- `node native/audit.mjs --bus-storage` 检查通信 DMA 缓冲区、工程回读和生成代码。追加 `--compile-storage --quick` 可为三个系列的代表型号实际构建和链接工程，需要已安装的 SPL、ARM GCC、CMake 和 Ninja。
- 先运行 `node native/engine.mjs`，再运行 `node native/audit.mjs --core-peripherals`。该专项逐型号检查 IWDG、WWDG、CRC、RCC、SYS、GPIO、EXTI、SysTick、DMA 和 NVIC，覆盖参数边界、工程回读、中断联动及标准库代码预览。加 `--quick` 可先检查 F072CB、F103C8 和 F407ZG。该命令只测试工程服务，窗口布局和动画需单独验证。
- `node native/engine.mjs` 后运行 `node native/audit.mjs --system-only`，可在临时工程内逐芯片检查系统配置、调试引脚冲突、EXTI、GPIO、F4 专用参数与代码预览。该检查验证配置数据和工程回读，不包含窗口逐帧对比或实板验证。
- -Verify 包括 Rust 单元测试、通过 Rust 子进程接口保存并回读三个系列的样例工程，以及 native/audit.mjs 的 340 型号建项、时钟图生成和 main.c 预览检查。另由 Rust 检查 340 个型号的默认时钟字段及输出频率有效性。
- 每款芯片均验证两个看门狗的启停、参数模型、WWDG 提前唤醒和中断代码。代表型号另测参数边界、优先级回读、NVIC 联动与 F0 窗口初始化顺序。
- 按芯片检查比较器、红外调制和 HDMI_CEC 的参数、引脚、启停及代码预览。代表型号额外测试引脚冲突回滚、F072 共享向量的独立开关、F100 中断初始化顺序和自定义入口。
- 逐型号检查 DCMI 的同步方式、位宽、同步码、JPEG、DMA2 和中断入口，检查 FSMC/FMC 的存储区启停、共享引脚、冲突回滚、扩展时序、工程回读和代码预览。
- 逐型号检查 ETH 可用性、RMII 与 MII 引脚切换、描述符初始化顺序和中断入口。代表型号另测复位引脚、AFIO 成组重映射、冲突回滚、参数范围和工程回读。
- 逐型号检查 SDIO 的可用性、五种总线模式、引脚数量及识别时钟。代表型号另测冲突回滚、分频、DMA 方向、工程回读和写入磁盘的中断函数。
- 按封装核对 TSC 采样脚、触摸电极、GPIO 输出类型与中断入口。代表型号另测采样脚互换、引脚占用回滚、多组电极扫描、外部同步、时序边界和工程回读。
- 每个型号检查 CRC 参数、控制器初始化和 RTC 选源、闹钟、共享中断、标准库预览。代表型号还检查闰年、12 小时制、时间戳引脚冲突、优先级和工程回读。
- DAC 按芯片检查 OUT1、OUT2、切换引脚、噪声掩码和生成预览。在代表型号上额外验证冲突回滚、EXTI9 事件、DMA、共享中断和工程回读。
- I²C 按实例验证引脚、参数页、启停和生成预览。额外检查 F1 重映射、F401 的 AF9、代表型号的收发 DMA、地址编码和 SMBus 模式切换。
- SPI 和 I²S 按实例验证启停、引脚、参数模型和标准库预览。代表型号额外检查收发方向、片选、分频、DMA、引脚冲突回滚及采样率回读。
- 定时器审计按型号检查通道、互补输出、刹车和计数位宽。F072CB、F103C8、F407ZG 另测定时器模式切换、冲突回滚、参数回读和标准库代码预览。
- ADC 审计逐实例检查可选通道、触发定时器、默认引脚和生成预览。在 F030C8、F072CB、F103C8、F103ZE、F407ZG、F429ZI 额外检查冲突回滚、引脚撤销、内部通道、转换序列、阈值和工程回读。
- 全量审计会在所有提供 CAN 的型号上启用各实例，核对引脚、中断行和代码预览。在 F072CB、F103C8、F107VC、F407ZG 上额外验证滤波器增删、优先级及生成的标准库代码。
- STM32F072CBTx、STM32F103C8Tx、STM32F407ZGTx 另测目标 HCLK 求解、越界拒绝、RTC 选源、USART1、DMA 与中断添加及删除、TIM3 PWM 分配与释放、引脚冲突回滚、实际生成文件。测试工程位于临时目录。
- 这些检查不包含逐页 GUI 交互、全部外设组合、固件编译或实板烧录。原版回归使用 npm.cmd run typecheck 和 npm.cmd test -- --testTimeout=60000。

已安装两套中间件时，可运行 `node native/audit.mjs --quick --middleware` 验证中间件回读及生成。

构建后运行 `node native/audit-tools.mjs`，逐型号检查 HCLK 锁定与回滚、时钟及引脚撤销、ADC 候选引脚占用保护与通道同步、中文工程目录保存与重开、CMake 和 MDK 文件预览。加 `--quick` 可只测三个代表型号。

运行 `node native/audit-tools.mjs --timers` 检查各型号定时器的通道、互补输出、刹车和外部时钟候选引脚。每款芯片选一个带 CH1 的定时器，通过工程服务验证引脚分配、标准库预览和输入捕获撤销。

运行 `node native/audit.mjs --sai-blocks` 检查 56 款 SAI1 器件的音频块切换、DMA、时钟选择与 PC9 释放，并在 F429ZI 上实编。

运行 `node native/audit.mjs --editors` 按型号逐个启用外设，检查原生参数模型，关闭后再检查下一项。系统页直接检查模型，GPIO、DMA、NVIC 是独立页面，仅统计清单条目。`--system-only` 另测系统和 F4 专用参数写入、回读及代码预览。`--compile-special` 使用 ARM GCC 构建 F429ZI 的 LTDC、DMA2D、SAI1 联合工程，分别验证 SAI1 关闭与启用 DMA。

运行 `node native/audit.mjs --network` 逐型号验证 CAN、USB、SDIO 和 ETH 的配置、引脚联动与代码预览，支持分组参数 `--shard=0/6` 至 `--shard=5/6`。运行 `node native/audit.mjs --compile-network` 使用 CMake、Ninja 和 ARM GCC 编译 F072CB、F103C8、F107VC、F407ZG、F429ZI 支持的这些接口，OTG 分别构建设备与主机模式。

运行 `node native/audit.mjs --buses` 验证通信接口。逐型号检查所有串口的模式和字段、USART1 的收发方向与 DMA、单线模式、流控和引脚冲突，以及各 I²C、SPI、I²S 实例的引脚和代码预览。可用 `--shard=0/6` 至 `--shard=5/6` 分六组执行，日志首行列出型号。

运行 `node native/audit.mjs --compile-buses --quick` 可使用 CMake、Ninja 和 ARM GCC 实际构建 F072CB、F103C8 和 F407ZG 的通信工程，覆盖双向流控、单线半双工和只接收三种配置。

运行 `node native/audit.mjs --deep` 逐型号检查 ADC、DAC、TIM、RTC、IWDG 和 WWDG 的参数联动、引脚分配、中断、保存回读与 SPL 预览。高级定时器组合测试只在封装引出所需信号时执行。`--timer-outputs` 逐个启用定时器和封装可用通道，检查 PWM、预装载、计数范围、重映射及共享 DMA 事件。两项均支持 `--quick` 或 `--shard=0/6` 至 `--shard=5/6`。

运行 `node native/audit.mjs --adc-groups` 检查 F1、F4 每款芯片的 ADC 组合。逐型号验证单 ADC 的模式限制、缺失从 ADC 时的提示，以及适用的公共 DMA、寄存器地址、主从启动顺序和切回独立模式。F1 双 ADC 通过 ADC1 的 DR 读取两路规则转换结果，F4 多重规则转换启用公共 DMA 时通过 CDR 读取。追加 `--compile-groups` 可编译 F103C8、F103ZE 的双 ADC 工程及 F407ZG、F429ZI 的双、三 ADC 工程。

运行 `node native/audit.mjs --compile-deep` 用 CMake、Ninja 和 ARM GCC 编译并链接 9 款代表型号的组合工程，包含 ADC、TIM、可用的 DAC 及其 DMA，F4 另测双缓冲。生成器为未指定地址的 ADC、DAC、TIM 请求分别提供可被应用层同名强符号覆盖的对齐缓冲区。自行提供缓冲区时应按传输数量和较大的数据宽度预留空间，放在 DMA 可访问的内存中。

运行 `node native/audit.mjs --stage-one` 逐型号检查内存复制、DMA 冲突与中断联动、F4 双缓冲、USB 用户常量和 FreeRTOS API 切换，支持 `--shard=0/6` 至 `--shard=5/6`。追加 `--compile-stage` 将范围限定为 F072CB、F103C8、F407ZG 和 F429ZI，并使用 CMake、Ninja 和 ARM GCC 编译链接生成工程。该检查调用 GPUI 工程服务，需要本地已有对应 SPL 和 FreeRTOS 包，不涉及窗口截图与实板运行。

运行 node native/audit-packages.mjs 可在临时目录离线测试固件导入、中间件下载、进度、失败保留和删除。测试使用本地模拟响应。

### 逐型号组合编译和冲突检查

在仓库根目录运行 `node native/engine.mjs` 后，分别执行下列命令。需要安装对应 SPL、CMake、Ninja 和 ARM GCC。每个命令都使用临时工程，支持 `--devices=STM32F072CBTx,STM32F101ZGTx` 或 `--shard=0/4` 分组。

- `node native/audit.mjs --compile-matrix` 编译 ADC、可用的 DAC、定时器、DMA、RTC、IWDG 和 WWDG。没有 TIM1 的型号改用 TIM2，并验证拒绝配置 TIM1。
- `node native/audit.mjs --compile-mixed` 检查通信、模拟外设、定时器和 RTC 共用资源的情况。验证引脚冲突回滚、DMA 占用、共享向量、时钟目标与重开工程，随后编译可共存的配置。输出中的 blocked 表示默认引脚冲突时被拒绝的实例。
- `node native/audit.mjs --resource-pairs` 对适用型号按两种顺序尝试启用共享硬件的外设，检查引脚回读、外设列表和 F0 收发 DMA 重映射。

DEEP 和 MIXED 记录的 flash 为 ELF 的 text + data，ram 为 data + bss，单位为字节。数值用于观察链接占用，不能替代运行时栈深度和堆峰值测量。

### FreeRTOS 与 LVGL 组合工程检查

在仓库根目录执行 `node native/engine.mjs` 后运行以下命令。实际编译需要安装两个中间件、对应的 SPL 包、CMake、Ninja 和 Arm GNU 工具链。

- `node native/audit.mjs --tick-budget` 逐型号检查时基切换、双向定时器冲突、HCLK 分频和内存预警。
- `node native/audit.mjs --rtos-build` 为每款芯片生成 USART1、ADC、TIM3、FreeRTOS 和 LVGL 工程。默认用 TIM1 或 TIM2 作为系统时基。可加 `--rtos-systick` 测试 AHB 二分频下的 SysTick，或用 `--devices=STM32F407ZGTx --rtos-timer=TIM8` 指定型号和时基。
- 可选 `--reuse-lvgl` 仅在同一次检查内复用同一 SDK、相同编译选项、宏、源文件列表和 lv_conf.h 对应的 LVGL 目标文件。每个型号重新编译应用、SPL 和内核并独立链接。

RAM 小于 96 KiB 的测试工程显式设定 FreeRTOS 堆 4 KiB、LVGL 池 8 KiB，其余使用 15 KiB 和 48 KiB。RAM 小于 32 KiB 时使用原生 API，其余使用 CMSIS-RTOS v2。链接器保留 lv_init、lv_timer_handler、lv_tick_inc，避免未引用的图形库被裁剪。RTOS 行的 flash 和 ram 以字节记录链接区域使用量。容量超限会输出 overflow=true 并继续检查后续型号，需单独统计。链接通过后还会检查 ELF 中的调度器、图形库和时基符号。可加 `--cmsis-only` 复查 CMSIS 配置的型号，链接时会保留 osKernelGetSysTimerCount 并检查计时接口。实际应用还需测量任务栈、动态分配和显示缓冲区占用。

### 双工具链与极限时钟检查

先运行 `node native/engine.mjs`。在 PowerShell 中用 `$env:UV4_EXE` 指向已安装的 Keil UV4.exe。以下命令使用临时工作区，默认遍历设备库。可加 `--devices=STM32F407ZGTx` 只检查一个型号，或用 `--quick` 抽测 F072、F103、F407。

- `node native/audit.mjs --dual` 使用 USART1、ADC、TIM3 与 RTC。Flash 至少 32 KiB 且 RAM 至少 8 KiB 的工程再启用 FreeRTOS。检查重开、修改波特率和切换工具链后的用户区与独立文件，实际构建 Keil AXF 和 GCC ELF。Keil 的成功和警告均检查日志、程序大小及产物。
- `--dual --repeat-only` 增加 EXTI 回调、连续空行和 CRLF 字节保留断言，跳过编译。`--dual --with-lvgl` 在适用型号上加入 LVGL 及 lv_init 调用，要求足够的 Flash 和 RAM。
- `--limits` 检查 HSE 边界与越界、HCLK 上限、AHB /512、APB /16、SysTick 和每个可选定时器的时基占用及生成预览。
- `--edge-build` 在 12 MHz 晶振和最大分频下实编。使用 TIM3、RTC，在满足上述容量条件时加入 FreeRTOS 任务、队列、软件定时器、信号量、互斥锁和事件组。默认 GCC，加 `--edge-mdk` 可改用 Keil。
- `--compile-network`、`--compile-memory` 或 `--compile-special` 可以加 `--with-rtos` 做外设与 FreeRTOS 组合实编。

极限分频和内存配置用于生成器与编译器回归，运行时需另行确认实际 Tick 误差、任务创建和可用堆空间。

### 窗口与工程格式回归

- `node native/audit-project.mjs` 验证 v2 工程重开、旧格式拒绝和错误隔离。仅打开指定文件，不自动迁移旧工程。
- 运行 `node native/engine.mjs` 和 `pwsh -NoProfile -File native/gnu.ps1 build --locked --features ui-audit`。在同一 PowerShell 会话设置 `$env:MGCODE_WORKSPACE = Join-Path $env:TEMP ([guid]::NewGuid().ToString())`，指定一个尚不存在的测试目录。
- 运行 `& .\native\target\debug\hicode-gpui.exe --ui-audit --deep | Out-Null`。测试程序使用真实 GPUI 窗口，在内部派发操作并记录每帧的视图状态。加 `--narrow` 检查 980×640，省略 `--deep` 快速检查主页、芯片、外设入口、中间件、时钟及代码预览。每轮使用新的测试目录。
- 使用 `node native/audit-frames.mjs "$env:MGCODE_WORKSPACE/frames.jsonl" --deep` 验证记录。快速检查省略最后的 `--deep`。记录的是渲染时状态与时间，不含截图和硬件实测。完成后移除当前会话的环境变量并用 `native/build.ps1` 重新构建普通版。

### 全型号窗口长测

按上面的方式编译测试版，设置新的临时工程目录后执行以下命令。普通构建不包含这套窗口驱动。

```powershell
& .\native\target\debug\hicode-gpui.exe --ui-audit --catalog | Out-Null
node native/audit-catalog.mjs "$env:MGCODE_WORKSPACE" 340
```

同一进程按器件库顺序打开各型号，访问该型号全部外设入口，验证封装、引脚标签、GPIO 开关、时钟、工程预览、导航、悬停与按压的渲染状态。外设入口快速巡检只停留一个渲染周期，深入切换参数标签请使用三款代表型号的 `--deep`。输出目录中 pid 为测试进程号，frames.jsonl 为帧记录，catalog.csv 为逐芯片统计。首图耗时由打开工程开始，包含加载器件库、工程服务响应与封装图准备时间，单位为毫秒。

可在独立会话设置 HICODE_AUDIT_LIMIT 限制数量，或设置 HICODE_AUDIT_DEVICE 为完整器件 ID 复测单款，随后将校验命令末尾的数量同步改为预期值。设置 HICODE_AUDIT_STALL 为指定器件 ID 可在从预览返回芯片页时注入 410 毫秒停顿，检查导航是否仍有中间帧。测试完毕后关闭该会话，重新构建普通版。

### 多 DPI 深度巡检与稳定性测试

在仓库根目录的独立 PowerShell 7 会话执行。资源采样脚本等待新目录中的进程号，独立跟踪窗口与工程服务。测试窗口需要保持可绘制状态。

```powershell
node native/engine.mjs
pwsh -NoProfile -File native/gnu.ps1 build --locked --features dpi-audit -j 5
$env:MGCODE_WORKSPACE = Join-Path $env:TEMP ([guid]::NewGuid().ToString())
$env:HICODE_SOAK_SECONDS = '7210'
$monitor = Start-Job -FilePath (Resolve-Path native/audit-resources.ps1) -ArgumentList $env:MGCODE_WORKSPACE
& .\native\target\debug\hicode-gpui.exe --ui-audit --catalog --deep --dpi | Out-Null
Receive-Job $monitor -Wait -AutoRemoveJob
node native/audit-depth.mjs $env:MGCODE_WORKSPACE 340 7200
```

首轮遍历全部型号，后续循环在达到目标有效秒数后完成当前工程再退出。超过一秒的帧间隔计入墙钟时间并从有效时长扣除。省略 HICODE_SOAK_SECONDS 可只执行一轮。HICODE_AUDIT_DEVICE 可用逗号分隔多个完整 ID。使用 GPUI 的测试缩放接口，按型号轮换 100%、125%、150%、175%、200% 和五档逻辑窗口尺寸，不调整 Windows 设置。每个型号每轮只取一组尺寸与缩放。

深度模式遍历当前配置实际呈现的属性标签、分组和字段编辑器，打开后取消编辑。侧栏按钮的统计包含重复渲染，仅用于排查空白页。检查控件水平边界、动画中间值和服务错误，不枚举每种参数值，也不代替多台显示器上的实际拖动测试。资源日志中的内存以字节计，deep.csv 保存逐型号结果。


### Rust 引擎对照测试

先运行 `node native/engine.mjs`。以下命令在临时目录中执行，使用本机固件包和 ARM GCC，不烧录开发板。

```powershell
$env:HICODE_COMPILE_SPL='1'
$env:HICODE_MIDDLEWARE='1'
pwsh -NoProfile -File native/gnu.ps1 test --locked -j 5 '--' --include-ignored
```

GPUI 通过 Rust 执行外设启停、引脚分配与释放保护、DMA 和中断联动、FreeRTOS 时基占用检查、HSE 频率限制及 F4 外部音频时钟引脚切换。工程解析、部分时钟编辑流程和生成数据准备仍调用 TypeScript 服务，便携版仍需要 Node 运行时。

`activation_matrix` 使用开发版服务提供的参考输入，逐芯片比较外设配置成功时的工程内容、失败时的拒绝结果、移除引脚的限制和时基向量。拒绝分支不比较报错文案。便携版不包含此参考入口。`timer_pin_matrix` 单独检查 TIM3 分配与释放。`clock_edit_tests` 检查晶振与旁路频率边界，以及 I2S2、I2S3 和 SAI1 两个块切换外部音频时钟时的 PC9 冲突与释放。

`core_matrix` 遍历 340 款芯片，对照主时钟求解结果、默认 HCLK 和半频配置，拒绝越界值。保存重开后，检查 CRC、看门狗和内存复制 DMA 生成文件。`middleware_matrix` 在 340 款芯片上启用 FreeRTOS 定时器时基与 LVGL，检查生成预览，要求本地存在对应中间件包。

`peripheral_spl_matrix` 逐芯片选择各支持类别的首个实例，检查串口、SPI、I2C、CAN、ADC、DAC、TIM 配置与预览，并验证引脚占用拒绝、DMA 重复请求回滚、ADC 的 DMA 中断及优先级。测试模式会对照原生成器的输出。设置 HICODE_SPL_SAMPLE=1 可缩小到六款芯片。

`dma_plan::tests::every_slot` 枚举 340 款芯片的 DMA 路由表，验证通道号和资源占用冲突。当前没有 SPL I2S 全双工扩展块生成支持，扩展请求按拒绝用例单独计数。`timer_pin_matrix` 检查定时器引脚分配和释放。

`compile_spl` 在 F072CB、F103C8、F407ZG 上生成并编译链接含 USART1、SPI1、I2C1、TIM3、ADC 和内存复制 DMA 的工程。同时设置两个变量时还会编译并链接 F091CC、F103ZE、F429ZI 的 FreeRTOS、LVGL、TIM1 时基与 DMA 组合。中间件预览不代表固件已编译或芯片容量满足要求。未设置上述变量时对应的测试会跳过。

设置 HICODE_TEST_PORTABLE=1 可用便携版服务重跑 Rust 集成测试，此时关闭旧引擎结果对照。内存紧张时，可在上面的测试命令末尾添加 --test-threads=1，让 ARM 编译与各项扫描依次执行。

单独验证离线安装时，先完成 GPUI 构建，然后在仓库根目录运行以下命令。

```powershell
$env:HICODE_NODE_RUNTIME = (Get-Command node.exe).Source
pwsh -NoProfile -File native/gnu.ps1 run --locked --example portable '--' --audit
```
