/* Page + card assignment rules. First match wins; order matters. */
export const CARDS = [
  /* ---------------- themes / layouts / styles ---------------- */
  { page: 'theme', card: '主题', re: /^LV_USE_THEME_|^LV_THEME_/ },
  { page: 'theme', card: '布局', re: /^LV_USE_(FLEX|GRID)$/ },
  { page: 'theme', card: '样式与动画', re: /^LV_USE_(ANIMATION|OUTLINE|SHADOW|PATTERN|OPA_SCALE|TRANSLATION|OBSERVER|FRAGMENT|MSG|BLEND_MODES)$/ },
  { page: 'theme', card: '其他组件', re: /^LV_USE_(GROUP|EVENT|IMGFONT|XML|SNAPSHOT|VALUE_STR)$/ },

  /* ---------------- widgets ---------------- */
  { page: 'widgets', card: '容器与多页', re: /^LV_USE_(TABVIEW|TILEVIEW|WIN|WINDOWS|LIST|MENU|PAGE|MSGBOX|OBJMASK|CONT|CONTAINER)$/ },
  { page: 'widgets', card: '基础控件', re: /^LV_USE_(ARC|BAR|BTN|BUTTON|LABEL|LED|LINE|IMG|IMAGE|IMAGEBUTTON|IMGBTN|SLIDER|SWITCH|CHECKBOX|ANIMIMG|SPINNER|SPAN|SPANGROUP)$/ },
  { page: 'widgets', card: '数据展示控件', re: /^LV_USE_(CHART|TABLE|METER|LINEMETER|GAUGE|SCALE|COLORWHEEL|CPICKER|ARCLABEL|CANVAS|CALENDAR)$/ },
  { page: 'widgets', card: '文本输入控件', re: /^LV_USE_(TEXTAREA|KEYBOARD|DROPDOWN|ROLLER|SPINBOX|IME_PINYIN)$/ },
  { page: 'widgets', card: '控件行为', re: /^LV_(LABEL_|TEXTAREA_|ROLLER_|CALENDAR_|WIDGETS_|SPAN_|CHART_|DROPDOWN_|IMGBTN_|LED_|LIST_|LINEMETER_|PAGE_|SPINNER_|TABLE_|TABVIEW_|TILEVIEW_)|^LV_USE_(CALENDAR|GRIDNAV|BTNMATRIX|BUTTONMATRIX|COLOR_FILTER|VALUE_STR|IMAGEBUTTON)/ },
  { page: 'widgets', card: '控件行为', re: /^LV_(JANUARY|FEBRUARY|MARCH|APRIL|MAY|JUNE|JULY|AUGUST|SEPTEMBER|OCTOBER|NOVEMBER|DECEMBER|MONDAY|TUESDAY|WEDNESDAY|THURSDAY|FRIDAY|SATURDAY|SUNDAY)_STR$/ },

  /* ---------------- fonts / text / images ---------------- */
  { page: 'fontimg', card: '内置字体', re: /^LV_FONT_(MONTSERRAT|DEJAVU|SIMSUN|UNSCII|SOURCE_HAN)/ },
  { page: 'fontimg', card: '自定义字体与渲染', re: /^LV_USE_(FREETYPE|TINY_TTF|FONT_MANAGER|FONT_PLACEHOLDER|CUSTOM_FONT)|^LV_FREETYPE_|^LV_TINY_TTF_|^LV_FONT_(CUSTOM|DEFAULT|FMT|SUBPX)|^LV_USE_FONT_|^LV_FONT_MANAGER_/ },
  { page: 'fontimg', card: '文本编码与断行', re: /^LV_TXT_|^LV_USE_(BIDI|ARABIC|STDLIB_SPRINTF)|^LV_BIDI_|^LV_SPRINTF|^LV_LABEL_|^LV_TEXTAREA_/ },
  { page: 'fontimg', card: '图片格式与解码', re: /^LV_USE_(BMP|PNG|SJPG|TJPGD|GIF|LIBPNG|LIBJPEG|LIBWEBP|LODEPNG|RLE)$|^LV_IMG_CF_|^LV_USE_IMG_TRANSFORM|^LV_BIN_DECODER/ },
  { page: 'fontimg', card: '图片缓存', re: /^LV_IMG_CACHE|^LV_IMAGE_HEADER|^LV_CACHE_DEF|^LV_GIF_/ },

  /* ---------------- third-party libraries ---------------- */
  { page: 'libs', card: '图形与动画', re: /^LV_USE_(THORVG|THORVG_INTERNAL|THORVG_EXTERNAL|LOTTIE|RLOTTIE|SVG|SVG_ANIMATION|SVG_DEBUG|GLTF|3DTEXTURE|FFMPEG|FFMPEG_PLAYER_USE_LV_FS|GSTREAMER|NANOVG)$|^LV_FFMPEG_|^LV_NANOVG_|^LV_USE_NANOVG/ },
  { page: 'libs', card: '图像编解码', re: /^LV_USE_(LIBPNG|LIBJPEG_TURBO|LIBWEBP|LODEPNG|SJPG|TJPGD|GIF|BMP|RLE|LZ4|LZ4_INTERNAL|LZ4_EXTERNAL)$/ },
  { page: 'libs', card: '其他库', re: /^LV_USE_(QRCODE|BARCODE|XML|MSG|OBSERVER|TRANSLATION|VALUE_STR)$/ },

  /* ---------------- rendering ---------------- */
  { page: 'render', card: '刷新与时序', re: /^LV_(DEF_REFR_PERIOD|DISP_DEF_REFR_PERIOD|DISP_ROT_MAX_BUF)$/ },
  { page: 'render', card: '绘制缓冲与图层', re: /^LV_DRAW_BUF_|^LV_DRAW_LAYER|^LV_LAYER_|^LV_DRAW_TRANSFORM|^LV_DRAW_THREAD/ },
  { page: 'render', card: 'Arm-2D', re: /^LV_(USE_DRAW_ARM2D|USE_GPU_ARM2D|USE_NATIVE_HELIUM_ASM)/ },
  { page: 'render', card: 'STM32 DMA2D', re: /^LV_(USE_DRAW_DMA2D|DRAW_DMA2D|USE_GPU_STM32_DMA2D|GPU_DMA2D|USE_GPU_SWM341_DMA2D|GPU_SWM341_DMA2D|USE_DRAW_SWM341)/ },
  { page: 'render', card: 'VG-Lite (NXP)', re: /^LV_(USE_DRAW_VG_LITE|USE_DRAW_VGLITE|USE_VG_LITE|VG_LITE_|USE_GPU_NXP_VG_LITE)/ },
  { page: 'render', card: 'NXP PXP', re: /^LV_(USE_DRAW_PXP|USE_PXP|USE_GPU_NXP_PXP|PXP_|USE_ROTATE_PXP)/ },
  { page: 'render', card: '瑞萨 G2D', re: /^LV_(USE_DRAW_G2D|USE_G2D|G2D_|USE_GPU_RA6M3|GPU_RA6M3|USE_DRAW_DAVE2D|USE_ROTATE_G2D)/ },
  { page: 'render', card: 'EVE (FT81x)', re: /^LV_(USE_DRAW_EVE|DRAW_EVE|USE_FT81X)/ },
  { page: 'render', card: 'NEMA GFX (NXP)', re: /^LV_(USE_NEMA|NEMA_)/ },
  { page: 'render', card: 'PPA (ESP32-P4)', re: /^LV_(USE_PPA|PPA_)/ },
  { page: 'render', card: 'OpenGL / SDL', re: /^LV_(USE_OPENGLES|OPENGLES_|USE_DRAW_OPENGLES|USE_GPU_SDL|GPU_SDL|USE_DRAW_SDL|SDL_|USE_GPU$)/ },
  { page: 'render', card: '软件渲染 (SW)', re: /^LV_USE_DRAW_SW|^LV_DRAW_SW_|^LV_DRAW_COMPLEX$|^LV_ANTIALIAS$/ },
  { page: 'render', card: '矢量图形与矩阵', re: /^LV_USE_(VECTOR_GRAPHIC|MATRIX)$/ },
  { page: 'render', card: '渐变、阴影与缓存', re: /^LV_DITHER|^LV_GRADIENT_MAX_STOPS|^LV_GRAD_|^LV_SHADOW_CACHE_SIZE$|^LV_DRAW_SW_SHADOW_CACHE_SIZE$|^LV_CIRCLE_CACHE_SIZE$|^LV_DRAW_SW_CIRCLE_CACHE_SIZE$/ },

  /* ---------------- display + input ---------------- */
  { page: 'display', card: '显示参数', re: /^LV_(DISP_|DPI|DPI_DEF|HOR_RES_MAX|VER_RES_MAX|USE_LARGE_COORD)/ },
  { page: 'display', card: '输入设备', re: /^LV_INDEV_/ },
  { page: 'display', card: '手势识别', re: /^LV_USE_GESTURE/ },

  /* ---------------- drivers + platforms ---------------- */
  { page: 'drivers', card: '显示屏控制器', re: /^LV_USE_(ST7735|ST7789|ST7796|ILI9341|NV3007|GENERIC_MIPI|TFT_ESPI|FT81X|LOVYAN_GFX|ST_LTDC|RENESAS_GLCDC|NXP_ELCDIF)(_|$)/ },
  { page: 'drivers', card: 'Linux / 桌面平台', re: /^LV_(USE_)?(SDL|LINUX|X11|WAYLAND|LIBINPUT|EVDEV)(_|$)/ },
  { page: 'drivers', card: '其他平台', re: /^LV_(USE_)?(NUTTX|QNX|UEFI|GLFW)(_|$)|^LV_(ST_LTDC|RENESAS_GLCDC|NXP_ELCDIF|SIFLI|LGFX)_/ },
  { page: 'drivers', card: '其他平台', re: /^LV_USE_(SIFLI_EPIC|LGFX)|^LV_LGFX_/ },
  { page: 'drivers', card: '其他平台', re: /^LV_ST_LTDC_/ },

  /* ---------------- file system ---------------- */
  { page: 'fs', card: '文件系统接口', re: /^LV_USE_FS_|^LV_USE_FILESYSTEM$/ },
  { page: 'fs', card: '盘符与缓存', re: /^LV_FS_/ },
  { page: 'fs', card: '文件浏览器', re: /^LV_USE_FILE_EXPLORER|^LV_FILE_EXPLORER/ },

  /* ---------------- debug ---------------- */
  { page: 'debug', card: '日志', re: /^LV_USE_LOG$|^LV_LOG_/ },
  { page: 'debug', card: '断言', re: /^LV_USE_ASSERT|^LV_ASSERT_|^LV_DISABLE_ASSERT_HANDLER|^LV_USE_CHECK_ARG|^LV_CHECK_ARG/ },
  { page: 'debug', card: '性能与内存监视', re: /^LV_USE_(PERF|MEM|SYSMON)|^LV_SYSMON_/ },
  { page: 'debug', card: 'Profiler 性能分析', re: /^LV_USE_PROFILER|^LV_PROFILER_/ },
  { page: 'debug', card: '调试输出', re: /^LV_USE_(REFR_DEBUG|LAYER_DEBUG|PARALLEL_DRAW_DEBUG|DEBUG)$|^LV_USE_CHECK_OBJ/ },
  { page: 'debug', card: '测试工具', re: /^LV_USE_(TEST|MONKEY)|^LV_TEST_/ },

  /* ---------------- build ---------------- */
  { page: 'build', card: '演示程序', re: /^LV_USE_DEMO|^LV_DEMO_/ },
  { page: 'build', card: '示例', re: /^LV_BUILD_EXAMPLES|^LV_USE_EXAMPLE/ },
  { page: 'build', card: '构建选项', re: /^LV_BUILD_DEMOS|^LV_USE_PRIVATE_API|^LV_ATTRIBUTE_/ },
  { page: 'build', card: '编译器设置', re: /^LV_BIG_ENDIAN|^LV_EXPORT_CONST_INT|^LV_ENABLE_GC|^LV_GC_INCLUDE|^LV_USE_API_EXTENSION/ },

  /* ---------------- basic / memory ---------------- */
  { page: 'basic', card: '颜色与像素格式', re: /^LV_COLOR/ },
  { page: 'basic', card: '内存池', re: /^LV_MEM_(CUSTOM|SIZE|ADR|POOL|BUF|ATTR|AUTO_DEFRAG)/ },
  { page: 'basic', card: '内存函数与标准库', re: /^LV_MEM|^LV_USE_STDLIB_|^LV_STD.*_INCLUDE$|^LV_INTTYPES|^LV_LIMITS|^LV_STDARG|^LV_STDBOOL|^LV_STDDEF|^LV_STDINT/ },
  { page: 'basic', card: '操作系统与时基', re: /^LV_USE_OS$|^LV_OS_|^LV_USE_FREERTOS|^LV_TICK_|^LV_ATTRIBUTE_TICK/ },
  { page: 'basic', card: '内核对象', re: /^LV_(USER_DATA_FREE|USE_USER_DATA_FREE)|^LV_OBJ_|^LV_USE_OBJ_|^LV_USE_PRIVATE_API|^LV_USE_USER_DATA|^LV_USE_EXT_DATA|^LV_USE_EXT_CLICK_AREA|^LV_USE_GROUP|^LV_USE_FLOAT|^LV_USE_LARGE_COORD|^LV_ENABLE_GLOBAL_CUSTOM|^LV_GLOBAL_|^LV_USE_ATTR|^LV_DISP_.*LIMIT/ },
];
