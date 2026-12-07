import fs from 'node:fs';
import path from 'node:path';

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\//, ''));
const refDir = path.join(here, '..', '_ref');
const outFile = path.join(here, '..', 'model.js');

const VERSIONS = ['v7.11.0', 'v8.4.0', 'v9.3.0', 'v9.4.0', 'v9.5.0', 'v9.6.0'];
const INSTALLED = ['v8.4.0', 'v9.6.0'];

/* ------------------------------------------------------------------ pages */
const PAGES = [
  { id: 'basic', name: '基础与内存', group: '基础', desc: '颜色格式、内存池、标准库与时基。这些是 LVGL 启动前必须确定的基础参数。' },
  { id: 'render', name: '渲染与绘制', group: '基础', desc: '刷新时序、绘制缓冲、软件渲染与硬件加速后端。决定画面流畅度和 RAM 占用。' },
  { id: 'display', name: '显示与输入', group: '界面', desc: '显示刷新周期、触摸/编码器输入参数与手势识别。' },
  { id: 'widgets', name: '控件', group: '界面', desc: '按需裁剪控件，关闭不用的控件可以显著减少 Flash 占用。' },
  { id: 'theme', name: '布局与主题', group: '界面', desc: '主题配色、字体绑定、Flex/Grid 布局与过渡动画。' },
  { id: 'fontimg', name: '字体·文本·图片', group: '界面', desc: '内置字体、文本编码与断行规则、图片格式与解码器缓存。' },
  { id: 'libs', name: '第三方库', group: '扩展', desc: '矢量图形、动画、PNG/JPEG 解码等可选库，开启后需要额外的源码目录。' },
  { id: 'drivers', name: '驱动与平台', group: '扩展', desc: '显示屏控制器与操作系统平台驱动。MCU 工程通常只保留与板级外设匹配的驱动。' },
  { id: 'fs', name: '文件系统', group: '扩展', desc: 'LVGL 文件系统接口：盘符、缓存与后端驱动（FatFs / POSIX / MEMFS ...）。所有后端默认关闭，按需开启。' },
  { id: 'debug', name: '日志与调试', group: '工程', desc: '日志级别、断言、性能与内存监视、Profiler。量产固件建议只保留必要项。' },
  { id: 'dirs', name: '工程目录', group: '工程', desc: '选择要从中间件包复制到工程的目录，只生成勾选的部分。', special: true },
];

/* ------------------------------------------------------------- card rules */
import { CARDS } from './rules.mjs';

/* ---------------------------------------------------------------- widgets */
const WIDGETS = {
  ARC: ['圆弧', '绘制圆弧、环形进度，可设置起止角度、旋转与渐变。'],
  ARCLABEL: ['弧形标签', '文字沿圆弧排布，适合仪表盘刻度标签。'],
  BAR: ['进度条', '横向或纵向进度指示，可显示数值与动画。'],
  BTN: ['按钮', '基础点击控件，支持按下、选中与长按状态。'],
  BUTTON: ['按钮', '基础点击控件，支持按下、选中与长按状态。'],
  BTNMATRIX: ['按钮矩阵', '按行列排布的一组按钮，可做成键盘或菜单。'],
  BUTTONMATRIX: ['按钮矩阵', '按行列排布的一组按钮，可做成键盘或菜单。'],
  CALENDAR: ['日历', '月历视图，可高亮日期并选择年月日。'],
  CANVAS: ['画布', '可逐像素绘制的缓冲区，用于自定义图形。'],
  CHART: ['图表', '折线/柱状图，支持坐标轴、刻度与多条数据序列。'],
  CHECKBOX: ['复选框', '带文本标签的勾选控件。'],
  COLORWHEEL: ['色轮', '环形取色器，用于选择色相与饱和度。'],
  CONT: ['容器', '无样式的通用容器，用于分组和布局。'],
  CONTAINER: ['容器', '无样式的通用容器，用于分组和布局。'],
  CPICKER: ['颜色选择器', '色盘 + 亮度滑条，选择 RGB 颜色。'],
  DROPDOWN: ['下拉框', '点击展开的选项列表。'],
  GAUGE: ['仪表', '带指针与刻度的仪表盘，可配置多个指针。'],
  IMG: ['图片', '显示图片，支持旋转、缩放与色键。'],
  IMAGE: ['图片', '显示图片，支持旋转、缩放与色键。'],
  IMGBTN: ['图片按钮', '图片按钮，可分别为松开/按下/选中设置图片。'],
  IMAGEBUTTON: ['图片按钮', '图片按钮，可分别为松开/按下/选中设置图片。'],
  KEYBOARD: ['键盘', '屏幕软键盘，配合文本输入框使用。'],
  LABEL: ['标签', '文本标签，支持换行、长文本滚动与重新着色。'],
  LED: ['LED', '指示灯的亮/灭与亮度控件。'],
  LINE: ['线条', '绘制直线，可设置端点样式。'],
  LIST: ['列表', '带标题的纵向列表容器，可自动换页。'],
  LINEMETER: ['线型仪表', '以圆弧刻度显示进度的仪表。'],
  METER: ['仪表', '带刻度、指针与弧区的仪表盘。'],
  MENU: ['菜单', '多级菜单容器，可左右滑动切换页面。'],
  MSGBOX: ['消息框', '带标题、正文和按钮的弹窗。'],
  OBJMASK: ['遮罩', '对象遮罩，用于裁剪或蒙版效果（v7/v8）。'],
  PAGE: ['页面', '可滚动页面，用于长内容。'],
  SPINNER: ['加载动画', '旋转的加载指示器。'],
  ROLLER: ['滚轮', '滚动选择器，适合选择固定选项。'],
  SLIDER: ['滑块', '在给定范围内拖动选择数值。'],
  SPAN: ['富文本', '可混排不同颜色、字体与图片的文本。'],
  SPANGROUP: ['富文本组', '可混排不同颜色、字体与图片的文本组。'],
  SPINBOX: ['数字调节框', '带加减按钮的数值输入框。'],
  SWITCH: ['开关', '两态开关控件。'],
  TEXTAREA: ['文本框', '可编辑文本输入区，支持光标、选择与键盘。'],
  TABLE: ['表格', '按行列显示单元格文本。'],
  TABVIEW: ['标签页', '带标签按钮的多页容器。'],
  TILEVIEW: ['平铺视图', '可上下左右滑动切换的平铺页面。'],
  WIN: ['窗口', '带标题栏和按钮的窗口容器。'],
  SCALE: ['刻度尺', '独立刻度尺控件，可标注刻度文本。'],
  ANIMIMG: ['动画图片', '按帧播放图片序列。'],
  ARCLABEL: ['弧形标签', '文字沿圆弧排布。'],
};

/* ------------------------------------------------------------------- tips */
const TIPS = {
  LV_COLOR_DEPTH: '像素颜色深度：16 位为 RGB565（2 字节/像素，MCU 最常用）；32 位为 ARGB8888（支持透明度，RAM 占用翻倍）；v7/v8 还支持 1 位与 8 位（RGB332）以节省 RAM。',
  LV_COLOR_FORMAT_DEFAULT: '默认颜色格式（v9 取代 LV_COLOR_DEPTH）：决定帧缓冲与图片采样的像素格式，需与显示驱动的输出格式一致。',
  LV_COLOR_16_SWAP: '交换 RGB565 的两个字节。显示接口为 8 位 SPI 时通常需要开启，否则颜色会明显偏差。',
  LV_COLOR_SCREEN_TRANSP: '允许在透明背景下绘制，透明度（opa）与变换（transform）样式依赖它；UI 叠加在视频/OSD 之上时需开启。',
  LV_COLOR_MIX_ROUND_OFS: '颜色混合的四舍五入偏移：0 向下取整，128 四舍五入，255 向上取整。GPU 混合结果与软件渲染不一致时可调整。',
  LV_COLOR_CHROMA_KEY: '色键：图片中被设置为该颜色的像素会被视为透明而不绘制。',
  LV_COLOR_TRANSP: '透明色（v7）：图片中该颜色的像素不绘制。',
  LV_MEM_CUSTOM: '使用外部的 malloc/free 替代 LVGL 内置内存池。接入 FreeRTOS 时通常开启并映射到 pvPortMalloc。',
  LV_MEM_SIZE: 'LVGL 内置内存池大小（字节）。控件、图片解码、绘制缓冲都从这里分配；过小会在日志中报分配失败。',
  LV_MEM_ADR: '指定内存池的固定地址（可为外部 SRAM），0 表示由编译器在片内 RAM 中分配数组。',
  LV_MEM_CUSTOM_INCLUDE: '自定义 malloc 需要的头文件，例如 <stdlib.h>。',
  LV_MEM_CUSTOM_ALLOC: '自定义分配函数名，例如 malloc 或 pvPortMalloc。',
  LV_MEM_CUSTOM_FREE: '自定义释放函数名，例如 free 或 vPortFree。',
  LV_MEM_CUSTOM_REALLOC: '自定义扩容函数名，例如 realloc。',
  LV_MEM_BUF_MAX_NUM: '渲染与内部处理使用的中间缓冲区数量。数量不足时日志会报 "couldn\'t allocate memory"。',
  LV_MEM_POOL_EXPAND_SIZE: '内存池每次向系统申请扩展的字节数（v9 内存增长模式）。',
  LV_MEMCPY_MEMSET_STD: '使用标准库的 memcpy/memset 替代 LVGL 自带实现，通常更快但会多占一点 Flash。',
  LV_DISP_DEF_REFR_PERIOD: '显示刷新周期（毫秒）：LVGL 每隔该时间处理一次重绘区域，数值越小越流畅、CPU 占用越高。',
  LV_DEF_REFR_PERIOD: '默认刷新周期（毫秒，v9 名称）：LVGL 每隔该时间处理一次重绘区域，30ms 约等于 33 FPS。',
  LV_INDEV_DEF_READ_PERIOD: '输入设备扫描周期（毫秒）：每隔该时间读取触摸/按键状态。',
  LV_TICK_CUSTOM: '使用自定义毫秒时基（如 HAL_GetTick），开启后无需手动调用 lv_tick_inc。',
  LV_TICK_CUSTOM_INCLUDE: '自定义时基需要的头文件，例如 "Arduino.h" 或 "stm32f1xx_hal.h"。',
  LV_TICK_CUSTOM_SYS_TIME_EXPR: '返回当前毫秒数的表达式，例如 HAL_GetTick()。',
  LV_DPI_DEF: '默认 DPI（每英寸像素数）：影响控件的默认尺寸、内边距和字体大小，按屏幕实际 PPI 填写。',
  LV_DPI: '默认 DPI（v7 名称），用于计算控件默认尺寸与间距。',
  LV_HOR_RES_MAX: '屏幕最大水平分辨率（v7）：决定静态缓冲区尺寸，需不小于实际屏幕宽度。',
  LV_VER_RES_MAX: '屏幕最大垂直分辨率（v7）：决定静态缓冲区尺寸，需不小于实际屏幕高度。',
  LV_DISP_ROT_MAX_BUF: '屏幕旋转时临时缓冲区的最大字节数，只在软件旋转时使用。',
  LV_MEM_ATTR: '把内存池放到指定 RAM 段（如外部 SRAM 或 DTCM）的属性宏，留空表示使用默认段。',
  LV_MEM_AUTO_DEFRAG: '内存碎片自动整理：每次分配/释放后合并相邻空闲块，速度略慢但长时间运行更稳。',
  LV_MEM_CUSTOM_GET_SIZE: '自定义 lv_mem_get_size 的实现（返回已用内存），用于内存监视器统计。',
  LV_USER_DATA_FREE: '释放用户数据时调用的函数名，配合 LV_USE_USER_DATA_FREE 使用。',
  LV_USER_DATA_FREE_INCLUDE: '用户数据释放函数需要的头文件。',
  LV_SPRINTF_DISABLE_FLOAT: '禁用 sprintf 的浮点格式化，可减少 Flash 占用（v7 名称）。',
  LV_DRAW_COMPLEX: '复杂绘制引擎总开关：阴影、渐变、圆角、圆弧、图像变换与遮罩都依赖它，关闭可节省约 20KB Flash。',
  LV_DRAW_SW_COMPLEX: '软件渲染的复杂绘制开关（v9）：控制阴影、渐变、圆角、变换等高级效果。',
  LV_ANTIALIAS: '抗锯齿（v7）：开启后圆弧、圆角、线条边缘更平滑，代价是少量运算。',
  LV_SHADOW_CACHE_SIZE: '阴影缓存的最大尺寸（像素）：按 shadow_width + radius 缓存，缓存开销约为该值的平方。',
  LV_DRAW_SW_SHADOW_CACHE_SIZE: '软件渲染阴影缓存的最大尺寸（v9），0 表示不缓存。',
  LV_CIRCLE_CACHE_SIZE: '缓存 1/4 圆弧数据以加速抗锯齿圆弧绘制，数值为缓存条目数。',
  LV_DRAW_SW_CIRCLE_CACHE_SIZE: '软件渲染圆弧缓存条目数（v9），0 表示关闭。',
  LV_LAYER_SIMPLE_BUF_SIZE: '简单图层缓冲区大小：控件设置了整体透明度或混合模式时需要离屏合成。',
  LV_LAYER_SIMPLE_FALLBACK_BUF_SIZE: '图层缓冲区不足时的回退缓冲大小，回退渲染会更慢。',
  LV_DRAW_LAYER_SIMPLE_BUF_SIZE: '简单图层缓冲区大小（v9）：style_opa 小于 255 或非 NORMAL 混合模式的控件会分块缓冲。',
  LV_DRAW_LAYER_MAX_MEMORY: '简单图层与变换图层合计的内存上限，0 表示不限制。',
  LV_DRAW_BUF_ALIGN: '绘制缓冲区的地址对齐字节数，通常等于缓存行或 DMA 对齐要求。',
  LV_DRAW_BUF_STRIDE_ALIGN: '绘制缓冲区每行跨度的对齐要求（字节），DMA2D 等硬件通常要求 4 字节以上。',
  LV_DRAW_SW_DRAW_UNIT_CNT: '软件渲染线程数（v9）：大于 1 时多线程并行绘制，需要操作系统支持。',
  LV_DRAW_SW_ASM_CUSTOM_INCLUDE: '自定义软件渲染汇编优化所需的头文件。',
  LV_DRAW_SW_I1_LUM_THRESHOLD: '1 位（I1）图像转换为亮度时的阈值，影响单色图片显示。',
  LV_USE_DRAW_SW: '软件渲染后端（v9）。没有 GPU/DMA2D 的 MCU 必须保留，通常勾选。',
  LV_USE_DRAW_SW_ASM: '启用针对当前 MCU 的汇编优化（如 Helium/NEON），需要编译器与内核支持。',
  LV_USE_DRAW_SW_COMPLEX_GRADIENTS: '软件渲染的复杂多段渐变支持，会额外占用 Flash。',
  LV_USE_DRAW_DMA2D: 'STM32 DMA2D（Chrom-ART）硬件加速：整块填充、格式转换、图像混合。F1/F0 系列没有该外设。',
  LV_USE_DRAW_DMA2D_INTERRUPT: 'DMA2D 使用中断方式完成传输，可与 CPU 并行，需要配置中断向量。',
  LV_DRAW_DMA2D_HAL_INCLUDE: 'DMA2D 驱动需要的 HAL 头文件，例如 "stm32f4xx_hal.h"。',
  LV_USE_GPU_STM32_DMA2D: 'STM32 DMA2D（Chrom-ART）GPU 加速（v8 名称）。F1/F0 系列没有该外设。',
  LV_GPU_DMA2D_CMSIS_INCLUDE: 'DMA2D GPU 依赖的 CMSIS 头文件路径，需与所用芯片系列匹配。',
  LV_USE_DRAW_VG_LITE: 'VG-Lite 硬件 GPU 后端（v9），用于 NXP i.MX RT 等带 VG-Lite 的芯片。',
  LV_USE_DRAW_VGLITE: 'VG-Lite 硬件 GPU 后端（v9）旧名称。',
  LV_USE_GPU_NXP_VG_LITE: 'NXP VG-Lite GPU（v8 名称），仅 i.MX RT 系列可用。',
  LV_USE_GPU_NXP_PXP: 'NXP PXP 2D 加速（v8），仅 i.MX RT 系列可用。',
  LV_USE_GPU_ARM2D: 'Arm-2D 加速库，适配 Cortex-M 的通用 2D 加速指令。',
  LV_USE_DRAW_ARM2D_SYNC: 'Arm-2D 同步渲染模式，等待加速任务完成后才继续。',
  LV_USE_DRAW_PXP: 'NXP PXP 绘制后端（v9）。',
  LV_USE_DRAW_G2D: '瑞萨 G2D 绘制后端（v9）。',
  LV_USE_DRAW_DAVE2D: '瑞萨 DAVE2D 绘制后端（v9）。',
  LV_USE_DRAW_EVE: 'FT81x/BT815/BT816 显示控制器绘制后端（v9）。',
  LV_DRAW_EVE_EVE_GENERATION: 'EVE 芯片代号：2 = FT81x，3 = BT815/BT816。需与实际屏幕控制芯片一致。',
  LV_DRAW_EVE_WRITE_BUFFER_SIZE: 'EVE 命令写缓冲区大小（字节）。',
  LV_USE_DRAW_NANOVG: 'NanoVG 矢量绘制后端（v9）。',
  LV_USE_DRAW_SDL: 'SDL 绘制后端（v9），仅桌面模拟器使用。',
  LV_USE_DRAW_OPENGLES: 'OpenGL ES 绘制后端（v9），需带 GPU 的 Linux/桌面平台。',
  LV_USE_OPENGLES: 'OpenGL ES 图形加速（v8），仅带 GPU 的 Linux/桌面平台。',
  LV_USE_OPENGLES_DEBUG: 'OpenGL ES 调试输出，会显著增加日志量。',
  LV_USE_VECTOR_GRAPHIC: '矢量图形 API（路径、描边、填充），SVG 与矢量图标依赖它。',
  LV_USE_MATRIX: '矩阵变换支持：用于 3D 变换、透视与旋转矩阵。',
  LV_USE_THORVG: 'ThorVG 矢量渲染库总开关，提供 SVG 与 Lottie 的高质量渲染。',
  LV_USE_THORVG_INTERNAL: '使用 LVGL 内置的 ThorVG 源码（无需外部库，占用更多 Flash）。',
  LV_USE_THORVG_EXTERNAL: '链接外部编译好的 ThorVG 库，可减小固件体积。',
  LV_USE_SVG: 'SVG 矢量图支持，需要 ThorVG 或矢量图形后端。',
  LV_USE_SVG_ANIMATION: 'SVG 动画（SMIL）支持，额外占用 Flash 与解析时间。',
  LV_USE_SVG_DEBUG: 'SVG 解析调试输出。',
  LV_USE_LOTTIE: 'Lottie 动画支持（基于 ThorVG），适合加载 After Effects 导出的动画。',
  LV_USE_RLOTTIE: 'RLottie 动画库后端（旧方案）。',
  LV_USE_GLTF: 'glTF 3D 模型加载与渲染。',
  LV_USE_3DTEXTURE: '3D 纹理支持，配合矩阵变换使用。',
  LV_USE_BLEND_MODES: '高级混合模式（叠加、正片叠底等），需要复杂绘制引擎。',
  LV_DITHER_GRADIENT: '渐变抖动：用有限色深模拟平滑渐变，适合 16 位屏。',
  LV_DITHER_ERROR_DIFFUSION: '误差扩散抖动：画质更好但计算量更大。',
  LV_GRADIENT_MAX_STOPS: '单个渐变允许的色标数量，增加可用更多颜色的渐变，同时增加 RAM。',
  LV_GRAD_CACHE_DEF_SIZE: '渐变缓冲区缓存字节数，0 表示不缓存。',
  LV_IMG_CACHE_DEF_SIZE: '图片缓存条目数：把解码后的图片留在 RAM 中避免重复解码，0 表示不缓存。',
  LV_IMAGE_HEADER_CACHE_DEF_CNT: '图片头缓存条目数（v9），缓存图片尺寸等信息。',
  LV_CACHE_DEF_SIZE: '通用缓存条目数（v9）。',
  LV_USE_LOG: '日志总开关。开启后可输出 LVGL 内部错误与警告，量产固件通常关闭。',
  LV_LOG_LEVEL: '日志级别：TRACE < INFO < WARN < ERROR < USER < NONE，只输出不低于该级别的日志。',
  LV_LOG_PRINTF: '使用 printf 输出日志；关闭时需注册回调 lv_log_register_print_cb。',
  LV_LOG_USE_FILE_LINE: '日志中附带源文件名与行号，便于定位，但增加 Flash 占用。',
  LV_LOG_USE_TIMESTAMP: '日志中附带时间戳（毫秒）。',
  LV_LOG_TRACE_MEM: '开启内存分配/释放的 TRACE 日志，输出量很大，仅调试内存问题时使用。',
  LV_LOG_TRACE_TIMER: '开启定时器相关 TRACE 日志。',
  LV_LOG_TRACE_INDEV: '开启输入设备相关 TRACE 日志。',
  LV_LOG_TRACE_DISP_REFR: '开启显示刷新相关 TRACE 日志。',
  LV_LOG_TRACE_EVENT: '开启事件分发相关 TRACE 日志。',
  LV_LOG_TRACE_OBJ_CREATE: '开启对象创建/删除 TRACE 日志。',
  LV_LOG_TRACE_LAYOUT: '开启布局计算 TRACE 日志。',
  LV_LOG_TRACE_ANIM: '开启动画 TRACE 日志。',
  LV_LOG_TRACE_CACHE: '开启缓存相关 TRACE 日志（v9）。',
  LV_USE_ASSERT_NULL: '空指针断言：参数为 NULL 时触发断言，开发阶段建议开启。',
  LV_USE_ASSERT_MALLOC: '内存分配失败断言：lv_mem_alloc 返回 NULL 时触发断言。',
  LV_USE_ASSERT_STYLE: '样式断言：检查样式对象是否被正确初始化。',
  LV_USE_ASSERT_MEM_INTEGRITY: '内存完整性断言：检查内存池是否被越界写坏，开销较大。',
  LV_USE_ASSERT_OBJ: '对象断言：检查对象类型与有效性，适合排查野指针。',
  LV_USE_ASSERT_STR: '字符串断言：检查字符串参数合法性（v9）。',
  LV_USE_ASSERT_MEM: '内存断言（v9）：检查内存池状态。',
  LV_USE_ASSERT: '断言总开关（v9）。',
  LV_ASSERT_HANDLER_INCLUDE: '断言处理函数的头文件，例如 <stdint.h>。',
  LV_ASSERT_HANDLER: '断言触发后执行的代码，MCU 上通常是 while(1); 或 NVIC_SystemReset();',
  LV_USE_PERF_MONITOR: '性能监视器：在屏幕上叠加显示 FPS 与 CPU 占用，调试流畅度时开启。',
  LV_USE_PERF_MONITOR_POS: '性能监视器的显示位置，如 LV_ALIGN_BOTTOM_RIGHT。',
  LV_USE_PERF_MONITOR_LOG_MODE: '性能数据改用日志输出，而不是屏幕叠加。',
  LV_USE_MEM_MONITOR: '内存监视器：显示已用内存与碎片率，依赖性能监视器。',
  LV_USE_MEM_MONITOR_POS: '内存监视器的显示位置。',
  LV_USE_REFR_DEBUG: '刷新调试：用随机色块标出每次重绘的区域。',
  LV_USE_LAYER_DEBUG: '图层调试：用颜色标出简单图层/变换图层的范围。',
  LV_USE_PARALLEL_DRAW_DEBUG: '并行绘制调试：标出各绘制线程的完成顺序。',
  LV_SPRINTF_CUSTOM: '使用自定义的 (v)snprintf 实现，替代 LVGL 内置版本。',
  LV_SPRINTF_INCLUDE: '自定义 sprintf 需要的头文件，例如 <stdio.h>。',
  LV_SPRINTF_USE_FLOAT: '允许 sprintf 格式化浮点数，会增加 Flash 占用。',
  LV_USE_STDLIB_MALLOC: '内存分配来源（v9）：内置内存池 / 标准库 / 自定义 allocator。',
  LV_USE_STDLIB_STRING: '字符串函数来源（v9）：内置 / 标准库 / 自定义实现。',
  LV_USE_STDLIB_SPRINTF: '字符串格式化来源（v9）：内置 / 标准库 / 自定义实现。',
  LV_USE_USER_DATA: '为对象保留用户数据指针，便于把业务数据挂到控件上。',
  LV_USE_OBJ_NAME: '为对象保存名字字符串（v9），便于查找与调试。',
  LV_USE_OBJ_ID: '为对象分配唯一 ID（v9），可用 ID 快速查找控件。',
  LV_USE_OBJ_PROPERTY: '对象属性系统（v9），支持按名称读写属性。',
  LV_USE_OBJ_STYLE_CACHE: '样式属性查找缓存（v9）：每个对象多占 8 字节，换取更快的样式读取。',
  LV_USE_OBJ_ID_AUTO_ASSIGN: '自动为对象分配 ID（v9）。',
  LV_OBJ_STYLE_CACHE: '样式属性查找缓存（v9）：每个对象多占 8 字节，换取更快的样式读取。',
  LV_USE_FLOAT: '在控件 API 中使用浮点参数（v9），需要 FPU 或软件浮点。',
  LV_USE_LARGE_COORD: '坐标类型扩展为 32 位（v9），适用于大于 65535 像素的画布，会增加内存占用。',
  LV_USE_PRIVATE_API: '允许应用代码包含 lvgl_private.h 并访问内部结构（v9），不建议量产使用。',
  LV_USE_OS: '操作系统适配（v9）：选择 None / FreeRTOS / PThreads 等，用于线程安全与并行渲染。',
  LV_USE_FREERTOS_TASK_NOTIFY: '使用 FreeRTOS 任务通知实现 LVGL 内部事件唤醒，减少信号量开销。',
  LV_OS_CUSTOM_INCLUDE: '自定义操作系统适配层头文件（v9）。',
  LV_OS_IDLE_PERCENT_CUSTOM: '自定义空闲率统计函数（v9），用于性能监视器。',
  LV_USE_THEME_DEFAULT: '默认主题：现代化外观，占用 Flash 较多，是官方示例使用的主题。',
  LV_USE_THEME_SIMPLE: '精简主题（v9）：样式更少、Flash 占用更小。',
  LV_USE_THEME_BASIC: '基础主题（v9）：只有最基本的样式，体积最小。',
  LV_USE_THEME_MONO: '单色主题：适合 1 位黑白屏。',
  LV_USE_THEME_MATERIAL: 'Material 风格主题（v7/v8）。',
  LV_USE_THEME_TEMPLATE: '主题模板文件，仅用于自定义主题时参考。',
  LV_USE_THEME_EMPTY: '空主题，所有控件无样式，完全由用户代码绘制。',
  LV_THEME_DEFAULT_DARK: '默认主题使用深色配色。',
  LV_THEME_DEFAULT_GROW: '按下时控件放大反馈（默认主题）。',
  LV_THEME_DEFAULT_TRANSITION_TIME: '主题过渡动画时间（毫秒）。',
  LV_THEME_DEFAULT_COLOR_PRIMARY: '主题主色，用于按钮、选中态等强调元素。',
  LV_THEME_DEFAULT_COLOR_SECONDARY: '主题辅助色。',
  LV_THEME_DEFAULT_FONT_SMALL: '主题的小号字体。',
  LV_THEME_DEFAULT_FONT_NORMAL: '主题的常规字体。',
  LV_THEME_DEFAULT_FONT_SUBTITLE: '主题的副标题字体。',
  LV_THEME_DEFAULT_FONT_TITLE: '主题的标题字体。',
  LV_THEME_DEFAULT_INIT: '初始化默认主题的自定义代码。',
  LV_THEME_DEFAULT_INCLUDE: '包含默认主题的自定义头文件。',
  LV_THEME_DEFAULT_FLAG: '主题默认标志（v9）。',
  LV_USE_FLEX: 'Flex 弹性布局：按行/列排列子对象并自动换行、伸缩，类似 CSS Flexbox。',
  LV_USE_GRID: 'Grid 网格布局：按行列网格放置子对象，适合对齐的仪表界面。',
  LV_USE_ANIMATION: '动画引擎（v9），关闭后过渡、滚动等动画失效。',
  LV_USE_OUTLINE: '轮廓描边样式支持（v9）。',
  LV_USE_SHADOW: '阴影样式支持（v9）。',
  LV_USE_PATTERN: '背景图案样式支持（v9）。',
  LV_USE_OPA_SCALE: '全局透明度缩放（v9），用于整体淡入淡出。',
  LV_USE_TRANSLATION: '多语言翻译支持（v9）。',
  LV_USE_OBSERVER: '观察者机制（v9）：对象属性变化时自动通知订阅者。',
  LV_USE_FRAGMENT: 'Fragment 页面片段（v9）：自带生命周期的控件子树，类似 Android Fragment。',
  LV_USE_MSG: '消息订阅机制（v9）。',
  LV_USE_SNAPSHOT: '控件截图 API lv_snapshot_take（v8）。',
  LV_USE_XML: 'XML 描述界面加载（v9）。',
  LV_USE_IMGFONT: '把图片当作字体字形使用（图标字体方案）。',
  LV_USE_GROUP: '输入设备组：一组控件共享按键/编码器焦点，支持自动焦点导航。',
  LV_USE_GRIDNAV: '网格按键导航：用方向键在网格中移动焦点。',
  LV_USE_EVENT: '事件系统（v9 内部组件）。',
  LV_USE_OBJMASK: '对象遮罩控件（v7/v8）。',
  LV_USE_WIN: '窗口控件（v7/v8）。',
  LV_USE_WINDOWS: '窗口控件（v9）。',
  LV_USE_MSGBOX: '消息框控件。',
  LV_USE_MSG_BOX: '消息框控件。',
  LV_USE_KEYBOARD: '屏幕软键盘控件。',
  LV_USE_FONT_SUBPX: '子像素字体渲染（LCD 子像素抗锯齿），需要字体为 subpx 版本。',
  LV_FONT_SUBPX_BGR: '子像素排列为 BGR 顺序（与 RGB 相反）。',
  LV_USE_FONT_COMPRESSED: '支持压缩字体，可减少 Flash 占用。',
  LV_FONT_FMT_TXT_LARGE: '支持大于 255 个字符的大字体表，CJK 字体必须开启。',
  LV_FONT_DEFAULT: '未显式指定字体时使用的默认字体，需对应的字体开关已开启。',
  LV_FONT_CUSTOM_DECLARE: '声明自定义字体的宏，例如 LV_FONT_DECLARE(my_font_16);',
  LV_FONT_CUSTOM_INCLUDE: '自定义字体的头文件。',
  LV_USE_FONT_PLACEHOLDER: '缺字时绘制方框占位符，便于发现漏字。',
  LV_USE_FONT_MANAGER: '字体管理器（v9）：按名称动态选择字体。',
  LV_FONT_MANAGER_NAME_MAX_LEN: '字体名称最大长度。',
  LV_TXT_ENC: '文本编码：UTF-8（推荐）/ ASCII / UTF-16，需与源文件编码一致。',
  LV_TXT_BREAK_CHARS: '允许换行的断字符集合，中英文混排时可加入中文标点。',
  LV_TXT_LINE_BREAK_LONG_LEN: '超过该长度的单词允许在中间换行，避免英文长单词撑出控件。',
  LV_TXT_COLOR_CMD: '文本内重新着色命令符号（v8），例如 #ff0000 颜色文本#。',
  LV_USE_BIDI: '双向文本支持（阿拉伯语/希伯来语）。',
  LV_BIDI_BASE_DIR_DEF: '双向文本的默认基础方向。',
  LV_USE_ARABIC_PERSIAN_CHARS: '阿拉伯语/波斯语字符整形与连写。',
  LV_LABEL_LONG_TXT_HINT: '长文本滚动时缓存文本尺寸，减少重复计算。',
  LV_LABEL_TEXT_SELECTION: '允许在标签上选择文本（v9）。',
  LV_LABEL_WAIT_CHAR_COUNT: '长文本模式中绘制等待符号的字符数。',
  LV_TEXTAREA_DEF_PWD_SHOW_TIME: '密码框明文显示的持续时间（毫秒）。',
  LV_SPAN_SNIPPET_STACK_SIZE: '富文本片段栈的深度，嵌套复杂文本时需增大。',
  LV_USE_BMP: 'BMP 图片解码器。',
  LV_USE_PNG: 'PNG 图片解码器（内置 lodepng）。',
  LV_USE_LODEPNG: 'lodepng 解码库（v8 名称）。',
  LV_USE_LIBPNG: 'libpng 解码库（v9），功能更全但需要外部依赖。',
  LV_USE_SJPG: 'SJPG 解码器：JPG 转为 C 数组后直接绘制，无需完整解码，速度快但文件较大。',
  LV_USE_TJPGD: 'TJPGD 解码器：完整 JPEG 解码，支持缩放。',
  LV_USE_LIBJPEG_TURBO: 'libjpeg-turbo 解码库（v9），需要外部依赖。',
  LV_USE_LIBWEBP: 'WebP 图片解码（v9），需要外部库。',
  LV_USE_GIF: 'GIF 动画解码器。',
  LV_GIF_CACHE_DECODE_DATA: '缓存 GIF 解码结果，减少重复解码。',
  LV_GIF_MAX_WIDTH: 'GIF 允许的最大宽度。',
  LV_GIF_MAX_HEIGHT: 'GIF 允许的最大高度。',
  LV_USE_RLE: 'RLE 游程压缩图片支持。',
  LV_USE_QRCODE: '二维码生成控件。',
  LV_USE_BARCODE: '条形码生成控件。',
  LV_USE_LZ4: 'LZ4 解压支持（v9），用于压缩图片资源。',
  LV_USE_LZ4_INTERNAL: '使用内置 LZ4 实现。',
  LV_USE_LZ4_EXTERNAL: '使用外部 LZ4 库。',
  LV_USE_FREETYPE: 'FreeType 字体引擎：可直接渲染 TTF/OTF 字体文件，适合多语言与动态字号。',
  LV_FREETYPE_CACHE_SIZE: 'FreeType 字形缓存大小（字节）。',
  LV_FREETYPE_CACHE_FT_FACES: 'FreeType 缓存的字体面数量。',
  LV_FREETYPE_CACHE_FT_SIZES: 'FreeType 缓存的字号数量。',
  LV_FREETYPE_CACHE_FT_GLYPH_CNT: 'FreeType 缓存字形数量。',
  LV_USE_TINY_TTF: 'Tiny TTF：轻量 TTF 渲染，直接从字体文件生成位图。',
  LV_TINY_TTF_FILE_SUPPORT: 'Tiny TTF 支持从文件系统加载字体。',
  LV_TINY_TTF_CACHE_GLYPH_CNT: 'Tiny TTF 字形缓存数量。',
  LV_USE_FFMPEG: 'FFmpeg 视频/音频播放（仅 Linux/桌面）。',
  LV_USE_GSTREAMER: 'GStreamer 视频播放（仅 Linux/桌面）。',
  LV_USE_LIBPNG: 'libpng 图片解码（需外部库）。',
  LV_USE_TEST: 'LVGL 单元测试框架（v9），量产固件关闭。',
  LV_USE_TEST_SCREENSHOT_COMPARE: '测试用截图比对工具。',
  LV_TEST_SCREENSHOT_CREATE_REFERENCE_IMAGE: '生成截图参考图，仅用于测试。',
  LV_USE_MONKEY: 'Monkey 随机点击测试，用于稳定性压力测试。',
  LV_USE_CHECK_ARG: '参数检查（v9）：运行时校验 API 参数，开发阶段开启。',
  LV_CHECK_ARG_LOG_MODE: '参数检查失败时的输出方式。',
  LV_CHECK_ARG_ASSERT_ON_FAIL: '参数检查失败时触发断言。',
  LV_USE_DEBUG: '调试模式总开关（v9）。',
  LV_USE_CHECK_OBJ_VALIDITY: '对象有效性检查（v9），用于发现已删除对象被使用。',
  LV_USE_CHECK_OBJ_CLASSTYPE: '对象类型检查（v9）。',
  LV_USE_CHECK_OBJ_PARENT_LINK: '父子链表一致性检查（v9）。',
  LV_USE_PERF_MONITOR: '性能监视器：屏幕叠加显示 FPS 与 CPU 占用。',
  LV_BUILD_EXAMPLES: '编译 LVGL 自带示例代码，会显著增加固件体积。',
  LV_BUILD_DEMOS: '编译 LVGL 演示程序，占用大量 Flash 与 RAM，仅用于评估。',
  LV_USE_DEMO_WIDGETS: '控件演示程序（Widgets）。',
  LV_USE_DEMO_BENCHMARK: '性能基准测试程序（Benchmark）。',
  LV_USE_DEMO_STRESS: '压力测试演示（Stress）。',
  LV_USE_DEMO_MUSIC: '音乐播放器演示，需要解码库与较多资源。',
  LV_USE_DEMO_KEYPAD_AND_ENCODER: '按键与编码器演示。',
  LV_USE_DEMO_EBIKE: '电动自行车仪表演示。',
  LV_USE_DEMO_FLEX_LAYOUT: 'Flex 布局演示。',
  LV_USE_DEMO_MULTILANG: '多语言演示。',
  LV_USE_DEMO_RENDER: '渲染测试演示。',
  LV_USE_DEMO_SCROLL: '滚动性能演示。',
  LV_USE_DEMO_SMARTWATCH: '智能手表演示。',
  LV_USE_DEMO_TRANSFORM: '变换与 3D 演示。',
  LV_USE_DEMO_VECTOR_GRAPHIC: '矢量图形演示。',
  LV_USE_DEMO_GLTF: 'glTF 3D 演示。',
  LV_USE_DEMO_HIGH_RES: '高分辨率演示。',
  LV_DEMO_WIDGETS_SLIDESHOW: '演示程序自动轮播各选项卡。',
  LV_DEMO_MUSIC_LANDSCAPE: '音乐演示使用横屏布局。',
  LV_DEMO_MUSIC_LARGE: '音乐演示使用大尺寸控件。',
  LV_DEMO_MUSIC_ROUND: '音乐演示使用圆形表盘。',
  LV_DEMO_MUSIC_SQUARE: '音乐演示使用方形布局。',
  LV_DEMO_MUSIC_AUTO_PLAY: '音乐演示自动播放。',
  LV_DEMO_BENCHMARK_RGB565A8: '基准测试使用 RGB565A8 图片格式。',
  LV_DEMO_BENCHMARK_ALIGNED_FONTS: '基准测试使用对齐字体，提升测速稳定性。',
  LV_DEMO_EBIKE_PORTRAIT: '电动自行车演示使用竖屏。',
  LV_WIDGETS_HAS_DEFAULT_VALUE: '创建控件时自动填充演示用默认值（v9），量产建议关闭。',
  LV_CALENDAR_WEEK_STARTS_MONDAY: '日历以周一作为一周的第一天。',
  LV_CALENDAR_DEFAULT_DAY_NAMES: '日历的星期名称，可改为中文 ["日","一",...]。',
  LV_CALENDAR_DEFAULT_MONTH_NAMES: '日历的月份名称，可改为中文 ["一月",...]。',
  LV_USE_CALENDAR_CHINESE: '中文农历支持（v9）。',
  LV_USE_CALENDAR_HEADER_ARROW: '日历标题栏使用箭头切换月份。',
  LV_USE_CALENDAR_HEADER_DROPDOWN: '日历标题栏使用下拉框切换年月。',
  LV_ROLLER_INF_PAGES: '滚轮循环滚动时的重复页数。',
  LV_USE_IME_PINYIN: '拼音输入法组件，接入软键盘后可输入中文。',
  LV_IME_PINYIN_USE_DEFAULT_DICT: '使用内置拼音字典（占用较大 Flash）。',
  LV_IME_PINYIN_USE_K9_MODE: '启用九宫格（K9）拼音输入模式。',
  LV_IME_PINYIN_CAND_TEXT_NUM: '候选词显示数量。',
  LV_IME_PINYIN_K9_CAND_TEXT_NUM: '九宫格模式候选词数量。',
  LV_IME_PINYIN_USE_DEFAULT_DICT: '使用内置拼音字典。',
  LV_USE_GENERIC_MIPI: '通用 MIPI DCS 显示控制器驱动（v9）。',
  LV_USE_ST7735: 'ST7735 TFT 驱动（需标准 SPI 接口）。',
  LV_USE_ST7789: 'ST7789 TFT 驱动（需标准 SPI 接口）。',
  LV_USE_ST7796: 'ST7796 TFT 驱动。',
  LV_USE_ILI9341: 'ILI9341 TFT 驱动。',
  LV_USE_NV3007: 'NV3007 TFT 驱动。',
  LV_USE_TFT_ESPI: 'TFT_eSPI 库桥接驱动。',
  LV_USE_ST_LTDC: 'STM32 LTDC 显示控制器驱动（F4/F7/H7 带 LTDC）。',
  LV_ST_LTDC_USE_DMA2D_FLUSH: 'LTDC 刷新时使用 DMA2D 搬运，需要芯片带 DMA2D。',
  LV_USE_RENESAS_GLCDC: '瑞萨 GLCDC 显示控制器驱动。',
  LV_USE_NXP_ELCDIF: 'NXP eLCDIF 显示控制器驱动。',
  LV_USE_SIFLI_EPIC: '思澈 EPIC 图形加速。',
  LV_USE_LINUX_FBDEV: 'Linux Framebuffer 显示驱动（/dev/fb0），仅 Linux 目标。',
  LV_LINUX_FBDEV_BUFFER_COUNT: '帧缓冲数量：2 可双缓冲减少撕裂。',
  LV_LINUX_FBDEV_BUFFER_SIZE: '每个帧缓冲的字节数。',
  LV_LINUX_FBDEV_RENDER_MODE: '渲染模式：完整刷新 / 部分刷新 / 直接写屏。',
  LV_LINUX_FBDEV_MMAP: '使用 mmap 映射显存，避免逐帧拷贝。',
  LV_LINUX_FBDEV_VSYNC: '等待垂直同步，避免画面撕裂。',
  LV_LINUX_FBDEV_BSD: '目标系统为 BSD 时开启（设备节点路径不同）。',
  LV_USE_LINUX_DRM: 'Linux DRM/KMS 显示驱动，无需 X11/Wayland。',
  LV_LINUX_DRM_AUTO_BACKEND: '自动选择 DRM 后端。',
  LV_LINUX_DRM_BACKEND: '指定 DRM 后端（GBM / dumb buffer）。',
  LV_LINUX_DRM_GBM_BUFFERS: 'GBM 缓冲区数量。',
  LV_LINUX_DRM_USE_EGL: 'DRM 通过 EGL 渲染，需要 GPU。',
  LV_USE_SDL: 'SDL2 桌面模拟器驱动，仅 PC 调试使用。',
  LV_SDL_BUF_COUNT: 'SDL 缓冲数量。',
  LV_SDL_FULLSCREEN: 'SDL 窗口全屏启动。',
  LV_SDL_ACCELERATED: 'SDL 使用硬件加速渲染。',
  LV_SDL_RENDER_MODE: 'SDL 渲染模式。',
  LV_SDL_DIRECT_EXIT: 'SDL 窗口关闭时直接退出程序。',
  LV_SDL_INCLUDE_PATH: 'SDL2 头文件路径。',
  LV_USE_X11: 'X11 显示驱动，仅 Linux/桌面。',
  LV_X11_RENDER_MODE: 'X11 渲染模式（部分/完整/直接）。',
  LV_X11_DIRECT_EXIT: 'X11 窗口关闭时直接退出。',
  LV_X11_DOUBLE_BUFFER: 'X11 双缓冲。',
  LV_USE_WAYLAND: 'Wayland 显示驱动，仅 Linux/桌面。',
  LV_WAYLAND_BUF_COUNT: 'Wayland 缓冲区数量。',
  LV_WAYLAND_RENDER_MODE: 'Wayland 渲染模式。',
  LV_WAYLAND_USE_DMABUF: 'Wayland 使用 DMA-BUF 零拷贝共享缓冲。',
  LV_WAYLAND_USE_EGL: 'Wayland 通过 EGL/OpenGL 渲染。',
  LV_WAYLAND_USE_SHM: 'Wayland 使用共享内存缓冲（无 GPU 时）。',
  LV_USE_LIBINPUT: 'libinput 输入驱动（Linux 触摸屏/鼠标）。',
  LV_USE_EVDEV: 'evdev 输入驱动（Linux /dev/input/eventX）。',
  LV_USE_NUTTX: 'NuttX RTOS 适配。',
  LV_USE_UEFI: 'UEFI 环境适配。',
  LV_USE_GLFW: 'GLFW 桌面窗口驱动。',
  LV_USE_QNX: 'QNX 平台适配。',
  LV_USE_FS_STDIO: '标准 C 库 stdio 文件接口（fopen/fread），适合 PC 模拟或有文件系统抽象的平台。',
  LV_USE_FS_POSIX: 'POSIX 文件接口（open/read/write），适合 Linux / RT-Thread 等。',
  LV_USE_FS_FATFS: 'FatFs 文件系统接口，MCU + SD 卡最常用。',
  LV_USE_FS_LITTLEFS: 'littlefs 文件系统接口。',
  LV_USE_FS_MEMFS: '内存文件系统（把文件放在 RAM 中）。',
  LV_USE_FS_WIN32: 'Win32 文件接口，仅 Windows 模拟器。',
  LV_USE_FS_UEFI: 'UEFI 文件协议接口。',
  LV_FS_DEFAULT_DRIVER_LETTER: '默认盘符：设置后路径可省略 "A:" 前缀。',
  LV_USE_FILE_EXPLORER_PLACEHOLDER: '文件浏览器（v9）。',
  LV_FILE_EXPLORER_PATH_MAX_LEN: '文件浏览器路径最大长度。',
  LV_FILE_EXPLORER_QUICK_ACCESS: '文件浏览器显示快捷访问栏。',
  LV_BIG_ENDIAN_SYSTEM: '目标芯片为大端字节序时开启（绝大多数 Cortex-M 是小端，保持 0）。',
  LV_EXPORT_CONST_INT: '导出常量整数符号的修饰（v9）。',
  LV_USE_API_EXTENSION_V6: '保留 v6 API 兼容层，仅供老代码迁移。',
  LV_USE_API_EXTENSION_V7: '保留 v7 API 兼容层，仅供老代码迁移。',
  LV_ENABLE_GC: '垃圾回收支持（绑定 Lua/JS 等高级语言时使用）。',
  LV_GC_INCLUDE: '垃圾回收器的头文件。',
  LV_ATTRIBUTE_FAST_MEM: '放置在快速 RAM（如 SRAM2/DTCM）的属性宏。',
  LV_ATTRIBUTE_LARGE_CONST: '放置大常量数组（字体、图片）的段属性。',
  LV_ATTRIBUTE_MEM_ALIGN: '内存对齐属性宏。',
  LV_ATTRIBUTE_MEM_ALIGN_SIZE: '内存对齐字节数。',
  LV_ATTRIBUTE_DMA: 'DMA 缓冲对齐属性（v9）。',
  LV_ATTRIBUTE_FLUSH_READY: '显示刷新完成回调的属性宏（v9）。',
  LV_ATTRIBUTE_TIMER_HANDLER: '定时器处理函数属性。',
  LV_ATTRIBUTE_TASK_HANDLER: '任务处理函数属性。',
  LV_ATTRIBUTE_TICK_INC: 'tick 递增函数属性。',
  LV_ATTRIBUTE_EXTERN_DATA: '外部数据属性（v9）。',
  LV_ATTRIBUTE_CUSTOM_INCLUDE: '自定义属性覆盖头文件（v9.6）。',
  LV_ATTRIBUTE_USE_CUSTOM_INCLUDE: '是否使用自定义属性头文件（v9.6）。',
  LV_USE_WIDGETS: '控件系统总开关（v9）。',
};

/* --------------------------------------------------------------- families */
const ACCEL_REASON = '当前芯片没有该硬件加速器';

const DSIS = {
  MONTSERRAT: 'Montserrat',
  DEJAVU: 'DejaVu',
  SIMSUN: '宋体',
  UNSCII: 'UnSCII',
  SOURCE_HAN: '思源黑体',
};

function familyTip(name) {
  let m;

  if ((m = name.match(/^LV_FONT_MONTSERRAT_(\d+)(_SUBPX|_COMPRESSED)?$/))) {
    const kind = m[2] === '_SUBPX' ? '子像素版' : m[2] === '_COMPRESSED' ? '压缩版' : '普通版';
    return `内置 Montserrat ${m[1]} px 字体（${kind}，ASCII + 常用符号，bpp=4）。开启后可在样式中引用 lv_font_montserrat_${m[1]}。`;
  }
  if ((m = name.match(/^LV_FONT_(SIMSUN|SOURCE_HAN_SANS_SC|UNSCII|DEJAVU)_?(.*)$/))) {
    const label = DSIS[m[1]] ?? m[1];
    return `内置 ${label} 字体${m[2] ? ' ' + m[2].replace(/_/g, ' ') : ''}。开启时需在字体页把它设为默认字体或手动引用。`;
  }
  if (/^LV_FONT_/.test(name)) {
    return `内置字体开关：开启后该字体字形表会编入固件，可在样式中按名称引用（lv_font_${name.replace(/^LV_FONT_/, '').toLowerCase()}）。`;
  }
  if ((m = name.match(/^LV_LOG_TRACE_([A-Z_]+)$/))) {
    return `开启 ${m[1].replace(/_/g, ' ').toLowerCase()} 模块的 TRACE 级日志，输出量大，仅调试对应问题时临时开启。`;
  }
  if (/^LV_USE_ASSERT_/.test(name) || /^LV_ASSERT_/.test(name)) {
    return '断言相关选项：在参数非法或内部状态异常时触发断言，帮助尽早发现 bug；量产固件通常关闭。';
  }
  if ((m = name.match(/^LV_USE_DEMO_([A-Z0-9_]+)$/))) {
    return `编译 ${m[1].replace(/_/g, ' ')} 演示程序，便于在硬件上评估 LVGL 效果；占用较多 Flash/RAM，正式工程建议关闭。`;
  }
  if ((m = name.match(/^LV_DEMO_([A-Z0-9_]+)$/))) {
    return `演示程序的布局/行为选项：${m[1].replace(/_/g, ' ')}。仅在上方对应的演示程序开启时生效。`;
  }
  if ((m = name.match(/^LV_ATTRIBUTE_([A-Z0-9_]+)$/))) {
    return `编译器 attribute 覆盖：${m[1].replace(/_/g, ' ')}。用于把函数/数据放到指定段或指定对齐，一般保持默认。`;
  }
  if ((m = name.match(/^LV_STD([A-Z]+)_INCLUDE$/))) {
    return `标准头文件的包含路径（${m[1].toLowerCase()}），交叉编译时按工具链实际路径填写。`;
  }
  if ((m = name.match(/^LV_PROFILER_([A-Z0-9_]+)$/))) {
    return `Profiler 打点开关：记录 ${m[1].replace(/_/g, ' ').toLowerCase()} 事件的起止时间，用于分析耗时热点；会额外占用 RAM。`;
  }
  if (/^LV_USE_PROFILER/.test(name)) {
    return '性能分析器：记录各模块耗时并输出到主机工具，仅调试性能时开启。';
  }
  if ((m = name.match(/^LV_VG_LITE_([A-Z0-9_]+)$/))) {
    return `VG-Lite GPU 参数：${m[1].replace(/_/g, ' ').toLowerCase()}。仅在 VG-Lite 渲染后端开启且芯片带该 GPU 时生效。`;
  }
  if ((m = name.match(/^LV_USE_DRAW_([A-Z0-9_]+)$/))) {
    return `启用 ${m[1].replace(/_/g, ' ')} 绘制后端。需要对应硬件加速器或平台支持，MCU 工程通常只保留软件渲染。`;
  }
  if ((m = name.match(/^LV_DRAW_SW_([A-Z0-9_]+)$/))) {
    return `软件渲染参数：${m[1].replace(/_/g, ' ').toLowerCase()}。影响绘制速度、缓冲占用及支持的像素格式。`;
  }
  if ((m = name.match(/^LV_VG_LITE_/))) return 'VG-Lite GPU 相关参数，仅在带 VG-Lite 加速器的芯片上有效。';
  if ((m = name.match(/^LV_WAYLAND_([A-Z0-9_]+)$/))) {
    return `Wayland 后端参数：${m[1].replace(/_/g, ' ').toLowerCase()}。仅 Linux 桌面目标可用，MCU 工程不适用。`;
  }
  if ((m = name.match(/^LV_X11_([A-Z0-9_]+)$/))) {
    return `X11 后端参数：${m[1].replace(/_/g, ' ').toLowerCase()}。仅 Linux/桌面模拟使用。`;
  }
  if ((m = name.match(/^LV_SDL_([A-Z0-9_]+)$/))) {
    return `SDL 模拟器参数：${m[1].replace(/_/g, ' ').toLowerCase()}。仅 PC 上做界面预览时使用。`;
  }
  if ((m = name.match(/^LV_LINUX_([A-Z0-9_]+)$/))) {
    return `Linux 显示/输入参数：${m[1].replace(/_/g, ' ').toLowerCase()}。仅 Linux 目标使用。`;
  }
  if ((m = name.match(/^LV_NUTTX_([A-Z0-9_]+)$/))) {
    return `NuttX 平台参数：${m[1].replace(/_/g, ' ').toLowerCase()}。仅 NuttX RTOS 目标使用。`;
  }
  if ((m = name.match(/^LV_LIBINPUT_([A-Z0-9_]+)$/))) {
    return `libinput 输入参数：${m[1].replace(/_/g, ' ').toLowerCase()}。仅 Linux 桌面目标使用。`;
  }
  if ((m = name.match(/^LV_FS_([A-Z0-9_]+)_(LETTER|PATH|CACHE_SIZE)$/))) {
    const what = m[2] === 'LETTER' ? '盘符（如 A）' : m[2] === 'PATH' ? '根路径（如 "/" 或 "0:/"）' : '读写缓存大小（字节）';
    return `${m[1]} 文件系统的${what}。盘符需与代码中的路径前缀一致。`;
  }
  if ((m = name.match(/^LV_USE_FS_([A-Z0-9_]+)$/))) {
    return `启用 ${m[1].replace(/_/g, ' ')} 文件系统驱动，并占用一个盘符；需同时提供对应的底层实现。`;
  }
  if ((m = name.match(/^LV_CALENDAR_(DEFAULT_DAY_NAMES|DEFAULT_MONTH_NAMES|WEEK_STARTS_MONDAY)$/))) return TIPS[name] || '日历显示选项。';
  if ((m = name.match(/^LV_(JANUARY|FEBRUARY|MARCH|APRIL|MAY|JUNE|JULY|AUGUST|SEPTEMBER|OCTOBER|NOVEMBER|DECEMBER|MONDAY|TUESDAY|WEDNESDAY|THURSDAY|FRIDAY|SATURDAY|SUNDAY)_STR$/))) {
    const label = m[1].replace(/_/g, ' ');
    return `日历使用的“${label}”显示文本，可改成中文以适配中文界面。`;
  }

  if (/_INCLUDE$/.test(name) && /^(LV_MEM_|LV_TICK_|LV_FONT_|LV_ASSERT_|LV_SPRINTF_|LV_OS_|LV_UEFI|LV_LGFX|LV_SDL_|LV_PROFILER_|LV_USER_DATA)/.test(name)) {
    return '对应的头文件路径或包含语句；按工程实际目录填写，留空表示不额外包含。';
  }
  if (/_AUTO_INIT$/.test(name)) {
    return '自动完成该模块的初始化（中断/回调注册），开启后无需在应用代码里手动初始化。';
  }
  if (/_DEFAULT_ENABLE$/.test(name)) {
    return '编译后默认启用该功能，运行时仍可关闭。';
  }
  if (/_BOOKING|_BUFFER_SIZE$|_BUF_SIZE$/.test(name)) {
    return '缓冲区大小（字节），过小会限制该功能的并行度或最大处理量。';
  }
  if (/_CACHE_.*CNT$|_LRU_SIZE$/.test(name)) {
    return '缓存条目数量或字节数，增大可减少重复解码/拷贝，但会占用更多 RAM。';
  }
  if ((m = name.match(/^LV_USE_([A-Z0-9_]+)$/))) {
    const key = m[1];
    if (WIDGETS[key]) return `${WIDGETS[key][0]}控件：${WIDGETS[key][1]}关闭后不编译该控件，可节省 Flash。`;
    return `${key.replace(/_/g, ' ')} 功能开关：按需开启；关闭后相关源码不参与编译，可减少固件体积。`;
  }
  if ((m = name.match(/^LV_(USE_)?([A-Z0-9_]+)$/))) {
    return `${m[2].replace(/_/g, ' ')} 相关选项：控制该特性的开关或参数，具体含义见所在分组的说明。`;
  }
  return `${name}：该版本的编译配置项，用于调整对应功能的行为。`;
}

/* ------------------------------------------------------------- scope/chip */
const HOST_RE = /WAYLAND|X11|SDL|LINUX_|NUTTX|QNX|UEFI|GLFW|EVDEV|LIBINPUT|DRM|FBDEV/;
const VENDOR_RE = /DMA2D|VG_LITE|VGLITE|PXP|G2D|ARM2D|NEMA|PPA|ST_LTDC|RENESAS|SIFLI|NV3007/;

function scopeOf(name) {
  if (/^LV_USE_TEST|^LV_TEST_|^LV_USE_MONKEY/.test(name)) return 'test';
  if (HOST_RE.test(name)) return 'host';
  if (VENDOR_RE.test(name)) return 'vendor';
  return 'mcu';
}

/* ----------------------------------------------------------------- enums */
const ENUMS = {
  LV_COLOR_DEPTH: { options: ['1', '8', '16', '32'], v9: ['1', '8', '16', '24', '32'] },
  LV_COLOR_FORMAT_DEFAULT: {
    options: ['LV_COLOR_FORMAT_RGB565', 'LV_COLOR_FORMAT_RGB888', 'LV_COLOR_FORMAT_XRGB8888', 'LV_COLOR_FORMAT_ARGB8888', 'LV_COLOR_FORMAT_I1'],
  },
  LV_LOG_LEVEL: { options: ['LV_LOG_LEVEL_TRACE', 'LV_LOG_LEVEL_INFO', 'LV_LOG_LEVEL_WARN', 'LV_LOG_LEVEL_ERROR', 'LV_LOG_LEVEL_USER', 'LV_LOG_LEVEL_NONE'] },
  LV_TXT_ENC: { options: ['LV_TXT_ENC_UTF8', 'LV_TXT_ENC_ASCII'] },
  LV_USE_OS: { options: ['LV_OS_NONE', 'LV_OS_PTHREAD', 'LV_OS_FREERTOS', 'LV_OS_CMSIS_RTOS2', 'LV_OS_RTTHREAD', 'LV_OS_WINDOWS', 'LV_OS_MQX', 'LV_OS_SDL2', 'LV_OS_CUSTOM'] },
  LV_USE_STDLIB_MALLOC: { options: ['LV_STDLIB_BUILTIN', 'LV_STDLIB_CLIB', 'LV_STDLIB_MICROPYTHON', 'LV_STDLIB_RTTHREAD', 'LV_STDLIB_CUSTOM'] },
  LV_USE_STDLIB_STRING: { options: ['LV_STDLIB_BUILTIN', 'LV_STDLIB_CLIB', 'LV_STDLIB_MICROPYTHON', 'LV_STDLIB_RTTHREAD', 'LV_STDLIB_CUSTOM'] },
  LV_USE_STDLIB_SPRINTF: { options: ['LV_STDLIB_BUILTIN', 'LV_STDLIB_CLIB', 'LV_STDLIB_MICROPYTHON', 'LV_STDLIB_RTTHREAD', 'LV_STDLIB_CUSTOM'] },
  LV_LINUX_FBDEV_RENDER_MODE: { options: ['LV_DISPLAY_RENDER_MODE_PARTIAL', 'LV_DISPLAY_RENDER_MODE_DIRECT', 'LV_DISPLAY_RENDER_MODE_FULL'] },
  LV_SDL_RENDER_MODE: { options: ['LV_DISPLAY_RENDER_MODE_PARTIAL', 'LV_DISPLAY_RENDER_MODE_DIRECT', 'LV_DISPLAY_RENDER_MODE_FULL'] },
  LV_X11_RENDER_MODE: { options: ['LV_DISPLAY_RENDER_MODE_PARTIAL', 'LV_DISPLAY_RENDER_MODE_DIRECT', 'LV_DISPLAY_RENDER_MODE_FULL'] },
  LV_WAYLAND_RENDER_MODE: { options: ['LV_DISPLAY_RENDER_MODE_PARTIAL', 'LV_DISPLAY_RENDER_MODE_DIRECT', 'LV_DISPLAY_RENDER_MODE_FULL'] },
  LV_USE_FLEX: { options: ['0', '1'] },
  LV_FONT_DEFAULT: { options: ['&lv_font_montserrat_14', '&lv_font_montserrat_16', '&lv_font_montserrat_20', '&lv_font_simsun_16_cjk'], v9: ['LV_FONT_DEFAULT_MONTSERRAT_12', 'LV_FONT_DEFAULT_MONTSERRAT_14', 'LV_FONT_DEFAULT_MONTSERRAT_16', 'LV_FONT_DEFAULT_SIMSUN_16_CJK'] },
};

const TEXT_RE = /(_INCLUDE|_EXPR|_DECLARE|_HANDLER|_LETTER|_PATH|_STR|_NAME|_INIT|_ALLOC$|_FREE$|_REALLOC$|_KEY_MAP|CHROMA_KEY|TRANSP$|COLOR_PRIMARY|COLOR_SECONDARY|FONT_NORMAL|FONT_SMALL|FONT_TITLE|FONT_SUBTITLE|_DECLARE|HANDLER$|GENERIC_MIPI|_LIBINPUT_XKB)/;

const ALIGN_OPTIONS = [
  'LV_ALIGN_TOP_LEFT', 'LV_ALIGN_TOP_MID', 'LV_ALIGN_TOP_RIGHT',
  'LV_ALIGN_BOTTOM_LEFT', 'LV_ALIGN_BOTTOM_MID', 'LV_ALIGN_BOTTOM_RIGHT',
  'LV_ALIGN_LEFT_MID', 'LV_ALIGN_RIGHT_MID', 'LV_ALIGN_CENTER',
];

/** 模板注释里列出多个可选值的文本型参数，改为下拉框并给出全部选项。 */
const EXTRA_ENUMS = {
  LV_BIDI_BASE_DIR_DEF: (version) => (version === 'v7.11.0'
    ? ['LV_BIDI_DIR_LTR', 'LV_BIDI_DIR_RTL', 'LV_BIDI_DIR_AUTO']
    : ['LV_BASE_DIR_LTR', 'LV_BASE_DIR_RTL', 'LV_BASE_DIR_AUTO']),
  LV_USE_DRAW_SW_ASM: ['LV_DRAW_SW_ASM_NONE', 'LV_DRAW_SW_ASM_NEON', 'LV_DRAW_SW_ASM_HELIUM', 'LV_DRAW_SW_ASM_RISCV_V', 'LV_DRAW_SW_ASM_SVE2', 'LV_DRAW_SW_ASM_CUSTOM'],
  LV_VG_LITE_GPU: ['LV_VG_LITE_GPU_GC255_0X40A', 'LV_VG_LITE_GPU_GC355_0X0_1215', 'LV_VG_LITE_GPU_GC355_0X0_1216', 'LV_VG_LITE_GPU_GC555_0X423', 'LV_VG_LITE_GPU_GC555_0X423_ECO', 'LV_VG_LITE_GPU_GCNANOULTRAV_0X1003'],
  LV_USE_NEMA_LIB: ['LV_NEMA_LIB_NONE', 'LV_NEMA_LIB_M33_REVC', 'LV_NEMA_LIB_M33_NEMAPVG', 'LV_NEMA_LIB_M55', 'LV_NEMA_LIB_M7'],
  LV_USE_NEMA_HAL: ['LV_NEMA_HAL_CUSTOM', 'LV_NEMA_HAL_STM32'],
  LV_NANOVG_BACKEND: ['LV_NANOVG_BACKEND_GL2', 'LV_NANOVG_BACKEND_GL3', 'LV_NANOVG_BACKEND_GLES2', 'LV_NANOVG_BACKEND_GLES3'],
  LV_LINUX_DRM_BACKEND: ['LV_LINUX_DRM_BACKEND_FBDEV', 'LV_LINUX_DRM_BACKEND_GBM', 'LV_LINUX_DRM_BACKEND_EGL'],
  LV_SDL_BACKEND: ['LV_SDL_BACKEND_SW', 'LV_SDL_BACKEND_TEXTURE', 'LV_SDL_BACKEND_EGL'],
  LV_SDL_MOUSEWHEEL_MODE: ['LV_SDL_MOUSEWHEEL_MODE_ENCODER', 'LV_SDL_MOUSEWHEEL_MODE_CROWN'],
  LV_USE_PERF_MONITOR_POS: ALIGN_OPTIONS,
  LV_USE_MEM_MONITOR_POS: ALIGN_OPTIONS,
  LV_CHECK_ARG_LOG_MODE: ['LV_CHECK_ARG_LOG_MODE_NONE', 'LV_CHECK_ARG_LOG_MODE_MINIMAL', 'LV_CHECK_ARG_LOG_MODE_VERBOSE'],
};

const SKIP = new Set(['LV_CONF_H', 'LV_USE_CONF_INTERNAL', 'LV_CONF_SKIP', 'LV_CONF_INCLUDE_SIMPLE']);

function controlOf(name, dflt, version) {
  const raw = String(dflt);
  if (ENUMS[name]) {
    const cfg = ENUMS[name];
    const opts = version.startsWith('v9') ? (cfg.v9 || cfg.options) : (cfg.v7 || cfg.options);
    return { t: 'enum', o: opts };
  }
  if (raw === '0' || raw === '1') {
    if (/(_LETTER|_ADR|_STR)$/.test(name)) return { t: 'text' };
    if (/(_SIZE|_LEN|_CNT|_COUNT|_NUM|_MAX|_MIN|_DEPTH|_PAGES|_PERIOD|_TIME|_LIMIT|_STOPS|_PRIO|_DPI|_ALIGN|_THRESHOLD|_OFS|_MEMORY|_DELAY|_DURATION|_SPEED|_BUF)$/.test(name)) return { t: 'num' };
    return { t: 'bool' };
  }
  if (TEXT_RE.test(name) || /^"|^<|^lv_color_hex/.test(raw)) return { t: 'text' };
  if (/^-?\d+$/.test(raw) || /^\(\s*\d+[Uu]?\s*\*\s*\d+\s*[Uu]?\)$/.test(raw)) return { t: 'num' };
  if (/^[\d\s*()Uu]+$/.test(raw)) return { t: 'num' };
  return { t: 'text' };
}

/* ------------------------------------------------------------- directories */
const DIRS = {
  v7: [
    { path: 'src/lv_core', size: '156 KB', required: true, desc: '对象系统、事件、样式与绘制调度，LVGL 的运行时核心。' },
    { path: 'src/lv_draw', size: '312 KB', required: true, desc: '软件绘制引擎：矩形、圆角、阴影、渐变、图片混合。' },
    { path: 'src/lv_hal', size: '28 KB', required: true, desc: '显示与输入设备硬件抽象层。' },
    { path: 'src/lv_misc', size: '184 KB', required: true, desc: '内存池、链表、动画、文本、区域等基础工具。' },
    { path: 'src/lv_font', size: '96 KB', required: true, desc: '字体引擎与内置字体表。' },
    { path: 'src/lv_objx', size: '412 KB', required: false, desc: '内置控件（按钮、标签、图表、键盘等）。可裁剪未使用的控件。' },
    { path: 'src/lv_themes', size: '88 KB', required: false, desc: '主题实现（默认、Material、单色）。' },
    { path: 'src/lv_widgets', size: '64 KB', required: false, desc: '扩展控件（日历、色轮等）。' },
    { path: 'porting', size: '12 KB', required: false, desc: '官方移植模板：显示刷新与输入读取的空实现，作为参考。' },
    { path: 'examples', size: '1.2 MB', required: false, desc: '示例工程，仅作参考，正式工程不需要。' },
    { path: 'docs', size: '3.4 MB', required: false, desc: '文档与图片资源，不参与编译。' },
    { path: 'lv_gpu/stm32_dma2d', size: '22 KB', required: false, desc: 'STM32 DMA2D 加速后端。' , noDma2d: true },
    { path: 'lv_gpu/lv_gpu_stm32_dma2d', size: '22 KB', required: false, desc: 'STM32 DMA2D 加速后端。', noDma2d: true },
  ],
  v8: [
    { path: 'src/core', size: '188 KB', required: true, desc: '对象、事件、样式、布局调度与主循环。' },
    { path: 'src/draw', size: '268 KB', required: true, desc: '绘制框架与调度层。' },
    { path: 'src/draw/sw', size: '392 KB', required: true, desc: '软件渲染后端。没有 GPU/DMA2D 的芯片必须保留。' },
    { path: 'src/draw/stm32_dma2d', size: '34 KB', required: false, desc: 'STM32 DMA2D 硬件绘制后端。', noDma2d: true },
    { path: 'src/draw/swm341_dma2d', size: '30 KB', required: false, desc: 'SWM341 DMA2D 绘制后端。', vendorOnly: true },
    { path: 'src/draw/arm2d', size: '52 KB', required: false, desc: 'Arm-2D 加速后端。', vendorOnly: true },
    { path: 'src/font', size: '104 KB', required: true, desc: '字体引擎与字体表。' },
    { path: 'src/hal', size: '24 KB', required: true, desc: '显示与输入设备 HAL。' },
    { path: 'src/misc', size: '176 KB', required: true, desc: '内存池、动画、文本、区域等工具。' },
    { path: 'src/widgets', size: '520 KB', required: false, desc: '内置控件实现，随 LV_USE_* 开关参与编译。' },
    { path: 'src/extra/layouts', size: '58 KB', required: false, desc: 'Flex 与 Grid 布局。' },
    { path: 'src/extra/themes', size: '96 KB', required: false, desc: '主题实现。' },
    { path: 'src/extra/libs', size: '1.6 MB', required: false, desc: '第三方库：PNG/JPEG/GIF 解码、FreeType、QR 码等。' },
    { path: 'src/extra/others', size: '42 KB', required: false, desc: '快照、片段等附加模块。' },
    { path: 'src/extra/widgets', size: '248 KB', required: false, desc: '扩展控件（日历、色轮、菜单等）。' },
    { path: 'demos', size: '9.8 MB', required: false, desc: '官方演示程序，仅用于评估，会占用大量 Flash。' },
    { path: 'examples', size: '2.1 MB', required: false, desc: '官方示例，仅用于参考。' },
    { path: 'tests', size: '1.4 MB', required: false, desc: '单元测试，不参与固件编译。', testOnly: true },
    { path: 'env_support', size: '380 KB', required: false, desc: 'CMake/Make 等构建脚本模板。' },
  ],
  v9: [
    { path: 'src/core', size: '212 KB', required: true, desc: '对象、事件、样式与主循环。' },
    { path: 'src/display', size: '86 KB', required: true, desc: '显示设备与刷新管理。' },
    { path: 'src/draw', size: '246 KB', required: true, desc: '绘制框架与图层管理。' },
    { path: 'src/draw/sw', size: '408 KB', required: true, desc: '软件渲染后端（无 GPU 时必需）。' },
    { path: 'src/draw/dma2d', size: '38 KB', required: false, desc: 'STM32 DMA2D 绘制后端。', noDma2d: true },
    { path: 'src/draw/vg_lite', size: '96 KB', required: false, desc: 'VG-Lite GPU 绘制后端。', vendorOnly: true },
    { path: 'src/draw/sdl', size: '28 KB', required: false, desc: 'SDL 绘制后端，仅桌面模拟。', hostOnly: true },
    { path: 'src/draw/opengles', size: '34 KB', required: false, desc: 'OpenGL ES 绘制后端，需 GPU。', hostOnly: true },
    { path: 'src/font', size: '118 KB', required: true, desc: '字体引擎与内置字体。' },
    { path: 'src/indev', size: '34 KB', required: true, desc: '输入设备（触摸、编码器、按键）。' },
    { path: 'src/misc', size: '182 KB', required: true, desc: '内存、文本、动画等基础工具。' },
    { path: 'src/osal', size: '22 KB', required: false, desc: '操作系统抽象层（FreeRTOS/PThread 等）。' },
    { path: 'src/stdlib', size: '26 KB', required: false, desc: '标准库包装层（内存、字符串、sprintf）。' },
    { path: 'src/tick', size: '8 KB', required: true, desc: 'tick 时基管理。' },
    { path: 'src/layouts', size: '62 KB', required: false, desc: 'Flex 与 Grid 布局。' },
    { path: 'src/themes', size: '104 KB', required: false, desc: '主题实现。' },
    { path: 'src/widgets', size: '560 KB', required: false, desc: '内置控件，随 LV_USE_* 开关编译。' },
    { path: 'src/libs', size: '1.9 MB', required: false, desc: '第三方库：PNG/JPEG/GIF、FreeType、ThorVG、Lottie 等。' },
    { path: 'src/drivers', size: '164 KB', required: false, desc: '显示/输入驱动：fbdev、DRM、X11、Wayland、SDL、evdev 等。' },
    { path: 'demos', size: '11.2 MB', required: false, desc: '官方演示程序，仅用于评估。' },
    { path: 'examples', size: '2.6 MB', required: false, desc: '官方示例，仅用于参考。' },
    { path: 'tests', size: '1.7 MB', required: false, desc: '单元测试与截图比对。', testOnly: true },
    { path: 'docs', size: '4.1 MB', required: false, desc: '文档资源，不参与编译。' },
    { path: 'env_support', size: '420 KB', required: false, desc: '构建脚本模板（CMake、PlatformIO 等）。' },
  ],
};

/* ------------------------------------------------------------------ build */
function pageOf(name, version) {
  for (const rule of CARDS) if (rule.re.test(name)) return { page: rule.page, card: rule.card };
  const widget = name.match(/^LV_USE_([A-Z0-9_]+)$/);
  if (widget && WIDGETS[widget[1]]) return { page: 'widgets', card: '基础控件' };
  if (/^LV_(JANUARY|FEBRUARY|MARCH|APRIL|MAY|JUNE|JULY|AUGUST|SEPTEMBER|OCTOBER|NOVEMBER|DECEMBER|MONDAY|TUESDAY|WEDNESDAY|THURSDAY|FRIDAY|SATURDAY|SUNDAY)_STR$/.test(name)) {
    return { page: 'widgets', card: '控件行为' };
  }
  if (/^LV_(USE_)?DEMO|^LV_BUILD|^LV_USE_EXAMPLE/.test(name)) return { page: 'build', card: '演示程序' };
  if (/^LV_(USE_)?LOG/.test(name)) return { page: 'debug', card: '日志' };
  if (/^LV_(USE_)?ASSERT/.test(name)) return { page: 'debug', card: '断言' };
  if (/^LV_USE_/.test(name)) return { page: 'libs', card: '其他' };
  if (/^LV_(TXT|CALENDAR|LABEL|TEXTAREA|ROLLER|IME)/.test(name)) return { page: 'fontimg', card: '文本编码与断行' };
  return { page: 'basic', card: '其他选项' };
}

const model = { versions: {}, installed: INSTALLED, pages: PAGES, props: {}, dirs: {} };

for (const version of VERSIONS) {
  const arr = JSON.parse(fs.readFileSync(path.join(refDir, `lv_conf_template_${version}.json`), 'utf8'));
  const seen = new Set();
  const props = [];
  let missing = 0;
  for (const d of arr) {
    if (SKIP.has(d.name) || seen.has(d.name)) continue;
    seen.add(d.name);
    const { page, card } = pageOf(d.name, version);
    if (page === 'build') continue;
    let ctrl = controlOf(d.name, d.value, version);
    const extraEnum = EXTRA_ENUMS[d.name];
    if (extraEnum) {
      ctrl.t = 'enum';
      ctrl.o = typeof extraEnum === 'function' ? extraEnum(version) : extraEnum;
    }
    const scope = scopeOf(d.name);
    let tip = TIPS[d.name] || familyTip(d.name);
    if (!tip) { missing += 1; tip = familyTip(d.name); }
    const item = {
      n: d.name,
      p: page,
      c: card,
      d: String(d.value ?? ''),
      t: ctrl.t,
      tip,
      s: scope,
    };
    if (ctrl.o) item.o = ctrl.o;
    if (scope === 'vendor') item.r = '当前芯片没有该硬件加速器';
    props.push(item);
  }
  model.props[version] = props;
  const major = version.startsWith('v7') ? 'v7' : version.startsWith('v8') ? 'v8' : 'v9';
  model.dirs[version] = DIRS[major];
  const counts = {};
  for (const p of props) counts[p.p] = (counts[p.p] || 0) + 1;
  console.log(version, props.length, 'props;', 'missing tips:', missing, JSON.stringify(counts));
}

const templates = {};
for (const version of VERSIONS) {
  const raw = fs.readFileSync(path.join(refDir, `lv_conf_template_${version}.h`), 'utf8').split(/\r?\n/);
  const start = raw.findIndex((l) => l.trim() === '#ifndef LV_CONF_H');
  let end = -1;
  for (let i = raw.length - 1; i >= 0; i -= 1) {
    if (/^#endif\s*\/\*LV_CONF_H\*\//.test(raw[i].trim())) { end = i; break; }
  }
  templates[version] = start >= 0 && end > start ? raw.slice(start, end + 1).join('\n') : '';
  console.log('template', version, templates[version].split('\n').length, 'lines');
}
fs.writeFileSync(path.join(outFile, '..', 'template.js'), `/* Generated by _build/gen.mjs — real lv_conf_template.h body, one string per version. */\nwindow.LVGL_TEMPLATES = ${JSON.stringify(templates)};\n`, 'utf8');

const body = `/* Generated by _build/gen.mjs — do not edit by hand. Source: lv_conf_template.h per version. */
window.LVGL_MODEL = ${JSON.stringify(model)};
`;
fs.writeFileSync(outFile, body, 'utf8');
console.log('wrote', outFile, (body.length / 1024).toFixed(1) + ' KB');
