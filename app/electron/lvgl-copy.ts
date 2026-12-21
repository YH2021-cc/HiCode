import { copyFile, cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { LVGL_REQUIRED_DIRS } from '../shared/lvgl.js';

const dma2dSource = 'src/draw/stm32_dma2d/lv_gpu_stm32_dma2d.c';

// LVGL 8's optional DWT benchmark needs HCLK. CMSIS tracks it in SystemCoreClock.
// Keep the installed package untouched and apply the same adaptation in preview.
export function lvglSplSource(rel: string, text: string) {
  if (rel !== dma2dSource) return text;
  const fields = { CR_MODE: 16, FGPFCCR_ALPHA: 24, FGPFCCR_AM: 16, NLR_PL: 16, NLR_NL: 0 };
  const positions = Object.entries(fields).map(([name, shift]) =>
    `#ifndef DMA2D_${name}_Pos\n#define DMA2D_${name}_Pos ${shift}U\n#endif`).join('\n');
  return text
    .replace('#if LV_USE_GPU_STM32_DMA2D', `#if LV_USE_GPU_STM32_DMA2D
/* HiCode: field positions for STM32F4 SPL headers that expose only masks. */
${positions}`)
    .replace('#if defined(STM32F4) ||', '#if defined(RCC_AHB1ENR_DMA2DEN) || defined(STM32F4) ||')
    .replaceAll('__asm volatile("DSB\\n");', '__DSB();')
    .replace(/\(DWT->CYCCNT \* 1000000\) \/ HAL_RCC_GetHCLKFreq\(\)/g,
    '(uint32_t)(((uint64_t)DWT->CYCCNT * 1000000ULL) / SystemCoreClock)');
}

/** 枚举生成时会复制到工程里的 LVGL 文件（相对 Middlewares/LVGL 的路径）。 */
export async function listLvglFiles(source: string, dirs?: string[]): Promise<string[]> {
  if (!existsSync(source)) return [];
  const required = new Set(LVGL_REQUIRED_DIRS);
  const selected = new Set(Array.isArray(dirs) ? dirs : []);
  const out: string[] = [];
  const walk = async (dir: string, rel: string) => {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const nextRel = rel ? `${rel}/${entry.name}` : entry.name;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(full, nextRel);
      else if (entry.isFile()) out.push(nextRel);
    }
  };
  const entries = await readdir(source, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    if (entry.isFile()) out.push(entry.name);
    else if (entry.isDirectory() && (required.has(entry.name) || selected.has(entry.name))) {
      await walk(path.join(source, entry.name), entry.name);
    }
  }
  return out.sort((a, b) => a.localeCompare(b));
}

/**
 * 只把 LVGL 必需的目录和用户勾选的可选目录复制到工程：
 * - 必需目录：src、include（v9.6 起）
 * - 根目录文件：lvgl.h、lv_version.h 等始终复制
 * - 可选目录：demos / examples / docs / tests / env_support ... 由用户勾选
 */
export async function copyLvglMiddleware(source: string, outDir: string, dirs?: string[]): Promise<boolean> {
  if (!existsSync(source)) return false;
  const target = path.join(outDir, 'Middlewares', 'LVGL');
  await rm(target, { recursive: true, force: true });
  await mkdir(target, { recursive: true });
  const required = new Set(LVGL_REQUIRED_DIRS);
  const selected = new Set(Array.isArray(dirs) ? dirs : []);
  const entries = await readdir(source, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const from = path.join(source, entry.name);
    if (entry.isFile()) {
      await copyFile(from, path.join(target, entry.name));
      continue;
    }
    if (!entry.isDirectory()) continue;
    if (!required.has(entry.name) && !selected.has(entry.name)) continue;
    await cp(from, path.join(target, entry.name), { recursive: true });
  }
  const dma2d = path.join(target, dma2dSource);
  if (existsSync(dma2d)) {
    const original = await readFile(dma2d, 'utf8');
    const adapted = lvglSplSource(dma2dSource, original);
    if (original !== adapted) await writeFile(dma2d, adapted, 'utf8');
  }
  return true;
}
