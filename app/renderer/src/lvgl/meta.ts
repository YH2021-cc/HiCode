import type { LvglOptionValue } from '../../../shared/types';
import type { LvglPropMeta } from './catalog';

/** 每张参数卡的中文说明（悬停卡片标题时显示）。 */
export const CARD_DESC: Record<string, string> = {
  '颜色与像素格式': '像素格式必须与显示驱动输出一致；色深决定帧缓冲大小与是否支持透明。',
  '内存池': 'LVGL 内置堆：控件、图片解码与绘制临时缓冲都从这里分配，过小会分配失败。',
  '内存函数与标准库': '内存、字符串与格式化函数的来源；接入 RTOS 时通常改为系统实现。',
  '操作系统与时基': '时基来源与操作系统适配；FreeRTOS 工程推荐使用 HAL_GetTick 或任务通知。',
  '内核对象': '对象 ID、样式缓存、坐标范围等内核级行为开关。',
  '其他选项': '未归入其它分组的版本级选项，保留完整以对齐 lv_conf.h。',
  '刷新与时序': '刷新周期决定帧率与 CPU 占用；旋转缓冲只在软件旋转屏幕时使用。',
  '绘制缓冲与图层': '图层缓冲用于透明度与变换合成，过大浪费 RAM，过小会回退到慢速渲染。',
  '软件渲染 (SW)': '没有 GPU / DMA2D 的 MCU 必须保留；支持的像素格式可按屏幕裁剪。',
  'STM32 DMA2D': 'STM32 Chrom-ART 硬件加速，仅带 DMA2D 外设的芯片（F4/F7/H7 等）可用。',
  'VG-Lite (NXP)': 'NXP i.MX RT 系列 GPU，ST MCU 不可用。',
  'NXP PXP': 'NXP i.MX RT 的 PXP 2D 加速器，ST MCU 不可用。',
  '瑞萨 G2D': '瑞萨 G2D / DAVE2D 平台加速器。',
  'Arm-2D': 'Cortex-M 通用 2D 加速库，按芯片与编译器支持开启。',
  'EVE (FT81x)': 'Bridgetek EVE 显示控制器绘制后端。',
  'NEMA GFX (NXP)': 'NXP NemaGFX 图形库，ST MCU 不可用。',
  'PPA (ESP32-P4)': 'ESP32-P4 像素处理加速器。',
  'OpenGL / SDL': '桌面或带 GPU 平台的渲染后端，MCU 工程通常关闭。',
  '矢量图形与矩阵': '矢量路径与 3D 变换能力，开启后 Flash 占用明显增加。',
  '渐变、阴影与缓存': '缓存能提升绘制速度，但每一项都会占用固定 RAM。',
  '显示参数': '刷新周期、DPI 与分辨率上限，需与实际屏幕一致。',
  '输入设备': '触摸与编码器输入的手势、拖动与长按参数。',
  '手势识别': '识别滑动、捏合与旋转等触摸手势。',
  '基础控件': '最常用的基础控件，关闭不用的可以明显减少 Flash 占用。',
  '容器与多页': '容器与多页面控件，用于组织界面结构。',
  '数据展示控件': '图表、仪表、表格等数据展示类控件。',
  '文本输入控件': '键盘、文本框、下拉框等输入类控件。',
  '控件行为': '控件的默认值与交互行为，不影响控件是否存在。',
  '主题': '主题决定控件默认外观；默认主题功能最全，也最占 Flash。',
  '布局': 'Flex 与 Grid 布局引擎，现代自适应界面依赖它们。',
  '样式与动画': '样式特效与动画能力，关闭可减少 Flash 与 CPU 占用。',
  '其他组件': '分组、截图、图片字体等辅助组件。',
  '内置字体': '内置点阵字体按字号单独占用 Flash，只开用到的字号。',
  '自定义字体与渲染': '自定义字体声明、压缩字体与 FreeType / Tiny TTF 等渲染方式。',
  '文本编码与断行': '文本编码必须与源文件一致；断行规则影响中英文混排效果。',
  '图片格式与解码': '图片解码器按需开启；每个解码器都会增加 Flash 占用。',
  '图片缓存': '缓存解码后的图片，减少重复解码与 IO。',
  '图形与动画': '矢量、Lottie、SVG 等第三方图形库，功能强但体积大。',
  '图像编解码': 'PNG / JPEG / GIF 等解码库与压缩库。',
  '其他库': '二维码、条形码、XML 等可选组件。',
  '显示屏控制器': '屏幕控制芯片驱动；需与硬件实际使用的屏幕模组匹配。',
  'Linux / 桌面平台': 'Linux、SDL、X11、Wayland 等平台驱动，MCU 工程不适用。',
  '其他平台': 'NuttX、QNX、UEFI、GLFW 与其他厂商平台适配。',
  '文件系统接口': 'LVGL 文件系统后端；每个后端占用一个盘符。',
  '盘符与缓存': '盘符、根路径与读写缓存大小，路径前缀需与代码一致。',
  '文件浏览器': '文件浏览器控件的路径长度与快捷访问栏。',
  '日志': '日志级别与各模块 TRACE 开关；量产固件建议关闭。',
  '断言': '参数与内部状态检查，开发阶段开启可尽早发现 bug。',
  '性能与内存监视': '在屏幕上叠加 FPS、CPU 占用与内存使用情况。',
  'Profiler 性能分析': '记录各模块耗时并输出到主机分析工具。',
  '调试输出': '刷新区域、图层与对象检查等调试显示。',
  '测试工具': '单元测试与随机点击压力测试。',
};

/** 数字项的显示单位；不是单位换算，只影响界面展示。 */
export const NUM_SCALE: Record<string, { scale: number; unit: string }> = {
  LV_MEM_SIZE: { scale: 1024, unit: 'KB' },
  LV_LAYER_SIMPLE_BUF_SIZE: { scale: 1024, unit: 'KB' },
  LV_DRAW_LAYER_SIMPLE_BUF_SIZE: { scale: 1024, unit: 'KB' },
  LV_DISP_ROT_MAX_BUF: { scale: 1024, unit: 'KB' },
  LV_GPU_SDL_LRU_SIZE: { scale: 1024 * 1024, unit: 'MB' },
};

export function unitOf(name: string): string {
  if (/(_WIDTH|_HEIGHT)$/.test(name)) return 'px';
  if (/(_PERIOD|_SHOW_TIME|_REP_TIME|_TIME)$/.test(name)) return 'ms';
  if (/_DPI(_DEF)?$/.test(name)) return 'dpi';
  if (/_PRIO$/.test(name)) return '级';
  if (/_PCT$|_PERCENT$/.test(name)) return '%';
  if (/CIRCLE_CACHE_SIZE$/.test(name)) return '个';
  if (/(_CACHE_DEF_SIZE|_CACHE_CNT|_HEADER_CACHE_DEF_CNT|_CNT|_COUNT|_NUM|_MAX|_MIN|_LEN|_DEPTH|_PAGES|_STOPS|_PRIORITIES)$/.test(name)) return '个';
  if (/(_ALIGN|_MEM_SIZE|_BUF_SIZE|_BUFFER_SIZE|_MAX_BUF|_CACHE_SIZE|_STACK_SIZE|_MAX_MEMORY|_BUF)$/.test(name)) return 'B';
  return '';
}

const COLOR_LABEL: Record<string, string> = {
  '1': '1 bit',
  '8': '8 bit RGB332',
  '16': '16 bit RGB565',
  '24': '24 bit RGB888',
  '32': '32 bit ARGB8888',
};

export function enumLabel(name: string, value: LvglOptionValue): string {
  const raw = String(value);
  if (name === 'LV_COLOR_DEPTH') return COLOR_LABEL[raw] ?? raw;
  if (/^LV_COLOR_FORMAT_/.test(raw)) return raw.replace('LV_COLOR_FORMAT_', '');
  if (name === 'LV_LOG_LEVEL') return raw.replace('LV_LOG_LEVEL_', '');
  if (name === 'LV_TXT_ENC') return raw.replace('LV_TXT_ENC_', '');
  if (name === 'LV_USE_OS') return raw.replace('LV_OS_', '');
  if (/^LV_USE_STDLIB_/.test(name)) return raw.replace('LV_STDLIB_', '');
  if (name === 'LV_FONT_DEFAULT') return raw.replace('LV_FONT_DEFAULT_', '').replace('&lv_font_', '').toUpperCase();
  if (/^LV_ALIGN_/.test(raw)) return raw.replace('LV_ALIGN_', '');
  if (/^LV_(BASE|BIDI)_DIR_/.test(raw)) return raw.replace(/^LV_(BASE|BIDI)_DIR_/, '');
  if (/^LV_DRAW_SW_ASM_/.test(raw)) return raw.replace('LV_DRAW_SW_ASM_', '');
  if (/^LV_VG_LITE_GPU_/.test(raw)) return raw.replace('LV_VG_LITE_GPU_', '');
  if (/^LV_NEMA_(LIB|HAL)_/.test(raw)) return raw.replace(/^LV_NEMA_(LIB|HAL)_/, '');
  if (/^LV_NANOVG_BACKEND_/.test(raw)) return raw.replace('LV_NANOVG_BACKEND_', '');
  if (/^LV_LINUX_DRM_BACKEND_/.test(raw)) return raw.replace('LV_LINUX_DRM_BACKEND_', '');
  if (/^LV_SDL_BACKEND_/.test(raw)) return raw.replace('LV_SDL_BACKEND_', '');
  if (/^LV_SDL_MOUSEWHEEL_MODE_/.test(raw)) return raw.replace('LV_SDL_MOUSEWHEEL_MODE_', '');
  if (/^LV_CHECK_ARG_LOG_MODE_/.test(raw)) return raw.replace('LV_CHECK_ARG_LOG_MODE_', '');
  if (/RENDER_MODE$/.test(name)) return raw.replace('LV_DISPLAY_RENDER_MODE_', '');
  return raw.replace(/^LV_[A-Z0-9]+_/, '');
}

/** 子项依赖：父项不满足时灰显但保留在页面上。 */
interface Dependency {
  parent: string;
  child: RegExp;
  mode?: 'on' | 'off' | 'enum';
  value?: string;
}

const DEPENDENCIES: Dependency[] = [
  { parent: 'LV_USE_LOG', child: /^LV_LOG_/ },
  { parent: 'LV_TICK_CUSTOM', child: /^LV_TICK_CUSTOM_/ },
  { parent: 'LV_USE_PERF_MONITOR', child: /^LV_USE_PERF_MONITOR_/ },
  { parent: 'LV_USE_MEM_MONITOR', child: /^LV_USE_MEM_MONITOR_/ },
  { parent: 'LV_USE_SYSMON', child: /^LV_USE_(PERF|MEM)_MONITOR$/ },
  { parent: 'LV_USE_PROFILER', child: /^LV_PROFILER_|^LV_USE_PROFILER_/ },
  { parent: 'LV_USE_PROFILER_BUILTIN', child: /^LV_PROFILER_BUILTIN_/ },
  { parent: 'LV_USE_ASSERT', child: /^LV_USE_ASSERT_/ },
  { parent: 'LV_USE_DRAW_SW', child: /^LV_DRAW_SW_/ },
  { parent: 'LV_USE_DRAW_DMA2D', child: /^LV_DRAW_DMA2D_/ },
  { parent: 'LV_USE_GPU_STM32_DMA2D', child: /^LV_GPU_DMA2D_/ },
  { parent: 'LV_USE_GPU_SWM341_DMA2D', child: /^LV_GPU_SWM341_DMA2D_/ },
  { parent: 'LV_USE_GPU_RA6M3_G2D', child: /^LV_GPU_RA6M3_/ },
  { parent: 'LV_USE_GPU_NXP_PXP', child: /^LV_USE_GPU_NXP_PXP_AUTO_INIT$/ },
  { parent: 'LV_USE_DRAW_VG_LITE', child: /^LV_VG_LITE_/ },
  { parent: 'LV_USE_DRAW_VGLITE', child: /^LV_VG_LITE_/ },
  { parent: 'LV_USE_PXP', child: /^LV_USE_PXP_/ },
  { parent: 'LV_USE_G2D', child: /^LV_USE_G2D_|^LV_G2D_/ },
  { parent: 'LV_USE_NEMA_GFX', child: /^LV_NEMA_/ },
  { parent: 'LV_USE_PPA', child: /^LV_USE_PPA_|^LV_PPA_/ },
  { parent: 'LV_USE_THEME_DEFAULT', child: /^LV_THEME_DEFAULT_/ },
  { parent: 'LV_USE_CALENDAR', child: /^LV_USE_CALENDAR_|^LV_CALENDAR_/ },
  { parent: 'LV_USE_IME_PINYIN', child: /^LV_IME_PINYIN_/ },
  { parent: 'LV_USE_SPAN', child: /^LV_SPAN_/ },
  { parent: 'LV_USE_LZ4', child: /^LV_USE_LZ4_/ },
  { parent: 'LV_USE_THORVG', child: /^LV_USE_THORVG_/ },
  { parent: 'LV_USE_FREETYPE', child: /^LV_FREETYPE_/ },
  { parent: 'LV_USE_TINY_TTF', child: /^LV_TINY_TTF_/ },
  { parent: 'LV_USE_USER_DATA_FREE', child: /^LV_USER_DATA_FREE/ },
  { parent: 'LV_MEM_CUSTOM', mode: 'off', child: /^LV_MEM_(SIZE|ADR|ATTR|AUTO_DEFRAG|POOL)/ },
  { parent: 'LV_MEM_CUSTOM', mode: 'on', child: /^LV_MEM_CUSTOM_(INCLUDE|ALLOC|FREE|REALLOC|GET_SIZE)$/ },
  { parent: 'LV_USE_OS', mode: 'enum', value: 'LV_OS_FREERTOS', child: /^LV_USE_FREERTOS_TASK_NOTIFY$/ },
  { parent: 'LV_USE_OS', mode: 'enum', value: 'LV_OS_CUSTOM', child: /^LV_OS_CUSTOM_INCLUDE$/ },
];

export function dependencyReason(
  prop: LvglPropMeta,
  values: Record<string, LvglOptionValue>,
): string | null {
  for (const dep of DEPENDENCIES) {
    if (dep.parent === prop.n || !dep.child.test(prop.n)) continue;
    const parentValue = values[dep.parent];
    if (parentValue === undefined) continue;
    if (dep.mode === 'off') {
      if (parentValue !== false) return `关闭 ${dep.parent} 后才能配置`;
      continue;
    }
    if (dep.mode === 'enum') {
      if (parentValue !== dep.value) return `需将 ${dep.parent} 设为 ${dep.value}`;
      continue;
    }
    if (parentValue !== true) return `需先开启 ${dep.parent}`;
  }
  const fsMatch = prop.n.match(/^LV_FS_([A-Z0-9_]+)_(LETTER|PATH|CACHE_SIZE)$/);
  if (fsMatch) {
    const parent = `LV_USE_FS_${fsMatch[1]}`;
    if (values[parent] !== undefined && values[parent] !== true) return `需先开启 ${parent}`;
  }
  return null;
}

/** 目标芯片能力判断：F1/F0 无 DMA2D，非 ST 平台的加速器一律不可用。 */
export function hardwareReason(prop: LvglPropMeta, family: string): string | null {
  const fam = family.toUpperCase();
  if (prop.s === 'host') return '仅桌面 / Linux 目标可用';
  if (prop.s === 'vendor') {
    if (/DMA2D/.test(prop.n)) {
      const hasDma2d = /STM32F4|STM32F7|STM32H7|STM32L4|STM32G4|STM32U5/.test(fam);
      return hasDma2d ? null : '当前芯片没有 DMA2D 硬件加速';
    }
    return '当前芯片没有该硬件加速器';
  }
  return null;
}
