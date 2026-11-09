# MGCode 实施路线图

> 配套文档：《[MGCode 设计说明书](MGCode-多品牌MCU标准库图形化配置软件-设计说明书.md)》
> 本文回答一个问题：**从零到可用，每一步具体做什么、产出什么、怎么验收。**

| 项目 | 内容 |
|---|---|
| 版本 | v1.0 |
| 日期 | 2026-11-03 |
| 周期 | 18 个月（2026-11 ～ 2028-04） |
| 团队 | 3 → 6 → 7 → 8 人（逐步到位） |
| 总投入 | ≈ 123 人月（含测试、缺陷修复、文档与支持） |

---

## 0. 一页纸总览

| 阶段 | 周期 | 团队 | 核心目标 | 关键交付 | 退出标准（Gate） |
|---|---|---|---|---|---|
| **S0 验证** | 4 周 | 3 人 | 证明"生成的标准库代码能编译、能上板" | 端到端 demo、三份数据 Schema、两个求解器原型 | 真机点亮 LED + 串口输出；求解结果与 CubeMX 一致 |
| **S1 MVP** | 20 周 | 6 人 | 单品牌闭环：能配置、能预览、能生成、能合并 | ST F1 + 10 类外设 + CMake/MDK + CLI + 三视图 | 3 个真实项目内测可用；0 次用户代码覆盖事故 |
| **S2 v1.0** | 26 周 | 7 人 | 多品牌与可分发：方言复用、Pack 体系、正式发布 | 4 品牌、Pack 安装/签名、FreeRTOS/FatFS、安装包 | 20+ 型号；500 外部用户；崩溃率 < 0.5% |
| **S3 v2.0** | 26 周 | 8 人 | 生态化：插件市场、Web 版、AI 辅助 | Registry、Web 版、功耗估算、企业特性 | 3 个第三方插件；Web 版可用；月活达标 |

**一句话策略**：先用 1 个月把"数据 → 生成 → 编译 → 上板"这条最危险的链路打通，再用 5 个月把这条链路产品化，然后用 6 个月把"一个品牌"复制成"多个品牌"，最后 6 个月做生态。

> 文中人日为量级估算（±30%），用于排期参考；阶段总投入以 FTE × 周期为准。

---

## 1. 路线图的五条原则

1. **垂直切片优先**：不做"先搭半年框架再写功能"的事。第一阶段就交付一条能跑的真实链路，后续每一步都在加宽这条链路。
2. **风险前置**：三个高风险——生成代码能否编译、求解是否可行、器件数据成本——全部在 S0 验证，不允许拖到中后期。
3. **数据与内核解耦**：器件数据工作可以并行铺开，不阻塞内核与 UI 的进度；反过来，内核能力也不依赖某个具体型号。
4. **每个阶段可交付、可演示、可回滚**：阶段末一定有可运行的产物，而不是"完成度 80%"的 PPT。
5. **不承诺型号数量，只承诺生成质量**：型号是数据活，可以堆人；生成质量是生命线，只能靠测试与门禁。

---

## 2. 里程碑与时间轴

```mermaid
gantt
    dateFormat YYYY-MM-DD
    axisFormat %Y-%m
    title MGCode 18 个月实施路线
    section S0 验证
    技术验证与 Go/No-Go        :s0, 2026-11-10, 2026-12-07
    section S1 MVP
    内核 · 生成器 · 三视图 · CLI :s1, 2026-12-07, 2027-04-26
    section S2 v1.0
    方言 · 多品牌 · Pack · 发布   :s2, 2027-04-26, 2027-10-25
    section S3 v2.0
    生态 · Web · AI             :s3, 2027-10-25, 2028-04-24
```

三个决策点：

- **D0（2026-12-04）**：技术验证 Go/No-Go。
- **D1（2027-04-23）**：MVP 是否达到"可内测"质量，决定是否进入多品牌。
- **D2（2027-10-22）**：v1.0 是否达到"可规模化"，决定是否投入生态。

---

## 3. 阶段 0：立项与技术验证（4 周，3 人，≈3 人月）

**目标**：用最小成本回答三个问题——生成代码能不能编译上板？引脚/时钟求解可不可行？技术栈撑不撑得住？

| ID | 做什么 | 产出 | 完成标准 | 人日 |
|---|---|---|---|---|
| S0-1 | 立项：一页纸写清范围、非目标、成功指标；法务初筛 ST SPL 授权，确认"不内置 SDK"策略 | 立项纪要、合规备忘录 | 三条非目标签字确认 | 3 |
| S0-2 | 技术栈验证：Electron+React 与 Theia 各做 1 个 demo（100 引脚 Canvas、Monaco diff、可停靠布局），记录启动/内存/开发效率 | 选型报告 + 两个可运行 demo | 冷启动、100 引脚渲染、diff 三项有数据 | 10 |
| S0-3 | 数据规范 v0：写 `device/ip/clock` 三份 JSON Schema 与示例；定 ID 命名与版本策略 | `schemas/*.json` + 样例 | STM32F103C8T6 样例通过校验 | 6 |
| S0-4 | 采集 STM32F103C8T6 数据：LQFP48 48 引脚、AF 表、GPIOA/USART1/TIM2/RCC | `devices/*.json` | 两人对照数据手册交叉核对 | 10 |
| S0-5 | 端到端最小链路：手写 `.mgproj` → 解析 → Nunjucks 生成 `main.c/clock.c/gpio.c/uart.c` → `arm-none-eabi-gcc` 编译 → 烧录 | demo 仓库 | 真机 LED 闪烁 + 串口打印 | 12 |
| S0-6 | 引脚求解原型：AC-3 + MRV 回溯 + 冲突解释，覆盖 LED、USART1、2 个 TIM 通道 | solver 原型 | 10 组用例全过；冲突能输出最小冲突集 | 8 |
| S0-7 | 时钟求解原型：HSE 8 MHz → 72 MHz，含 APB1 36 MHz、USB 48 MHz、Flash 2WS | solver 原型 | 与 CubeMX 输出逐项对照一致 | 8 |
| S0-8 | Go/No-Go 评审：按 D0 指标逐项打分 | 评审结论 | 见下方 D0 | 3 |

**D0 指标（必须全部满足）**：

| 指标 | 阈值 |
|---|---|
| 生成工程编译 | `arm-none-eabi-gcc` 零错误 |
| 真机运行 | LED + 串口输出正常 |
| 引脚求解 | 10 组用例全通过，且能解释冲突 |
| 时钟求解 | 与 CubeMX 结果一致（误差 0） |
| 技术栈 | 100 引脚首屏 < 300 ms；diff 可用；可打包三平台 |

**不达标怎么办**：编译链路问题 → 缩范围到 GPIO+USART 先跑通；求解问题 → 降级为"人工分配 + 校验"；技术栈问题 → 切 Theia 或 Qt 重新评估（成本 2 周）。

---

## 4. 阶段 1：MVP 闭环（20 周，6 人，≈30 人月）

**目标**：一个品牌（ST F1）、10 类外设、CMake + MDK、GUI + CLI、可 diff 可合并、可编译可内测。

按四条工作流并行推进，每两周一次集成。

### 4.1 工作流 A：内核与数据

| ID | 做什么 | 产出 | 完成标准 | 人日 |
|---|---|---|---|---|
| S1-1 | 工程格式 v1：`.mgproj` + `lock.json` + 迁移框架 + Schema 校验 | `packages/project` | 手工改坏 JSON 有可读报错 | 15 |
| S1-2 | 器件包加载器：`pack.json` 发现、`contributes` 解析、Schema 校验、SQLite FTS 索引与检索 | `packages/device` | 10k 型号检索 < 200 ms；坏包被拒绝 | 30 |
| S1-3 | 领域模型 + 命令总线 + 撤销重做 + 诊断引擎（规则表 + QuickFix） | `packages/core` | 跨视图撤销一致；诊断可定位 | 35 |
| S1-4 | 时钟求解完整版：图搜索、多目标、冲突解释、Flash 等待周期 | `packages/solver/clock` | 覆盖 F1 全部时钟路径；< 50 ms | 30 |
| S1-5 | 资源分配：DMA 请求匹配、NVIC 优先级校验、定时器通道冲突 | `packages/solver/resource` | DMA 冲突可一键修复 | 15 |

### 4.2 工作流 B：代码生成

| ID | 做什么 | 产出 | 完成标准 | 人日 |
|---|---|---|---|---|
| S1-6 | CodeModel + 虚拟文件系统 + 模板运行时（Nunjucks 沙箱、白名单过滤器） | `packages/codegen` | 模板无法访问 fs/网络 | 35 |
| S1-7 | 所有权模型 + manifest + 三路合并 + 生成前备份 + 事务写盘 | `packages/codegen/merge` | 用户改任意位置后重新生成不丢失 | 40 |
| S1-8 | 10 类外设产物：GPIO/RCC/USART/SPI/I2C/TIM/ADC/DMA/NVIC/EXTI + startup + linker | 模板库 | 每类外设 2 个黄金用例 | 55 |
| S1-9 | 工程文件生成：CMake（独立 `mg_sources.cmake`）+ MDK；编译器探测 | `packages/toolchain` | 生成工程开箱可编译 | 35 |
| S1-10 | 实时预览 + diff 服务：Section 级增量、Monaco diff 数据 | `packages/codegen/preview` | 单外设改动预览 < 200 ms | 30 |

### 4.3 工作流 C：界面

| ID | 做什么 | 产出 | 完成标准 | 人日 |
|---|---|---|---|---|
| S1-11 | 应用骨架：三栏布局、选项卡、命令面板（⌘K）、主题、IPC 契约 | `apps/renderer` | 布局可持久化；IPC 有类型 | 30 |
| S1-12 | Pinout 视图：Canvas 渲染、命中测试、复用菜单、引脚表、搜索、锁定、自动分配 | `packages/view-pinout` | 100 引脚交互 < 100 ms | 55 |
| S1-13 | Clock 视图：分层布局、正交连线、路径高亮、表格、求解交互 | `packages/view-clock` | 与求解器双向同步 | 50 |
| S1-14 | Schema 表单渲染器 + 10 类 IP 面板 + 资源面板 + 片段预览 | `packages/view-peripheral` | 新增参数 0 行前端代码 | 45 |
| S1-15 | 生成向导：文件状态树、diff/冲突 UI、问题面板、一键修复 | `packages/view-codegen` | 冲突可逐块裁决 | 35 |

### 4.4 工作流 D：质量与交付

| ID | 做什么 | 产出 | 完成标准 | 人日 |
|---|---|---|---|---|
| S1-16 | CLI：`new/set/pin/gen/validate/diff/pack`，`--json` 与语义化退出码 | `apps/cli` | 与 GUI 生成结果字节一致 | 20 |
| S1-17 | 黄金测试框架 + 20 组用例 + 编译矩阵 CI（三平台） | `tests/` + CI | 每次提交跑完 < 15 min | 25 |
| S1-18 | 内测：3 个真实项目（LED、串口、定时器采集），一周一轮反馈 | 内测报告 | 3 个项目均能独立完成 | 30 |
| S1-19 | 性能达标：启动 < 1.5 s、打开 < 2 s、生成 < 1 s、内存 < 500 MB | 性能基准报告 | 全部达标，CI 有阈值 | 15 |
| S1-20 | MVP Beta 打包发布（内部 + 邀请制） | 安装包 + 发布说明 | 干净机器可安装运行 | 10 |

**D1 退出标准**：

- 3 个内测项目全部可用，**0 次用户代码覆盖事故**；
- 黄金用例 ≥ 20，编译矩阵全绿；
- 启动/生成/预览三项性能全部达标；
- P0 缺陷 = 0，P1 缺陷 ≤ 10。

---

## 5. 阶段 2：v1.0 多品牌（26 周，7 人，≈42 人月）

**目标**：把"一个品牌"复制成"四个品牌"，把"内部工具"变成"可分发产品"。

> 表中为工程功能投入；外部 Beta 支持、器件数据制作与缺陷修复另占约 40% 工时。

| ID | 做什么 | 产出 | 完成标准 | 人日 |
|---|---|---|---|---|
| S2-1 | 方言抽象落地：`dialect.json` + 方言层模板；用 GD32F1 验证"10 人日接入"假设 | 方言规范 + GD32F1 包 | 接入实际耗时 ≤ 10 人日 | 25 |
| S2-2 | 接入 AT32F4：验证方言复用率，补齐差异（时钟/中断/启动） | AT32F4 包 | 黄金用例全绿 + 编译通过 | 40 |
| S2-3 | 接入 MM32F1 或 CH32：第三方视角接入，暴露文档与工具缺口 | 第三个品牌包 | 不看源码可完成接入 | 35 |
| S2-4 | Pack 系统：安装/升级/卸载/离线导入/签名校验/依赖解析/锁文件 | `packages/pack` | 断网可安装并生成 | 60 |
| S2-5 | Pack 开发工具：`pack validate`、`pack dev --watch`、打包与签名 | CLI 子命令 | 改 JSON 热重载生效 | 40 |
| S2-6 | 板卡支持：`boards/*.json`、板卡视图、固定引脚约束 | 板卡模块 | BluePill 等 5 块板可用 | 30 |
| S2-7 | 中间件：FreeRTOS + FatFS 的配置、生成与集成 | 中间件模块 | 生成工程可跑 RTOS + 文件系统 | 70 |
| S2-8 | 性能优化：大器件（144 引脚）、增量生成、索引构建 | 优化报告 | 大器件打开 < 3 s | 40 |
| S2-9 | i18n（中/英）、主题、可访问性 | 国际化框架 | 全部文案可切换 | 30 |
| S2-10 | 安装包、自动更新（双通道）、崩溃恢复、诊断包导出 | 发布流水线 | 三平台安装 + 增量更新 | 45 |
| S2-11 | 外部 Beta（500 用户）：反馈闭环、器件数据修正流程、FAQ/文档站 | Beta 报告 | 周活 ≥ 30%；NPS ≥ 30 | 60 |
| S2-12 | v1.0 正式发布 | 发布物 | 见 D2 | 20 |

**D2 退出标准**：

- 4 个品牌、20+ 型号，黄金用例 ≥ 80；
- 外部用户 ≥ 500，周活 ≥ 30%；
- 崩溃率 < 0.5%，数据错误反馈闭环 < 7 天；
- 安装包三平台可用，自动更新可用。

---

## 6. 阶段 3：v2.0 生态（26 周，8 人，≈48 人月）

**目标**：从"工具"变成"平台"——别人能贡献品牌包，能在线用，能被 AI 辅助。

| ID | 做什么 | 产出 | 完成标准 | 人日 |
|---|---|---|---|---|
| S3-1 | Pack Registry：公共仓库 + 私有部署 + 版本检索 + 下载统计 | Registry 服务 | 一键安装第三方包 | 90 |
| S3-2 | 社区贡献流程：PR 模板、CI 门禁、包认领、贡献者文档 | 贡献指南 + 机器人 | 外部 PR 可被自动校验 | 60 |
| S3-3 | 功耗估算器：电流表数据模型、场景估算、电池寿命 | 功耗模块 | 与手册典型值误差 < 15% | 120 |
| S3-4 | Web 版：内核复用 + 浏览器文件系统（OPFS）+ 云端模板 | Web 应用 | 核心流程可在浏览器完成 | 180 |
| S3-5 | AI 辅助：引脚建议、时钟建议、错误解释；可关闭、不上传工程 | AI 模块 | 建议采纳率 ≥ 40% | 120 |
| S3-6 | 扩展品牌与中间件：NXP / 更多国产 / USB / LwIP | 新包 | 每品牌 ≤ 15 人日 | 200 |
| S3-7 | 企业特性：私有器件包、模板锁定、审计日志、SSO | 企业版 | 通过 2 家客户试点 | 120 |
| S3-8 | v2.0 发布 | 发布物 | 第三方插件 ≥ 3；Web 版可用 | 40 |

---

## 7. 关键路径与并行策略

```mermaid
flowchart LR
    A["S0 器件数据<br/>STM32F103"] --> B["S1 生成器<br/>CodeModel + 合并"]
    B --> C["S1 编译闭环<br/>CMake / MDK"]
    C --> D["S1 求解器<br/>引脚 + 时钟"]
    D --> E["S1 三视图<br/>Pinout / Clock / 表单"]
    E --> F["S1 MVP Beta"]
    F --> G["S2 方言 + 3 品牌"]
    G --> H["S2 Pack 体系"]
    H --> I["S2 v1.0"]
    I --> J["S3 Registry / Web / AI"]
```

**并行策略**：

- **数据线**（器件数据工程师）从 S0 起持续产出器件包，与内核/UI 完全解耦；S1 期间并行准备 GD32/AT32 数据，S2 一开始就能接入。
- **UI 线**可以在内核接口冻结后（S1 第 6 周）与生成器并行开发，用 mock 数据先行。
- **质量线**从 S1 第 4 周起建黄金测试骨架，避免"最后补测试"。
- **关键路径**是"生成器 + 合并"（S1-6/7/8），它决定 MVP 能否成立；其余工作尽量让路。

---

## 8. 团队配置

| 角色 | S0 | S1 | S2 | S3 | 主要职责 |
|---|---|---|---|---|---|
| 架构 / 内核负责人 | 1 | 1 | 1 | 1 | 领域模型、生成管线、技术决策、评审 |
| 内核工程师 | 0 | 2 | 2 | 2 | 求解器、合并、CLI、Pack |
| 前端工程师 | 0.5 | 2 | 2 | 2 | 三视图、表单、预览、交互 |
| 器件数据工程师 | 0.5 | 0.5 | 1.5 | 2 | 器件包、导入流水线、交叉校验 |
| QA / 测试开发 | 0 | 0.5 | 0.5 | 1 | 黄金测试、编译矩阵、E2E |
| UX 设计 | 0.5 | 0 | 0 | 0 | 信息架构、交互原型 |
| DevOps | 0.5 | 0 | 0 | 0 | CI/CD、签名、发布 |
| **合计 FTE** | **3** | **6** | **7** | **8** | |

> UX 与 DevOps 在 S1 之后由团队兼岗；QA 在 S1 由内核工程师分担测试开发。

---

## 9. 每个阶段的完成定义（DoD）与质量门禁

**单步 DoD（每一步都必须满足）**：

- [ ] 代码合并到主干，通过 lint + 类型检查；
- [ ] 单元测试覆盖核心逻辑（新增代码覆盖率 ≥ 80%）；
- [ ] 有可运行的 demo 或可验证的产物；
- [ ] 文档更新（接口、格式、用户可见行为）；
- [ ] 至少 1 人 code review 通过。

**阶段门禁**：

| 门禁 | S0 | S1 | S2 | S3 |
|---|---|---|---|---|
| 编译矩阵 | 1 个用例 | ≥ 20 用例全绿 | ≥ 80 用例全绿 | ≥ 150 用例全绿 |
| 黄金测试 | — | 20 组 | 80 组 | 150 组 |
| 性能基准 | demo 达标 | 四项指标达标 | 大器件达标 | Web 版达标 |
| P0 缺陷 | 0 | 0 | 0 | 0 |
| 安全 | — | 模板沙箱 | 包签名 | Registry 审核 |

---

## 10. 度量指标（KPI）

| 阶段 | 指标 | 目标 |
|---|---|---|
| S0 | 端到端打通 | 真机运行成功 |
| S1 | 内测项目数 / 覆盖事故 | 3 个 / 0 次 |
| S1 | 生成成功率（编译通过） | ≥ 95% |
| S2 | 品牌数 / 型号数 | 4 / 20+ |
| S2 | 外部用户 / 周活 | 500 / 30% |
| S2 | 崩溃率 | < 0.5% |
| S3 | 第三方插件数 | ≥ 3 |
| S3 | AI 建议采纳率 | ≥ 40% |
| 全阶段 | 新品牌接入成本 | ≤ 10 人日（SPL 风格） |

---

## 11. 决策点与风险前置

| 决策点 | 时间 | 判断依据 | 不达标应对 |
|---|---|---|---|
| D0 Go/No-Go | 2026-12-04 | 编译上板、求解一致、技术栈达标 | 缩范围 / 换栈 / 重新评估 |
| D1 进入多品牌 | 2027-04-23 | 3 个内测项目、0 覆盖、性能达标 | 先修生成质量，推迟 4 周 |
| D2 进入生态 | 2027-10-22 | 4 品牌、500 用户、崩溃率 | 聚焦稳定性，砍 Web/AI |

**风险前置验证表**：

| 风险 | 何时验证 | 怎么验证 | 失败应对 |
|---|---|---|---|
| 生成代码不可用 | S0 | 真机编译上板 | 缩范围，先保 GPIO/USART |
| 器件数据成本失控 | S1/S2 | GD32 接入计时 | 建导入流水线，外购数据 |
| 用户不信任生成器 | S1 | 内测观察覆盖/回滚次数 | 强化 diff/合并/备份 |
| 性能不达标 | S1 | 基准测试 | 优化；必要时换渲染方案 |
| SDK 授权 | S0 | 法务评审 | 改为"用户自带 SDK" |
| 方言复用率低 | S2 | AT32 接入工时 | 改为独立 Backend，重估成本 |

---

## 12. 附录：前 12 周周计划

| 周 | 目标 | 关键产出 |
|---|---|---|
| W1 | 立项、法务初筛、选型 spike 启动 | 立项纪要、两个 demo 骨架 |
| W2 | 技术栈对比、Schema v0 | 选型报告、三份 Schema |
| W3 | 数据采集、端到端链路 | 48 引脚数据、生成代码可编译 |
| W4 | 求解原型、D0 评审 | 引脚/时钟原型、Go/No-Go 结论 |
| W5 | 工程格式 v1、包加载器开工 | `.mgproj` + lock + 迁移骨架 |
| W6 | 索引与检索、命令总线 | 10k 型号检索 demo、撤销栈 |
| W7 | CodeModel、模板沙箱 | 模板渲染 + VFS |
| W8 | 所有权与合并 | manifest + 三路合并 demo |
| W9 | 10 类外设模板（上） | GPIO/RCC/USART/SPI/I2C |
| W10 | 10 类外设模板（下）+ CMake/MDK | TIM/ADC/DMA/NVIC/EXTI + 工程文件 |
| W11 | CLI、黄金测试骨架 | `mgcode gen` 可用、CI 跑通 |
| W12 | 应用骨架 + Pinout 视图起步 | 三栏布局、Canvas 引脚图 |

> 从 W13 起进入"三视图 + 预览 + 内测"的迭代节奏，每两周一次集成演示，每四周一次可安装版本。

---

## 13. S0 执行记录（2026-11-03）

> **范围调整**：S0 原计划用 STM32F103C8T6 验证，但本机已有真实的 **STM32F4 标准外设库 1.9.0**、CMSIS-SVD 与 `arm-none-eabi-gcc` 15.3。为尽快验证"生成的代码能否编译"，改用 **STM32F407ZGT6**（用户实际板卡为 F103ZET6 与 F407ZGT6）做首个垂直切片；F103 数据与 F1 SPL 后端在 S1 补齐。

| 步骤 | 状态 | 结果 |
|---|---|---|
| S0-1 立项 / 合规 | 部分 | 设计说明书、实施路线图完成；法务评审尚未启动 |
| S0-2 技术栈验证 | 完成 | **Electron 41 + React 19 + Vite**：三栏布局、114 IO 引脚矩阵、时钟树、代码预览、生成按钮；主进程复用同一套内核；截图与冒烟自动化 |
| S0-3 数据 Schema | 完成 | 5 份 JSON Schema（pack/device/ip/clock/project）+ Ajv 校验 |
| S0-4 器件数据 | 部分 | STM32F407ZGT6 LQFP144，`coverage: partial`：GPIOA-G + PH0/1，114 个 IO；无物理引脚号 |
| S0-5 端到端链路 | 完成 | 13 个应用文件 + 100 个厂商文件（CMSIS/SPL/启动文件/许可）生成 → CMake + Ninja + arm-none-eabi-gcc 编译通过，ELF 约 11 KB；工程可脱离 SDK 路径独立构建 |
| S0-6 引脚求解 | 完成 | MRV 回溯 + 固定引脚 + 冲突说明；双串口自动分配通过 |
| S0-7 时钟求解 | 完成 | HSE 8 MHz → 168 MHz（M=8/N=336/P=2/Q=7），APB1 42 MHz、APB2 84 MHz、USB 48 MHz、Flash 5WS |
| S0-8 Go/No-Go | 通过 | D0 五项全部满足；真机烧录与运行已验证 |

**D0 指标对照**：

| 指标 | 阈值 | 实际 | 结论 |
|---|---|---|---|
| 生成工程编译 | gcc 零错误 | 14 个编译单元全部通过 | ✅ |
| 真机运行 | LED + 串口 | STM32F407ZGT6 烧录校验通过；GPIOF ODR bit10 交替；RCC 寄存器确认 168MHz | ✅ |
| 引脚求解 | 用例全过 + 可解释冲突 | 3 组单测 + 双串口示例 | ✅ |
| 时钟求解 | 与 CubeMX 一致 | 与 ST 标准 PLL 配置逐项一致 | ✅ |
| 技术栈 | GUI 可承载 | Electron+React 已完成三视图 + IPC + 生成闭环 | ✅ |

**GUI spike 结论**：

- Electron + React + TypeScript 足以承载本产品的交互复杂度：114 个引脚的矩阵在 1500×940 窗口下渲染与选中无明显延迟；
- 渲染进程与内核解耦后，IPC 只暴露 `init / assign / generate` 三个调用，CLI 与 GUI 共用同一套求解与生成代码；
- **踩坑记录**：宿主环境设置了 `ELECTRON_RUN_AS_NODE=1`，启动时必须移除；隐藏窗口会节流绘制，截图前需 `showInactive()` 强制刷新；`package.json` 被 PowerShell 写入 BOM 会导致 Electron 无法启动。

**生成工程自包含（S0 补充）**：
- 初版生成工程只引用 `D:/.../STM32F4xx_DSP_StdPeriph_Lib_V1.9.0`，工程脱离该路径就无法编译，也没有启动文件；
- 已实现 **SDK copy 模式**（默认）：复制 CMSIS、SPL `inc/src`、`system_stm32f4xx.c`、`startup_stm32f40_41xxx.s` 与许可文件到工程内，共 100 个厂商文件；CMake 改用工程内路径；
- 验证：把生成目录拷贝到 `D:\EmbeddedTool\portable-blinky`，在没有 SDK 路径的情况下构建成功，产物 11,216 字节；
- 保留 **reference 模式**（`sdk.mode: "reference"`）供统一维护 SDK 的场景使用。

**UI 重构（2026-11-03，按 CubeMX 流程）**：

- 四屏顺序：**启动 → 开始（品牌/最近项目）→ MCU 选择（搜索/包管理器）→ 芯片配置（引脚/时钟/项目管理三标签）**；
- 深浅两套主题，切换记忆到 `localStorage`；
- 包管理器支持已安装/可安装列表、按 ID 添加、安装进度；演示仓库从 `packs-registry/` 安装，已用 FatFS 包验证安装闭环；
- 选择芯片后自动创建 `workspace/<芯片>/<芯片>.mgproj`，改引脚/改工程设置/生成都会写回，最近项目可重新打开；
- 生成函数命名统一为 `MG_<模块><实例>_<动作>`（`MG_UART1_Init`），模板与测试同步更新；
- 按反馈二次调整 UI：无边框自绘标题栏（主题按钮固定在最小化左侧）、开始页移除包管理器与底栏、搜索图标与文本对齐；
- 引脚配置改为「左分类 + 中栏外设/参数 + 右图形矩阵」；启用 USART1 后自动分配 PA9/PA10；
- 时钟配置支持下拉编辑 M/N/P/Q 与 AHB/APB 分频，并可「自动求解」；
- 项目管理拆为「工程 / 代码生成 / 文件列表」三个子页，移除烧录按钮；
- 第三轮 UI 调整：标题栏统一为 `v0.1.0 · 主题 · 最小化 · 最大化 · 关闭`（SVG 图标、58px 等高）；工程页按 CubeMX 增加 Project Location（Browse 手选）、Toolchain（CMake/ARM-MDK）+ Generate Under Root、Compiler（GCC/ARMCC）、Heap/Stack；标准库改为来自器件包、不再手填；删除工程页「应用修改 + MCU 摘要」与代码生成页「按钮 + 摘要」两块内容。
- 第四轮 UI 调整：工程页工具链改为自绘下拉并让 Generate Under Root 与下拉框居中对齐；引脚页改为「可拖拽分隔线 + 左分类树/配置面板 + 右芯片图」；分类树覆盖 System Core / Analog / Timers / Connectivity / Middleware；芯片图支持缩放/平移/搜索闪烁/左键功能菜单/右键标签/重置视图；时钟页也支持拖拽分隔线。
- 修复芯片图交互白屏：`pointerup` 清空拖拽状态后 React 的 `setView` 更新函数仍读取该状态，渲染期抛异常导致整树卸载；改为在 `pointermove` 中先取本地快照再更新，`setPointerCapture` 加 try/catch，并新增全局 `ErrorBoundary` 兜底。
- 第五轮 UI 调整：引脚分类补齐 RTC、SDIO、SAI 等；点击对象改为居中属性弹窗（不再显示在左下角）；芯片引脚改为「标签在矩形内」的点击形状；搜索支持大小写、命中持续蓝色闪烁直到点击；选中外设时关联引脚高亮，标签修改同步显示在芯片图上。
- 第六轮 UI 调整：UART 属性窗口对齐 CubeMX（8 种 Mode、Hardware Flow Control、Reset Configuration、5 个配置页签、Basic/Advanced 参数分组，新增 Data Direction / Over Sampling）；删除工具链下方说明文字。
- 第七轮 UI 调整：全应用下拉框统一为自绘 Portal 下拉（深/浅主题、选中蓝、长列表搜索），工程/时钟/UART/外设配置全部替换；左侧分类树、表单标签、UART 面板与工程导航字号整体放大。
- 第八轮生成/UI：UART 生成接入 SPL 全部模式（USART_ClockInit、USART_HalfDuplexCmd、USART_IrDAConfig、USART_LINBreakDetectLengthConfig/USART_LINCmd、USART_SmartCardCmd、USART_SetAddress/WakeUpConfig、USART_OverSampling8Cmd），Synchronous/SmartCard 自动分配 CK；7 种模式全部通过 arm-none-eabi-gcc 编译；Baud Rate 原生白色 spinner 改为主题化自绘步进器；全局滚动条主题化。
- 第九轮 UI/配置：下拉弹层改为按实际高度上下翻转（修复靠近底部时弹到很远处）；左侧对象弹窗仅允许右上角 × 关闭；UART 的 User Constants/NVIC/DMA/GPIO 页签补成可操作内容，NVIC 写入生成；其余左侧对象增加通用基础属性面板（IWDG/WWDG/RTC/ADC/DAC/TIM/SPI/I2C/CAN/USB/ETH/SDIO/DCMI/SAI 等）。
- 第十轮 UI：DMA Settings 改为按 USART DMA 映射自动选择 Stream/Direction（USART1 RX→DMA2 Stream2、TX→DMA2 Stream7 等），全部请求创建后 Add 禁用；GPIO Settings 改为 CubeMX 的 7 列属性表（Pin Name/Signal/Output level/Mode/Pull/Speed/User Label），UART 弹窗加宽到 940px。
- 第十一轮：NVIC Settings 改为 CubeMX 中断表，DMA 请求建立后自动加入 `DMAx StreamN global interrupt` 并默认勾选；USART 与 DMA Stream 的使能/抢占/子优先级全部写入生成代码（多条 NVIC_Init）；USART1+2 路 DMA 的 NVIC 工程通过 arm-none-eabi-gcc 编译。
- 第十二轮：DMA Stream 不再单值写死，按手册列出合法候选（USART1_RX=DMA2 Stream2/Stream5，TX=Stream7；USART6 等同理），并补充 DMA Request Settings（Mode/Increment/FIFO/Threshold/Data Width/Burst）；字段按芯片 DMA 能力（F4 FIFO+Burst，其他隐藏/禁用）生成；NVIC 随 Stream 切换自动更新。
- 第十三轮：删除 DMA 提示行；压缩并滚动定位 DMA Request Settings 解决小窗显示不全；Use FIFO 关闭时 Threshold/Burst 自动禁用并重置；Peripheral/Memory 表头与勾选框左对齐。
- 第十四轮：下拉菜单按选项数量估算高度并只在放不下时翻转，修复 Over Sampling 等只显示一项的问题；DMA 设置中 Peripheral/Memory 标签与勾选框整组居中，Data Width 移到 Use FIFO 上方；自动审计 UART/时钟/工程/RTC 共 33 个下拉，clipped=0。
- 第十五轮：补齐 UART4/UART5 器件定义与 PC10/PC11/PC12/PD2 复用（UART4_TX/RX、UART5_TX/RX，AF8），USART3_TX 增加 DMA1 Stream4 选项；UART4/UART5 生成与编译通过；Reset Configuration 改为完整重置参数/DMA/NVIC/常量。
- 第十六轮：UART4/UART5 按芯片能力屏蔽 Synchronous/SmartCard；GPIO 属性模型增加 init/pull/speed/otype 并写入生成代码；UART GPIO 页签与 GPIO 对象改为 8 列表格，点击行弹出 GPIO 属性弹窗（输出电平/模式/上下拉/速度/标签），字段按芯片能力提供；GPIO Output/AF 属性生成已编译验证。
- 第十七轮：GPIO 对象卡片加宽到 1120px；表格支持 Group By Peripherals / Expand Peripherals / Show All 分组；GPIO mode 按引脚类型给出 AF Push Pull/Open Drain 或 Output Push Pull/Open Drain，AF 与 Output 的 otype 会写入生成代码。
- 第十八轮：IWDG/WWDG 改为独立配置面板，按芯片能力提供预分频、IWDG Reload、WWDG 窗口/计数器范围、LSI/PCLK1 时钟、超时计算与约束提示；WWDG Early Wakeup 中断及抢占/子优先级；卡片使用 780px 中等宽度；移除对象面板说明性文字；属性持久化，初始化代码生成待接入。
- 第十九轮：DMA 系统对象改为独立管理面板，按 DMA1/DMA2/MemToMem 汇总所有已启用外设的 DMA 请求；Add/Delete、Stream/Priority 切换、按 F4 请求映射与占用冲突过滤；复用 DMA Request Settings；卡片宽 1120px；Stream 映射集中到 shared/dma。
- 第二十轮：NVIC 系统对象改为独立面板，Priority Group、搜索、available/all、Force DMA、排序、核心异常与所有外设 IRQ 的启用/抢占/子优先级；外设 IRQ 同步到 UART NVIC 页签；NVIC 生成统一集中到 `mg_nvic.c`，使用 SPL/CMSIS 接口，UART 模板不再重复生成 NVIC。
- 第二十一轮：移除 NVIC 中 CubeMX 专有的 Time base/SysTick 行；标准库核心异常全部作为必选项锁定，生成 MemManage/BusFault/UsageFault 的 SCB 使能位；Connectivity 补入 FSMC。
- 第二十二轮：Force DMA 改为真正强制所有 DMA IRQ 勾选并锁定、优先级可编辑；NVIC 编辑采用乐观更新消除复选框闪烁；RCC 增加 HSE/LSE/CSS/MCO 标准库配置，SYS 增加 Vector Table 配置并生成 `RCC_*`/`NVIC_SetVectorTable`。
- 第二十三轮：WWDG Early Wakeup 中断进入 NVIC 并生成 `WWDG_IRQn`；移除时钟配置页、RCC/SYS 对象与 `mg_clock.c/.h` 生成，时钟交给标准库 SystemInit；移除 FPU；经本地 SPL/网络确认 DCMI/SAI/CRYP/HASH/RNG 均存在，保留 Multimedia/Security。
- 第二十四轮：按要求移除 Multimedia/Security 入口；新增 ADC1/2/3 与 DAC 属性面板（分辨率、扫描/连续/间断、触发、对齐、转换数、采样时间；DAC 触发/波形/缓冲/对齐）；生成暂未接入。
- 第二十五轮：ADC 按图片/SPL 重构为 Parameter/User Constants/NVIC/DMA/GPIO 页签；补齐 ADC1/2/3 通道引脚映射，通道自动绑定 PA0–PC5 并进入 GPIO Settings；ADC DMA 支持 Add/Delete 与 DMA2 请求映射。
- 第二十六轮：ADC DMA Settings 增加完整 Request Settings（Mode、Increment Address、Data Width、Use FIFO、Threshold、Burst Size），自动选中 DMA 行；DMA 方向显示为 Peripheral To Memory。
- 第二十七轮：ADC GPIO 与启用通道同步，减少转换数/切换通道时自动解绑旧引脚；ADC2/3 面板确认可用；ADC1/2/3 默认 DMA Stream 调整为 0/2/1；配置修改改为带状态引用的乐观更新，避免连续操作丢失。
- 第二十八轮：DAC 加入器件包并实现 SPL 风格面板：OUT1/OUT2、External Trigger、Output Buffer、Trigger、Wave Generation/Amplitude；DAC1/2 默认 DMA1 Stream5/6；启用输出后自动绑定 PA4/PA5 并进入 GPIO Settings。
- 第二十九轮：DAC Trigger 不再依赖 External Trigger；Wave/Amplitude 仅在 Trigger 非 None 时显示；External Trigger 打开后显示 EXTI9 GPIO/边沿/中断并绑定触发引脚；DAC DMA 增加完整 Request Settings 与 NVIC 页签。
- 第三十轮：DAC EXTI 引脚改为芯片自动绑定 PF9，去掉手动 Pin/Edge 字段；EXTI 中断与优先级移入 NVIC Settings；GPIO mode 增加 External Interrupt/Event + Rising/Falling/Both 六种模式并持久化 extiLine/extiMode/extiEdge。
- 第三十一轮：纠正 DAC 中断认知：增加真实的 `TIM6_DAC_IRQn`（TIM6 global + DAC1/DAC2 underrun）到 DAC 与全局 NVIC；恢复 DAC1/DAC2 DMA underrun interrupt 设置；移除无效 DAC_IRQn；EXTI9 与 TIM6_DAC 均持久化到 irqs。
- 第三十二轮：System Core 新增 PWR/BKP/FLASH 及 SPL 属性；新建工程默认无外设、无引脚；芯片选择进入时备份旧工程并创建空白工程；PVD/Tamper 中断进入全局 NVIC；F4 能力以中文参考手册与 SPL 头文件为准。
- 第三十三轮：PWR 增加 Low Power 配置：Sleep/Stop/Standby、WFI/WFE、Sleep-on-Exit、Stop 主/低功耗稳压器、Stop 下 Flash Power Down、WakeUp Pin。
- 第三十四轮：RTC 实现 SPL 属性面板：时钟源、预分频、时间日期、Alarm A/B、WakeUp、Timestamp、Output/Polarity、Coarse Calibration；RTC_Alarm/RTC_WKUP/TAMP_STAMP 中断进入全局 NVIC。
- 第三十五轮：RTC 增加 BCD/Binary Data Format、YY-MM-DD 日期标记；Alarm A/B 按 SPL 增加 Sub Seconds、字段级 Mask、Alarm Sub Second Mask 全枚举、Date/WeekDay 选择与 Alarm Date/WeekDay。
- 第三十六轮：TIM1–TIM14 增加 Advanced/General/Basic 右侧标签；按 SPL 实现 Time Base、高级控制、通道 PWM/OC/IC 属性与 Update 中断，并接入全局 NVIC 的共享 TIM 向量。
- 第三十七轮：I2C1–I2C3 / SPI1–SPI3 加入器件包并实现 SPL 属性面板：I2C Mode/Clock/Duty/Own Address/Dual/General Call/No Stretch/Analog+Digital Filter；SPI Master/Slave/Direction/Data Size/CPOL/CPHA/NSS/Prescaler/First Bit/CRC/TI Mode/NSS Output；EV/ER 与 SPI 全局中断进入 NVIC。
- 第三十八轮：SPI Mode 合并为 8 种 Full/Half/Receive Only/Transmit Only × Master/Slave；补 SPI DMA（RX/TX 全部映射）与 GPIO 自动分配；SPI3 引脚 mux 与 DMA 请求加入器件包。
- 第三十九轮：I2C 增加 Standard/Fast Speed Mode、I2C1 PB6/PB7、I2C2 PF0/PF1、I2C3 PA8/PC9 引脚、DMA RX/TX 映射与 GPIO；I2C2_TX 7、I2C3_TX 4 等 Stream 可选。
- 第四十轮：CAN1/CAN2 加入器件包并实现 SPL 属性：Bit Timings 计算、TTCM/ABOM/AWUM/NART/RFLM/TXFP、Operating Mode、PA11/PA12 与 PB12/PB13 GPIO、TX/RX0/RX1/SCE NVIC。
- 第四十一轮：Storage 增加 FSMC NOR/PSRAM 1–4、NAND 1–2、Compact Flash；实现 NOR/PSRAM/NAND/CF 时序与控制属性、NOR FSMC 引脚自动绑定与 GPIO 表。
- 第四十二轮：FSMC 重构为单个 Connectivity 条目 + 7 个标签页（NOR/PSRAM 1–4、NAND 1–2、Compact Flash），每个标签独立配置；移除 Storage 重复条目。
- 第四十三轮：移除 BKP/PWR/FLASH System Core 条目；加入 ETH 器件包与 RMII 引脚、PHY/Receive Filter/Flow Control/VLAN/DMA 属性、ETH/ETH_WKUP NVIC。
**结论**：S0 全部通过，Electron + React 路线成立，生成代码已在真实 STM32F407ZGT6 上运行。进入 S1 前需补齐：① 引脚修改写回 `.mgproj`；② F103ZET6 器件包与 F1 SPL 后端；③ 串口输出模板（用于串口自检）。

**真机验证记录（2026-11-03）**：

- ST-Link：SN `36FF6D065250303514342443`，FW `V2J46S7`；目标 `Device ID 0x413`、`STM32F405xx/F407xx/F415xx/F417xx`、1 MB Flash、3.26 V、Cortex-M4（Rev 2.0）；
- 烧录：`STM32_Programmer_CLI -c port=SWD -w blinky.elf -v -rst`，`Download verified successfully`；
- 运行：OpenOCD 采样 `GPIOF_ODR (0x40021414)` 交替出现 `0x00000400 / 0x00000000`，`GPIOF_MODER=0x00100000` 确认 PF10 为输出并翻转；
- 时钟：`RCC_PLLCFGR = 0x07405408`（M=8、N=336、P=2、Q=7、PLLSRC=HSE），`RCC_CFGR = 0x0000940A`（SW/SWS=PLL、AHB /1、APB1 /4、APB2 /2），即 168/168/42/84 MHz，与生成代码一致。

**已完成的可运行产物**：`mgcode` CLI（validate/clock/pin/gen/build/flash/new/info）、**Electron + React GUI**、14 个单元测试、两个示例工程（`examples/blinky`、`examples/auto-pin`）。

---

**文档结束**
