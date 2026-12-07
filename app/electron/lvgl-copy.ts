import { copyFile, cp, mkdir, readdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { LVGL_REQUIRED_DIRS } from '../shared/lvgl.js';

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
