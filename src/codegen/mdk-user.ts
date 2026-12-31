import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const SOURCE_EXT = /\.(c|s|S)$/;
const HEADER_EXT = /\.(h|hpp)$/;

function walk(root: string, dir: string, out: string[]): void {
  if (!existsSync(dir)) return;
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      if (name === 'build' || name === 'Objects' || name === 'RTE') continue;
      walk(root, full, out);
    } else if (SOURCE_EXT.test(name)) {
      out.push(relative(root, full).split(sep).join('\\'));
    }
  }
}

function dirsContainingHeaders(root: string, base: string): string[] {
  if (!existsSync(base)) return [];
  const result: string[] = [];
  const stack = [base];
  while (stack.length > 0) {
    const current = stack.pop()!;
    const entries = readdirSync(current);
    if (entries.some((name) => HEADER_EXT.test(name))) {
      result.push(relative(root, current).split(sep).join('\\'));
    }
    for (const name of entries) {
      const full = join(current, name);
      if (statSync(full).isDirectory()) stack.push(full);
    }
  }
  return result;
}

function xmlFile(path: string, prefix: string): string {
  const name = path.split('\\').pop() ?? path;
  const type = /\.(s|S)$/.test(name) ? 2 : 1;
  return `            <File>\n              <FileName>${name}</FileName>\n              <FileType>${type}</FileType>\n              <FilePath>${prefix}${path}</FilePath>\n            </File>`;
}

function group(name: string, files: string[], prefix: string): string {
  return `        <Group>\n          <GroupName>${name}</GroupName>\n          <Files>\n${files.map((file) => xmlFile(file, prefix)).join('\n')}\n          </Files>\n        </Group>`;
}

/**
 * Inject user-owned App/BSP files and LVGL middleware into a generated Keil project.
 * Keil does not support source globbing, so this must run at generation time.
 */
export function augmentMdkUserSources(xml: string, projectRoot: string, includeUserDirs = true, prefix = '.\\'): string {
  const appFiles: string[] = [];
  if (includeUserDirs) walk(projectRoot, join(projectRoot, 'App'), appFiles);
  const bspFiles: string[] = [];
  if (includeUserDirs) walk(projectRoot, join(projectRoot, 'BSP'), bspFiles);
  const lvglFiles: string[] = [];
  walk(projectRoot, join(projectRoot, 'Middlewares', 'LVGL', 'src'), lvglFiles);

  const groups: string[] = [];
  if (appFiles.length > 0) groups.push(group('App', appFiles, prefix));
  if (bspFiles.length > 0) groups.push(group('BSP', bspFiles, prefix));
  if (lvglFiles.length > 0) groups.push(group('LVGL', lvglFiles, prefix));
  let result = xml;
  if (groups.length > 0 && result.includes('</Groups>')) {
    result = result.replace('</Groups>', `${groups.join('\n')}\n      </Groups>`);
  }

  const includeDirs = [
    ...(includeUserDirs ? ['App\\Inc'] : []),
    ...(includeUserDirs ? dirsContainingHeaders(projectRoot, join(projectRoot, 'App')) : []),
    ...(includeUserDirs ? ['BSP\\Inc'] : []),
    ...(existsSync(join(projectRoot, 'Middlewares', 'LVGL')) ? ['Middlewares\\LVGL', 'Middlewares\\LVGL\\src'] : []),
  ];
  if (includeDirs.length > 0) {
    result = result.replace(/<IncludePath>([\s\S]*?)<\/IncludePath>/g, (_match, current: string) => {
      const values = current.split(';').filter(Boolean);
      for (const dir of includeDirs) {
        const entry = `${prefix}${dir}`;
        if (!values.includes(entry)) values.push(entry);
      }
      return `<IncludePath>${values.join(';')}</IncludePath>`;
    });
  }
  return result;
}

// Use the incoming SDK inventory, never stale files from a previous generation.
export function includeMdkLvgl(xml: string, files: string[]): string {
  const sources = files.filter(f => /^src\/.*\.c$/i.test(f))
    .map(f => 'Middlewares\\LVGL\\' + f.replaceAll('/', '\\'));
  if (!sources.length) throw new Error('LVGL 缺少 src 源文件，请重新安装中间件。');
  return xml.replace('</Groups>', () => group('LVGL', sources, '..\\') + '\n      </Groups>')
    .replace(/<Define>([^<]*)<\/Define>/, '<Define>$1,LV_CONF_INCLUDE_SIMPLE</Define>')
    .replace(/<IncludePath>([^<]*)<\/IncludePath>/g, (_, current: string) => {
      const dirs = new Set([...current.split(';').filter(Boolean), '..\\Middlewares\\LVGL']);
      return '<IncludePath>' + [...dirs].join(';') + '</IncludePath>';
    });
}
