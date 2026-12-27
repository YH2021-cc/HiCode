# HiCode 2.0 · GPUI 开发版

Windows x64，Rust 2024，GPUI 0.3。新窗口使用 GPUI 渲染。工程读写、求解、校验和 SPL 生成仍调用同仓库的 TypeScript 引擎，通过独立 Node 子进程收发逐行 JSON。只有显式选择“原版完整设置”才启动 Electron，返回时重新打开当前工程。

## 本机运行

在仓库根目录使用 PowerShell 7、Node.js 20 或更新版本、项目 npm 依赖、Rust GNU 和 MinGW-w64 GCC。首次安装依赖可运行以下命令。

```powershell
npm.cmd ci
rustup toolchain install stable-x86_64-pc-windows-gnu
pwsh -NoProfile -File native/build.ps1 -Verify -Run
```

脚本会编译工程服务、兼容编辑器和 GPUI 程序。去掉 -Verify 跳过测试，去掉 -Run 只构建。修改 TypeScript 后也要重新构建工程服务。若仅修改 Rust，可以运行以下命令。

```powershell
pwsh -NoProfile -File native/gnu.ps1 build --locked
& .\native\target\debug\hicode-gpui.exe
```

开发版依赖仓库中的 packs、模板、运行时资源和 native/target/engine.cjs，不能单独复制 exe 分发。默认新建工程和最近记录在 workspace/native。可将 .mgproj 拖到 exe 上打开。参数编辑自动保存到当前工程，测试已有工程时建议先复制整个工程目录。避免从其他进程同时写入同一工程。

## 当前范围

- 首页、芯片检索、最近工程、封装与引脚列表、外设启用、引脚分配、标注与撤销。封装图复用原版 SVG，支持 BGA 球位和引脚列表。
- 通用参数及部分专用配置、定时器通道、DMA 请求、外设与全局 NVIC。点击外设后从右侧进入配置。DMA 中断在 NVIC 修改。
- 时钟树复用原版 F0、F1、F4 的几何布局和连线，GPUI 绘制并处理选源、分频和缩放。时钟参数页可输入目标 HCLK（Hz）求解，并编辑主 PLL、总线、SysTick、RTC 和 MCO。F0 按型号显示串口等时钟源，F105/F107 提供 PLL2 和 PLL3，F4 按启用状态提供音频与显示时钟。先在芯片配置启用所需外设。
- SPI 和 I²S 共用串行接口的参数布局。SPI 支持八种主从与传输模式、分频和硬件片选，半双工可选初始方向。I²S 支持音频格式、主时钟输出和采样率误差估算。切换方向会移除不再适用的 DMA 请求。生成后需在用户代码中定义对应的 DMA 缓冲区。
- 定时器使用可折叠的 Time Base、Trigger & Sync、Advanced 和 Channels 面板，根据封装和定时器类型显示参数。支持 PWM 输入配对、互补输出、编码器、刹车和外部触发引脚联动，F1 的 TIM1 至 TIM4 按 AFIO 重映射组匹配。
- ADC 配置按型号显示通道、触发源、采样时间和模拟看门狗。F0 在引脚页添加扫描通道，按扫描方向排序并共用采样时间。F1 和 F4 支持规则组和注入组，修改通道时同步分配或释放引脚。
- CAN 配置包含位时序图、基本与高级参数、滤波器组列表及寄存器编辑。切换位宽后会按标识符重新计算寄存器。关闭滤波器会保留参数，删除最后一组会关闭过滤。
- NVIC 使用与原版共享的中断表。支持外设和 DMA 共享向量、优先级分组、搜索、筛选、排序以及中断入口与使能顺序设置。总 NVIC 页面按 Ctrl+F 搜索。
- USART / UART 使用双栏参数页，支持模式联动、波特率步进与误差显示、用户常量、NVIC、DMA、GPIO 和重置。审计逐型号检查串口选项模型，在三个代表型号上实际修改并回读工程。
- USB 配置复用原版选项与帮助。开启控制器后在其参数页编辑硬件和描述符，F1/F4 的 USB_DEVICE 和 USB_HOST 依角色显示在中间件分组。
- 左侧中间件分组可启用并编辑 FreeRTOS 和 LVGL。支持内核、任务及同步对象、堆估算、版本相关宏、源目录和 lv_conf.h 预览。可从首页或工程工具栏打开包管理器。
- 工程信息、生成选项、文件预览和生成。数值输入按 Enter 确认，Esc 取消。
- 主导航、参数页签、开关、缩放与悬停已有动效。尚未覆盖原版全部控件、中文输入法和时钟锁定等工具。部分专用外设详细参数及更新安装仍需原版。

包管理器可搜索和筛选固件及中间件。从 ST 官网获取标准库 ZIP 后使用“导入 ZIP”。仅开放 FreeRTOS 和 LVGL 中间件。安装先在临时目录完成，替换和删除需确认。

## 验证边界

- -Verify 包括 Rust 单元测试、通过 Rust 子进程接口保存并回读三个系列的样例工程，以及 native/audit.mjs 的 340 型号建项、时钟图生成和 main.c 预览检查。另由 Rust 检查 340 个型号的默认时钟字段及输出频率有效性。
- SPI 和 I²S 按实例验证启停、引脚、参数模型和标准库预览。代表型号额外检查收发方向、片选、分频、DMA、引脚冲突回滚及采样率回读。
- 定时器审计按型号检查通道、互补输出、刹车和计数位宽。F072CB、F103C8、F407ZG 另测定时器模式切换、冲突回滚、参数回读和标准库代码预览。
- ADC 审计逐实例检查可选通道、触发定时器、默认引脚和生成预览。在 F030C8、F072CB、F103C8、F103ZE、F407ZG、F429ZI 额外检查冲突回滚、引脚撤销、内部通道、转换序列、阈值和工程回读。
- 全量审计会在所有提供 CAN 的型号上启用各实例，核对引脚、中断行和代码预览。在 F072CB、F103C8、F107VC、F407ZG 上额外验证滤波器增删、优先级及生成的标准库代码。
- STM32F072CBTx、STM32F103C8Tx、STM32F407ZGTx 另测目标 HCLK 求解、越界拒绝、RTC 选源、USART1、DMA 与中断添加及删除、TIM3 PWM 分配与释放、引脚冲突回滚、实际生成文件。测试工程位于临时目录。
- 这些检查不包含逐页 GUI 交互、全部外设组合、固件编译或实板烧录。原版回归使用 npm.cmd run typecheck 和 npm.cmd test -- --testTimeout=60000。

已安装两套中间件时，可运行 `node native/audit.mjs --quick --middleware` 验证中间件回读及生成。

运行 node native/audit-packages.mjs 可在临时目录离线测试固件导入、中间件下载、进度、失败保留和删除。测试使用本地模拟响应。
