import { copyFile, cp, mkdir, readdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { LVGL_REQUIRED_DIRS } from '../shared/lvgl.js';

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
  return true;
}
