import { fileURLToPath } from 'node:url';

function detectRoot(): string {
  if (process.env.MGCODE_ROOT) return process.env.MGCODE_ROOT;
  try {
    return fileURLToPath(new URL('../../', import.meta.url));
  } catch {
    return process.cwd();
  }
}

/** 仓库根目录（src/core/paths.ts -> ../../）；打包为 CJS 时由 MGCODE_ROOT 指定 */
export const repoRoot = detectRoot();
