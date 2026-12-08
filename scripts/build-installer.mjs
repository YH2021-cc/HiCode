import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const root = process.cwd();
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const version = pkg.version;
const sourceDir = path.join(root, 'release', `HiCode-${version}-win32-x64`);
const outputDir = path.join(root, 'release', 'installer');
const script = path.join(root, 'installer', 'HiCode.iss');
const candidates = [
  process.env.ISCC,
  path.join(process.env.LOCALAPPDATA ?? '', 'Programs', 'Inno Setup 6', 'ISCC.exe'),
  'C:/Program Files (x86)/Inno Setup 6/ISCC.exe',
  'C:/Program Files/Inno Setup 6/ISCC.exe',
].filter((item) => typeof item === 'string' && item.length > 0);
const iscc = candidates.find((item) => existsSync(item));
if (!iscc) {
  console.error('未找到 Inno Setup 的 ISCC.exe。请先安装 Inno Setup 6。');
  process.exit(1);
}
if (!existsSync(sourceDir)) {
  console.error(`未找到待打包目录：${sourceDir}\n请先运行 node scripts/build-release.mjs`);
  process.exit(1);
}
execFileSync(
  iscc,
  [`/DMyAppVersion=${version}`, `/DSourceDir=${sourceDir}`, `/DOutputDir=${outputDir}`, script],
  { stdio: 'inherit' },
);
console.log(`安装包：${path.join(outputDir, `HiCode-${version}-Setup.exe`)}`);
