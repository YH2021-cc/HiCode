import type { LvglOptionValue } from './types.js';

/** 生成 lv_conf.h 时去掉的宏：演示/示例类，复制目录里也不会包含 demos/examples。 */
const STRIP_MACRO =
  /^LV_(BUILD_DEMOS|BUILD_EXAMPLES|USE_DEMO_[A-Z0-9_]+|DEMO_[A-Z0-9_]+)$/;

export function isStrippedLvglMacro(name: string): boolean {
  return STRIP_MACRO.test(name);
}

const DEFINE_RE = /^(\s*#\s*define\s+)([A-Za-z_][A-Za-z0-9_]*)(\s+)(.*)$/;

/** 从官方 lv_conf_template.h 中截取配置正文（从 #ifndef LV_CONF_H 到文件末尾的 LV_CONF_H 结束标记）。 */
export function sliceLvglConfTemplate(source: string): string {
  const lines = source.split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === '#ifndef LV_CONF_H');
  let end = -1;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    if (/^#endif\s*\/\*LV_CONF_H\*\//.test(lines[i]!.trim())) {
      end = i;
      break;
    }
  }
  if (start >= 0 && end > start) return lines.slice(start, end + 1).join('\n');
  return source.trim();
}

/** 解析模板里的数字默认值，支持 (48U * 1024U)、(24 * 1024)、0x10 这类写法。 */
export function parseLvglNumericDefault(raw: string): number {
  const text = String(raw).trim();
  const cleaned = text.replace(/[ULul]/g, '').trim();
  if (/^\(\s*[\d\s*()]+\s*\)$/.test(cleaned)) {
    const inner = cleaned.replace(/[()]/g, '');
    const parts = inner
      .split('*')
      .map((part) => Number(part.trim()))
      .filter((value) => Number.isFinite(value));
    if (parts.length > 0) return parts.reduce((a, b) => a * b, 1);
  }
  if (/^0x[0-9a-f]+$/i.test(cleaned)) return Number.parseInt(cleaned, 16);
  const direct = Number(cleaned);
  return Number.isFinite(direct) ? direct : 0;
}

/** 盘符类宏需要字符字面量：A -> 'A'。 */
export function formatLvglMacroValue(name: string, value: LvglOptionValue): string {
  if (/^LV_FS_[A-Z0-9_]+_LETTER$/.test(name)) {
    const text = String(value).trim();
    if (/^[A-Za-z]$/.test(text)) return `'${text}'`;
    if (/^'.'$/.test(text)) return text;
  }
  return formatLvglValue(value);
}

/** 把面板里的值格式化成写进 lv_conf.h 的文本。 */
export function formatLvglValue(value: LvglOptionValue): string {
  if (typeof value === 'boolean') return value ? '1' : '0';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return '0';
    return String(Math.trunc(value));
  }
  return value;
}

/** 控件类型的默认值（布尔 / 数字 / 文本、枚举）。 */
export function lvglDefaultValue(prop: { t: 'bool' | 'num' | 'text' | 'enum'; d: string }): LvglOptionValue {
  if (prop.t === 'bool') return prop.d === '1';
  if (prop.t === 'num') return parseLvglNumericDefault(prop.d);
  return prop.d;
}

export function lvglValueEquals(a: LvglOptionValue, b: LvglOptionValue): boolean {
  if (typeof a === 'number' || typeof b === 'number') {
    return Number(a) === Number(b);
  }
  if (typeof a === 'boolean' || typeof b === 'boolean') {
    return Boolean(a) === Boolean(b);
  }
  return String(a) === String(b);
}

/** 必需目录：源码与公共头文件。 */
export const LVGL_REQUIRED_DIRS = ['src', 'include'];

const DIR_DESC: Record<string, string> = {
  src: 'LVGL 运行时源码：核心、绘制、字体、控件与驱动。',
  include: 'LVGL 公共头文件（v9.6 起独立目录）。',
  demos: '官方演示程序，仅用于评估，会占用大量 Flash。',
  examples: '官方示例，仅作参考，正式工程不需要。',
  docs: '文档与图片资源，不参与编译。',
  tests: '单元测试与截图比对，不进入固件。',
  env_support: 'CMake / Make / PlatformIO 等构建脚本模板。',
  scripts: '仓库维护脚本。',
  porting: '官方移植模板，参考用。',
  zephyr: 'Zephyr 模块封装。',
  '.github': '仓库 CI 配置，不需要。',
};

export function lvglDirDesc(name: string): string {
  return DIR_DESC[name] ?? '中间件包中的目录。';
}

export function lvglDirTag(name: string): string | undefined {
  if (name === 'demos' || name === 'examples' || name === 'docs') return '评估用';
  if (name === 'tests') return '仅测试';
  if (name === 'env_support' || name === 'scripts' || name === 'zephyr') return '构建脚本';
  if (name === 'porting') return '移植模板';
  return undefined;
}

/**
 * 按真实模板生成 lv_conf.h 正文：
 * - 只替换用户改过的宏，其余保持官方模板默认值与注释
 * - 去掉演示/示例类宏（不复制 demos/examples，它们没有任何作用）
 */
export function renderLvglConf(
  template: string,
  options: Record<string, LvglOptionValue> = {},
  opts: { stripDemo?: boolean } = {},
): string {
  const stripDemo = opts.stripDemo ?? true;
  const lines = sliceLvglConfTemplate(template).split('\n');
  const out: string[] = [];
  for (const line of lines) {
    // LVGL 8 leaves the CMSIS include macro empty in its default template.
    if (/^\s*#define\s+LV_GPU_DMA2D_CMSIS_INCLUDE\b/.test(line) &&
        ['true', '1'].includes(String(options.LV_USE_GPU_STM32_DMA2D))) {
      out.push('#define LV_GPU_DMA2D_CMSIS_INCLUDE "stm32f4xx.h"');
      continue;
    }
    const m = line.match(DEFINE_RE);
    if (!m) {
      out.push(line);
      continue;
    }
    const name = m[2]!;
    if (stripDemo && isStrippedLvglMacro(name)) continue;
    // 文件系统默认关闭：面板里默认是关闭的，生成时也必须写 0
    if (/^(LV_USE_FILESYSTEM|LV_USE_FS_[A-Z0-9_]+)$/.test(name) && !(name in options)) {
      const rest = m[4]!;
      const note = rest.match(/\/\*.*?\*\//);
      out.push(`${m[1]}${name} 0${note ? ` ${note[0]}` : ''}`);
      continue;
    }
    if (!(name in options)) {
      out.push(line);
      continue;
    }
    const rest = m[4]!;
    const comment = rest.match(/\/\*.*?\*\//);
    out.push(`${m[1]}${name} ${formatLvglMacroValue(name, options[name]!)}${comment ? ` ${comment[0]}` : ''}`);
  }
  return `${out.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`;
}
