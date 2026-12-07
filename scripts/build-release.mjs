import { cp, mkdir, readFile, rm, rename, stat, writeFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const root = process.cwd();
const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const version = pkg.version;
const name = `HiCode-${version}-win32-x64`;
const releaseRoot = path.join(root, 'release');
const target = path.join(releaseRoot, name);
const zipPath = path.join(releaseRoot, `${name}.zip`);
const appRoot = path.join(target, 'resources', 'app');

const log = (message) => console.log(`[release] ${message}`);

if (existsSync(target)) await rm(target, { recursive: true, force: true });
if (existsSync(zipPath)) await rm(zipPath, { force: true });
await mkdir(appRoot, { recursive: true });

log('复制 Electron 运行时');
await cp(path.join(root, 'node_modules', 'electron', 'dist'), target, { recursive: true });
await rename(path.join(target, 'electron.exe'), path.join(target, 'HiCode.exe'));

const exePath = path.join(target, 'HiCode.exe');
const iconPath = path.join(root, 'app', 'icon.ico');
const rceditPath = path.join(root, 'node_modules', 'rcedit', 'bin', 'rcedit-x64.exe');
if (existsSync(rceditPath) && existsSync(iconPath)) {
  execFileSync(rceditPath, [
    exePath,
    '--set-icon', iconPath,
    '--set-file-version', version,
    '--set-product-version', version,
    '--set-version-string', 'ProductName', 'HiCode',
    '--set-version-string', 'FileDescription', 'HiCode',
    '--set-version-string', 'OriginalFilename', 'HiCode.exe',
    '--set-version-string', 'LegalCopyright', 'MIT License',
  ], { stdio: 'ignore' });
  log('写入 HiCode.exe 图标与版本信息');
} else {
  log('未找到 rcedit 或 app/icon.ico，跳过 exe 图标');
}
await rm(path.join(target, 'resources', 'default_app.asar'), { force: true });

log('复制应用与运行时数据');
await cp(path.join(root, 'package.json'), path.join(appRoot, 'package.json'));
await cp(path.join(root, 'README.md'), path.join(appRoot, 'README.md'));
if (existsSync(path.join(root, 'LICENSE'))) await cp(path.join(root, 'LICENSE'), path.join(appRoot, 'LICENSE'));
await mkdir(path.join(appRoot, 'app'), { recursive: true });
for (const entry of ['dist', 'dist-electron']) {
  await cp(path.join(root, 'app', entry), path.join(appRoot, 'app', entry), { recursive: true });
}
for (const icon of ['icon.ico', 'icon.png']) {
  if (existsSync(path.join(root, 'app', icon))) await cp(path.join(root, 'app', icon), path.join(appRoot, 'app', icon));
}
for (const dir of ['packs', 'packs-registry', 'schemas']) {
  if (existsSync(path.join(root, dir))) await cp(path.join(root, dir), path.join(appRoot, dir), { recursive: true });
}
if (existsSync(path.join(root, 'examples'))) {
  await cp(path.join(root, 'examples'), path.join(appRoot, 'examples'), {
    recursive: true,
    filter: (source) => !/([\\/])(generated|build|\.mgcode)([\\/]|$)/.test(source),
  });
}
await mkdir(path.join(appRoot, 'workspace'), { recursive: true });

// 中间件里只带 FreeRTOS；LVGL 由包管理器按需下载，避免安装包膨胀
await cp(path.join(root, 'packages'), path.join(appRoot, 'packages'), {
  recursive: true,
  filter: (source) => !/[\\/]packages[\\/]middleware[\\/]lvgl-/.test(source),
});

log('复制生产依赖');
const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const listing = execFileSync(npmCmd, ['ls', '--omit=dev', '--parseable', '--all'], {
  cwd: root,
  encoding: 'utf8',
  shell: process.platform === 'win32',
});
const sourceModules = path.join(root, 'node_modules') + path.sep;
const copied = new Set();
for (const line of listing.split(/\r?\n/)) {
  const source = line.trim();
  if (!source.startsWith(sourceModules)) continue;
  const rel = path.relative(root, source);
  if (!rel.startsWith(`node_modules${path.sep}`) || copied.has(rel)) continue;
  copied.add(rel);
  const destination = path.join(appRoot, rel);
  await mkdir(path.dirname(destination), { recursive: true });
  await cp(source, destination, { recursive: true, dereference: true });
}
log(`生产依赖 ${copied.size} 个`);

log('打包 zip（可能需要几分钟）');
try {
  execFileSync('tar.exe', ['-a', '-c', '-f', zipPath, '-C', releaseRoot, name], { stdio: 'inherit' });
} catch {
  log('tar 失败，改用 Compress-Archive');
  execFileSync(
    'powershell.exe',
    ['-NoProfile', '-Command', `Compress-Archive -Path '${target}' -DestinationPath '${zipPath}' -CompressionLevel Optimal`],
    { stdio: 'inherit' },
  );
}

const zipSize = (await stat(zipPath)).size;
const hash = await new Promise((resolve, reject) => {
  const digest = createHash('sha256');
  createReadStream(zipPath)
    .on('data', (chunk) => digest.update(chunk))
    .on('end', () => resolve(digest.digest('hex')))
    .on('error', reject);
});
const notesPath = path.join(root, 'docs', 'releases', `v${version}.md`);
const notes = existsSync(notesPath) ? await readFile(notesPath, 'utf8') : '';
const manifest = {
  version,
  assetName: `${name}.zip`,
  assetUrl: `https://github.com/YH2021-cc/HiCode/releases/download/v${version}/${name}.zip`,
  sha256: hash,
  publishedAt: new Date().toISOString(),
  notes,
};
await writeFile(path.join(root, 'update.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
log(`更新清单：update.json（v${version}，sha256 ${hash.slice(0, 12)}…）`);
log(`完成：${zipPath}（${(zipSize / 1024 / 1024).toFixed(1)} MB）`);
