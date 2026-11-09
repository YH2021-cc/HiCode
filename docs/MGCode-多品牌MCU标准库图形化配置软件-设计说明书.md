# MGCode 设计说明书

## 多品牌 MCU 标准外设库图形化配置与代码生成软件

| 项目 | 内容 |
|---|---|
| 文档版本 | v1.0（草案） |
| 日期 | 2026-11-03 |
| 状态 | 供评审 |
| 适用阶段 | 立项 / 架构设计 / 技术选型 |
| 参考对象 | STM32CubeMX 6.x、STM32CubeMX2 1.x |
| 代号 | MGCode（Multi-vendor Generated Code） |

---

## 摘要

MGCode 面向"多品牌 MCU + 标准外设库"场景，提供图形化配置与可维护的代码生成。本设计基于对 STM32CubeMX（一代：Java/Eclipse 技术栈、FreeMarker 模板、`USER CODE` 标记保护）与 STM32CubeMX2（二代：Eclipse Theia、HAL2、Pack、实时预览、headless CLI）的逐层拆解，得出五条核心结论：

1. **竞争力在"器件数据"和"代码生成"，不在"界面外壳"。** 外壳必须可替换，内核必须 headless。
2. **多品牌的成本可以靠"方言抽象"摊薄。** SPL 风格库之间命名高度相似，70–90% 的模板可复用，新品牌接入约 10 人日。
3. **代码生成必须从"标记保护"升级为"所有权 + 三路合并 + diff 预览"。** 这是用户敢不敢点"生成"的前提。
4. **引脚/时钟/资源求解必须可解释。** 无解时给出最小冲突集与修复建议，而不是一句"配置无效"。
5. **GUI 基线选 Electron + React + TypeScript。** 若 12 个月内有 IDE 化 / 插件市场 / VS Code 扩展需求，则 Day-1 直接采用 Theia（CubeMX2 路线）。

路线：**P0 技术验证（1 个月）→ MVP（6 个月，ST F1 + SPL 闭环）→ v1.0（12 个月，4 品牌）→ v2.0（18 个月，插件市场 / Web / AI 辅助）**。

---

## 目录

- [1. 背景、目标与范围](#1-背景目标与范围)
- [2. 竞品深度分析：STM32CubeMX 与 STM32CubeMX2](#2-竞品深度分析stm32cubemx-与-stm32cubemx2)
  - [2.1 两代产品谱系](#21-两代产品谱系)
  - [2.2 第一代 STM32CubeMX](#22-第一代-stm32cubemx)
  - [2.3 第二代 STM32CubeMX2](#23-第二代-stm32cubemx2)
  - [2.4 其他参照系](#24-其他参照系)
  - [2.5 从中提炼的十条设计原则](#25-从中提炼的十条设计原则)
- [3. 产品需求](#3-产品需求)
- [4. 总体架构与技术选型](#4-总体架构与技术选型)
- [5. 领域模型与数据设计](#5-领域模型与数据设计)
- [6. 关键算法](#6-关键算法)
- [7. 代码生成器设计](#7-代码生成器设计)
- [8. 图形界面设计](#8-图形界面设计)
- [9. 多品牌扩展体系](#9-多品牌扩展体系)
- [10. 关键流程](#10-关键流程)
- [11. 非功能设计与工程化](#11-非功能设计与工程化)
- [12. 路线图、团队与风险](#12-路线图团队与风险)
- [13. 附录](#13-附录)

---

# 1. 背景、目标与范围

## 1.1 为什么做这件事

STM32CubeMX 用十年时间证明了一件事：**"图形化配置 + 一键生成初始化代码"是 MCU 开发最高价值的入口**。它把选型、引脚、时钟、外设、中间件、工程骨架这些"每个项目都要重做一遍、每次都可能做错"的工作，收敛成一次可视化配置。开发者接受它，不是因为它好用，而是因为它把"查手册—算时钟—填寄存器—对引脚"这条最枯燥的链路压缩到了几分钟。

但这个模式在中国市场留下了一个明显的空档：

1. **它是单厂商工具。** 一个团队同时用 ST、GD32、AT32、MM32、CH32、N32、HC32 是常态，每个品牌一套工具、一套例程、一套工程结构，学习成本和维护成本翻倍。
2. **它默认 HAL。** 大量教学、竞赛、老项目、成本敏感型产品仍在用**标准外设库（SPL）**或寄存器级 SDK：代码直观、体积小、时序确定、便于讲解。ST 早已停止 SPL 更新，而 GD32/AT32/MM32/CH32/N32 等厂商的固件库恰恰是 SPL 风格。
3. **它的生成模型是"全量覆盖 + 文本标记保护"。** `/* USER CODE BEGIN */` 一旦被移动、嵌套或格式化就会失效；重新生成会覆盖手工修改；团队协作时 `.ioc` 冲突难以合并。
4. **它的器件库是封闭的。** 新增一个型号、一个品牌，必须等厂商发版。

因此，本项目的定位是：**一个跨品牌、以标准外设库为目标、生成过程可预览可合并的图形化配置与代码生成工具**。它不追求复刻 CubeMX 的功能数量，而是把"多品牌 + 可维护的代码生成"做成核心竞争力。

## 1.2 产品目标

| 编号 | 目标 | 可度量指标 |
|---|---|---|
| G1 | 从选型到可编译工程 ≤ 5 分钟 | 新手用户首次生成并通过 `arm-none-eabi-gcc` 编译的成功率 ≥ 95% |
| G2 | 配置即模型 | 工程文件为纯文本 JSON，可 Git 管理、可 Code Review、可 CI 复现 |
| G3 | 生成过程可信 | 每次生成前展示 diff；任何非本工具写入的用户文件 0 覆盖 |
| G4 | 多品牌可扩展 | 新品牌接入不改内核代码；一个 SPL 风格品牌的接入工作量 ≤ 10 人日 |
| G5 | 配置正确性 | 引脚/时钟/资源冲突漏检率 = 0（宁可误报不可漏报） |
| G6 | 自动化友好 | 全功能 CLI，GUI 与 CLI 共用同一内核与同一份工程文件 |

## 1.3 非目标（明确不做）

- **不做 IDE**：不做编辑器、编译器、调试器。代码预览用 Monaco，但工程最终交给 MDK / IAR / VS Code / CLion。
- **不做原理图 / PCB**：不替代 Altium、KiCad。仅消费板卡引脚约束文件。
- **不实现 RTOS / 协议栈**：只做中间件的**配置与集成**，源码来自厂商包。
- **不做芯片仿真**：可选做 QEMU 冒烟测试，但不是产品功能。
- **不内置厂商 SDK 源码**：受授权限制，工具只做"引用 + 装配"，不重新分发（详见 11.3）。

## 1.4 为什么以标准外设库为主目标

这是产品的第一个关键取舍。标准库（SPL）与 HAL 不是"新旧"关系，而是** abstraction 层不同、服务的人群不同**：

| 维度 | 标准外设库（SPL） | HAL / LL |
|---|---|---|
| 抽象层次 | 寄存器级函数封装，贴近参考手册 | 面向功能，跨系列统一 API |
| 代码体积 | 小，按需链接 | 较大，句柄 + 回调 + 状态机 |
| 可读性 / 教学价值 | 高，代码能直接对应手册章节 | 低，需要额外的 HAL 文档 |
| 跨系列可移植性 | 差（F1 与 F4 都不同） | 好 |
| 时序确定性 | 高（直接操作寄存器） | 中（中断/回调/DMA 状态机） |
| 厂商支持现状 | 国产厂商主力；ST 已停更但存量巨大 | ST 主力；国产逐步跟进 |
| 生成器实现难度 | 低（初始化序列直译） | 中（句柄、MSP、回调、中间件耦合） |
| 目标用户 | 教学、竞赛、成本敏感型产品、老项目维护 | 快速原型、复杂中间件、跨系列平台 |

**结论**：首期以 SPL 为目标，是因为它**生成逻辑最直接、用户群体最明确、多品牌相似度最高**（ST/GD32/AT32/MM32/CH32/N32 的库 API 高度同源）。但架构上通过 `GeneratorBackend` 接口保留 HAL / LL / 纯寄存器三种后端，后续可按品牌与系列逐步补齐——**产品形态不锁死在 SPL 上**。

## 1.5 目标用户与核心场景

| 角色 | 场景 | 关键诉求 |
|---|---|---|
| 学生 / 初学者 | 课程设计、竞赛 | 看得懂生成的代码；引脚接错要有提示；最好能讲解 |
| 嵌入式工程师 | 产品原型、量产项目 | 快速换型；多品牌复用同一套配置思路；代码可维护 |
| 团队 Tech Lead | 统一工程规范 | 工程模板统一；生成结果可评审；CI 可复现 |
| 平台/工具链工程师 | 维护器件库与模板 | 数据可校验；新增型号成本低；有回归测试 |

---

# 2. 竞品深度分析：STM32CubeMX 与 STM32CubeMX2

## 2.1 两代产品谱系

ST 在 2026 年 3 月随 STM32C5 系列发布了 **STM32CubeMX2**，并明确表示两代工具**长期并存**：一代继续服务存量 STM32 系列，二代从新系列开始支持。这是一次"clean-sheet rebuild"（推倒重来），而不是增量升级——技术栈、UI、底层软件层（HAL2）全部换掉。

| 维度 | STM32CubeMX（一代，6.18.x） | STM32CubeMX2（二代，1.x） |
|---|---|---|
| 首次发布 | 2014 年 | 2026 年 3 月 |
| 技术栈 | Java + Eclipse 技术栈（OSGi 插件、SWT/JFace），内置 JRE | TypeScript / Node.js + Eclipse Theia，浏览器渲染，Electron 桌面壳 |
| UI 组成 | SWT 原生控件 + 自绘 Canvas 图形视图 | Theia 原生 Widget + React 视图 + Monaco + GLSP 图形 |
| 器件形态 | 安装包内置 XML 器件库（`db/`），随版本更新 | Pack 化管理，自动依赖解析 |
| 代码生成 | FreeMarker 模板 + `USER CODE` 标记保护 | HAL2 + 按需生成 + 实时预览 + diff |
| 工程输出 | MDK-ARM / IAR EWARM / STM32CubeIDE / Makefile / CMake | CMake / IAR `.ewp` / Keil Studio `.csolution` |
| CLI | 有（`-q` 脚本批处理） | 原生 headless CLI，面向 CI/CD |
| 扩展性 | Eclipse 插件（Java/OSGi） | Theia 扩展 + VS Code 扩展兼容 |
| 支持范围 | STM32 全系存量型号 | 从 STM32C5 起的新系列 |
| 定位 | 存量维护 + 稳定 | 未来主力 |

> 关键判断：**二代最重要的不是"界面变好看了"，而是三件事——Theia 带来的"可深度定制的 Web 技术底座"、HAL2 + Pack 带来的"依赖与生成模型重构"、以及 headless CLI 带来的"GUI 与自动化同源"。** 这三点直接决定了本项目的架构取舍。

## 2.2 第一代 STM32CubeMX

### 2.2.1 GUI 框架与技术栈

CubeMX 一代是一个 **Java 桌面应用**，采用 Eclipse 的插件化（OSGi Bundle）方式组织，安装目录呈现典型的 Eclipse 产品布局（`plugins/`、`features/`、`configuration/`、内置 `jre/`）。界面主体基于 **SWT/JFace** 原生控件，引脚分布图与时钟树这类图形化视图则是**自绘 Canvas**（SWT GC 直接绘制），而不是通用的图形编辑框架。

> 注：ST 在部分公开材料中把 CubeMX 描述为 "Java/JavaFX" 应用。从安装结构（OSGi 插件目录）与界面控件行为看，其主体仍是 Eclipse/SWT 技术栈，个别图表视图可能使用 JavaFX 或自绘实现。本文按实际架构分析，不纠结官方措辞。

这一选择在 2014 年是完全合理的：

- **优点**：原生控件渲染性能稳定、跨平台行为一致、Eclipse 的更新器/帮助系统/首选项框架开箱即用、Java 生态成熟。
- **代价**：UI 观感停留在 2010 年代；高 DPI 与深色主题适配吃力；任何 UI 扩展都需要 Java + OSGi + SWT 知识；启动需要初始化整个 OSGi 容器，冷启动通常数秒；安装包与内存占用偏大（数百 MB 级，含器件库与 JRE）。

> 对本项目的启示：**"配置类工具"的 UI 复杂度被严重低估。** 引脚图、时钟树、动态表单、代码预览这四类视图的交互模型完全不同，选一个"什么都能做但什么都不专"的框架，后期会被反复拖累。这也是二代转向 Web 技术栈、并允许"每个视图自选框架"的根本原因。

### 2.2.2 系统架构

CubeMX 一代在架构上可以清晰地切成五层，这个分层本身是优秀的，值得继承：

```mermaid
graph TD
    A["表现层<br/>Pinout 视图 / Clock 视图 / 外设配置面板 / Project Manager"] --> B["应用服务层<br/>选型服务 / 校验服务 / 生成服务 / 工程管理 / 更新服务"]
    B --> C["配置模型层<br/>内存中的 Mcu / Pin / IP / Clock 模型 + .ioc 序列化"]
    C --> D["器件知识库<br/>MCU XML / IP Modes XML / Board XML"]
    B --> E["生成与适配层<br/>FreeMarker 模板引擎 / IDE 工程模板 / 工具链探测"]
    E --> F["外部<br/>Cube 固件包 / 编译器 / 调试器"]
```

- **表现层**：以"配置对象"为中心组织视图，引脚图、时钟树、外设树共享同一个内存模型，任一视图修改都会触发全局刷新。
- **应用服务层**：承担"选择—校验—联动—生成"的编排，是 UI 与模型之间的唯一通道。
- **配置模型层**：内存模型 + `.ioc` 序列化。`.ioc` 是 INI 风格的键值文件（如 `Mcu.Name=`、`PA9.Signal=`、`USART1.BaudRate=`），人可读但语义弱、diff 噪声大、合并困难。
- **器件知识库**：整个工具的"数据库"，决定能支持多少芯片、配置项有多细。
- **生成与适配层**：模板 + 工程文件模板 + 工具链适配。

本质上，**CubeMX 是一个"数据驱动的表单系统 + 两个图形视图 + 一个模板渲染器"**。它的复杂度不在算法，而在数据覆盖面与边界情况。

### 2.2.3 器件知识库

CubeMX 的器件数据以 XML 描述，随安装包/在线更新发布，大致包含三类：

1. **MCU 描述**：型号、封装、引脚清单、引脚复用（Alternate Function）表、IP 实例清单、时钟树节点与公式、存储器与中断。
2. **IP 模式描述**：每种外设（USART/SPI/TIM/ADC…）支持哪些工作模式、每个模式下有哪些参数、参数的取值范围与默认值、参数之间的依赖。**这份元数据直接驱动了右侧配置面板的动态生成**——新增一个参数不需要改 UI 代码。
3. **板卡描述**：官方开发板的板载外设、固定引脚、按键/LED 定义。

这套"元数据驱动 UI"的思路是 CubeMX 最值得学习的设计之一：**UI 是数据的函数，而不是为每个外设手写一个面板**。它的代价是元数据制作成本极高——每个型号、每个 IP 版本都要人工维护，且一旦出错就是"配置正确但生成代码错误"的隐性 bug。

### 2.2.4 功能全景

| 模块 | 能力 | 备注 |
|---|---|---|
| 器件/板卡选择 | 参数化筛选（内核、主频、Flash、RAM、封装、外设、温度等级）、板卡直达 | 数据来自器件库 |
| Pinout & Configuration | 引脚图交互分配、复用功能选择、外设树、冲突高亮、引脚表 | 核心视图 |
| Clock Configuration | 交互式时钟树、PLL/分频器编辑、非法值标红、自动求解 | 核心视图 |
| Power Consumption Calculator | 基于数据手册电流表估算功耗与电池寿命 | 差异化功能 |
| 外设配置 | 由 IP 元数据动态生成表单，含 DMA/NVIC 配置 | 覆盖数十类 IP |
| 中间件 | FreeRTOS/ThreadX、FatFS、LwIP、USB Host/Device、mbedTLS、TouchGFX 等 | 配置 + 集成 |
| Project Manager | 工程名、路径、工具链、库版本、代码生成选项 | 决定产物形态 |
| 代码生成 | 模板渲染、用户代码保护、IDE 工程文件生成 | 核心能力 |
| 工具集成 | CubeProgrammer、CubeMonitor、示例工程、文档链接 | 生态闭环 |
| 更新管理 | 器件库/固件包在线更新 | 版本耦合 |

### 2.2.5 代码生成机制

一代的生成模型可以概括为 **"模板全量渲染 + 标记区间保护"**：

1. **输入**：`.ioc` 中的完整配置 + 选定的固件包（Cube FW）版本。
2. **模板**：FreeMarker 模板（`.ftl`），按系列与外设组织；CubeMX 还允许用户指定**自定义模板文件**，用于团队规范落地。
3. **产物**：
   - `Core/Src/main.c`：`main()`、`SystemClock_Config()`、各 `MX_xxx_Init()` 调用；
   - `Core/Src/*.c` / `Core/Inc/*.h`：各外设初始化；
   - `*_hal_msp.c`：底层引脚/时钟/DMA 初始化；
   - `*_it.c`：中断服务函数；
   - `system_*.c`、启动文件、链接脚本；
   - IDE 工程文件（`.uvprojx` / `.ewp` / `.cproject` / `Makefile` / `CMakeLists.txt`）。
4. **用户代码保护**：在生成文件中预置成对标记：
   ```c
   /* USER CODE BEGIN 2 */
   /* 用户在此编写代码，重新生成时保留 */
   /* USER CODE END 2 */
   ```
   Project Manager 中的 "Keep User Code when re-generating" 控制是否按标记回填。
5. **工程结构**：Advanced 模式把用到的库文件拷入工程（自包含、体积大）；Basic 模式引用本地 Cube 仓库（体积小、依赖环境）。

**这套机制的三个硬伤**（也是本项目要重点解决的）：

- **标记是"文本级"的契约**：用户移动了标记、加了嵌套注释、用了代码格式化工具、或把代码写到了标记之外，保护就失效，且**没有任何提示**。
- **保护粒度是"区间"而非"文件"**：用户在 `main.c` 标记之外改的一行（比如加个 `#include`）会被静默覆盖。
- **没有 diff、没有回滚**：生成前不知道会改什么，生成后只能靠 Git 或备份找回；CubeMX 提供的"备份"是整目录拷贝，粒度太粗。

### 2.2.6 一代的优缺点小结

**值得继承**：五层分层、元数据驱动 UI、引脚/时钟双核心视图、工程模板化、工具链探测、CLI 批处理。

**必须改进**：Java/OSGi 的重量级外壳、`.ioc` 的弱语义、全量覆盖式生成、缺失的 diff 与合并、单厂商封闭数据。

## 2.3 第二代 STM32CubeMX2

### 2.3.1 背景与产品策略

CubeMX2 于 2026 年 3 月随 STM32C5 发布，是**完全重写**的新工具：新 UI、新技术底座、新软件层（HAL2）。ST 的策略非常务实——**不迁移存量，只服务增量**；两代工具并存，一代继续维护老系列。这样做避免了"重写工具必须一次性覆盖两千多个型号"的死亡螺旋。

> 这一点对本项目的路线图有直接指导意义：**先做深一个品牌的一个系列，把"配置—生成—编译"闭环跑通，再横向复制，而不是一开始就追求型号覆盖数。**

### 2.3.2 GUI 框架：Eclipse Theia

CubeMX2 选择 **Eclipse Theia** 作为应用底座。Theia 是一个用 TypeScript / Node.js 编写、以浏览器技术渲染的工具平台（同时支持 Electron 桌面与纯浏览器部署），也是 VS Code 的"开源同源"替代品。

从 Eclipse 基金会发布的采用者案例中，可以确认以下技术事实：

| 方面 | 做法 | 价值 |
|---|---|---|
| 应用组装 | 使用 Theia 的 **build-time 扩展模型**，按需组合 Widget 基础设施、面板管理、布局持久化、主题、快捷键 | 不需要 fork，也不需要和平台"打架"；最终产物是一个**专用工具**而不是"带一堆无关功能的 IDE" |
| 视图技术 | 每个视图可自选框架：时钟树用 **Eclipse GLSP**（图形语言服务器平台），代码预览用 **Monaco**，其他视图用 **React** | 不同交互模型用最合适的框架，不被单一控件库绑死 |
| 集成方式 | 所有视图封装为 **Theia 原生 Widget**，而不是 WebView | 原生 Widget 可直接访问共享服务，**无需消息传递**，实现"改一个引脚 → 时钟树/代码预览/问题面板同步更新"的实时联动 |
| 依赖注入 | 使用 Theia 的 DI 容器把领域服务接入平台 | 服务边界清晰，便于测试与替换 |
| 生态复用 | 兼容 VS Code 扩展；C 语法高亮直接复用现成扩展 | 不重复造轮子 |
| 部署形态 | 当前以桌面应用交付，但同一套代码可切浏览器 | 为未来 Web 版/云端版留门 |
| CLI | 因为跑在 Node.js 上，headless CLI 天然可行 | GUI 与 CI 共用同一内核 |

Theia 的代价同样明显：包体与内存占用大（Electron 级）、上游版本演进快、需要团队具备 TypeScript/Node/前端工程化能力、Theia 的 API 面积大、学习曲线陡。ST 之所以能承受，是因为它是 Eclipse 基金会成员、深度参与 Theia/GLSP 的共建，有能力影响上游。

### 2.3.3 架构与生成模型的变化

CubeMX2 不只是换壳，底层也换了：

- **HAL2**：以 LL（Low Layer）服务为底座重新实现的硬件抽象层，比一代 HAL 更薄、更可预测，配合"按需生成"减少无用代码。公开资料显示 HAL2 的 HAL 实现构建在 LL 服务之上。
- **Pack 化管理**：器件支持包、HAL2、中间件以 pack 形式组织，**自动解析依赖**（类似 CMSIS-Pack 的思路），解决了"固件包版本与工具版本错配"的老问题。
- **工程输出**：CMake、IAR `.ewp`、Keil Studio `.csolution`。值得注意的是它**不再优先输出 MDK `.uvprojx`**，而是转向 CMake 与 Keil Studio 的 csolution 格式——这是工具链生态变化的信号。
- **CLI**：配置、生成、建工程均可在无图形环境下完成，直接进 CI/CD。

### 2.3.4 交互创新（最值得抄的部分）

1. **实时代码预览（Live Preview）**：配置一改，右侧 Monaco 里的初始化代码立即更新，**不需要先"生成工程"**。这把"配置—生成—查看"的三步循环压缩成一步。
2. **Diff 视图**：每次修改都能看到"这次改动会让生成的代码发生什么变化"，把生成器从黑盒变成可解释的白盒。
3. **时钟树路径高亮 + 表格视图**：点击某个外设，高亮它到时钟源的完整路径；同时提供表格视图做精确数值编辑。图形负责"理解"，表格负责"精修"。
4. **Pinout 表格视图 + 增强搜索**：引脚图之外的第二种入口，支持按信号/外设/功能搜索，解决大封装芯片在图上"点不准"的问题。
5. **Quick Menu**：常用操作一键直达，减少菜单层级。
6. **在线文档门户**：用可链接、可更新的在线文档替代静态 PDF。

### 2.3.5 两代对比与启示

| 设计维度 | 一代做法 | 二代做法 | 启示 |
|---|---|---|---|
| UI 底座 | Eclipse RCP / SWT | Theia / Web 技术 | 配置工具的 UI 复杂度需要"可组合、可定制"的底座 |
| 视图实现 | 统一自绘 | 每视图自选（GLSP/React/Monaco） | 不要用一个框架解决所有交互问题 |
| 数据组织 | 安装包内置 XML | Pack + 依赖解析 | 器件数据必须可独立版本化、可增量更新 |
| 生成模型 | 全量渲染 + 标记保护 | 按需生成 + 实时预览 + diff | 生成必须可解释、可对比、可合并 |
| 工程输出 | 多 IDE 工程文件 | CMake 优先 + 现代格式 | 工程文件应是"可再生成的薄封装"，不是手工维护的资产 |
| 自动化 | 脚本批处理 | 原生 headless CLI | GUI 与 CLI 必须同源 |
| 迁移策略 | — | 新老并存，只服务增量 | 重构不要背历史包袱 |

**六条可直接复用的结论**：

1. **生成器要"可预览、可解释、可 diff"**，而不是"点一下、祈祷一下"。
2. **数据、模板、工程输出三者解耦**，分别版本化。
3. **headless-first**：内核不依赖 UI，CLI 是"第一等公民"而不是事后补丁。
4. **所有视图共享同一份模型**，用订阅/事件驱动联动，而不是视图间互相调用。
5. **时钟树本质是图编辑问题**，值得用专业图形框架（GLSP/React Flow/自绘布局引擎），不要用手写 SVG 硬扛。
6. **新老并存**：先把新架构在一个子集上跑通，再逐步扩大范围。

## 2.4 其他参照系

| 工具 | 厂商 | 技术底座 | 生成模型 | 可借鉴点 |
|---|---|---|---|---|
| MCUXpresso Config Tools | NXP | Java 桌面 + Web 版 | 配置 + 生成 SDK 初始化代码 | Pins/Clocks/Peripherals 分工具、配置可导出 |
| MCC (MPLAB Code Configurator) | Microchip | NetBeans RCP 插件 | 图形化配置 + 代码生成 | 与 IDE 深度集成、器件图形视图 |
| Smart Configurator | Renesas | Eclipse 系 | 生成 FSP 配置与代码 | 与 FSP 包强绑定 |
| SysConfig | TI | Web/桌面，JSON 元数据 | `.syscfg` JSON + 模板 + CLI | **元数据驱动 + CLI 优先**，最接近多品牌理想形态 |
| Zephyr / ESP-IDF | 开源 | Kconfig + Devicetree | 文本配置生成 | 配置即代码、可 diff、可 CI；但无可视化 |

**共性规律**：几乎所有成功的配置工具都是"**元数据 + 模板 + 工程骨架**"三件套；差异只在 UI 底座与数据来源。而"多品牌"这件事，没有任何一家厂商工具有动力去做——这正是本项目的机会窗口。

## 2.5 从中提炼的十条设计原则

| # | 原则 | 具体含义 | 违反后果 |
|---|---|---|---|
| P1 | 单一事实源 | 一份工程文件描述全部配置，所有视图都是它的投影 | 视图间状态不一致、生成结果不可复现 |
| P2 | 数据驱动 UI | 外设面板由 IP 元数据生成，不手写 | 每加一个外设就要改前端，成本线性膨胀 |
| P3 | 内核与外壳解耦 | 领域内核是纯 TS 包，不 import 任何 UI/Electron API | 无法做 CLI、无法测试、无法换壳 |
| P4 | 生成可预览可 diff | 生成前在虚拟文件系统中渲染并对比 | 用户不敢点"生成"，信任崩塌 |
| P5 | 文件所有权显式化 | 每个产物有明确 owner：generated / managed / user | 用户代码被覆盖，事故级问题 |
| P6 | 品牌即插件 | 新品牌 = 数据包 + 模板 + 工具链描述，不改内核 | 每接一个品牌都是一次内核改造 |
| P7 | 约束即代码 | 引脚/时钟/资源约束用声明式规则表达，冲突可解释 | 只能报"配置错误"，说不出为什么 |
| P8 | 确定性生成 | 相同输入必得相同字节输出（排序稳定、无时间戳） | Git 噪声、无法做黄金测试 |
| P9 | headless-first | 所有能力先有 API/CLI，再有 GUI | GUI 逻辑无法复用，CI 不可用 |
| P10 | 开放格式 | 工程/器件包均为 JSON/YAML 明文，可版本控制 | 用户被锁定、无法协作、无法审计 |

---

# 3. 产品需求

## 3.1 需求优先级方法

采用 MoSCoW 分级：**Must**（MVP 必须）、**Should**（v1.0 应有）、**Could**（v2 可选）、**Won't**（明确不做）。所有 Must 需求必须有对应的验收测试。

## 3.2 功能需求

### 3.2.1 器件与器件包

| 编号 | 需求 | 优先级 | 验收标准 |
|---|---|---|---|
| FR-01 | 支持按型号精确选择与按条件筛选（内核、主频、Flash、RAM、封装、外设数量） | Must | 10k 型号库中检索响应 < 200 ms |
| FR-02 | 支持器件包（Device Pack）的安装、升级、卸载、离线导入 | Must | 断开网络可完成安装与生成 |
| FR-03 | 器件包版本与工程绑定，并在打开工程时做兼容性检查 | Must | 版本不匹配给出可执行的修复建议 |
| FR-04 | 支持板卡（Board）选择，并带出固定引脚与板载外设 | Should | 板卡固定引脚不可被随意改写 |
| FR-05 | 支持同一系列内快速换型（Pin-to-Pin 兼容检查） | Should | 换型后列出所有不兼容配置 |

### 3.2.2 引脚配置

| 编号 | 需求 | 优先级 | 验收标准 |
|---|---|---|---|
| FR-10 | 图形化引脚图，展示封装、引脚号、复用功能、当前分配 | Must | 100 引脚封装首屏渲染 < 300 ms |
| FR-11 | 点击引脚弹出可用功能菜单，按外设分组并标注冲突 | Must | 菜单中不可用功能明确置灰并说明原因 |
| FR-12 | 引脚表视图，支持按信号/外设/功能/引脚名搜索与筛选 | Must | 支持键盘操作与批量修改 |
| FR-13 | 自动分配（Auto-assign）：为未分配信号求解一组可行引脚 | Should | 失败时给出最小冲突集 |
| FR-14 | 引脚锁定（Lock），锁定项在重新求解时不可变 | Must | 锁定冲突时报错而非静默改锁 |
| FR-15 | 电气属性校验：模拟引脚、5V 容忍、上拉/下拉、输出速度 | Should | 违规项在问题面板可见 |
| FR-16 | 引脚标签（Label）与用户注释，生成代码时映射为宏定义 | Could | 生成 `#define LED_PIN GPIO_Pin_0` |

### 3.2.3 时钟配置

| 编号 | 需求 | 优先级 | 验收标准 |
|---|---|---|---|
| FR-20 | 交互式时钟树，支持源选择、PLL、分频、门控编辑 | Must | 修改任一节点，下游频率实时重算 |
| FR-21 | 非法配置实时标红并说明约束（超频、VCO 越界、总线超限） | Must | 错误定位到具体节点与参数 |
| FR-22 | 一键求解：给定目标频率，自动搜索合法配置 | Must | 单目标求解 < 50 ms；多解时给出推荐 |
| FR-23 | 时钟路径高亮：选中外设时高亮其时钟来源链路 | Should | 与表格视图联动 |
| FR-24 | 表格视图：精确数值编辑（含小数分频、PLL 分数模式） | Should | 与图形视图双向同步 |
| FR-25 | 派生校验：Flash 等待周期、电压等级、USB/ADC 等固定频率域 | Must | 生成前自动补齐等待周期配置 |
| FR-26 | 时钟方案保存/复用（Clock Preset） | Could | 可跨工程导入 |

### 3.2.4 外设与中间件

| 编号 | 需求 | 优先级 | 验收标准 |
|---|---|---|---|
| FR-30 | 由 IP 元数据动态生成配置表单，支持模式切换后的参数联动 | Must | 新增参数 0 行前端代码 |
| FR-31 | 参数级校验（范围、枚举、依赖、跨字段约束） | Must | 错误就地提示，不阻塞其他编辑 |
| FR-32 | DMA 请求、中断号、NVIC 优先级的分配与冲突检测 | Must | 冲突可一键修复 |
| FR-33 | 中间件配置（FreeRTOS、FatFS、USB、LwIP 等） | Should | v1.0 至少支持 FreeRTOS + FatFS |
| FR-34 | 外设资源总览（已用引脚/DMA/中断/定时器通道） | Should | 一屏看清资源占用 |
| FR-35 | 代码片段预览：每个外设面板显示其将生成的初始化代码 | Should | 与全局预览一致 |

### 3.2.5 工程与生成

| 编号 | 需求 | 优先级 | 验收标准 |
|---|---|---|---|
| FR-40 | 工程文件 `.mgproj` 为纯文本 JSON，可 Git 管理 | Must | 手工编辑后能被正确加载并给出 schema 错误提示 |
| FR-41 | 生成前 diff 预览（新增/修改/删除/冲突） | Must | 逐文件展开，支持"仅应用部分文件" |
| FR-42 | 文件所有权三态：generated / managed / user | Must | user 文件 0 覆盖；managed 冲突必须人工确认 |
| FR-43 | 三路合并解决 managed 文件的冲突 | Must | 冲突以标准冲突标记 + UI 呈现 |
| FR-44 | 多工具链输出：CMake、MDK-ARM、IAR、Makefile | Must（CMake/MDK）/ Should（IAR/Makefile） | 生成的工程可直接编译 |
| FR-45 | 生成后可选的编译验证（探测 `arm-none-eabi-gcc` 并编译） | Should | 失败时把编译器错误映射回配置项 |
| FR-46 | 自定义模板：团队可覆盖代码风格与骨架 | Could | 模板变更不影响内核升级 |

### 3.2.6 自动化与集成

| 编号 | 需求 | 优先级 | 验收标准 |
|---|---|---|---|
| FR-50 | CLI：`new / set / pin / gen / validate / diff / pack` | Must | 与 GUI 行为一致（同一内核） |
| FR-51 | CLI 输出支持 `--json`，退出码语义化 | Must | CI 可据此判断成败 |
| FR-52 | 支持从现有工程反向导入（`.ioc` 导入） | Could | 降低迁移成本 |
| FR-53 | 与 Git 协作：生成产物可提交、可 review | Must | 生成确定性保证"无改动则无 diff" |

## 3.3 非功能需求

| 类别 | 指标 | 目标值 |
|---|---|---|
| 启动性能 | 冷启动到可交互 | ≤ 1.5 s（中端笔记本） |
| 打开工程 | 含 1 个器件包 | ≤ 2 s |
| 交互响应 | 引脚分配后界面更新 | ≤ 100 ms |
| 生成性能 | 单次全量生成（≤ 30 个文件） | ≤ 1 s |
| 预览性能 | 单外设改动后的增量预览 | ≤ 200 ms |
| 内存 | 稳态占用 | ≤ 500 MB |
| 安装包 | 不含器件包 | ≤ 150 MB |
| 平台 | Windows 10+ / macOS 12+ / Ubuntu 20.04+ | 三平台一致 |
| 离线 | 全部核心功能 | 无网络可用 |
| 国际化 | 中文 / 英文 | 可扩展 |
| 可靠性 | 崩溃恢复 | 自动保存 ≤ 30 s 间隔，重启可恢复 |
| 安全 | 器件包签名校验 | 未签名包需显式确认 |

## 3.4 约束与假设

- **标准库授权**：ST SPL、GD32 固件库等通常允许"随产品一起分发二进制/源码"，但**不允许工具厂商独立再分发 SDK**。因此 MGCode 只提供"适配器 + 模板"，SDK 由用户本地安装或从厂商官网下载。
- **器件数据责任**：工具对"配置正确性"负责，对"数据手册参数准确性"只做交叉校验；数据错误需可追溯、可热修复。
- **不追求 100% 外设覆盖**：MVP 聚焦 GPIO / RCC / USART / SPI / I2C / TIM / ADC / DMA / NVIC / EXTI 十类；其余按需扩展。

---

# 4. 总体架构与技术选型

## 4.1 架构策略

把系统切成**四层 + 两个横切面**，并强制"依赖只能向下"：

- **表现层**：只依赖 `@mgcode/ui-kit` 与 IPC 契约，不直接读写文件、不直接调用生成器。
- **应用层**：命令（Command）、查询（Query）、向导、诊断聚合，是 UI 的唯一入口。
- **领域内核**：模型、校验、求解、生成编排。**纯 TypeScript，零 UI 依赖，可在 Node/浏览器/Worker 中运行**。
- **数据层**：器件包、工程存储、虚拟文件系统、缓存、器件索引。
- **横切 1：平台适配**（文件系统、进程、更新、遥测、工具链执行）。
- **横切 2：协议**（IPC 消息契约、CLI 参数、JSON Schema）。

**关键决策：内核不依赖 Electron。** 这样同一份代码可以同时服务 GUI、CLI、未来的 Web 版与测试。

## 4.2 分层架构

```mermaid
graph TB
    subgraph 表现层["表现层（Renderer / React）"]
        V1[Pinout 视图]
        V2[Clock 视图]
        V3[外设配置器]
        V4[工程/生成向导]
        V5[问题面板]
        V6[代码预览 Monaco]
    end

    subgraph 应用层["应用层（Application）"]
        CMD[命令总线 Command Bus]
        QRY[查询/选择器]
        ORCH[生成编排器]
        DIAG[诊断聚合器]
    end

    subgraph 内核["领域内核（纯 TS，无 UI）"]
        MODEL[配置模型 / 解析后的 ResolvedProject]
        VAL[校验规则引擎]
        SOLVE[引脚·时钟·资源求解器]
        GEN[代码生成管线]
        PROJ[.mgproj 读写与迁移]
    end

    subgraph 数据["数据层"]
        PACK[器件包 UDP 加载器]
        IDX[器件索引 SQLite/FTS]
        VFS[虚拟文件系统]
        CACHE[生成基线缓存]
    end

    subgraph 平台["平台层"]
        FS[文件系统]
        PROC[进程/Worker]
        TC[工具链探测与执行]
        UPD[更新与签名校验]
    end

    V1 & V2 & V3 & V4 & V5 & V6 --> CMD
    CMD --> ORCH
    QRY --> MODEL
    ORCH --> GEN
    ORCH --> VAL
    CMD --> SOLVE
    SOLVE --> MODEL
    VAL --> MODEL
    GEN --> VFS
    MODEL --> PROJ
    PACK --> MODEL
    IDX --> PACK
    CACHE --> VFS
    TC --> ORCH
    FS --> PACK
    PROC --> SOLVE
    UPD --> PACK
```

**数据流一句话总结**：`器件包 + .mgproj → ResolvedProject（完全展开）→ 求解/校验 → CodeModel → 模板渲染 → VFS diff → 合并写盘 → 可选编译验证`。

## 4.3 技术选型

### 4.3.1 GUI 外壳

评分权重：UI 表达力 25%、开发效率 20%、性能 15%、生态与插件 15%、跨平台 10%、包体与启动 10%、团队可得性 5%。

| 方案 | 表达力 | 效率 | 性能 | 生态 | 跨平台 | 体积 | 团队 | 加权分 | 结论 |
|---|---|---|---|---|---|---|---|---|---|
| **Electron + React + TS** | 5 | 5 | 3 | 4 | 5 | 2 | 5 | **4.25** | **基线方案** |
| Eclipse Theia | 5 | 4 | 3 | 5 | 5 | 1 | 3 | 4.00 | IDE 化路线备选 |
| Tauri 2 + React | 4 | 4 | 5 | 3 | 3 | 5 | 2 | 3.90 | 轻量备选 |
| Qt 6 / QML + C++ | 4 | 2 | 5 | 2 | 5 | 4 | 2 | 3.45 | 不推荐 |
| Avalonia / .NET | 3 | 3 | 4 | 2 | 4 | 4 | 2 | 3.15 | 不推荐 |

**结论**：

- **MVP 基线：Electron + React + TypeScript。** 理由：Chromium 渲染在三平台一致（引脚图/时钟树是重绘制场景，渲染一致性比包体重要）；React 生态可直接复用（dnd-kit、react-flow、Monaco、dockview）；Node 让 CLI 与文件处理零成本；招聘容易。
- **Theia 作为"IDE 化"升级路径**：若产品路线包含"插件市场 / VS Code 扩展 / 与编辑器深度集成"，则 Day-1 直接上 Theia，避免二次迁移。**触发条件**：12 个月内有"内置编辑器/调试入口/扩展市场"需求。
- **明确不选 Qt**：C++ 的模板元编程与 UI 开发效率不匹配本项目的迭代节奏；LGPL/商业授权增加法务复杂度；且团队需要同时掌握 C++ 与代码生成 DSL。
- **明确不选 Tauri**：WebView2/WebKitGTK 的渲染差异会让"引脚图像素级对齐"这类需求变成三平台分叉；Rust 团队可得性差。

### 4.3.2 内核语言与运行时

| 方案 | 优点 | 缺点 | 结论 |
|---|---|---|---|
| **TypeScript（Node + Worker）** | 与前端同语言；模板/JSON/文件处理生态成熟；调试链路统一 | 计算密集场景需 Worker 隔离 | **采用** |
| Rust（napi-rs） | 求解器/解析器性能强、内存安全 | 双语言、构建链复杂、模板生态弱 | 仅在性能不达标时下沉热点 |
| Python | 数据分析/器件库构建效率高 | 打包与分发困难、GUI 集成差 | 仅用于**离线数据流水线** |

**判断依据**：本项目的计算量是"200 个引脚 × 数十个信号"的 CSP 与"数十个时钟节点"的图搜索，量级极小，TS 完全够用。真正的瓶颈在 I/O 与模板渲染，而这两者恰恰是 Node 的强项。

### 4.3.3 其他选型

| 关注点 | 选型 | 理由 |
|---|---|---|
| 模板引擎 | **Nunjucks** | Jinja 风格，`{% macro %}`/`{% extends %}` 完整；FreeMarker 用户迁移成本低；纯 JS、可沙箱包装 |
| 代码预览/差异 | **Monaco Editor** + `monaco-editor-worker` | 与 VS Code 同源；内置 diff editor；C 语法高亮 |
| 引脚图渲染 | **Canvas 2D（自绘）**，大封装退化到分块渲染 | 引脚图是"固定版图 + 命中测试"，SVG 在 200+ 引脚时 DOM 过重 |
| 时钟树 | **自绘布局 + SVG/Canvas 混合**（或 React Flow） | 需要正交路由、路径高亮、缩放平移；React Flow 可快速起步 |
| 停靠布局 | **dockview** | 成熟、支持序列化布局、React 原生 |
| 状态管理 | **Zustand + Immer**（UI 态） / 内核用不可变模型 | 轻量、可时间旅行调试 |
| 器件索引 | **SQLite（better-sqlite3）+ FTS5** | 万级型号检索毫秒级；单文件、可离线 |
| 工程/包格式 | **JSON + JSON Schema** | 可 diff、可校验、可生成文档 |
| 打包 | electron-builder + 自动更新 | 三平台安装包、增量更新、签名 |
| 测试 | Vitest + Playwright + 自建黄金测试 | 内核单测、E2E、生成结果快照 |

## 4.4 进程与线程模型

```mermaid
graph LR
    subgraph Main["Electron 主进程"]
        M1[窗口与生命周期]
        M2[文件系统 / 工程读写]
        M3[器件包安装与签名校验]
        M4[工具链进程管理]
    end
    subgraph Renderer["渲染进程"]
        R1[React 视图]
        R2[Monaco]
        R3[命令总线客户端]
    end
    subgraph Workers["Utility Process / Worker"]
        W1[引脚求解 Worker]
        W2[时钟求解 Worker]
        W3[生成 Worker]
        W4[器件索引构建]
    end
    CLI["mgcode CLI（Node）"]

    R1 <-->|IPC 契约| M1
    M1 --> W3
    M1 --> W1
    M1 --> W2
    W3 --> M2
    CLI --> W3
    CLI --> M2
```

设计要点：

- **求解与生成必须离开主线程**：引脚求解是回溯搜索，最坏情况可能耗时数百毫秒；生成涉及大量字符串拼接与文件 I/O。放在 `utilityProcess` 中可避免 UI 卡顿，并可设置超时与取消。
- **CLI 复用同一组 Worker 模块**，不经过 Electron：`@mgcode/codegen` 与 `@mgcode/solver` 是纯 Node 包。
- **IPC 契约先行**：所有跨进程调用都有 TypeScript 接口 + JSON Schema，先定义后实现，避免"UI 直接读文件"的腐化。

## 4.5 仓库结构

```
mgcode/
├─ apps/
│  ├─ desktop/            # Electron 主进程、预加载脚本、自动更新
│  ├─ renderer/           # React 应用（路由、布局、主题）
│  └─ cli/                # mgcode 命令行（commander）
├─ packages/
│  ├─ core/               # 领域模型、ResolvedProject、校验规则引擎、诊断
│  ├─ solver/             # 引脚 CSP、时钟图搜索、DMA/IRQ 分配
│  ├─ codegen/            # CodeModel、模板运行时、所有权与合并
│  ├─ device/             # UDP 加载、Schema 校验、索引、导入器
│  ├─ project/            # .mgproj 读写、版本迁移、锁文件
│  ├─ toolchain/          # CMake/MDK/IAR 工程生成、编译器探测
│  ├─ protocol/           # IPC 消息与 CLI JSON 输出契约
│  ├─ ui-kit/             # 设计系统（色板、图标、通用控件）
│  ├─ view-pinout/        # 引脚图与引脚表
│  ├─ view-clock/         # 时钟树与时钟表
│  ├─ view-peripheral/    # Schema 驱动表单渲染器
│  └─ view-codegen/       # 预览、diff、合并 UI
├─ packs/                 # 官方器件包（独立仓库 + 版本标签）
│  ├─ st-stm32f1-spl/
│  ├─ gd-gd32f1-spl/
│  └─ ...
├─ schemas/               # JSON Schema（device/ip/clock/project）
├─ tools/                 # 器件包构建器、数据导入脚本、黄金测试运行器
└─ docs/
```

**为什么用 monorepo**：内核、求解器、生成器、视图之间是高频协同演进的；单仓 + pnpm workspace + Turborepo 能让"改一个接口，全链路类型检查"在一次提交内完成。器件包单独发版，通过 semver 与内核解耦。

## 4.6 关键接口契约

```ts
// packages/device/src/types.ts
export interface DevicePack {
  readonly id: string;              // "st.stm32f1"
  readonly version: string;         // semver
  readonly coreApi: string;         // 兼容的内核契约版本，如 "^1.2.0"
  listDevices(): Promise<DeviceSummary[]>;
  loadDevice(id: string): Promise<DeviceDescriptor>;
  loadIp(id: string): Promise<IPSpec>;
  loadClockGraph(deviceId: string): Promise<ClockGraph>;
  sdk(): SDKDescriptor;             // 标准库适配信息（路径、版本、方言）
}

// packages/codegen/src/types.ts
export interface GeneratorBackend {
  readonly id: string;              // "st-spl" | "st-hal" | "register"
  generate(ctx: GenerateContext): Promise<GeneratedFileSet>;
}

export interface GenerateContext {
  config: ResolvedProject;          // 完全展开，无隐式默认值
  device: DeviceDescriptor;
  sdk: SDKDescriptor;
  vfs: VirtualFileSystem;           // 工程目录快照（只读）
  options: GenerateOptions;         // 格式化、头注释、路径、工具链
}

// packages/core/src/diagnostics.ts
export interface Diagnostic {
  severity: 'error' | 'warning' | 'info';
  code: string;                     // "PIN_CONFLICT" / "CLOCK_OVER_MAX"
  message: string;
  subjects: DiagnosticSubject[];    // 指向引脚/外设/时钟节点
  fixes: QuickFix[];                // 可执行修复
}
```

---

# 5. 领域模型与数据设计

## 5.1 概念模型

整个系统围绕八个核心概念构建：**器件（Device）、封装（Package）、引脚（Pin）、信号（Signal）、外设实例（PeripheralInstance）、IP 规格（IPSpec）、时钟图（ClockGraph）、工程（Project）**。

```mermaid
classDiagram
    class Project {
      +string name
      +DeviceRef device
      +ToolchainRef toolchain
      +Map~string,PinAssignment~ pins
      +Map~string,PeripheralConfig~ peripherals
      +ClockConfig clocks
      +CodegenOptions codegen
    }
    class Device {
      +string id
      +Core core
      +MemoryMap memory
      +Package[] packages
      +Peripheral[] peripherals
      +ClockGraph clocks
    }
    class Package {
      +string name
      +int pinCount
      +Pin[] pins
    }
    class Pin {
      +int number
      +string name
      +PinCapability[] caps
      +MuxOption[] mux
    }
    class MuxOption {
      +string signal
      +string af
      +string remapGroup
    }
    class Peripheral {
      +string instance
      +string ipRef
      +ulong base
      +string[] irq
      +string clockGate
    }
    class IPSpec {
      +string id
      +Mode[] modes
      +ParamSpec[] params
      +Constraint[] constraints
    }
    class ClockGraph {
      +ClockSource[] sources
      +ClockNode[] nodes
      +ClockDomain[] domains
    }
    class PeripheralConfig {
      +string mode
      +Map~string,Value~ params
      +ResourceBinding dma
      +ResourceBinding irq
    }

    Project --> Device
    Project --> PeripheralConfig
    Project --> ClockConfig
    Device --> Package
    Device --> Peripheral
    Device --> ClockGraph
    Package --> Pin
    Pin --> MuxOption
    Peripheral --> IPSpec
    PeripheralConfig --> IPSpec
```

**设计要点**：

- **器件是只读的**（来自器件包，不可被工程修改）；**工程是可变且可序列化的**。二者严格分离，避免"工程改了器件库"的污染。
- **信号（Signal）是引脚的逻辑角色**，如 `USART1_TX`；一个信号可映射到多个候选引脚（MuxOption），这正是求解器的输入。
- **外设实例（PeripheralInstance）≠ IP 规格（IPSpec）**：USART1 与 USART2 共享同一份 `uart-f1` 规格，但各自有独立的配置。

## 5.2 器件包（UDP）结构

器件包是"多品牌"的承载单元。一个包 = 一个厂商的一个系列（或一组高度相似的系列）。目录结构：

```
st-stm32f1-spl/
├─ pack.json                 # 包元数据：id / version / coreApi / sdk / 许可
├─ devices/
│  ├─ STM32F103C8T6.json
│  └─ STM32F103RCT6.json
├─ ip/
│  ├─ gpio.json
│  ├─ uart-f1.json
│  ├─ spi-f1.json
│  └─ ...
├─ clock/
│  └─ f1.json
├─ sdk/
│  ├─ descriptor.json        # 标准库来源、版本、头文件路径规则
│  └─ dialect.json           # 代码"方言"（函数名/类型名/宏名）
├─ templates/
│  ├─ common/                # 与库无关：main 骨架、工程结构
│  ├─ spl/                   # SPL 方言模板
│  └─ device/                # 器件特化片段（启动、时钟）
├─ toolchain/
│  ├─ cmake/
│  ├─ mdk/
│  └─ iar/
├─ boards/
│  └─ bluepill.json
└─ tests/
   └─ golden/                # 黄金测试期望产物
```

`pack.json` 是包的"身份证"，也是依赖解析的入口：

```json
{
  "schema": "mgcode.pack/v1",
  "id": "st.stm32f1",
  "name": "STM32F1 Standard Peripheral Library",
  "version": "1.4.2",
  "coreApi": "^1.2.0",
  "vendor": "STMicroelectronics",
  "license": "MCD-ST Liberty SW License V2",
  "sdk": { "id": "st-spl-f1", "version": { "min": "3.5.0", "max": "3.6.0" } },
  "capabilities": ["gpio", "uart", "spi", "i2c", "tim", "adc", "dma", "exti"],
  "devices": ["devices/*.json"],
  "signature": "ed25519:..."
}
```

## 5.3 器件描述 `device.json`

器件描述是"数据准确性问题"最集中的地方，必须做到**字段自解释、可交叉校验**。简化示例：

```json
{
  "schema": "mgcode.device/v1",
  "id": "st.stm32f1/STM32F103C8T6",
  "vendor": "STMicroelectronics",
  "family": "STM32F1",
  "series": "STM32F103",
  "core": { "arch": "cortex-m3", "maxClockHz": 72000000, "fpu": false, "nvicPrioBits": 4 },
  "memory": { "flash": 65536, "ram": 20480 },
  "voltage": { "min": 2.0, "max": 3.6 },
  "packages": [{
    "name": "LQFP48",
    "pinCount": 48,
    "pins": [
      { "number": 1, "name": "VBAT", "type": "power" },
      { "number": 10, "name": "PA0", "type": "io", "port": "A", "index": 0,
        "caps": ["analog", "ft"],
        "mux": [
          { "signal": "ADC1_IN0",  "af": "analog" },
          { "signal": "USART2_CTS", "af": "af" },
          { "signal": "TIM2_CH1",   "af": "af" }
        ] },
      { "number": 30, "name": "PA9", "type": "io", "port": "A", "index": 9,
        "caps": ["ft"],
        "mux": [
          { "signal": "USART1_TX", "af": "af" },
          { "signal": "TIM1_CH2",  "af": "af" }
        ],
        "remap": { "signal": "USART1_TX", "group": "USART1_REMAP", "value": 0 } }
    ]
  }],
  "peripherals": [
    { "instance": "USART1", "ip": "uart-f1", "base": "0x40013800",
      "irq": ["USART1_IRQn"], "clockGate": "RCC_APB2ENR_USART1EN",
      "signals": ["TX", "RX", "CTS", "RTS"] }
  ],
  "clocks": "clock/f1.json",
  "sdk": { "adapter": "st-spl-f1" }
}
```

**字段设计说明**：

| 字段 | 作用 | 校验规则 |
|---|---|---|
| `caps` | 电气/功能能力：`analog` / `ft`（5V 容忍）/ `osc` / `boot` | 分配信号时做能力匹配 |
| `mux[].af` | 复用选择方式：`af` 数字、`analog`、`remap` | 与器件族能力一致 |
| `remap` | 全局重映射开关（F1 的 AFIO_MAPR 语义） | 同一 group 的取值必须一致 |
| `peripherals[].clockGate` | 时钟使能位 | 生成代码时自动插入使能语句 |
| `clocks` | 引用独立时钟图文件 | 允许多器件复用同一时钟图 |

## 5.4 IP 规格 `ip.json`

IP 规格是"表单生成器"的输入，也是校验规则的来源。它必须表达能力边界，例如"USART 异步模式下 TX/RX 必选，且波特率误差需 < 3%"。

```json
{
  "schema": "mgcode.ip/v1",
  "id": "uart-f1",
  "kind": "serial",
  "modes": [{
    "id": "Asynchronous",
    "label": { "zh": "异步", "en": "Asynchronous" },
    "requires": ["TX", "RX"],
    "optional": ["CTS", "RTS"],
    "params": {
      "baudRate":  { "type": "uint32", "default": 115200, "min": 1200, "max": 4500000, "unit": "bps" },
      "wordLength":{ "type": "enum", "values": ["8b", "9b"], "default": "8b" },
      "parity":    { "type": "enum", "values": ["none", "even", "odd"], "default": "none" },
      "stopBits":  { "type": "enum", "values": ["0.5", "1", "1.5", "2"], "default": "1" },
      "flowControl": { "type": "enum", "values": ["none", "rtscts"], "default": "none" }
    },
    "constraints": [
      { "id": "baud-error", "expr": "baudError(baudRate, kernelClock) <= 0.03",
        "severity": "warning", "message": "波特率误差超过 3%，建议调整时钟或波特率" },
      { "id": "flow-pins", "expr": "flowControl == 'none' || hasAll(CTS, RTS)",
        "severity": "error", "message": "启用硬件流控需要 CTS/RTS 引脚" }
    ]
  }],
  "emit": { "template": "spl/uart.c.njk", "header": "spl/uart.h.njk" }
}
```

**关键设计**：

- `params` 是**声明式 schema**，前端用同一个渲染器生成表单（数字/枚举/布尔/引脚选择/时钟选择），**不为每个外设写组件**。
- `constraints.expr` 是一段受限表达式（只允许白名单函数：`baudError`、`hasAll`、`divisible` 等），在沙箱中求值，避免模板/脚本注入。
- `emit` 把"配置"与"代码"解耦：同一个 `uart-f1` 可以被 SPL 后端、寄存器后端分别实现。

## 5.5 时钟图 `clock.json`

时钟不是"一棵树"，而是**有向无环图 + 离散约束**：源（晶振/RC）→ PLL（倍频/分频）→ 选择器（MUX）→ 分频器 → 门控 → 外设域。

```json
{
  "schema": "mgcode.clock/v1",
  "sources": [
    { "id": "HSI", "type": "osc", "freq": 8000000, "accuracy": 0.01, "alwaysOn": true },
    { "id": "HSE", "type": "osc", "freq": { "min": 4000000, "max": 16000000 }, "default": 8000000 },
    { "id": "LSI", "type": "osc", "freq": 40000, "accuracy": 0.5 },
    { "id": "LSE", "type": "osc", "freq": 32768 }
  ],
  "nodes": [
    { "id": "PLLSRC", "type": "mux", "inputs": ["HSI/2", "HSE", "HSE/2"] },
    { "id": "PLL", "type": "pll", "input": "PLLSRC",
      "params": { "MUL": { "type": "enum", "values": [2,3,4,5,6,7,8,9,10,11,12,13,14,15,16] } },
      "out": { "freq": "input * MUL" },
      "constraints": ["input >= 1000000", "input <= 25000000"] },
    { "id": "SYSCLK", "type": "mux", "inputs": ["HSI", "HSE", "PLL"] },
    { "id": "AHB",  "type": "div", "input": "SYSCLK",  "div": [1,2,4,8,16,64,128,256,512], "max": 72000000 },
    { "id": "APB1", "type": "div", "input": "AHB",     "div": [1,2,4,8,16], "max": 36000000 },
    { "id": "APB2", "type": "div", "input": "AHB",     "div": [1,2,4,8,16], "max": 72000000 },
    { "id": "ADC",  "type": "div", "input": "APB2",    "div": [2,4,6,8],   "max": 14000000 },
    { "id": "USB",  "type": "fixed", "input": "PLL",   "expr": "PLL / 1.5", "require": 48000000 }
  ],
  "domains": [
    { "id": "Cortex", "clock": "AHB" },
    { "id": "USART1", "clock": "APB2" },
    { "id": "USART2", "clock": "APB1" }
  ],
  "derived": [
    { "id": "flashLatency", "expr": "lookup(flashLatencyTable, AHB)", "apply": "always" }
  ]
}
```

**为什么用"图 + 表达式"而不是硬编码**：不同厂商、不同系列的时钟结构差异极大（F1 只有一个 PLL；H7 有 PLL1/2/3 + 多个 D 域分频；GD32 有独立的 CKOUT）。图结构 + 表达式可以在**不改代码**的前提下描述新器件，求解器也只需实现通用的图搜索。

## 5.6 工程文件 `.mgproj`

```json
{
  "schema": "mgcode.project/v1",
  "name": "blinky",
  "device": {
    "id": "st.stm32f1/STM32F103C8T6",
    "package": "LQFP48",
    "pack": "st.stm32f1@1.4.2"
  },
  "sdk": { "adapter": "st-spl-f1", "version": "3.5.0", "path": "${MGCODE_SDK}/stm32f10x_stdperiph_lib" },
  "toolchain": { "id": "cmake-gcc", "compiler": "arm-none-eabi-gcc" },
  "clocks": {
    "sources": { "HSE": { "enabled": true, "freq": 8000000 } },
    "targets": { "SYSCLK": 72000000 },
    "overrides": { "APB1": { "div": 2 } }
  },
  "pins": {
    "PA0": { "signal": "GPIO_Output", "label": "LED", "locked": true, "init": "low" },
    "PA9": { "signal": "USART1_TX" },
    "PA10": { "signal": "USART1_RX" }
  },
  "peripherals": {
    "USART1": {
      "mode": "Asynchronous",
      "params": { "baudRate": 115200, "parity": "none" },
      "irq": { "enabled": true, "priority": 2 }
    }
  },
  "codegen": {
    "outputDir": ".",
    "generateProject": true,
    "format": "clang-format",
    "header": "Copyright (c) 2026"
  }
}
```

与 `.ioc` 的对比：

| 维度 | `.ioc`（CubeMX） | `.mgproj`（本设计） |
|---|---|---|
| 格式 | INI 键值，扁平的 `PA9.Signal=` | 分层 JSON，语义明确 |
| 可读性 | 中（键名缩写多） | 高（自描述字段 + Schema） |
| diff | 噪声大（顺序/格式不稳定） | 稳定排序，语义 diff |
| 校验 | 弱（非法键被忽略） | JSON Schema + 语义校验 |
| 合并 | 困难 | 结构化合并（按键路径） |
| 扩展 | 受键名约束 | `$schema` 版本化迁移 |

## 5.7 版本、兼容与迁移

三套版本号必须同时存在且相互约束：

| 版本 | 载体 | 兼容策略 |
|---|---|---|
| 内核 API 版本 | `coreApi`（如 `^1.2.0`） | 器件包声明兼容范围；不兼容则拒绝加载并提示升级 |
| 器件包版本 | `pack.version`（semver） | 工程锁文件记录精确版本；升级需显式确认并展示 diff |
| 工程格式版本 | `schema: mgcode.project/v1` | 提供 `migrate(vN → vN+1)` 链式迁移；迁移前自动备份 |

工程目录下维护 `.mgcode/lock.json`，记录器件包、SDK、模板的精确版本与哈希，保证**同一工程在任何机器上生成相同结果**。

## 5.8 数据来源与导入流水线

器件数据不可能纯手工维护，必须建流水线：

```mermaid
graph LR
    A[CMSIS-Pack .pdsc] --> N[规范化 Normalizer]
    B[CMSIS-SVD] --> N
    C[厂商头文件 / 启动文件] --> N
    D[数据手册引脚表 PDF] --> E[半自动抽取 + 人工复核] --> N
    F[厂商 SPL 例程] --> G[黄金参考代码] --> T[黄金测试]
    H[Zephyr DTS / pinctrl] --> N
    N --> S[Schema 校验]
    S --> X[交叉校验：引脚数/复用/时钟上限/中断号]
    X --> T
    T --> P[发布签名器件包]
```

**交叉校验规则（示例）**：

1. 封装引脚数 = `pins.length`，且引脚号连续无重复。
2. 同一引脚上同一 `signal` 不得重复；同一 `af` 值不得映射到两个信号。
3. 每个外设的 `signals` 至少存在一个候选引脚。
4. 每个时钟域的最大频率 ≤ 器件 `core.maxClockHz` 与数据手册值。
5. 中断号连续且与启动文件中的向量表一致。
6. 所有外设的 `clockGate` 宏必须能在厂商头文件中找到。

---

# 6. 关键算法

工具里有三类"求解"问题，难度依次上升：**引脚分配（约束满足）→ 时钟求解（图搜索 + 数值约束）→ 资源分配（匹配 + 冲突消解）**。它们都必须满足"可解释"：失败时告诉用户为什么，而不是一句"配置无效"。

## 6.1 引脚分配：约束满足问题（CSP）

### 6.1.1 形式化

- **变量**：每个需要引脚绑定的信号出现（如 `USART1.TX`、`TIM2.CH1`、`GPIO.LED`）。
- **值域**：该信号在所有封装引脚上的候选集合 `D(x) = {p | p.mux 含 signal}`。
- **约束**：
  1. **互斥**：`x ≠ y` 若二者被分配到同一引脚（all-different）。
  2. **重映射一致性**：同一 `remapGroup` 的所有信号必须取同一重映射档位。
  3. **电气能力**：`analog` 信号只能落在 `caps` 含 `analog` 的引脚；5V 输入需 `ft`。
  4. **板卡固定**：板卡声明的引脚不可改（硬约束）；用户锁定同理。
  5. **外设约束**：某些 IP 要求信号在同一端口（如 FSMC 数据总线），由 IP 规格声明。
- **目标**：可行解 → 优先满足用户锁定 → 最小化改动量（稳定性）→ 最小化引脚号跳变/走线便利（可选）。

### 6.1.2 算法

采用 **AC-3 弧相容预处理 + MRV 回溯 + 前向检查**。规模很小（典型 20–80 个变量，值域 1–6），普通笔记本上毫秒级完成。

```ts
function solvePinout(p: PinProblem): PinSolution | Conflict {
  const domains = new Map(p.vars.map(v => [v, candidates(v)]));
  if (!ac3(domains)) return explainConflict(domains);

  const assignment = new Map<string, Pin>();

  function backtrack(): boolean {
    if (assignment.size === p.vars.length) return true;
    const v = selectVariable(domains, assignment);      // MRV + 度最大
    for (const pin of orderByPreference(domains.get(v)!, assignment)) {
      if (!consistent(v, pin, assignment)) continue;
      assignment.set(v, pin);
      const saved = forwardCheck(domains, v, pin);       // 剪枝
      if (backtrack()) return true;
      restore(domains, saved);
      assignment.delete(v);
    }
    return false;
  }

  return backtrack() ? { assignment } : explainConflict(domains);
}
```

**三个工程细节**：

1. **偏好排序**：候选引脚按"当前已分配引脚 → 默认复用功能 → 引脚号小 → 不占用特殊引脚（JTAG/SWD）"排序，让结果稳定且符合直觉。
2. **增量重解**：用户改一个引脚时，不做全量求解，而是锁定其余已分配项做局部修复；修复失败才升级为全量求解，并提示"需要移动 N 个引脚"。
3. **超时保护**：设置 200 ms 软超时；超时返回"部分解 + 未分配列表"，而不是阻塞 UI。

### 6.1.3 冲突解释

当问题不可满足时，用 **QuickXplain** 在约束集合上求**最小冲突集（MUS）**，再翻译成人类语言：

> "PA9 同时被 `USART1_TX` 与 `TIM1_CH2` 请求；由于你锁定了 PA9 给 TIM1_CH2，且 PA10 被锁定为 `USART1_RX`，USART1 无法完成引脚分配。建议：解除 PA10 锁定（可用 PA9/PA10 或 PB6/PB7）。"

这比 CubeMX 的"引脚冲突"红框有用得多——**用户需要的是下一步动作，不是错误本身**。

## 6.2 时钟求解：图搜索 + 数值约束

### 6.2.1 模型

时钟图是有向无环图 `G = (V, E)`，节点类型：

| 类型 | 语义 | 求解行为 |
|---|---|---|
| `osc` | 源（晶振/RC） | 常量或范围 |
| `pll` | 倍频/分频 | 输入范围 + VCO 范围 + 离散倍频表 |
| `mux` | 选择器 | 枚举输入 |
| `div` | 分频器 | 枚举分频值 |
| `fixed` | 固定关系（如 USB = PLL/1.5） | 表达式约束 |
| `gate` | 门控 | 布尔开关，不影响频率 |

### 6.2.2 求解流程

1. **拓扑排序**：从源到汇，保证父节点先求值。
2. **区间传播**：为每个节点维护 `[min, max]`，用约束（`max`、输入范围、VCO 范围）做区间收缩；出现空区间立即判定不可行。
3. **离散搜索**：按拓扑序对 `mux/div/pll` 做深度优先枚举，用"目标频率"做剪枝（当前路径已不可能达到目标则回溯）。
4. **目标评估**：优先"精确命中目标"，其次"误差最小"，再次"PLL 频率更低（功耗更小）"，最后"更少的分频档位变化"。
5. **后验校验**：Flash 等待周期、电压等级、外设核时钟、波特率误差、USB/ADC 固定频率域。

```ts
function solveClock(graph: ClockGraph, targets: Targets): ClockSolution | Conflict {
  const order = topoSort(graph);
  const domains = propagateIntervals(graph, targets);   // 区间收缩
  if (domains.hasEmpty()) return explainClockConflict(domains);

  let best: Solution | null = null;
  dfs(order, 0, {}, (candidate) => {
    if (!validate(candidate, targets)) return;
    if (better(candidate, best, targets)) best = candidate;
  });
  return best ?? explainClockConflict(domains);
}
```

### 6.2.3 实例：STM32F103 @ 72 MHz

| 节点 | 取值 | 约束 |
|---|---|---|
| HSE | 8 MHz | 4–16 MHz |
| PLLSRC | HSE | — |
| PLL | ×9 = 72 MHz | 输入 1–25 MHz，输出 ≤ 72 MHz |
| SYSCLK | PLL = 72 MHz | ≤ 72 MHz |
| AHB | /1 = 72 MHz | ≤ 72 MHz |
| APB1 | /2 = 36 MHz | ≤ 36 MHz |
| APB2 | /1 = 72 MHz | ≤ 72 MHz |
| ADC | APB2/6 = 12 MHz | ≤ 14 MHz |
| USB | PLL/1.5 = 48 MHz | 必须 = 48 MHz |
| Flash 等待 | 2 WS | 由 HCLK 与电压查表得出 |

求解器在 45 种 PLL 组合（3 种源 × 15 种倍频）中做剪枝搜索，命中后输出完整寄存器配置序列，并自动写入 Flash 等待周期。

### 6.2.4 多目标与冲突

用户可能同时要求"SYSCLK 尽量高 + USB 48 MHz + ADC ≤ 14 MHz + 低功耗"。这些目标可能互斥（例如 HSE 选 8 MHz 时 USB 要求 PLL=72 MHz，而低功耗希望降频）。处理策略：

- **硬约束 vs 软目标**分离：USB=48MHz 是硬约束；"低功耗"是软目标。
- 无解时输出**冲突集**并给出"放宽哪一条就能解"的建议（例如"关闭 USB 可将 SYSCLK 降至 48 MHz"）。
- 图形视图上直接标红冲突节点，表格视图给出每个候选解的对比。

## 6.3 资源分配：DMA / 中断 / 定时器通道

- **DMA 请求**：每个外设信号可映射到有限 DMA 通道/请求号。建模为**二分图匹配**（信号 → 通道），用匈牙利算法或带剪枝的贪心；冲突时给出"可换到通道 X"的建议。
- **NVIC 优先级**：Cortex-M 的优先级位宽不同（2–4 bit），且存在抢占/子优先级分组。校验规则：同一优先级分组下，高实时性外设（如 USB、CAN）不得被低优先级长时间阻塞。默认给出一套"合理优先级模板"，用户可改。
- **定时器通道**：PWM 输出、输入捕获、编码器接口共享通道资源，按 IP 规格的 `channelUsage` 声明做冲突检测。

## 6.4 诊断与快速修复

诊断不是"错误字符串"，而是结构化对象：

```ts
interface Diagnostic {
  code: 'PIN_CONFLICT' | 'CLOCK_OVER_MAX' | 'DMA_CONFLICT' | 'MISSING_SIGNAL';
  severity: 'error' | 'warning' | 'info';
  subjects: Array<{ kind: 'pin' | 'peripheral' | 'clockNode'; id: string }>;
  message: string;
  fixes: Array<{ title: string; apply(model: ProjectModel): ProjectModel }>;
}
```

**规则引擎**采用"声明式规则 + 代码钩子"混合：

- 简单规则（范围、必填、互斥）用 JSON 表达式声明，器件包可自带。
- 复杂规则（跨外设、跨时钟域）用 TypeScript 函数实现，注册到规则表。
- 每条规则必须提供 `code` 与至少一个 `fix`（能自动修复就自动修复，不能则给出操作指引）。

**规则执行时机**：编辑时增量执行受影响规则（依赖追踪），生成前全量执行一次作为门禁。

---

# 7. 代码生成器设计

代码生成是本软件的核心价值，也是最容易做砸的部分。CubeMX 一代的教训是：**"模板全量覆盖 + 文本标记保护"在真实项目中必然失效**。本设计采用四道防线：**显式所有权、三路合并、生成前 diff、生成后编译验证**。

## 7.1 生成流水线

```mermaid
graph LR
    A[ResolvedProject<br/>完全展开的配置] --> B[模型增强<br/>补默认值/派生量/跨IP联动]
    B --> C[CodeModel<br/>文件·片段·依赖图]
    C --> D[模板渲染<br/>Nunjucks + 方言]
    D --> E[VFS 中的新文件集]
    E --> F[与磁盘对比 diff]
    F --> G[所有权策略 + 三路合并]
    G --> H[写盘 + manifest 更新]
    H --> I[可选：格式化 + 编译验证]
```

**为什么要有 CodeModel 这一层**：如果模板直接输出字符串，就无法做"局部预览""按文件 diff""依赖分析（哪个头文件被谁 include）"。CodeModel 把"生成什么"与"怎么排版"分开，才能支撑实时预览与增量生成。

## 7.2 CodeModel

```ts
interface GeneratedFileSet {
  files: GeneratedFile[];
  entryPoints: string[];          // 需要加入工程的文件
}

interface GeneratedFile {
  path: string;                   // 相对工程根目录
  ownership: 'generated' | 'managed' | 'user';
  includes: string[];             // 依赖的头文件
  sections: Section[];            // 有序片段
  contentHash?: string;
}

interface Section {
  id: string;                     // "includes" | "clock-init" | "user:loop"
  kind: 'generated' | 'user-region';
  text: string;
}
```

**CodeModel 的三个好处**：

1. **可局部重生成**：只重算受影响的 Section，实时预览延迟从秒级降到百毫秒级。
2. **可解释**：UI 能回答"这段代码是哪次配置产生的"。
3. **可测试**：黄金测试比较的是 CodeModel 的结构，而不是易受格式影响的字符串。

## 7.3 模板体系与"代码方言"

### 7.3.1 三层模板

| 层 | 内容 | 复用范围 |
|---|---|---|
| **通用骨架层** | `main.c` 结构、`while(1)`、初始化调用顺序、工程文件骨架 | 所有品牌 |
| **方言层** | SPL 风格库的 API 调用（`RCC_APB2PeriphClockCmd` / `GPIO_Init` / `USART_Init`） | 所有 SPL 风格品牌 |
| **器件特化层** | 启动文件、链接脚本、时钟树寄存器序列、特殊引脚（JTAG 禁用） | 单系列 |

### 7.3.2 方言（Dialect）：多品牌的关键抽象

大量国产 MCU 的标准库是 ST SPL 的"方言变体"——函数名、类型名、宏名高度相似但不同。与其为每个品牌写一套模板，不如把差异抽成**方言描述文件**：

```json
{
  "id": "gd32f1-spl",
  "basedOn": "st-spl",
  "types": {
    "gpioInit": "GPIO_InitTypeDef",
    "usartInit": "USART_InitTypeDef",
    "rccClock": "RCC_ClocksTypeDef"
  },
  "functions": {
    "gpioInit": "GPIO_Init",
    "usartInit": "USART_Init",
    "usartCmd": "USART_Cmd",
    "rccApb2Enable": "RCC_APB2PeriphClockCmd",
    "rccApb1Enable": "RCC_APB1PeriphClockCmd"
  },
  "macros": {
    "gpioModeOutPP": "GPIO_Mode_Out_PP",
    "gpioSpeed50": "GPIO_Speed_50MHz",
    "usartWordLen8": "USART_WordLength_8b"
  },
  "naming": {
    "pin": "GPIO_Pin_{n}",
    "port": "GPIO{port}",
    "periphClock": "RCC_APB2Periph_{instance}"
  },
  "quirks": ["usart.overSampling8", "gpio.remapBeforeInit"]
}
```

一份模板 + 若干方言 = 覆盖 ST / GD32 / AT32 / MM32 / CH32 / N32 / APM32 等大量 SPL 风格器件。**这是"多品牌"成本能压到 10 人日以内的根本原因。**

> 注意：方言不是万能的。遇到真正的 API 语义差异（如某厂商的 ADC 校准流程不同），必须允许方言声明 `overrides` 指向专属模板片段，而不能硬塞条件分支。

### 7.3.3 模板示例

```njk
{# templates/spl/uart.c.njk #}
void {{ instance }}_Init(void)
{
{%- if clock_enable %}
    {{ d.rccApb1Enable }}({{ d.naming.periphClock | format(instance) }}, ENABLE);
{%- endif %}
    GPIO_InitTypeDef gpio;
    {{ d.functions.gpioInit }}({{ tx_port }}, &gpio);
    ...
    {{ d.types.usartInit }} uart;
    uart.{{ d.macros.usartWordLen8 }} = {{ wordLength }};
    uart.USART_BaudRate = {{ baudRate }};
    {{ d.functions.usartInit }}({{ instance }}, &uart);
    {{ d.functions.usartCmd }}({{ instance }}, ENABLE);
}
```

模板只描述"结构"，方言提供"词汇"，器件包提供"数据"——三者正交，各自可独立演进。

## 7.4 文件所有权与合并

### 7.4.1 三态所有权

| 所有权 | 含义 | 生成时行为 |
|---|---|---|
| `generated` | 完全由工具生成，用户不应修改 | 直接覆盖；若用户改过（哈希不匹配）则警告并备份 |
| `managed` | 工具与用户共同维护（含用户区间） | 三路合并；冲突交用户裁决 |
| `user` | 用户文件（`app.c`、业务代码） | 永不触碰；仅在 manifest 中记录 |

工程目录下 `.mgcode/manifest.json`：

```json
{
  "generator": "0.9.0",
  "device": "st.stm32f1/STM32F103C8T6",
  "files": {
    "Core/Src/main.c":            { "owner": "managed",   "hash": "sha256:8f3a…", "base": ".mgcode/base/main.c" },
    "Core/Src/stm32f1_clock.c":   { "owner": "generated", "hash": "sha256:1c2b…" },
    "Core/Src/app.c":             { "owner": "user" }
  }
}
```

### 7.4.2 三路合并

对 `managed` 文件，保留三个版本：

- **base**：上次生成的内容（存于 `.mgcode/base/`，带哈希）；
- **ours**：磁盘上的当前内容（用户可能改过）；
- **theirs**：本次新生成的内容。

用 diff3 算法合并；冲突时：

1. 不写盘，先在 UI 中展示冲突块；
2. 提供"保留我的 / 采用生成的 / 手动编辑"三选；
3. 用户确认后写盘，并把新的 base 更新为 theirs。

**相比 CubeMX 标记法的优势**：

- 用户可以在 `managed` 文件的**任何位置**修改，而不是只能在标记内；
- 生成器改动与用户改动**同时存在**时能正确合并，而不是二选一；
- 冲突是显式的、可审阅的，而不是静默覆盖。

### 7.4.3 首次生成与"引导文件"

对于 `managed` 文件，首次生成时写入带用户区间的完整内容；用户区间默认为空，但会写入注释提示：

```c
/* mgcode:user:begin user-loop */
/* 在此添加你的应用代码（重新生成时保留） */
/* mgcode:user:end user-loop */
```

标记仅作为**可读性辅助**，不是合并的依据——合并依据是 base/ours/theirs。这样即使标记被删除，也不会丢失用户代码。

## 7.5 生成产物清单（以 STM32F4 + SPL 为例，当前实现）

| 文件 | 职责 | 所有权 |
|---|---|---|
| `Core/Src/main.c` | 初始化调用顺序、主循环 | managed |
| `Core/Src/mg_clock.c` | 时钟树配置（RCC 序列、Flash 等待周期） | generated |
| `Core/Src/mg_gpio.c` / `.h` | GPIO 初始化与引脚宏 | generated |
| `Core/Src/mg_uart.c` / `.h` | 串口初始化与 AF 配置 | generated |
| `Core/Src/mg_it.c` | 中断服务函数骨架 | generated |
| `Core/Inc/mg_config.h` | 全局配置宏（时钟频率、LED 引脚） | generated |
| `Core/Inc/stm32f4xx_conf.h` | 标准库配置头（assert_param 等） | generated |
| `Drivers/CMSIS/**` | 内核头、器件头、`system_stm32f4xx.c` | vendor（copy 模式） |
| `Drivers/STM32F4xx_StdPeriph_Driver/**` | SPL `inc/`、`src/` 与许可文件 | vendor（copy 模式） |
| `startup_stm32f40_41xxx.s` | 启动文件（从 SDK 复制，不再外部引用） | vendor（copy 模式） |
| `STM32F407ZGT6_FLASH.ld` | 链接脚本 | generated |
| `CMakeLists.txt` / `cmake/**` | 工程文件与工具链 | managed |
| `Core/Src/app.c` | 用户应用 | user（仅首次创建模板） |

> **SDK copy / reference 两种模式**：`copy`（默认）把上表 `vendor` 文件复制进工程，生成目录可独立迁移；`reference` 只写绝对 `sdk.path`，工程体积小但依赖本机 SDK。两种模式的 CMake 由同一模板分支生成，应用代码完全一致。

### 7.5.1 生成代码命名规范

所有生成函数统一为 **`MG_<模块><实例>_<动作>`**：

| 生成结果 | 示例 |
|---|---|
| 模块级初始化 | `MG_GPIO_Init()`、`MG_Clock_Init()` |
| 带实例的外设 | `MG_UART1_Init()`、`MG_UART2_Init()`（USART1/2 的模块名统一为 UART） |
| 动作后缀 | `_Init` / `_DeInit` / `_Start` / `_Stop`，如 `MG_UART1_Start()` |

约束：

- 模块名取外设类型的大写缩写（GPIO、UART、SPI、I2C、TIM、ADC、DMA）；
- 实例号紧跟模块名，避免多实例重名；
- 用户代码不得占用 `MG_` 前缀，生成器不覆盖用户区；
- 模板中的函数名由模型字段 `funcPrefix` 提供，新增外设时沿用同一规则。

## 7.6 工程文件生成

工程文件（`.uvprojx`、`.ewp`、`CMakeLists.txt`）是最容易被"重新生成"破坏的资产——用户手工加的编译选项、分组、文件会被清空。策略：

1. **工程文件由模板 + 文件清单生成**，但只维护"工具拥有的区块"：
   - CMake：用 `target_sources()` 的独立 `*.cmake` 片段（`mg_sources.cmake`），主 `CMakeLists.txt` 只 `include()` 它；
   - MDK/IAR：维护独立的 group 定义片段，或直接生成完整文件并在 manifest 中标记为 `managed`，合并时保留用户对非工具区块的修改。
2. **新增/删除文件自动同步**，避免"生成了文件但没加进工程"。
3. **工具链探测**：检测 `arm-none-eabi-gcc`、Keil、IAR 的安装路径；缺失时给出下载指引，不阻塞生成。

## 7.7 实时预览与 diff

- 生成到**内存 VFS**，不落盘；
- 与"上次生成的 base"对比，得到结构化 diff；
- Monaco Diff Editor 展示，左侧 base、右侧新生成；
- 单文件改动时只重算受影响的 IP 片段（依赖图驱动），保证 < 200 ms。

## 7.8 确定性与幂等性

- 所有集合按稳定键排序（文件名、实例名、引脚号），不依赖对象遍历顺序；
- 不写入时间戳、用户名、绝对路径；
- 换行符、缩进、尾随空格统一（可选 clang-format）；
- 相同输入 + 相同器件包版本 → **字节级相同输出**，这是黄金测试与"无改动则无 diff"的前提。

## 7.9 编译验证

生成后可选执行：

1. 探测工具链（`arm-none-eabi-gcc --version`）；
2. 在临时目录执行 `cmake -B build && cmake --build build`；
3. 捕获编译器错误，用正则 + 文件行号映射回配置项（例如 `mg_uart.c:42` → `USART1.baudRate`）；
4. 失败不删除已生成文件，保留现场供排查。

## 7.10 生成代码示例

配置：HSE 8 MHz、SYSCLK 72 MHz、PA0 推挽输出（LED）、USART1 115200 8N1。

```c
/* Core/Src/mg_clock.c —— generated，节选 */
void MG_SystemClock_Config(void)
{
    RCC_DeInit();
    RCC_HSEConfig(RCC_HSE_ON);
    while (RCC_GetFlagStatus(RCC_FLAG_HSERDY) == RESET) { }

    RCC_PLLConfig(RCC_PLLSource_HSE_Div1, RCC_PLLMul_9);   /* 8 MHz × 9 = 72 MHz */
    RCC_PLLCmd(ENABLE);
    while (RCC_GetFlagStatus(RCC_FLAG_PLLRDY) == RESET) { }

    RCC_HCLKConfig(RCC_SYSCLK_Div1);                        /* AHB  = 72 MHz */
    RCC_PCLK1Config(RCC_HCLK_Div2);                         /* APB1 = 36 MHz */
    RCC_PCLK2Config(RCC_HCLK_Div1);                         /* APB2 = 72 MHz */
    RCC_ADCCLKConfig(RCC_PCLK2_Div6);                       /* ADC  = 12 MHz */

    FLASH_SetLatency(FLASH_Latency_2);                      /* 由 72 MHz 查表得出 */
    FLASH_PrefetchBufferCmd(FLASH_PrefetchBuffer_Enable);
    RCC_SYSCLKConfig(RCC_SYSCLKSource_PLLCLK);
    while (RCC_GetSYSCLKSource() != 0x08) { }
}
```

```c
/* Core/Src/mg_uart.c —— generated，节选 */
void MG_UART1_Init(void)
{
    GPIO_InitTypeDef gpio;
    USART_InitTypeDef uart;

    RCC_APB2PeriphClockCmd(RCC_APB2Periph_USART1 | RCC_APB2Periph_GPIOA, ENABLE);

    gpio.GPIO_Pin   = GPIO_Pin_9;          /* TX */
    gpio.GPIO_Mode  = GPIO_Mode_AF_PP;
    gpio.GPIO_Speed = GPIO_Speed_50MHz;
    GPIO_Init(GPIOA, &gpio);

    gpio.GPIO_Pin  = GPIO_Pin_10;          /* RX */
    gpio.GPIO_Mode = GPIO_Mode_IN_FLOATING;
    GPIO_Init(GPIOA, &gpio);

    uart.USART_BaudRate            = 115200;
    uart.USART_WordLength          = USART_WordLength_8b;
    uart.USART_StopBits            = USART_StopBits_1;
    uart.USART_Parity              = USART_Parity_No;
    uart.USART_HardwareFlowControl = USART_HardwareFlowControl_None;
    uart.USART_Mode                = USART_Mode_Rx | USART_Mode_Tx;
    USART_Init(USART1, &uart);
    USART_Cmd(USART1, ENABLE);
}
```

```c
/* Core/Src/main.c —— managed，节选 */
int main(void)
{
    MG_SystemClock_Config();
    MG_GPIO_Init();
    MG_UART1_Init();

    /* mgcode:user:begin user-loop */
    for (;;) {
        GPIO_WriteBit(GPIOA, GPIO_Pin_0, Bit_SET);
    }
    /* mgcode:user:end user-loop */
}
```

---

# 8. 图形界面设计

## 8.1 信息架构与主界面

四个一级工作区 + 一条全局状态栏：

| 工作区 | 核心问题 | 主要视图 |
|---|---|---|
| **Pinout** | "引脚怎么接？" | 封装引脚图、引脚表、复用筛选、板卡视图 |
| **Clock** | "时钟怎么配？" | 时钟树图、时钟表、路径高亮、目标求解 |
| **Peripherals** | "外设怎么用？" | 外设树、Schema 表单、资源面板、代码片段 |
| **Project** | "工程怎么出？" | 工具链、器件包、生成选项、diff 预览、生成日志 |

```
┌ 顶栏
│  MGCode · STM32F103C8T6 · st.stm32f1@1.4.2
│  [Pinout] [Clock] [Peripherals] [Project]            ⌘K 命令面板    ⚙ 设置
├ 主体（左 / 中 / 右 三栏，可拖拽、可折叠、布局可持久化）
│  左栏：外设树
│     ▾ System        RCC / NVIC / SysTick
│     ▾ Analog        ADC1 / DAC
│     ▾ Timers        TIM1 / TIM2 / TIM3
│     ▾ Connectivity  USART1 ● / I2C1 / SPI1
│     ▸ Middleware    FreeRTOS / FatFS
│  中栏：主编辑区（选项卡式，可拆分）
│     ① 封装引脚图（Canvas，冲突高亮、复用菜单）
│     ② 引脚表（排序 / 筛选 / 批量编辑 / 锁定）
│     ③ 时钟树 + 时钟表（路径高亮、目标求解）
│     ④ 外设 Schema 表单（模式 + 参数 + 资源）
│     ⑤ 生成预览（文件树 + Monaco Diff）
│  右栏：检查器
│     当前对象属性（如 USART1：模式 / 波特率 / 数据位 / 校验 / 流控）
│     ─────────────
│     代码预览（该外设将生成的初始化函数，实时刷新）
├ 底部：问题面板（可折叠）
│     ⚠ 2 条：PA9 被 USART1_TX 与 TIM1_CH2 争用
│     [自动修复]                                    [生成代码 ⌘G]
```

**布局原则**：

- **左侧是"对象"，中间是"编辑"，右侧是"属性 + 结果"**——这是配置类工具的通用心智模型，不要发明新的导航方式。
- **问题面板常驻底部**，而不是弹窗；错误必须"可见但不打断"。
- **生成按钮常驻右下角**，且始终显示"将影响 N 个文件"的徽标。
- **⌘K 命令面板**承接所有低频操作（切换器件、导入工程、打开模板目录、运行 CLI 命令）。

## 8.2 引脚视图

### 8.2.1 渲染

- 封装外形用 **SVG 路径**绘制（一次性、可缩放）；引脚用 **Canvas 2D** 绘制（数量多、频繁重绘）。
- 每个引脚一个命中区域，鼠标悬停高亮并显示 tooltip（引脚名、复用列表、电气能力）。
- 引脚按"四边分布 + 逆时针编号"布局，支持旋转（与芯片实际摆放一致）。
- 颜色语义：

| 颜色 | 含义 |
|---|---|
| 灰 | 未分配 |
| 蓝 | 已分配给外设（普通） |
| 绿 | 已分配且通过校验 |
| 黄 | 有警告（如波特率误差大） |
| 红 | 冲突（重复分配/电气不匹配） |
| 紫 | 板卡固定 / 用户锁定 |

### 8.2.2 交互

- **单击**引脚 → 弹出功能菜单（按外设分组，可用/不可用分列，不可用项显示原因）。
- **右键** → 锁定/解锁、跳转到外设配置、复制引脚名、查看数据手册页码。
- **拖拽**（可选）→ 把左侧外设树的信号拖到引脚上。
- **框选** → 批量设置 GPIO 方向/上下拉。
- **搜索框** → 输入 `USART` 或 `PA9`，非匹配引脚淡出。
- **表格视图**与图形视图**双向联动**：表格排序、筛选、批量编辑；图形视图高亮当前行。

### 8.2.3 自动分配

- 工具栏"自动分配"：对未分配信号求解，结果以**预览态**呈现（虚线高亮），用户确认后落地。
- 失败时打开"冲突解释"面板，列出最小冲突集与建议操作。

## 8.3 时钟视图

### 8.3.1 图形视图

- 采用**分层布局**：源在最左，PLL/选择器居中，分频与门控在右，外设域在最右。
- 连线为正交折线，节点显示"名称 + 当前频率 + 配置值"。
- **路径高亮**：选中某外设时，高亮它到时钟源的完整链路，其余淡出。
- **非法节点标红**并显示约束气泡（"APB1 最大 36 MHz，当前 72 MHz"）。
- 支持缩放、平移、折叠无关分支（只显示已用外设的时钟路径）。

### 8.3.2 表格视图

图形负责"理解结构"，表格负责"精确输入"。表格列：节点、输入、配置、输出、约束、状态。支持：

- 直接输入频率目标（求解器反推分频/倍频）；
- 显示每个节点的可选值下拉；
- 一键"最大化 SYSCLK"、"满足 USB 48 MHz"、"最低功耗"三种预设。

### 8.3.3 求解交互

- 用户改一个分频器 → 实时校验并显示下游影响；
- 点"求解" → 若多解，弹出候选列表（按功耗/精度排序），用户选择；
- 无解 → 冲突面板给出"放宽哪条约束"的建议。

## 8.4 外设配置器（Schema 驱动）

渲染流程：

```
IPSpec.modes → 模式选择器
  → 选中模式的 params → 表单控件（number/enum/bool/pin-select/clock-select）
  → constraints → 实时校验 → 诊断
  → emit → 代码片段预览
```

控件类型与数据类型的映射：

| 参数类型 | 控件 | 交互细节 |
|---|---|---|
| `uint32` + range | 数字输入 + 滑杆（可选） | 显示单位、范围提示、非法值即时标红 |
| `enum` | 下拉/分段控件 | 选项可带说明与推荐标记 |
| `bool` | 开关 | 关闭时联动隐藏子参数 |
| `pin` | 引脚选择器 | 只列出满足电气能力的候选引脚 |
| `clock` | 时钟域选择 | 显示该域当前频率 |
| `dma` | 通道选择 | 显示占用状态 |

**联动规则**：模式切换时，保留仍然有效的参数值，清除无效参数并提示；依赖其他参数的可见性用 `visibleWhen` 表达式声明。

**右侧常驻"代码预览"**：显示该外设将生成的初始化函数，随参数实时更新（与全局预览同源）。

## 8.5 工程与生成向导

分三步：

1. **工程设置**：名称、路径、工具链、器件包版本、SDK 路径、代码风格。
2. **生成预览**：文件树 + 每文件状态（新增/修改/冲突/未变），点击查看 diff；可勾选"本次只生成哪些文件"。
3. **执行与结果**：进度、耗时、警告、可选编译验证结果；失败时保留现场并提供"回滚到生成前"。

**diff 视图**必须支持：

- 并排/行内两种模式；
- 按"配置项"归因（这段 diff 是改了 USART1.baudRate 导致的）；
- 冲突块的"保留我的/采用生成的/手动编辑"。

## 8.6 问题面板与快速修复

- 按严重度分组，按文件/对象过滤；
- 每条问题可"定位"（跳转到对应引脚/节点/文件行）；
- 有 `fix` 的问题显示"修复"按钮，支持"全部修复"；
- 问题数量实时显示在状态栏与生成按钮上。

## 8.7 交互细节

| 方面 | 设计 |
|---|---|
| 快捷键 | ⌘K 命令面板、⌘G 生成、⌘S 保存、⌘Z/⇧⌘Z 撤销重做、F8 下一个问题 |
| 撤销/重做 | 所有配置修改走命令模式，支持跨视图统一撤销栈（至少 100 步） |
| 自动保存 | 30 s 或每次生成后写入 `.mgcode/autosave`，崩溃可恢复 |
| 主题 | 亮/暗/跟随系统；色板对色盲友好（不只用红绿区分） |
| 国际化 | 中文/英文，文案集中管理；器件包可提供本地化标签 |
| 可访问性 | 键盘可达、焦点可见、对比度 ≥ WCAG AA |
| 空状态 | 每个视图都有"下一步做什么"的引导，而不是空白 |

## 8.8 大器件性能策略

- **引脚图**：Canvas 绘制 + 脏矩形重绘；> 144 引脚时按边分块，仅重绘变化区域。
- **引脚表**：虚拟滚动（只渲染可视行）。
- **时钟树**：节点数通常 < 100，直接 SVG/Canvas 全量重绘即可；超大器件（H7）折叠未用分支。
- **外设树**：懒加载子节点。
- **器件检索**：SQLite FTS5 索引，输入即搜，防抖 100 ms。

---

# 9. 多品牌扩展体系

## 9.1 插件类型

| 类型 | 职责 | 交付形态 |
|---|---|---|
| **Device Pack** | 器件数据、IP 规格、时钟图、板卡 | npm 包 / `.mgpack` 压缩包 |
| **Generator Backend** | 代码生成后端（SPL/HAL/寄存器） | npm 包，实现 `GeneratorBackend` |
| **Toolchain Provider** | 工程文件模板、编译器探测、构建命令 | npm 包，实现 `ToolchainProvider` |
| **Data Importer** | 从 SVD/DTS/头文件导入器件数据 | 内置工具 + 可选扩展 |
| **UI Extension** | 品牌专属视图（如某厂商的引脚规划器） | 受限的 React 组件注册 |

**插件不是"什么都能改"**：核心模型、求解器、生成管线**不开放修改**，只开放"数据 + 模板 + 有限 UI"。这是保证多品牌生成结果一致性的前提。

## 9.2 清单声明：像 VS Code 一样组织品牌

核心主张：**品牌的差异 80–90% 写在配置文件里，只有算法性差异才下沉到代码钩子。** 这与 VS Code 的扩展模型同构——清单声明"我提供什么"，内核决定"什么时候加载、怎么用"。

### 9.2.1 与 VS Code 扩展模型的映射

| VS Code | MGCode | 作用 |
|---|---|---|
| `package.json` | `pack.json` | 清单：身份、版本、贡献点、激活事件 |
| `contributes` | `contributes` | 声明式注册：器件 / IP / 时钟 / 模板 / 工具链 / 板卡 / 命令 / 配置项 |
| `activationEvents` | `activationEvents` | 懒激活：选中该品牌器件时才加载 |
| `engines.vscode` | `engines.mgcode` | 声明兼容的内核版本 |
| `main` + `activate()` | `main` + `activate(ctx)`（**可选**） | 代码钩子；纯数据包可省略 |
| Extension Host | Pack Host（Worker） | 隔离执行、受限 API、可崩溃重启 |
| 设置优先级 | 配置分层 | 包默认 < 工程 < 本地覆盖 < CLI |
| `extensions/` 目录 | `packs/` 目录 | 放进去即被发现，无需注册表 |
| Marketplace | Pack Registry | 本地 / 私有 / 公共仓库 |
| Extension Development Host | `mgcode pack dev --watch` | 开发期热重载 |

### 9.2.2 `pack.json` 示例

```json
{
  "name": "st.stm32f1",
  "displayName": "STM32F1 标准外设库",
  "version": "1.4.2",
  "publisher": "mgcode",
  "engines": { "mgcode": "^1.2.0" },
  "categories": ["device-pack"],
  "activationEvents": ["onDevice:STM32F103*"],
  "contributes": {
    "devices": ["./devices/*.json"],
    "ip": ["./ip/*.json"],
    "clocks": ["./clock/*.json"],
    "dialects": ["./sdk/dialect.json"],
    "templates": { "root": "./templates", "backends": ["spl"] },
    "toolchains": ["./toolchain/cmake", "./toolchain/mdk"],
    "boards": ["./boards/*.json"],
    "configuration": {
      "title": "STM32F1",
      "properties": {
        "mgcode.stm32f1.sdkPath":       { "type": "string",  "default": "" },
        "mgcode.stm32f1.useLegacyRemap": { "type": "boolean", "default": false }
      }
    }
  },
  "main": "./dist/activate.js"
}
```

**关键设计**：`main` 可省略。省略即"纯数据包"——加载时只解析 JSON，不执行任何代码，因此可以免沙箱、免签名信任、可被静态审查。**绝大多数品牌包都应该是纯数据包。**

### 9.2.3 三层扩展：数据 → 表达式 → 代码

| 层 | 载体 | 能表达什么 | 典型内容 | 占比 |
|---|---|---|---|---|
| **L0 纯数据** | JSON | 事实 | 引脚、复用表、封装、参数字典、时钟节点 | ~70% |
| **L1 声明式表达式** | JSON 内嵌 DSL（白名单函数） | 约束与公式 | VCO 范围、波特率误差、参数可见性联动 | ~20% |
| **L2 代码钩子** | TS 模块（Pack Host） | 计算与流程 | 非标 PLL 约束、特殊校准序列、专有导入器 | ~10% |

**规则**：能在 L1 表达的，禁止用 L2；CI 统计每个包的 L2 钩子数量与复杂度，超过阈值必须评审——**防止器件包演化成程序**。

### 9.2.4 配置分层与来源可追溯

优先级从低到高：

1. 内核内置默认；
2. 器件包默认（`device/ip/clock` 中的 `default`）；
3. 工程文件 `.mgproj`（进 Git，团队共享，单一事实源）；
4. 本地覆盖 `.mgcode/local.json`（gitignore，个人调试）；
5. CLI `--set key=value`（CI 临时覆盖）。

合并规则：对象深合并；**数组整体替换**（避免下标错位）；`null` 表示删除。UI 对每个配置项显示"来源徽标"（默认值 / 器件包 / 工程 / 本地 / 命令行），与 VS Code 设置页的来源提示同理。

### 9.2.5 发现、激活与隔离

```
启动
 └─ 扫描 packs 目录（内置 / ~/.mgcode/packs / 工程 .mgcode/packs）
     └─ 读取 pack.json，建立"贡献索引"（不加载数据）
         └─ 用户选中某器件
             └─ 命中 activationEvents → 激活该包
                 ├─ L0/L1：Schema 校验 → 解析 JSON → 注册
                 └─ L2：签名校验 → 启动 Pack Host Worker → activate(ctx)
                     └─ 切换工程时，未使用的包自动卸载
```

- **L0/L1 无 I/O、无副作用**，可在主进程安全解析；
- **L2 在 Worker 中运行**，只能访问只读的 `ctx` 服务（读器件数据、注册命令、发诊断），不能直接写盘、起进程、发网络请求；
- **模板**在受限渲染器中执行：无 `eval` / `require`，过滤器白名单，只能读 VFS。

### 9.2.6 边界：什么不该放进配置

- **通用算法**（求解器、合并器、生成管线）——不开放，保证多品牌行为一致；
- **安全敏感操作**（签名、写盘、调用编译器）——只能经内核服务；
- **任意脚本与网络请求**——禁止；
- **过深的表达式嵌套**——超过阈值强制写 L2 钩子，并进入评审。

> 纯配置方案最大的风险不是"不够灵活"，而是"自研 DSL 慢慢长成一门劣质编程语言"。因此必须设三道闸：Schema 强校验、表达式复杂度上限、器件包黄金测试。

## 9.3 契约与生命周期

```ts
interface PackLifecycle {
  install(pkg: PackArchive): Promise<void>;   // 校验签名、解压、登记
  validate(pack: DevicePack): Promise<ValidationReport>;
  load(packId: string): Promise<DevicePack>;  // 构建索引、编译模板
  activate(packId: string): Promise<void>;    // 注入生成器/视图
  deactivate(packId: string): Promise<void>;
  uninstall(packId: string): Promise<void>;
}
```

**加载顺序**：`pack.json` 校验 → `coreApi` 兼容检查 → JSON Schema 校验 → 交叉校验 → 模板编译（预编译为函数）→ 注册到注册表。

**隔离**：器件包只提供**数据**，在纯数据上下文中解析，不执行任意代码；生成器后端是受信任代码，需签名。若未来支持第三方生成器，必须放入 Worker + 受限 fs 权限。

## 9.4 新增一个品牌/系列的完整流程

以"接入 GD32F1（SPL 风格）"为例：

| 步骤 | 工作内容 | 产出 | 人日 |
|---|---|---|---|
| 1 | 收集数据：数据手册、固件库、启动文件、例程、SVD（如有） | 原始资料包 | 0.5 |
| 2 | 建立器件描述：型号、封装、引脚、复用表 | `devices/*.json` | 2 |
| 3 | 建立时钟图：源、PLL、分频、域约束 | `clock/*.json` | 1 |
| 4 | 复用/编写 IP 规格：GPIO/UART/SPI/I2C/TIM/ADC/DMA | `ip/*.json` | 2（多数可复用） |
| 5 | 编写方言：函数名/类型名/宏名映射 | `sdk/dialect.json` | 0.5 |
| 6 | 适配模板：仅在方言无法覆盖时写专属片段 | `templates/**` | 1 |
| 7 | 工程模板：CMake/MDK 的启动文件、链接脚本、宏定义 | `toolchain/**` | 1 |
| 8 | 黄金测试：3–5 个典型配置的期望产物 | `tests/golden/**` | 1 |
| 9 | 编译矩阵：在 CI 中用真实工具链编译全部黄金用例 | CI 任务 | 0.5 |
| 10 | 交叉校验与发布：引脚数/AF/时钟/中断号核对，签名打包 | `.mgpack` | 0.5 |
| | **合计** | | **≈10 人日** |

**关键**：第 4、5、6 步的复用率决定了边际成本。SPL 风格品牌之间，复用率可达 70–90%；非 SPL 风格（如 NXP 的 MCUXpresso SDK）需要独立的 Generator Backend，成本约 25–40 人日。

## 9.5 数据获取的工程化

- **能自动化的绝不手工**：SVD → 寄存器与中断；头文件 → 基地址/IRQn/时钟宏；CMSIS-Pack → 器件与封装；Zephyr DTS → 引脚复用交叉验证。
- **数据手册引脚表**：PDF 表格抽取 + LLM 辅助生成候选 JSON + **人工复核**（LLM 只做候选，不做最终事实）。
- **厂商例程**：作为"黄金参考代码"，用于验证生成结果的行为等价性（编译通过 + 关键寄存器序列一致）。
- **可持续性**：每个器件包带 `coverage.json`，记录哪些外设已验证、哪些是"未测试"，UI 中对未验证外设显示提示。

## 9.6 质量门禁

| 门禁 | 检查内容 | 不通过后果 |
|---|---|---|
| Schema | JSON Schema 校验 | 拒绝加载 |
| 交叉校验 | 引脚数、AF 唯一性、时钟上限、中断连续性 | 拒绝发布 |
| 黄金测试 | 生成产物与期望字节级一致 | 阻止合并 |
| 编译矩阵 | 全部黄金用例在真实工具链下编译通过 | 阻止发布 |
| 覆盖报告 | 外设覆盖率、未验证项清单 | 降级标记 |
| 签名 | Ed25519 签名 + 哈希 | 未签名需用户显式确认 |

---

# 10. 关键流程

## 10.1 新建工程

```mermaid
sequenceDiagram
    actor U as 用户
    participant UI as 渲染进程
    participant APP as 应用层
    participant DEV as 器件包服务
    participant SOLVE as 求解器
    participant GEN as 生成器

    U->>UI: 新建工程 / 选择型号
    UI->>APP: query.searchDevices(filter)
    APP->>DEV: 查询 SQLite FTS 索引
    DEV-->>APP: 候选列表
    U->>UI: 选定 STM32F103C8T6 + LQFP48
    UI->>APP: command.createProject(device, package)
    APP->>DEV: 加载 device.json / ip / clock
    APP->>APP: 构建 ResolvedProject（默认值展开）
    APP->>SOLVE: 求解默认时钟（HSI 8MHz）
    SOLVE-->>APP: ClockSolution
    APP->>GEN: 生成初始 CodeModel（预览态）
    GEN-->>UI: 文件树 + 预览
    U->>UI: 点击"生成"
    UI->>APP: command.generate(confirm=true)
    APP->>GEN: 渲染 + 合并 + 写盘
    GEN-->>U: 完成（可编译工程）
```

## 10.2 修改引脚后的级联更新

```mermaid
sequenceDiagram
    participant UI as Pinout 视图
    participant APP as 命令总线
    participant CORE as 配置模型
    participant SOLVE as 引脚求解器
    participant VAL as 校验引擎
    participant PRE as 预览服务

    UI->>APP: command.assignPin("PA9", "USART1_TX")
    APP->>CORE: 应用变更（记录 undo）
    APP->>SOLVE: 增量重解（锁定其余引脚）
    alt 可行
        SOLVE-->>CORE: 更新引脚映射
        APP->>VAL: 增量校验（受影响规则）
        VAL-->>UI: 诊断更新
        APP->>PRE: 重算受影响 IP 片段
        PRE-->>UI: 代码预览刷新（< 200ms）
    else 冲突
        SOLVE-->>UI: 最小冲突集 + 建议
        UI->>UI: 高亮冲突引脚，提供"自动修复"
    end
```

## 10.3 生成代码（含预览与合并）

```mermaid
sequenceDiagram
    actor U as 用户
    participant UI as 生成向导
    participant GEN as 生成器
    participant VFS as 虚拟文件系统
    participant MERGE as 合并器
    participant FS as 磁盘

    U->>UI: ⌘G 生成
    UI->>GEN: generate(ResolvedProject)
    GEN->>VFS: 渲染全部文件（内存）
    GEN->>FS: 读取现有文件 + manifest + base
    GEN->>MERGE: 三路合并
    MERGE-->>UI: 文件状态（新增/修改/冲突/未变）
    U->>UI: 审阅 diff，勾选应用范围
    U->>UI: 确认
    UI->>FS: 事务写盘（临时目录 → 原子替换）
    FS-->>U: 完成；可选编译验证
```

**写盘事务**：所有文件先写入 `.mgcode/tmp/`，全部成功后原子替换；任何一步失败则回滚，避免"生成到一半工程损坏"。

## 10.4 CI / 自动化流程

```bash
# 在 CI 中复现并校验生成结果
mgcode pack install ./packs/st.stm32f1-1.4.2.mgpack --offline
mgcode gen --project ./blinky.mgproj --check   # 生成到临时目录并与仓库比对
mgcode validate --project ./blinky.mgproj --json
cmake -B build -DCMAKE_TOOLCHAIN_FILE=arm-none-eabi.cmake && cmake --build build
```

- `--check`：不写盘，仅比对"重新生成是否与仓库一致"，用于防止有人手改生成文件。
- 退出码：`0` 成功、`1` 配置错误、`2` 生成结果不一致、`3` 编译失败。

---

# 11. 非功能设计与工程化

## 11.1 性能预算

| 场景 | 预算 | 保障手段 |
|---|---|---|
| 冷启动到可交互 | ≤ 1.5 s | 延迟加载器件索引；首屏只加载最近工程与器件摘要 |
| 打开工程 | ≤ 2 s | 器件包懒加载；索引预构建；JSON 流式解析 |
| 引脚分配 → 界面更新 | ≤ 100 ms | 增量求解 + 局部重绘 + 虚拟列表 |
| 外设参数改动 → 代码预览 | ≤ 200 ms | Section 级增量生成 + 防抖 |
| 全量生成（30 文件） | ≤ 1 s | 模板预编译；并行渲染；批量写盘 |
| 器件检索 | ≤ 200 ms | SQLite FTS5 + 前缀索引 |
| 内存稳态 | ≤ 500 MB | 器件数据按需加载；大对象及时释放 |

**监控方式**：内置性能埋点（启动、打开、求解、生成四个关键路径），开发构建下在状态栏显示耗时；CI 中跑性能基准，回归超过 20% 即失败。

## 11.2 可靠性与数据安全

- **事务化写盘**：先写临时目录，全部成功后替换；失败回滚。
- **自动保存与恢复**：`.mgcode/autosave` 每 30 s 落盘；启动时检测未正常关闭的会话并提示恢复。
- **撤销/重做**：命令模式，统一撤销栈，跨视图一致。
- **生成前备份**：对 `generated` 文件中被用户修改过的（哈希不匹配），先备份到 `.mgcode/backup/<timestamp>/` 再覆盖。
- **只读保护**：`.mgcode/base/` 与 `manifest.json` 由工具独占，UI 不提供直接编辑入口。
- **离线优先**：器件包、模板、SDK 全部本地化；联网仅用于检查更新与下载包。

## 11.3 安全与合规

| 风险 | 措施 |
|---|---|
| 器件包被篡改 | Ed25519 签名 + 内容哈希；未签名包需二次确认并标记"不受信任" |
| 模板注入 | 模板在受控上下文渲染；表达式求值使用白名单函数，禁用任意 JS 执行 |
| 生成代码注入 | 所有来自配置的字符串做 C 标识符/字符串字面量转义 |
| SDK 授权 | **不重新分发厂商 SDK**；仅引用用户本地安装路径，或在用户确认后从厂商官网下载 |
| 供应链 | 依赖锁定（lockfile）、SBOM、构建可复现、定期审计 |
| 遥测 | 默认关闭；开启时仅上报匿名性能与崩溃信息，不含工程内容 |

**关于标准库授权的具体做法**：

1. 安装包内**不含**任何厂商固件库源码；
2. 首次使用时引导用户选择"我已安装 SDK"或"从官网下载"；
3. 生成代码中的版权头保留厂商原始许可声明；
4. 器件包只包含"描述数据"与"模板"，二者均为本项目原创。

## 11.4 测试策略

| 层级 | 对象 | 方法 | 门禁 |
|---|---|---|---|
| 单元测试 | 求解器、校验规则、路径处理、合并算法 | Vitest，覆盖率 ≥ 80% | 每次提交 |
| 属性测试 | 引脚分配（任意随机器件 + 随机锁定组合） | 断言"无重复引脚""锁定不被破坏""可解必解" | 每次提交 |
| 黄金测试 | 生成产物 | 固定器件 + 固定配置 → 字节级比对 | 每次提交 |
| 编译矩阵 | 生成工程 | CT-ARM / GCC 真实编译，覆盖全部黄金用例 | 每日 + 发布前 |
| 契约测试 | 器件包 | Schema + 交叉校验 + 覆盖率报告 | 包发布前 |
| E2E | GUI 主流程 | Playwright：新建→配置→预览→生成 | 每日 |
| 性能测试 | 启动/求解/生成 | 基准脚本 + 阈值 | 每周 |
| Fuzz | `.mgproj` / 器件包 JSON | Schema fuzz，确保不崩溃、报错可读 | 每周 |

**黄金测试的目录约定**：

```
packs/st-stm32f1-spl/tests/golden/
├─ blinky-72mhz/
│  ├─ config.mgproj
│  └─ expected/
│     ├─ Core/Src/main.c
│     └─ ...
└─ uart-dma/
   ├─ config.mgproj
   └─ expected/
```

## 11.5 构建与发布

- **Monorepo**：pnpm workspace + Turborepo；`turbo run build test lint` 增量执行。
- **CI**：GitHub Actions / GitLab CI；矩阵构建三平台；缓存 node_modules 与器件包。
- **发布**：electron-builder 生成安装包；Windows 代码签名、macOS 公证、Linux AppImage/deb。
- **自动更新**：稳定版/预览版双通道；增量更新；回滚到上一版本。
- **版本节奏**：内核与桌面端每 4 周一个 minor；器件包独立发版（可每周）。

## 11.6 可观测性与支持

- **日志**：分级日志（error/warn/info/debug），按模块打标签，滚动保留 7 天。
- **诊断包**：一键导出"环境信息 + 日志 + 工程摘要 + 器件包版本"（脱敏），用于问题反馈。
- **崩溃报告**：本地收集，用户确认后上传。
- **帮助系统**：内置命令面板 + 上下文帮助（每个配置项链接到文档锚点）。

---

# 12. 路线图、团队与风险

## 12.1 分阶段路线图

| 阶段 | 时间 | 范围 | 退出标准 |
|---|---|---|---|
| **P0 技术验证** | 第 1 月 | STM32F103 SPL 端到端：引脚求解、时钟求解、生成、编译；Monaco 预览 | 生成工程能编译并通过串口打印 |
| **P1 MVP** | 第 1–6 月 | ST F1 一个系列、10 类外设、CMake + MDK、CLI、diff/合并、引脚/时钟/外设三视图、黄金测试 | 内部 3 个真实项目可用；生成代码 0 覆盖事故 |
| **P2 v1.0** | 第 6–12 月 | 方言复用接入 GD32F1 / AT32F4 / MM32F1；板卡；FreeRTOS + FatFS；中英文；安装包与自动更新；器件包签名 | 4 个品牌、20+ 型号；外部用户 ≥ 500 |
| **P3 v2.0** | 第 12–18 月 | 插件市场；功耗估算；Web 版；AI 辅助配置（引脚建议/时钟建议）；更多品牌与中间件 | 插件生态有第三方贡献；Web 版可用 |

**范围控制原则**：每个阶段只承诺"能编译、能跑、有测试"的能力，不承诺"型号数量"。型号是数据工作，可以并行铺开；**生成质量是产品生命线，必须先立住**。

> 每个阶段内部的详细步骤、产出清单、验收标准与周计划，见配套文档《[MGCode 实施路线图](MGCode-实施路线图.md)》。

## 12.2 团队与工作量

| 角色 | 人数 | 职责 |
|---|---|---|
| 架构师 / 内核负责人 | 1 | 领域模型、生成管线、技术决策 |
| 前端工程师 | 2 | Pinout/Clock/外设表单/预览/交互 |
| 内核工程师 | 2 | 求解器、校验、CLI、合并 |
| 器件数据工程师 | 1.5 | 器件包制作、导入流水线、交叉校验 |
| QA / 测试开发 | 1 | 黄金测试、编译矩阵、E2E |
| UX 设计 | 0.5 | 信息架构、交互、视觉规范 |
| DevOps | 0.5 | CI/CD、签名、发布、监控 |

**工作量估算**（按团队逐步到位）：MVP ≈ 33 人月；v1.0 累计 ≈ 75 人月；v2.0 累计 ≈ 123 人月。其中约 30% 为测试、缺陷修复、文档与用户支持。

## 12.3 风险登记册

| # | 风险 | 概率 | 影响 | 缓解措施 |
|---|---|---|---|---|
| R1 | 器件数据错误导致生成代码不可用 | 高 | 高 | 双人复核 + 交叉校验 + 黄金测试 + 编译矩阵 + 用户反馈闭环 |
| R2 | 厂商 SDK 授权限制导致无法分发 | 中 | 高 | 不内置 SDK；引用本地安装；法务前置评审 |
| R3 | 模板碎片化，维护成本失控 | 高 | 中 | 方言抽象 + 三层模板 + 模板复用率指标 |
| R4 | 多品牌范围蔓延，MVP 延期 | 高 | 高 | 明确非目标；每阶段只做 1–2 个品牌；数据工作与内核解耦 |
| R5 | Electron 包体/性能不达标 | 中 | 中 | 性能预算 + 基准测试；必要时 Theia/Tauri 评估 |
| R6 | 时钟/引脚求解在复杂器件上性能或正确性问题 | 中 | 高 | 属性测试 + 真实器件回归集 + 超时降级 |
| R7 | 用户不信任"生成器改我的代码" | 中 | 高 | diff 预览 + 三路合并 + 可回滚 + 生成前备份 |
| R8 | 团队缺少 GUI 工程化经验 | 中 | 中 | 早期引入前端负责人；组件库与规范先行 |
| R9 | 与厂商官方工具竞争 | 中 | 低 | 差异化：多品牌 + SPL + 可 diff + CLI；不正面竞争单厂商全功能 |

## 12.4 关键架构决策记录（ADR 摘要）

| ADR | 决策 | 理由 | 替代方案与否决原因 |
|---|---|---|---|
| ADR-001 | GUI 基线 Electron + React + TS | 渲染一致、生态成熟、招聘容易、Node 复用 | Theia（复杂度高，留作升级路径）；Qt（开发效率低） |
| ADR-002 | 内核纯 TypeScript，零 UI 依赖 | CLI 与 GUI 同源；可测试；可换壳 | Rust（双语言成本）；C++（迭代慢） |
| ADR-003 | 文件所有权 + 三路合并，弃用纯标记法 | 标记法在真实项目中必然失效 | CubeMX 式 `USER CODE` 标记（仅作可读性辅助） |
| ADR-004 | 用"方言"抽象 SPL 风格库差异 | 70–90% 复用率，把新品牌成本压到 10 人日 | 每品牌一套模板（成本线性膨胀） |
| ADR-005 | 工程文件用 JSON + Schema | 可 diff、可校验、可迁移 | INI（`.ioc` 式，语义弱）；二进制（不可协作） |
| ADR-006 | 不内置厂商 SDK | 合规；避免版本锁定 | 内置（法律风险 + 包体膨胀） |

---

# 13. 附录

## 13.1 术语表

| 术语 | 含义 |
|---|---|
| SPL | Standard Peripheral Library，标准外设库（ST 及多数国产厂商的库风格） |
| HAL / LL | 硬件抽象层 / 低层驱动（ST 的两种库层次） |
| IP | 外设 IP 核，如 USART、SPI、TIM |
| 复用（AF） | Alternate Function，引脚的第二功能 |
| 重映射（Remap） | 通过全局寄存器把外设信号切换到备用引脚 |
| CSP | Constraint Satisfaction Problem，约束满足问题 |
| MUS | Minimal Unsatisfiable Subset，最小不可满足子集 |
| 三路合并 | base / ours / theirs 三方合并 |
| 器件包（UDP） | Universal Device Package，本设计的器件数据单元 |
| 方言（Dialect） | 同一 API 风格下不同厂商的命名/语义差异描述 |
| 黄金测试 | 以固定输入比对固定输出的回归测试 |
| VFS | Virtual File System，生成预览用的内存文件系统 |

## 13.2 参考资料

**STM32CubeMX / CubeMX2**

- STM32CubeMX 用户手册（UM1718）：<https://www.st.com/resource/en/user_manual/dm00104712-stm32cubemx-for-stm32-description-stmicroelectronics.pdf>
- STM32CubeMX2 官方文档：<https://dev.st.com/stm32cube-docs/stm32cubemx2/1.1.1/en/index.html>
- Eclipse 基金会采用者案例《Theia Adopter Story: STMicroelectronics STM32CubeMX2》：<https://www.eclipse.org/topics/ide/articles/theia-adopter-story-stmicroelectronics/>
- HAL1 → HAL2 迁移文档：<https://dev.st.com/stm32cube-docs/hal1-to-hal2-migration/1.1.0/en/index.html>
- 产品发布报道（Dataweek, 2026-05）：<https://www.dataweek.co.za/27312r>

**框架与标准**

- Eclipse Theia：<https://theia-ide.org/>
- Eclipse GLSP：<https://www.eclipse.org/glsp/>
- Monaco Editor：<https://microsoft.github.io/monaco-editor/>
- CMSIS-Pack 规范：<https://arm-software.github.io/CMSIS_5/Pack/html/>
- CMSIS-SVD 规范：<https://arm-software.github.io/CMSIS_5/SVD/html/>
- Nunjucks：<https://mozilla.github.io/nunjucks/>

**同类工具**

- TI SysConfig：<https://www.ti.com/tool/SYSCONFIG>
- NXP MCUXpresso Config Tools：<https://www.nxp.com/design/software/development-software/mcuxpresso-software-and-tools-/mcuxpresso-config-tools>
- Microchip MPLAB Code Configurator：<https://www.microchip.com/en-us/development-tools-tools-and-software/embedded-software-center/mplab-code-configurator>

## 13.3 功能对照：CubeMX → MGCode

| CubeMX 能力 | MGCode 对应设计 | 差异 |
|---|---|---|
| 器件选择 / 参数筛选 | FR-01 + SQLite FTS 索引 | 多品牌统一入口 |
| 板卡选择 | FR-04 + `boards/*.json` | 开源板卡可社区贡献 |
| Pinout 图形视图 | §8.2 Canvas + 表格双视图 | 冲突解释 + 自动修复 |
| Clock 图形视图 | §8.3 图 + 表 + 路径高亮 | 求解器可解释 |
| 外设配置面板 | §8.4 Schema 驱动 | 元数据由器件包提供 |
| 中间件配置 | FR-33 | v1 先做 FreeRTOS/FatFS |
| 功耗计算 | P3 规划 | 非 MVP |
| 工程管理 / 多工具链 | §7.6 + FR-44 | 工具区块化管理，避免覆盖 |
| 代码生成 | §7 生成管线 | 所有权 + 三路合并 + diff |
| 用户代码保护 | §7.4 | 从"标记法"升级为"合并法" |
| CLI | FR-50 | GUI/CLI 同内核 |
| 器件库更新 | §5.2 器件包 + 签名 | 可离线、可私有部署 |
| 多品牌 | §9 插件体系 | CubeMX 不具备 |

## 13.4 设计评审检查清单

- [ ] 新增一个外设，是否需要改前端代码？（应：不需要，只加 `ip.json` + 模板）
- [ ] 新增一个品牌，是否需要改内核？（应：不需要，只加器件包）
- [ ] 生成器是否能在无 GUI 环境下运行？（应：CLI 可复现）
- [ ] 用户手改生成文件后，重新生成会怎样？（应：diff + 合并，不静默覆盖）
- [ ] 相同输入是否产生相同字节输出？（应：是，黄金测试可证）
- [ ] 引脚无解时，用户是否知道下一步做什么？（应：最小冲突集 + 修复建议）
- [ ] 器件数据错误是否能在发布前被发现？（应：交叉校验 + 编译矩阵）
- [ ] 是否引入了对厂商 SDK 的再分发？（应：没有）
- [ ] 新增视图是否复用了同一份模型与命令总线？（应：是，禁止视图间直接调用）
- [ ] 性能预算是否有自动化监控？（应：有基准测试与阈值）

---

**文档结束**

> 说明：本文中关于 STM32CubeMX2 的技术细节（Theia、GLSP、Monaco、HAL2、Pack、CLI、输出格式）来自 Eclipse 基金会公开的采用者案例与 ST 官方文档；产品发布时间与支持范围以 ST 官方发布为准。本文的设计方案（UDP、方言、所有权模型、三路合并、求解器）为本项目原创设计。




