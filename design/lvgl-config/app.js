/* LVGL 配置面板交互原型（静态演示，不写回工程文件） */
(() => {
  const M = window.LVGL_MODEL;
  const VERSIONS = Object.keys(M.props);
  const INSTALLED = new Set(['v7.11.0', 'v8.4.0', 'v9.6.0']);
  const PAGES = M.pages;
  const PAGE_BY_ID = Object.fromEntries(PAGES.map((p) => [p.id, p]));

  const CHIPS = {
    f103: { id: 'f103', name: 'STM32F103C8T6', core: 'Cortex-M3', ram: '64 KB', flash: '128 KB', dma2d: false },
    f407: { id: 'f407', name: 'STM32F407VET6', core: 'Cortex-M4F', ram: '192 KB', flash: '512 KB', dma2d: true },
  };

  const CARD_DESC = {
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
    '演示程序': '官方演示程序，仅用于评估效果，会占用大量 Flash。',
    '示例': '官方示例代码，仅作参考。',
    '构建选项': '构建开关与编译器属性宏。',
    '编译器设置': '字节序、GC 与 API 兼容层等编译器相关配置。',
    '内存函数与标准库': '标准库头文件路径与内存函数来源。',
  };

  const NUM_SCALE = {
    LV_MEM_SIZE: { scale: 1024, unit: 'KB' },
    LV_LAYER_SIMPLE_BUF_SIZE: { scale: 1024, unit: 'KB' },
    LV_DRAW_LAYER_SIMPLE_BUF_SIZE: { scale: 1024, unit: 'KB' },
    LV_DISP_ROT_MAX_BUF: { scale: 1024, unit: 'KB' },
    LV_GPU_SDL_LRU_SIZE: { scale: 1024 * 1024, unit: 'MB' },
  };

  const state = {
    version: 'v8.4.0',
    page: 'basic',
    chip: 'f103',
    q: '',
    scope: 'all',
    values: {},
    dirs: {},
    drawer: { open: false, onlyModified: false },
  };

  /* ------------------------------------------------------------ helpers */
  const $ = (sel, root = document) => root.querySelector(sel);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function parseScaled(p, version = state.version) {
    const d = String(p.d);
    const scaled = NUM_SCALE[p.n];
    let raw = d;
    const expr = d.match(/^\(\s*(\d+)[Uu]?\s*\*\s*(\d+)[Uu]?\s*\)$/);
    if (expr) raw = String(Number(expr[1]) * Number(expr[2]));
    const num = Number(raw);
    if (!Number.isFinite(num)) return { num: 0, unit: '', value: d };
    if (scaled) return { num: num / scaled.scale, unit: scaled.unit, value: num };
    return { num, unit: unitOf(p.n), value: num };
  }

  function unitOf(name) {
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

  const COLOR_LABEL = {
    1: '1 bit',
    8: '8 bit RGB332',
    16: '16 bit RGB565',
    24: '24 bit RGB888',
    32: '32 bit ARGB8888',
  };

  function enumLabel(name, value) {
    const raw = String(value);
    if (name === 'LV_COLOR_DEPTH') return COLOR_LABEL[raw] || raw;
    if (/^LV_COLOR_FORMAT_/.test(raw)) return raw.replace('LV_COLOR_FORMAT_', '');
    if (name === 'LV_LOG_LEVEL') return raw.replace('LV_LOG_LEVEL_', '');
    if (name === 'LV_TXT_ENC') return raw.replace('LV_TXT_ENC_', '');
    if (name === 'LV_FONT_DEFAULT') return raw.replace('LV_FONT_DEFAULT_', '').replace('&lv_font_', '').toUpperCase();
    if (name === 'LV_USE_OS') return raw.replace('LV_OS_', '');
    if (name === 'LV_USE_STDLIB_MALLOC' || name === 'LV_USE_STDLIB_STRING' || name === 'LV_USE_STDLIB_SPRINTF') {
      return raw.replace('LV_STDLIB_', '');
    }
    if (/RENDER_MODE$/.test(name)) return raw.replace('LV_DISPLAY_RENDER_MODE_', '');
    return raw.replace(/^LV_[A-Z0-9]+_/, '');
  }

  function defaultsFor(version) {
    const vals = {};
    for (const p of M.props[version]) {
      if (p.t === 'bool') vals[p.n] = (p.n === 'LV_USE_FILESYSTEM' || p.n.startsWith('LV_USE_FS_')) ? false : p.d === '1';
      else if (p.t === 'num') vals[p.n] = parseScaled(p, version).num;
      else vals[p.n] = p.d;
    }
    return vals;
  }

  function valuesFor(version) {
    if (!state.values[version]) state.values[version] = defaultsFor(version);
    return state.values[version];
  }

  function countFor(version, page) {
    return M.props[version].filter((p) => p.p === page).length;
  }

  function hardwareReason(p) {
    if (p.s === 'host') return '仅桌面 / Linux 目标可用';
    if (p.s === 'vendor') {
      if (/DMA2D/.test(p.n)) return CHIPS[state.chip].dma2d ? null : '当前芯片无 DMA2D 硬件加速';
      return '当前芯片无该硬件加速器';
    }
    return null;
  }

  /* CubeMX 式依赖：父项关闭时，子项灰显但保留在页面上 */
  const DEPS = [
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

  function dependencyReason(p) {
    const vals = valuesFor(state.version);
    for (const dep of DEPS) {
      if (dep.parent === p.n || !dep.child.test(p.n)) continue;
      const pv = vals[dep.parent];
      if (pv === undefined) continue;
      if (dep.mode === 'off') {
        if (pv !== false) return `关闭 ${dep.parent} 后才能配置`;
        continue;
      }
      if (dep.mode === 'enum') {
        if (pv !== dep.value) return `需将 ${dep.parent} 设为 ${dep.value}`;
        continue;
      }
      if (pv !== true) return `需先开启 ${dep.parent}`;
    }
    const fsMatch = p.n.match(/^LV_FS_([A-Z0-9_]+)_(LETTER|PATH|CACHE_SIZE)$/);
    if (fsMatch) {
      const parent = `LV_USE_FS_${fsMatch[1]}`;
      if (vals[parent] !== undefined && vals[parent] !== true) return `需先开启 ${parent}`;
    }
    return null;
  }

  function isUnavailable(p) {
    return hardwareReason(p) || dependencyReason(p);
  }

  function isModified(p) {
    const vals = valuesFor(state.version);
    if (p.t === 'bool') return vals[p.n] !== (p.d === '1');
    if (p.t === 'num') return vals[p.n] !== parseScaled(p, state.version).num;
    return String(vals[p.n]) !== String(p.d);
  }

  function modifiedCount(version = state.version) {
    return M.props[version].filter(isModified).length;
  }

  /* ------------------------------------------------------------ tooltip */
  const tipEl = $('#tip');
  let tipOwner = null;

  function showTip(el) {
    const text = el.getAttribute('data-tip');
    if (!text) return;
    tipOwner = el;
    const name = el.getAttribute('data-tip-name');
    tipEl.innerHTML = (name ? `<span class="tip-name">${esc(name)}</span>` : '') + esc(text);
    tipEl.hidden = false;
    tipEl.classList.remove('below');
    const r = el.getBoundingClientRect();
    const w = Math.min(tipEl.offsetWidth, window.innerWidth - 16);
    tipEl.style.left = '0px';
    tipEl.style.top = '-9999px';
    const h = tipEl.offsetHeight;
    let below = false;
    let top = r.top - h - 9;
    if (top < 8) { below = true; top = r.bottom + 9; }
    let left = Math.min(Math.max(8, r.left - 6), window.innerWidth - w - 8);
    tipEl.classList.toggle('below', below);
    tipEl.style.left = `${left}px`;
    tipEl.style.top = `${top}px`;
    const arrow = Math.min(Math.max(14, r.left - left + 4), Math.max(14, w - 16));
    tipEl.style.setProperty('--arrow-x', `${arrow}px`);
  }

  function hideTip() {
    tipEl.hidden = true;
    tipOwner = null;
  }

  document.addEventListener('mouseover', (e) => {
    const el = e.target.closest?.('[data-tip]');
    if (!el || el === tipOwner) return;
    showTip(el);
  });
  document.addEventListener('mouseout', (e) => {
    const el = e.target.closest?.('[data-tip]');
    if (!el) return;
    if (e.relatedTarget && el.contains(e.relatedTarget)) return;
    hideTip();
  });
  document.addEventListener('focusin', (e) => {
    const el = e.target.closest?.('[data-tip]');
    if (el) showTip(el);
  });
  document.addEventListener('focusout', hideTip);
  window.addEventListener('scroll', hideTip, true);

  /* ------------------------------------------------------------ dropdown */
  const menuEl = $('#ddMenu');
  let menuCleanup = null;

  function closeMenu() {
    menuEl.hidden = true;
    menuEl.innerHTML = '';
    document.querySelectorAll('.dd-trigger.open').forEach((t) => t.classList.remove('open'));
    if (menuCleanup) { menuCleanup(); menuCleanup = null; }
  }

  function openMenu(trigger, items, onPick, head) {
    if (!menuEl.hidden && trigger.classList.contains('open')) { closeMenu(); return; }
    closeMenu();
    trigger.classList.add('open');
    menuEl.innerHTML =
      (head ? `<div class="dd-head">${esc(head)}</div>` : '') +
      items.map((it, i) => `
        <button class="dd-item ${it.active ? 'active' : ''} ${it.disabled ? 'disabled' : ''}" data-i="${i}" ${it.disabled ? 'disabled' : ''}>
          <span class="mono">${esc(it.label)}</span>
          ${it.tag ? `<span class="tag">${esc(it.tag)}</span>` : ''}
        </button>`).join('');
    menuEl.hidden = false;
    const r = trigger.getBoundingClientRect();
    menuEl.style.minWidth = `${Math.max(r.width, 190)}px`;
    menuEl.style.left = `${Math.min(r.left, window.innerWidth - Math.max(r.width, 190) - 10)}px`;
    const mh = menuEl.offsetHeight;
    let top = r.bottom + 5;
    if (top + mh > window.innerHeight - 8) top = Math.max(8, r.top - mh - 5);
    menuEl.style.top = `${top}px`;
    menuEl.querySelectorAll('.dd-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        const it = items[Number(btn.dataset.i)];
        if (it.disabled) return;
        closeMenu();
        onPick(it);
      });
    });
    const onDown = (ev) => { if (!menuEl.contains(ev.target) && !trigger.contains(ev.target)) closeMenu(); };
    const onKey = (ev) => { if (ev.key === 'Escape') closeMenu(); };
    setTimeout(() => document.addEventListener('mousedown', onDown), 0);
    document.addEventListener('keydown', onKey);
    menuCleanup = () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }

  /* ------------------------------------------------------------ summary */
  function renderSummary() {
    const v = state.version;
    const props = M.props[v];
    const headVer = $('#headVer');
    if (headVer) headVer.textContent = v;
    const pageTotal = pageList().length - 1;

    $('#summary').innerHTML = `
      <div class="sum-card slim">
        <label class="toggle">
          <input type="checkbox" id="lvEnabled" checked>
          <i></i><span>已启用</span>
        </label>
        <span class="sum-card-note">运行中</span>
      </div>

      <div class="sum-card slim">
        <span class="sum-label">版本</span>
        <div class="dd" style="flex:1;max-width:250px">
          <button class="dd-trigger compact" id="verTrigger" title="packages/middleware/lvgl-${esc(v.replace(/^v/, ''))}">
            <span class="dd-text">LVGL ${esc(v)}</span><span class="chev">▼</span>
          </button>
        </div>
        <span class="pill-chip ok">已安装</span>
      </div>

      <div class="sum-hint">
        <span>属性按已安装版本动态生成</span>
        <span class="foot-dot"></span>
        <span><b>${props.length}</b> 项 · <b>${pageTotal}</b> 个页面</span>
        <span class="foot-dot"></span>
        <span>写入 lv_conf.h</span>
        <button class="chip-btn" id="chipSwitchSummary" style="margin-left:auto">目标 ${esc(CHIPS[state.chip].name)}<span class="chev">▾</span></button>
      </div>`;

    $('#verTrigger').addEventListener('click', (e) => {
      e.stopPropagation();
      const installed = VERSIONS.filter((x) => INSTALLED.has(x));
      openMenu($('#verTrigger'), installed.map((x) => ({
        label: x,
        value: x,
        active: x === state.version,
      })), (it) => switchVersion(it.value), '包管理器中已安装的 LVGL 版本');
    });

    $('#chipSwitchSummary').addEventListener('click', (e) => {
      e.stopPropagation();
      openMenu($('#chipSwitchSummary'), Object.values(CHIPS).map((c) => ({ label: c.name, value: c.id, active: c.id === state.chip, tag: c.core })), (it) => {
        state.chip = it.value;
        sanitizeDirs();
        syncUrl();
        render(true);
        toast(`目标芯片已切换为 ${CHIPS[it.value].name}，参数可用性与目录已重新校验`);
      }, '工程中的目标芯片');
    });

    $('#lvEnabled').addEventListener('change', (e) => {
      $('.lv-modal').classList.toggle('off', !e.target.checked);
      toast(e.target.checked ? 'LVGL 已启用' : 'LVGL 已停用，面板参数会保留');
    });
  }

  /* ------------------------------------------------------------ nav */
  function pageList() {
    return PAGES.filter((p) => p.special || countFor(state.version, p.id) > 0);
  }

  function renderNav() {
    const current = state.page;
    const groups = [];
    for (const p of pageList()) {
      let g = groups.find((x) => x.name === p.group);
      if (!g) { g = { name: p.group, items: [] }; groups.push(g); }
      g.items.push(p);
    }
    $('#nav').innerHTML = groups.map((g, gi) => `
      <div class="nav-group">${esc(g.name)}</div>
      ${g.items.map((p) => `
        <button class="nav-item ${p.id === current ? 'on' : ''} ${p.special ? 'special' : ''}" data-page="${p.id}">
          <span class="nav-name">${esc(p.name)}</span>
          <span class="nav-count">${p.special ? '→' : countFor(state.version, p.id)}</span>
        </button>`).join('')}
      ${gi < groups.length - 1 ? '<div class="nav-sep"></div>' : ''}
    `).join('');

    $('#nav').querySelectorAll('[data-page]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.page = btn.dataset.page;
        state.q = '';
        syncUrl();
        render();
      });
    });
  }

  /* ------------------------------------------------------------ page head */
  function renderHead() {
    const page = PAGE_BY_ID[state.page];
    const total = countFor(state.version, state.page);
    const vals = valuesFor(state.version);
    const depthProp = M.props[state.version].find((p) => p.n === 'LV_COLOR_DEPTH' || p.n === 'LV_COLOR_FORMAT_DEFAULT');
    const isDir = state.page === 'dirs';
    const fsProps = M.props[state.version].filter((p) => p.n === 'LV_USE_FILESYSTEM' || p.n.startsWith('LV_USE_FS_'));
    const fsOn = fsProps.filter((p) => valuesFor(state.version)[p.n] === true).length;
    const fsChip = state.page === 'fs' ? (fsOn ? `<span class="pill-chip ok">已启用 ${fsOn} 个后端</span>` : '<span class="pill-chip muted">全部后端默认关闭</span>') : '';

    const head = $('#pageHead');
    head.innerHTML = `
      <div class="page-title-row">
        <span class="page-title">${esc(page.name)}</span>
        ${isDir
          ? `<span class="pill-chip info">${esc(state.version)}</span><span class="pill-chip muted">仅复制勾选目录</span>`
          : state.q
            ? `<span class="pill-chip info">全版本 ${M.props[state.version].length} 项</span><span class="pill-chip muted">搜索中</span>`
            : `<span class="pill-chip info">${total} 项</span><span class="pill-chip muted">v${esc(state.version.replace(/^v/, ''))} 模板</span>${fsChip}`}
      </div>
      <p class="page-desc">${esc(page.desc)}</p>
      <div class="page-toolbar">
        ${isDir ? `
          <div class="seg" id="presetSeg">
            <button data-preset="min">最小</button>
            <button data-preset="recommend" class="on">推荐</button>
            <button data-preset="full">完整</button>
          </div>
          <button class="chip-btn" id="chipSwitch">目标芯片：${esc(CHIPS[state.chip].name)}<span class="chev">▾</span></button>
          <div class="toolbar-right">
            <button class="link-btn" id="selectAll">全选可用</button>
            <button class="link-btn" id="selectNone">全部清空</button>
          </div>`
        : `
          <label class="search-box">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
            <input id="searchInput" placeholder="搜索参数名或中文说明，例如 内存、DMA2D、LV_LOG" value="${esc(state.q)}">
            <span class="search-kbd">/</span>
          </label>
          <div class="seg" id="scopeSeg">
            <button data-scope="all" class="${state.scope === 'all' ? 'on' : ''}">全部</button>
            <button data-scope="mcu" class="${state.scope === 'mcu' ? 'on' : ''}">仅本芯片可用</button>
          </div>
          <div class="toolbar-right">
            <span class="sum-note">色深 ${esc(depthProp ? enumLabel(depthProp.n, vals[depthProp.n]) : '—')}</span>
            <button class="link-btn" id="resetPage">恢复本页默认</button>
          </div>`}
      </div>`;

    const search = $('#searchInput');
    if (search) {
      search.addEventListener('input', () => {
        state.q = search.value.trim();
        renderBody();
      });
      search.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') { search.value = ''; state.q = ''; renderBody(); }
      });
    }
    head.querySelectorAll('#scopeSeg button').forEach((b) => b.addEventListener('click', () => {
      state.scope = b.dataset.scope;
      render();
    }));
    if (isDir) {
      head.querySelectorAll('#presetSeg button').forEach((b) => b.addEventListener('click', () => {
        applyPreset(b.dataset.preset);
        render();
      }));
      $('#chipSwitch')?.addEventListener('click', (e) => {
        e.stopPropagation();
        openMenu($('#chipSwitch'), Object.values(CHIPS).map((c) => ({ label: c.name, value: c.id, active: c.id === state.chip, tag: c.core })), (it) => {
          state.chip = it.value;
          sanitizeDirs();
          syncUrl();
          render(true);
          toast(`目标芯片已切换为 ${CHIPS[it.value].name}，目录可用性已重新校验`);
        }, '工程中的目标芯片');
      });
      $('#selectAll')?.addEventListener('click', () => { selectDirPreset('full'); render(); });
      $('#selectNone')?.addEventListener('click', () => { dirSet().clear(); render(); });
    } else {
      $('#resetPage')?.addEventListener('click', () => {
        const vals = valuesFor(state.version);
        for (const p of M.props[state.version].filter((x) => x.p === state.page)) {
          vals[p.n] = p.t === 'bool' ? p.d === '1' : p.t === 'num' ? parseScaled(p, state.version).num : p.d;
        }
        render(true);
        toast('本页参数已恢复为 v' + state.version.replace(/^v/, '') + ' 默认值');
      });
    }
  }

  /* ------------------------------------------------------------ rows */
  function rowHtml(p, hideReason = false) {
    const vals = valuesFor(state.version);
    const hard = hardwareReason(p);
    const dep = dependencyReason(p);
    const reason = hard || dep;
    const disabled = Boolean(reason);
    const modified = isModified(p);
    const value = vals[p.n];

    let control = '';
    if (p.t === 'bool') {
      control = `<label class="switch ${disabled ? 'is-disabled' : ''}">
        <input type="checkbox" data-bind="${esc(p.n)}" ${value ? 'checked' : ''} ${disabled ? 'disabled' : ''}>
        <i></i><span>${value ? '启用' : '关闭'}</span>
      </label>`;
    } else if (p.t === 'num') {
      const unit = NUM_SCALE[p.n]?.unit ?? parseScaled(p).unit;
      control = `<div class="num">
        <input type="number" step="any" value="${esc(value)}" data-bind="${esc(p.n)}" ${disabled ? 'disabled' : ''}>
        ${unit ? `<span class="unit">${esc(unit)}</span>` : ''}
      </div>`;
    } else if (p.t === 'enum') {
      control = `<div class="dd">
        <button class="dd-trigger compact" data-dd="enum" data-name="${esc(p.n)}" ${disabled ? 'disabled' : ''}>
          <span class="dd-text" title="${esc(value)}">${esc(enumLabel(p.n, value))}</span><span class="chev">▼</span>
        </button>
      </div>`;
    } else {
      control = `<input class="text-input" value="${esc(value)}" placeholder="未设置" data-bind="${esc(p.n)}" ${disabled ? 'disabled' : ''}>`;
    }

    const tag = p.s === 'test' ? '<span class="pill-chip warn" style="height:15px;font-size:8.5px">仅测试</span>' : '';
    return `
      <div class="prop-row ${disabled ? 'disabled' : ''} ${modified ? 'modified' : ''}" data-row="${esc(p.n)}">
        <div class="prop-label" tabindex="0" data-tip="${esc(p.tip + (dep ? `（${dep}）` : ''))}" data-tip-name="${esc(p.n)}">
          <span class="name">${esc(p.n)}</span>${tag}
        </div>
        <div class="prop-control">${control}</div>
        ${hard && !hideReason ? `<div class="row-reason">◇ ${esc(hard)}</div>` : ''}
      </div>`;
  }

  function bindRows(root) {
    root.querySelectorAll('[data-bind]').forEach((el) => {
      const name = el.dataset.bind;
      const p = M.props[state.version].find((x) => x.n === name);
      if (!p) return;
      const evt = el.type === 'checkbox' || el.tagName === 'SELECT' ? 'change' : 'input';
      el.addEventListener(evt, () => {
        const vals = valuesFor(state.version);
        if (p.t === 'bool') { vals[name] = el.checked; render(true); return; }
        if (p.t === 'num') vals[name] = Number(el.value) || 0;
        else vals[name] = el.value;
        el.closest('.prop-row')?.classList.toggle('modified', isModified(p));
        renderFooter();
      });
    });

    root.querySelectorAll('[data-dd="enum"]').forEach((trigger) => {
      trigger.addEventListener('click', (e) => {
        e.stopPropagation();
        if (trigger.disabled) return;
        const p = M.props[state.version].find((x) => x.n === trigger.dataset.name);
        if (!p) return;
        const opts = p.o || ['16', '32'];
        const current = String(valuesFor(state.version)[p.n]);
        openMenu(trigger, opts.map((o) => ({ label: enumLabel(p.n, o), value: o, active: o === current, tag: o === current ? '当前' : '' })), (it) => {
          valuesFor(state.version)[p.n] = it.value;
          render(true);
        }, `${p.n} 可选值`);
      });
    });
  }

  /* ------------------------------------------------------------ body */
  function cardHtml(card, props) {
    const desc = CARD_DESC[card] || `${card}相关参数`;
    const blocked = props.map((p) => isUnavailable(p)).filter(Boolean);
    const allBlocked = blocked.length === props.length && props.length > 0;
    return `
      <section class="prop-card">
        <h3>
          <span class="dot"></span>
          <span>${esc(card)}</span>
          <span class="count" data-tip="${esc(desc)}" data-tip-name="${esc(card)}">${props.length}</span>
        </h3>
        ${allBlocked ? `<div class="card-reason">${esc(blocked[0])}</div>` : ''}
        <div class="prop-rows">${props.map((p) => rowHtml(p, allBlocked)).join('')}</div>
      </section>`;
  }

  function renderCards(props) {
    const byCard = new Map();
    for (const p of props) {
      if (!byCard.has(p.c)) byCard.set(p.c, []);
      byCard.get(p.c).push(p);
    }
    const cards = [...byCard.entries()];
    const left = [];
    const right = [];
    let lh = 0;
    let rh = 0;
    for (const entry of cards) {
      const h = entry[1].length + 3;
      if (lh <= rh) { left.push(entry); lh += h; } else { right.push(entry); rh += h; }
    }
    const col = (list) => `<div class="cards-col">${list.map(([c, ps]) => cardHtml(c, ps)).join('')}</div>`;
    return `<div class="cards">${col(left)}${col(right)}</div>`;
  }

  function renderSearch() {
    const q = state.q.toLowerCase();
    const hits = M.props[state.version].filter((p) =>
      p.n.toLowerCase().includes(q) || p.tip.toLowerCase().includes(q) || p.c.toLowerCase().includes(q));
    const groups = new Map();
    for (const p of hits) {
      const key = p.p;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(p);
    }
    const shown = hits.slice(0, 80);
    const listHtml = [...groups.entries()].map(([page, arr]) => `
      <div class="result-group">
        <div class="result-group-head">
          ${esc(PAGE_BY_ID[page]?.name ?? page)}
          <span class="tag">${arr.length} 项命中</span>
        </div>
        ${arr.slice(0, 24).map((p) => `
          <div class="result-row">
            <span class="macro">${esc(p.n)}</span>
            <span class="desc" title="${esc(p.tip)}">${esc(p.tip)}</span>
            <button class="go" data-go-page="${p.p}" data-go-name="${esc(p.n)}">定位</button>
          </div>`).join('')}
      </div>`).join('');
    return `
      <p class="search-summary">在 v${esc(state.version.replace(/^v/, ''))} 的 <b>${M.props[state.version].length}</b> 项参数中找到 <b>${hits.length}</b> 项${hits.length > shown.length ? '（下列仅展示前 80 项）' : ''}</p>
      ${listHtml || '<div class="result-group"><div class="result-group-head">没有匹配的参数<span class="tag">0 项</span></div></div>'}`;
  }

  function bindSearch(root) {
    root.querySelectorAll('[data-go-page]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const name = btn.dataset.goName;
        state.page = btn.dataset.goPage;
        state.q = '';
        syncUrl();
        render();
        requestAnimationFrame(() => {
          const row = document.querySelector(`[data-row="${CSS.escape(name)}"]`);
          if (row) {
            row.scrollIntoView({ block: 'center', behavior: 'smooth' });
            row.classList.add('flash');
            setTimeout(() => row.classList.remove('flash'), 900);
          }
        });
      });
    });
  }

  function renderBody() {
    const body = $('#pageBody');
    body.classList.toggle('dir-mode', state.page === 'dirs');
    if (state.page === 'dirs') { body.innerHTML = renderDirs(); bindDirs(body); renderFooter(); return; }
    if (state.q) {
      body.innerHTML = renderSearch();
      bindSearch(body);
      renderFooter();
      return;
    }
    let props = M.props[state.version].filter((p) => p.p === state.page);
    if (state.scope === 'mcu') props = props.filter((p) => !hardwareReason(p) && p.s !== 'test');
    body.innerHTML = renderCards(props);
    bindRows(body);
    renderFooter();
  }

  /* ------------------------------------------------------------ directories */
  function dirSet(version = state.version) {
    if (!state.dirs[version]) state.dirs[version] = new Set(defaultDirs(version));
    return state.dirs[version];
  }

  function dirFlags(d, version) {
    const flags = [];
    if (d.required) flags.push({ cls: 'req', text: '必需' });
    if (d.noDma2d) flags.push(CHIPS[state.chip].dma2d ? { cls: 'lock', text: 'DMA2D' } : { cls: 'no', text: '芯片不支持' });
    if (d.vendorOnly) flags.push({ cls: 'no', text: '非 ST 平台' });
    if (d.hostOnly) flags.push({ cls: 'host', text: '仅桌面' });
    if (d.testOnly) flags.push({ cls: 'test', text: '仅测试' });
    if (!flags.length && !d.required) flags.push({ cls: 'lock', text: '可选' });
    return flags;
  }

  function dirBlocked(d) {
    if (d.noDma2d && !CHIPS[state.chip].dma2d) return '当前芯片没有 DMA2D 加速器';
    if (d.vendorOnly) return '非 ST 平台的加速器，当前工程不使用';
    if (d.hostOnly) return '仅桌面 / Linux 目标可用';
    if (d.testOnly) return '仅单元测试使用，不进入固件';
    return null;
  }

  function defaultDirs(version, mode = 'recommend') {
    const list = M.dirs[version];
    if (mode === 'min') return list.filter((d) => d.required).map((d) => d.path);
    if (mode === 'full') return list.filter((d) => !dirBlocked(d)).map((d) => d.path);
    return list
      .filter((d) => (d.required || d.path.startsWith('src/')) && !dirBlocked(d))
      .map((d) => d.path);
  }

  function applyPreset(mode) {
    state.dirs[state.version] = new Set(defaultDirs(state.version, mode));
  }

  function selectDirPreset(mode) {
    state.dirs[state.version] = new Set(defaultDirs(state.version, mode));
  }

  function sanitizeDirs() {
    const set = dirSet();
    for (const d of M.dirs[state.version]) if (dirBlocked(d)) set.delete(d.path);
  }

  function parseSize(text) {
    const m = String(text).match(/([\d.]+)\s*(KB|MB|B)/i);
    if (!m) return 0;
    const n = Number(m[1]);
    return m[2].toUpperCase() === 'MB' ? n * 1024 * 1024 : m[2].toUpperCase() === 'KB' ? n * 1024 : n;
  }

  function formatSize(bytes) {
    if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
    if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${bytes} B`;
  }

  function dirGroups(version) {
    const list = M.dirs[version];
    const groups = [
      { name: '可选源码', desc: '按功能裁剪，去掉未使用的控件与后端', items: list.filter((d) => !d.required && d.path.startsWith('src/')) },
      { name: '示例与文档', desc: '评估用，正式工程建议不生成', items: list.filter((d) => /^(demos|examples|docs)\b/.test(d.path)) },
      { name: '构建与测试', desc: '构建脚本与测试代码', items: list.filter((d) => /^(tests|env_support)\b/.test(d.path) || d.testOnly) },
    ];
    return groups.filter((g) => g.items.length);
  }

  function renderDirs() {
    const list = M.dirs[state.version];
    const set = dirSet();
    const required = list.filter((d) => d.required);
    const requiredBytes = required.reduce((sum, d) => sum + parseSize(d.size), 0);

    const reqBand = `
      <div class="dir-required">
        <div class="dir-required-head">
          <span class="req-title">必需目录</span>
          <span class="g-desc">运行时必需，已自动勾选，不能取消</span>
          <span class="g-count">${required.length} 个 · ${formatSize(requiredBytes)}</span>
        </div>
        <div class="req-chips">
          ${required.map((d) => `<span class="req-chip" data-tip="${esc(d.desc)}" data-tip-name="${esc(d.path)}"><i>✓</i>${esc(d.path)}</span>`).join('')}
        </div>
      </div>`;

    const groups = dirGroups(state.version).map((g) => {
      const selected = g.items.filter((d) => set.has(d.path)).length;
      return `
        <div class="dir-group">
          <span>${esc(g.name)}</span>
          <span class="g-desc">${esc(g.desc)}</span>
          <span class="g-count">${selected} / ${g.items.length}</span>
        </div>
        ${g.items.map((d) => {
          const blocked = dirBlocked(d);
          const checked = set.has(d.path);
          return `
            <div class="dir-row ${blocked ? 'disabled' : ''}" data-dir="${esc(d.path)}">
              <input class="box" type="checkbox" ${checked ? 'checked' : ''} ${blocked ? 'disabled' : ''}>
              <span class="path" data-tip="${esc(d.desc + (blocked ? `（${blocked}）` : ''))}" data-tip-name="${esc(d.path)}">${esc(d.path)}</span>
              <span class="size">${esc(d.size)}</span>
              <span class="flags">${dirFlags(d, state.version).map((f) => `<span class="dir-flag ${f.cls}">${esc(f.text)}</span>`).join('')}</span>
            </div>`;
        }).join('')}`;
    }).join('');

    const selected = list.filter((d) => set.has(d.path) || d.required);
    const bytes = selected.reduce((sum, d) => sum + parseSize(d.size), 0);
    const blockedCount = list.filter((d) => dirBlocked(d)).length;

    return `
      <div class="dir-layout">
        <div class="dir-tree">
          <div class="dir-toolbar">
            <span class="sum-note">目录来源 <b style="font-family:var(--font-mono);color:var(--text)">packages/middleware/lvgl-${esc(state.version.replace(/^v/, ''))}</b></span>
            <span style="margin-left:auto" class="pill-chip muted">${list.length} 个目录</span>
            <span class="pill-chip ${blockedCount ? 'warn' : 'ok'}">${blockedCount} 个不可用</span>
          </div>
          ${reqBand}
          ${groups}
        </div>
        <div class="dir-side">
          <div class="side-card">
            <div class="side-title">生成摘要</div>
            <div class="big-num">${selected.length}<small>/ ${list.length} 个目录</small></div>
            <div class="side-kv"><span>复制体积</span><b>${formatSize(bytes)}</b></div>
            <div class="side-kv"><span>目标芯片</span><b>${esc(CHIPS[state.chip].name)}</b></div>
            <div class="side-kv"><span>生成到</span><b>Middlewares/LVGL</b></div>
            <div class="side-kv"><span>已排除</span><b>${blockedCount} 个</b></div>
            <div class="side-note">生成时只复制勾选的目录；未勾选的源码不会出现在工程里，也不会参与编译。</div>
            ${blockedCount ? `<div class="side-note warn">已自动排除 ${blockedCount} 个当前芯片不支持或仅桌面可用的目录。</div>` : ''}
          </div>
        </div>
      </div>`;
  }

  function bindDirs(root) {
    root.querySelectorAll('.dir-row').forEach((row) => {
      const path = row.dataset.dir;
      const box = $('.box', row);
      const toggle = () => {
        if (!box.disabled) return;
        toast('该目录为必需目录或当前芯片不支持，不能修改');
      };
      row.addEventListener('click', (e) => {
        if (e.target === box) return;
        if (box.disabled) { if (e.target.closest('.path')) return; toggle(); return; }
        box.checked = !box.checked;
        box.dispatchEvent(new Event('change'));
      });
      box.addEventListener('change', () => {
        const set = dirSet();
        if (box.checked) set.add(path); else set.delete(path);
        renderBody();
      });
    });
    root.querySelectorAll('[data-preset-quick]').forEach((btn) => {
      btn.addEventListener('click', () => { applyPreset(btn.dataset.presetQuick); render(); });
    });
  }

  /* ------------------------------------------------------------ footer */
  function renderFooter() {
    const foot = $('#pageFoot');
    const version = state.version;
    const props = M.props[version];
    const modified = modifiedCount();
    if (state.page === 'dirs') {
      const set = dirSet();
      const list = M.dirs[version];
      const selected = list.filter((d) => set.has(d.path) || d.required);
      const bytes = selected.reduce((sum, d) => sum + parseSize(d.size), 0);
      foot.innerHTML = `
        <div class="foot-stats">
          <span><b>${selected.length}</b> 个目录</span><span class="foot-dot"></span>
          <span>预计 <b>${formatSize(bytes)}</b></span><span class="foot-dot"></span>
          <span>仅生成勾选内容</span>
        </div>
        <div class="foot-actions">
          <button class="btn ghost" id="footReset">恢复推荐</button>
          <button class="btn" id="footPreview">查看目录清单</button>
        </div>`;
      $('#footReset')?.addEventListener('click', () => { applyPreset('recommend'); render(); });
      $('#footPreview')?.addEventListener('click', () => {
        const names = selected.map((d) => d.path).join('、');
        toast(`生成时将复制 ${selected.length} 个目录：${names.slice(0, 80)}${names.length > 80 ? '…' : ''}`);
      });
      return;
    }
    const pageCount = countFor(version, state.page);
    foot.innerHTML = `
      <div class="foot-stats">
        <span>v<b>${esc(version.replace(/^v/, ''))}</b></span><span class="foot-dot"></span>
        <span>共 <b>${props.length}</b> 项，本页 <b>${pageCount}</b> 项</span><span class="foot-dot"></span>
        <span>已修改 <b>${modified}</b> 项</span><span class="foot-dot"></span>
        <span>配置自动保存到工程，生成在「代码生成」界面执行</span>
      </div>
      <div class="foot-actions">
        <button class="btn ghost" id="footResetAll">全部恢复默认</button>
        <button class="btn" id="footConf">查看 lv_conf.h</button>
      </div>`;

    $('#footResetAll')?.addEventListener('click', () => {
      state.values[version] = defaultsFor(version);
      render(true);
      toast('已恢复 v' + version.replace(/^v/, '') + ' 的全部默认参数');
    });
    $('#footConf')?.addEventListener('click', () => openDrawer());
  }

  /* ------------------------------------------------------------ render */
  function render(preserveScroll = false) {
    const body = $('#pageBody');
    const scroll = preserveScroll ? body.scrollTop : 0;
    const page = PAGE_BY_ID[state.page];
    if (!page) state.page = pageList()[0].id;
    renderSummary();
    renderNav();
    renderHead();
    renderBody();
    body.scrollTop = scroll;
    document.querySelector('.lv-modal').dataset.page = state.page;
    if (state.drawer.open) renderDrawer();
  }

  function switchVersion(next) {
    if (next === state.version) return;
    state.version = next;
    if (!PAGE_BY_ID[state.page] || countFor(next, state.page) === 0) state.page = pageList()[0].id;
    sanitizeDirs();
    syncUrl();
    render();
    toast(`已切换到 LVGL ${next.replace(/^v/, '')}：${M.props[next].length} 项参数，${pageList().length - 1} 个参数页面，目录结构已按该版本刷新`);
  }


  /* ------------------------------------------------------------ lv_conf.h 抽屉（按真实模板渲染） */
  function confValue(p) {
    const v = valuesFor(state.version)[p.n];
    if (p.t === 'bool') return v ? '1' : '0';
    if (p.t === 'num') {
      const s = NUM_SCALE[p.n];
      return s ? `(${v}U * ${s.scale}U)` : String(v);
    }
    return String(v);
  }

  const DEFINE_RE = /^(\s*#\s*define\s+)(LV_[A-Z0-9_]+)(\s+)(.*)$/;

  function propByName(name) {
    return M.props[state.version].find((p) => p.n === name);
  }

  function trailingComment(rest) {
    const m = String(rest).match(/\/\*.*?\*\//);
    return m ? ` ${m[0]}` : '';
  }

  function isCommentLine(line) {
    const t = line.trim();
    return t === '' || t.startsWith('/*') || t.startsWith('*') || t.startsWith('*/') || t.startsWith('//');
  }

  function isDirectiveLine(line) {
    const t = line.trim();
    return /^#\s*(if|ifdef|ifndef|elif|else|endif|undef|include)/.test(t);
  }

  function renderDrawer() {
    if (!state.drawer.open) return;
    const only = state.drawer.onlyModified;
    const hideComments = state.drawer.hideComments;
    const raw = (window.LVGL_TEMPLATES && window.LVGL_TEMPLATES[state.version]) || '';
    const lines = raw.split('\n');
    let html = '';
    let shown = 0;
    for (const line of lines) {
      const m = line.match(DEFINE_RE);
      const prop = m ? propByName(m[2]) : null;
      const modified = prop ? isModified(prop) : false;
      if (only && !modified) continue;
      if (hideComments && isCommentLine(line)) continue;
      shown += 1;
      if (m && prop) {
        const code = modified ? `${m[1]}${m[2]} ${confValue(prop)}${trailingComment(m[4])}` : line;
        html += `<div class="conf-line ${modified ? 'modified' : ''}" data-tip="${esc(prop.tip)}" data-tip-name="${esc(prop.n)}"><span class="c-code">${esc(code)}</span></div>`;
      } else {
        const cls = isCommentLine(line) ? 'comment' : isDirectiveLine(line) ? 'directive' : '';
        html += `<div class="conf-line plain ${cls}"><span class="c-code">${line === '' ? '&nbsp;' : esc(line)}</span></div>`;
      }
    }
    const body = $('#confBody');
    body.innerHTML = shown ? html : '<div class="conf-empty">当前没有已修改的参数，切到「全部」查看完整 lv_conf.h</div>';
    $('#confVer').textContent = state.version;
    $('#confMeta').textContent = `基于 lv_conf_template.h · ${M.props[state.version].length} 项可配置 · ${modifiedCount()} 项已修改`;
    $('#confCount').textContent = only ? `${shown} 项已修改` : `${shown} 行`;
    body.scrollTop = 0;
    bindDrawerTips(body);
  }

  function bindDrawerTips(root) {
    root.querySelectorAll('[data-tip]').forEach((el) => {
      el.addEventListener('mouseenter', () => showTip(el));
      el.addEventListener('mouseleave', hideTip);
    });
  }

  function openDrawer(filter = 'all') {
    state.drawer = { open: true, onlyModified: filter === 'mod', hideComments: state.drawer.hideComments || false };
    $('#confBackdrop').hidden = false;
    $('#confHideComments').checked = Boolean(state.drawer.hideComments);
    document.querySelectorAll('#confSeg button').forEach((b) => b.classList.toggle('on', b.dataset.confFilter === filter));
    renderDrawer();
  }

  function closeDrawer() {
    state.drawer.open = false;
    $('#confBackdrop').hidden = true;
    hideTip();
  }

  function confText() {
    const raw = (window.LVGL_TEMPLATES && window.LVGL_TEMPLATES[state.version]) || '';
    return raw.split('\n').map((line) => {
      const m = line.match(DEFINE_RE);
      const prop = m ? propByName(m[2]) : null;
      if (!m || !prop || !isModified(prop)) return line;
      return `${m[1]}${m[2]} ${confValue(prop)}${trailingComment(m[4])}`;
    }).join('\n');
  }

  /* ------------------------------------------------------------ url / toast */
  function syncUrl() {
    const url = new URL(window.location.href);
    url.searchParams.set('ver', state.version);
    url.searchParams.set('page', state.page);
    url.searchParams.set('chip', state.chip);
    history.replaceState(null, '', url);
  }

  let toastTimer = 0;
  function toast(message, ms = 3200) {
    const el = $('#toast');
    el.innerHTML = `<span class="ico">i</span><span>${esc(message)}</span>`;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, ms);
  }

  /* ------------------------------------------------------------ boot */
  function boot() {
    const params = new URLSearchParams(window.location.search);
    const ver = params.get('ver');
    const page = params.get('page');
    const chip = params.get('chip');
    const q = params.get('q');
    const installedList = VERSIONS.filter((x) => INSTALLED.has(x));
    state.version = ver && M.props[ver] && INSTALLED.has(ver) ? ver : (INSTALLED.has('v8.4.0') ? 'v8.4.0' : (installedList[0] ?? VERSIONS[0]));
    state.chip = chip && CHIPS[chip] ? chip : 'f103';
    state.page = page && PAGE_BY_ID[page] ? page : 'basic';
    state.q = q || '';
    if (!PAGE_BY_ID[state.page]?.special && countFor(state.version, state.page) === 0) state.page = pageList()[0].id;

    $('#closeBtn').addEventListener('click', () => toast('关闭面板（原型中不关闭窗口）'));

    $('#confClose').addEventListener('click', closeDrawer);
    $('#confDone').addEventListener('click', closeDrawer);
    $('#confCopy').addEventListener('click', () => {
      const text = confText();
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).catch(() => undefined);
      toast(`已复制 lv_conf.h 全文（${text.split('\n').length} 行）`);
    });
    $('#confBackdrop').addEventListener('mousedown', (e) => { if (e.target.id === 'confBackdrop') closeDrawer(); });
    $('#confHideComments').addEventListener('change', (e) => { state.drawer.hideComments = e.target.checked; renderDrawer(); });
    document.querySelectorAll('#confSeg button').forEach((b) => b.addEventListener('click', () => {
      state.drawer.onlyModified = b.dataset.confFilter === 'mod';
      document.querySelectorAll('#confSeg button').forEach((x) => x.classList.toggle('on', x === b));
      renderDrawer();
    }));
    render();
    syncUrl();

    const setParam = params.get('set');
    if (setParam) {
      const vals = valuesFor(state.version);
      for (const pair of setParam.split(';')) {
        const [name, rawValue] = pair.split('=');
        if (!name || rawValue === undefined || vals[name] === undefined) continue;
        vals[name] = rawValue === '1' ? true : rawValue === '0' ? false : (Number.isNaN(Number(rawValue)) ? rawValue : Number(rawValue));
      }
      render();
    }

    const openParam = params.get('open');
    if (openParam === 'version') requestAnimationFrame(() => document.getElementById('verTrigger')?.click());
    if (openParam === 'chip') requestAnimationFrame(() => document.getElementById('chipSwitchSummary')?.click());

    const confParam = params.get('conf');
    if (confParam) openDrawer(confParam === 'mod' ? 'mod' : 'all');

    const tipParam = params.get('tip');
    if (tipParam) {
      requestAnimationFrame(() => {
        const el = document.querySelector(`[data-tip-name="${CSS.escape(tipParam)}"]`);
        if (el) showTip(el);
      });
    }

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && state.drawer.open) { closeDrawer(); return; }
      if (e.key === '/' && !/input|textarea/i.test(document.activeElement.tagName)) {
        e.preventDefault();
        $('#searchInput')?.focus();
      }
    });
  }

  boot();
})();
