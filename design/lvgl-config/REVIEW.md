# LVGL 中间件配置界面 · 审核稿（第 3 版）

> 只做界面原型，**没有写入应用代码**（`app/`、`src/`、`packages/` 未改动）。
> 原型目录：`design/lvgl-config/`，打开 `lvgl-config.html` 交互。

## 本轮按审核意见改了什么

1. **文件系统默认关闭**
   文件系统页标题旁显示「全部后端默认关闭」；`LV_USE_FS_*` / `LV_USE_FILESYSTEM` 的默认值强制为 0，所有盘符、路径、缓存行随后端关闭而灰显，开启某个后端后其对应行才可编辑。页面说明也写明「所有后端默认关闭，按需开启」。
2. **移除「应用配置」按钮**
   它的原意是「把面板值写回工程」，但配置本来就在改动时自动保存，这个按钮没有独立作用，已删除。页脚改为说明：配置自动保存到工程，生成在「代码生成」界面执行。
3. **移除代码生成按钮**
   工程目录页页脚的「生成代码」已删除（目录页底部只保留「恢复推荐 / 查看目录清单」）。最终固件生成统一在现有代码生成界面完成。
4. **移除「构建与示例」页面**
   `LV_USE_DEMO_*`、`LV_BUILD_EXAMPLES`、`LV_ATTRIBUTE_*`、`LV_BIG_ENDIAN_SYSTEM` 等 26 项不再作为可配置参数出现；它们仍保留在 `lv_conf.h` 预览里，使用官方模板默认值。参数总数相应变为 v7 185 / v8 210 / v9.3 391 / v9.4 416 / v9.5 425 / v9.6 481。
5. **lv_conf.h 抽屉改为按真实模板显示**
   不再平铺 `#define`，而是直接渲染该版本 `lv_conf_template.h` 的正文：保留 `#ifndef/#if/#else/#endif`、`#include`、分区注释和行内注释，英文注释是官方原文。已修改的参数行高亮并替换为新值；工具栏可切「全部 / 仅已修改」，新增「隐藏注释」开关便于快速浏览；悬停可配置项仍有中文说明。

前一轮已采纳的改动保持不变：移除「颜色格式 / 内存池」「目标芯片」卡片、紧凑状态条、必需目录汇总带、只列已安装版本、CubeMX 式依赖灰显。

## 数据来源与完整性

参数从各版本官方 `lv_conf_template.h` 解析生成（`_ref/` 保留原始模板，`_build/gen.mjs` 生成 `model.js` 与 `template.js`）：

| 版本 | 可配置项 | 说明 |
| --- | --- | --- |
| v7.11.0 | 185 | 已排除构建/示例类 14 项 |
| v8.4.0 | 210 | 已排除 26 项 |
| v9.3.0 | 391 | 已排除 35 项 |
| v9.4.0 | 416 | 已排除 36 项 |
| v9.5.0 | 425 | 已排除 34 项 |
| v9.6.0 | 481 | 已排除 26 项 |

被移除的参数仍出现在 `lv_conf.h` 预览中（模板默认值），只是不在面板里配置。

## 界面结构

```
标题栏  LVGL  middleware  v8.4.0
状态条  [开关 已启用] [版本 LVGL v8.4.0 ▾ 已安装] ...统计... [目标芯片 ▾]
左导航  基础｜界面｜扩展｜工程（按版本 9–10 个参数页 + 工程目录）
内容区  页面标题/说明/搜索/范围 ＋ 两列参数卡（宏名 ⓘ ＋ 控件）
页脚    项数 / 已修改 / 恢复默认 / 查看 lv_conf.h
```

## 依赖灰显

父项关闭时子项灰显但保留在页面：`LV_USE_LOG`、`LV_TICK_CUSTOM`、`LV_MEM_CUSTOM`、`LV_USE_SYSMON`、`LV_USE_PERF_MONITOR`、`LV_USE_MEM_MONITOR`、`LV_USE_PROFILER(_BUILTIN)`、`LV_USE_ASSERT`、`LV_USE_DRAW_SW/DMA2D/VG_LITE/PXP/G2D`、`LV_USE_NEMA_GFX`、`LV_USE_PPA`、`LV_USE_THEME_DEFAULT`、`LV_USE_CALENDAR`、`LV_USE_IME_PINYIN`、`LV_USE_SPAN`、`LV_USE_LZ4`、`LV_USE_THORVG`、`LV_USE_FREETYPE`、`LV_USE_TINY_TTF`、`LV_USE_USER_DATA_FREE`、`LV_USE_OS`（枚举）、各 `LV_USE_FS_*`。

## 工程目录页

- 必需目录汇总带（8 个锁定目录）。
- 可选目录按版本列出；按芯片过滤：F103 无 DMA2D、切 F407 可用；`vg_lite`「非 ST 平台」、`sdl/fbdev`「仅桌面」、`tests`「仅测试」。
- 预设最小/推荐/完整；摘要显示已选数量、体积、生成位置；**不在此页生成代码**。

## 怎么审核

直接点：版本下拉、状态条右侧芯片、左侧各页、页脚「查看 lv_conf.h」。

URL 直达：
`?ver=v9.6.0&page=fs`、`?page=dirs&chip=f407`、`?q=DMA2D`、`?conf=all`、`?conf=mod`、`?set=LV_MEM_CUSTOM=1`、`?open=version`。

## 仍需你确认

1. 导航仍是「左侧分组 + 页面」，没改成顶部页签。
2. 属性页里目标芯片只留状态条右侧的小按钮，是否够显眼？
3. 依赖灰显的说明放在悬浮气泡里（CubeMX 也基本如此），要不要在灰显行加「依赖」小标？
4. 被移除的构建/示例参数在 `lv_conf.h` 里保留模板默认值，这样处理是否可以？

## 接入真实应用时的改动（本轮不做）

1. 重写 `app/renderer/src/components/LvglPanel.tsx`，数据层放 `app/renderer/src/lvgl/`：主进程解析已安装包里的 `lv_conf_template.h`，IPC 提供给渲染层。
2. 版本来自 `window.mgcode.getInstalledMiddleware()`。
3. `LvglConfig` 扩为 `{ version, options, dirs }`；生成时写 `lv_conf.h`，`copyMiddleware` 只复制 `dirs` 中的目录；生成动作统一在代码生成界面执行。
4. 目录可用性由设备能力驱动（F1 无 DMA2D、F4 有；桌面驱动默认排除）。
