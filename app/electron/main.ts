import { nativeHost } from '../../src/core/nativeHost.js';
import { crcSettings } from '../../src/core/crc.js';
import { checkTickOwner } from '../../src/core/rtosTick.js';
import { oscillatorRoute, setDebugPins, setExtiLine, type LineChange } from '../shared/systemPins';
import { cameraMode } from '../../src/core/camera.js';
import { checkEthEdit } from '../../src/core/eth.js';
import { checkSdioEdit, sdioSettings } from '../../src/core/sdio.js';
import { checkTscPinEdit, tscPort, tscIrq } from '../../src/core/tsc.js';
import { auxiliary, comparator, syncAuxIrq, validateAuxPins } from '../../src/core/f0aux.js';
import { applyRtcVector, normalizeRtc, rtcInterrupts } from '../../src/core/rtc.js';
import { watchdogIrq, watchdogSettings } from '../../src/core/watchdog.js';
import { busDma, i2sParams } from '../../src/core/spi.js';
import { availableMiddleware } from '../shared/middleware.js';
import {adcGroup,routing,dmaVectors,planDma,limits,vectorNames,timerDmaRequest,timerDmaRow} from '../../src/core/routes';
import { f4Profile } from '../../src/solver/f4Profile.js';
import { f1Profile } from '../../src/solver/f1Profile.js';
import {saiBlocks,saiRx} from '../../src/core/sai.js';
import { checkBusEdit, checkUsbPads, planActivation, syncTimerPins } from '../shared/activation';
import {match as ownsSignal} from '../shared/pinRoutes';
import { app, BrowserWindow, dialog, ipcMain, shell, net } from 'electron';
import type { IpcMainInvokeEvent } from 'electron';
import { readFile, writeFile, readdir, stat, cp, mkdir, mkdtemp, copyFile, rm, rename } from 'node:fs/promises';
import { execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { resolveProject } from '../../src/core/resolve.js';
import { loadPack } from '../../src/core/pack.js';
import { renderProject, renderNativeProject } from '../../src/codegen/generate.js';
import { filterConfIncludes, planSdkFiles } from '../../src/codegen/sdk.js';
import { writeFiles } from '../../src/codegen/writer.js';
import { installFirmwareArchive } from '../../src/codegen/firmware-install.js';
import { includeMdkLvgl } from '../../src/codegen/mdk-user.js';
import { flash as flashDevice } from '../../src/toolchain/flash.js';
import { requestsForInstance } from '../shared/dma.js';
import type { ProjectFile, ResolvedProject } from '../../src/core/types.js';
import type {
  AppInfo,
  BrandInfo,
  ClockOverrides,
  DeviceSummary,
  GenerateResult,
  GuiFile,
  GuiPeripheral,
  GuiPin,
  GuiState,
  InstallPackResult,
  LvglConfig,
  LvglDirListResult,
  PackInfo,
  NvicEntry,
  RccConfig,
  SysConfig,
  ProjectPatch,
  PreviewFile,
  RecentProject,
  UpdateCheckResult,
  UpdateInstallResult,
} from '../shared/types.js';
import { LVGL_REQUIRED_DIRS, lvglDirDesc, lvglDirTag } from '../shared/lvgl.js';
import { copyLvglMiddleware, listLvglFiles, lvglSplSource } from './lvgl-copy.js';
import { copyFreeRtosMiddleware, listFreeRtosFiles, freeRtosSource } from './freertos-copy.js';
import type { FreeRtosCopyOptions } from './freertos-copy.js';

function freeRtosPortForCore(core: { arch?: string; fpu?: boolean }): string {
  const arch = String(core.arch ?? '').toLowerCase();
  if (arch.includes('m0')) return 'ARM_CM0';
  if (arch.includes('m3')) return 'ARM_CM3';
  if (arch.includes('m7')) return 'ARM_CM7';
  if (arch.includes('m33')) return 'ARM_CM33';
  if (arch.includes('m4')) return core.fpu ? 'ARM_CM4F' : 'ARM_CM3';
  return 'ARM_CM3';
}

app.setName('HiCode');
const root = process.env.MGCODE_ROOT ?? path.resolve(__dirname, '../..');
const packsRoot = path.join(root, 'packs');
const registryRoot = path.join(root, 'packs-registry');
let packageDir = path.join(root, 'packages');
const CMSIS_V2_FILES = [
  { repo: 'ARM-software/CMSIS-FreeRTOS', ref: 'main', path: 'CMSIS/RTOS2/FreeRTOS/Source/cmsis_os2.c', dest: 'cmsis_os2.c' },
  { repo: 'ARM-software/CMSIS-FreeRTOS', ref: 'main', path: 'CMSIS/RTOS2/FreeRTOS/Include/freertos_os2.h', dest: 'freertos_os2.h' },
  { repo: 'ARM-software/CMSIS-FreeRTOS', ref: 'main', path: 'CMSIS/RTOS2/FreeRTOS/Include/freertos_evr.h', dest: 'freertos_evr.h' },
  { repo: 'ARM-software/CMSIS-FreeRTOS', ref: 'main', path: 'CMSIS/RTOS2/FreeRTOS/Include/freertos_mpool.h', dest: 'freertos_mpool.h' },
  { repo: 'ARM-software/CMSIS_5', ref: 'develop', path: 'CMSIS/RTOS2/Include/cmsis_os2.h', dest: 'cmsis_os2.h' },
];

async function fetchGithubFile(repo: string, ref: string, filePath: string): Promise<Buffer> {
  const response = await net.fetch(`https://api.github.com/repos/${repo}/contents/${filePath}?ref=${ref}`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'HiCode' },
  });
  if (!response.ok) throw new Error(`获取 ${filePath} 失败: HTTP ${response.status}`);
  const data = (await response.json()) as { content?: string };
  if (!data.content) throw new Error(`${filePath} 没有返回文件内容`);
  return Buffer.from(data.content.replace(/\s/g, ''), 'base64');
}

const middlewareDir = path.join(root, 'packages', 'middleware');
const execFileAsync = promisify(execFile);
const workspaceRoot = process.env.MGCODE_WORKSPACE
  ? path.resolve(process.env.MGCODE_WORKSPACE)
  : path.join(root, 'workspace');

function normalizeLvglConfig(input?: Partial<LvglConfig> | null): LvglConfig {
  const lvgl = input ?? {};
  const options: Record<string, string | number | boolean> = { ...(lvgl.options ?? {}) };
  return {
    enabled: Boolean(lvgl.enabled),
    version: lvgl.version ?? 'v8.4.0',
    options,
    dirs: Array.isArray(lvgl.dirs) ? [...lvgl.dirs] : [],
  };
}

const lvglDirSizeCache = new Map<string, number>();

async function lvglDirSize(dir: string): Promise<number> {
  const cached = lvglDirSizeCache.get(dir);
  if (cached !== undefined) return cached;
  let total = 0;
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) total += await lvglDirSize(full);
    else if (entry.isFile()) total += (await stat(full)).size;
  }
  lvglDirSizeCache.set(dir, total);
  return total;
}

const BRANDS: BrandInfo[] = [
  { id: 'st', name: 'STMicroelectronics', subtitle: 'STM32 全系列', color: '#0ea5e9', available: true },
];

interface ProjectContext {
  project: ProjectFile;
  projectPath: string;
}

let ctx: ProjectContext | null = null;
let lastGeneratedFiles: GuiFile[] = [];
let lastState: GuiState | null = null;
type TimerDelta = {id:string;key:string;previous:unknown;next:unknown};
const pinHistory: { project:ProjectFile; before:ProjectFile['pins']; after:string; timers:TimerDelta[] }[]=[];
async function validatePinEdit(project:ProjectFile,before:ProjectFile['pins'],ethOnly=false){
 if(nativeHost)await nativeHost('guard-pins',{project:{device:project.device,pins:project.pins,peripherals:project.peripherals},before,ethOnly});
 if(!nativeHost||process.env.HICODE_VERIFY_CORE==='1'){
   if(!ethOnly)checkBusEdit(project,before);
   checkEthEdit(project,before);
   if(!ethOnly){
     checkSdioEdit(project,before);
     checkTscPinEdit(project,before);
     validateAuxPins(project,before);
   }
 }
}
async function syncPinChannels(project:ProjectFile,before:ProjectFile['pins']){
 await validatePinEdit(project,before);
 const now=project.pins??{}
 const signals=new Set(Object.values(now).map(p=>p.signal))
 const changed=new Set<string>()
 for(const key of new Set([...Object.keys(now),...Object.keys(before??{})])){
  const old=before?.[key]?.signal,next=now[key]?.signal
  if(old!==next){if(old)changed.add(old);if(next)changed.add(next)}
 }
 if(project.peripherals&&[...changed].some(x=>/^(ADC|DAC)/.test(x))){
  const old=project.peripherals;
  project.peripherals=await linkedEdit<NonNullable<ProjectFile['peripherals']>>('analog-pins',
   {peripherals:old,device:project.device.id,changed:[...changed],signals:[...signals]},()=>{
    for(const x of changed){
     const id=x.split('_')[0]!
     const cfg=project.peripherals?.[id]
     if(!cfg?.mode)continue
     if(/^ADC\d*_IN\d+$/.test(x)){
      const params=cfg.params??={}
      const f0=project.device.id.includes('STM32F0')
      const injected=new Set<string>()
      for(let rank=1;rank<=Number(params.injectedCount??0);rank++){
       const signal=id+'_IN'+String(params['injectedChannel'+rank]??rank-1)
       if(changed.has(signal)&&!signals.has(signal))throw new Error(signal+' 正用于注入转换，请先在 '+id+' 中更换或移除该通道')
       injected.add(signal)
      }
      const previous=Array.isArray(params.channels)?params.channels:[]
      const channels=previous.filter(c=>!changed.has(id+'_IN'+c.channel)||signals.has(id+'_IN'+c.channel))
      for(const sig of signals)if(sig?.startsWith(id+'_IN')&&changed.has(sig)&&!injected.has(sig)){
       const channel=sig.slice(id.length+3)
       if(!channels.some(c=>String(c.channel)===channel))channels.push({channel,samplingTime:f0?(previous[0]?.samplingTime??'3'):'3'})
      }
      if(previous.length&&!channels.length)throw new Error(id+' 至少需要一个规则通道，请先更换通道或关闭外设')
      if(!f0&&channels.length>16)throw new Error(id+' 规则转换序列最多包含 16 项')
      if(!f0&&(channels.length>1||Number(params.injectedCount)>1))params.scan=true
      if(params.discontinuous)params.discontinuousCount=Math.min(channels.length,Number(params.discontinuousCount??1))
      Object.assign(params,{channels,nbrOfConversion:channels.length,scanConvMode:channels.length>1})
     }
     if(/^DAC\d*_OUT[12]$/.test(x)){
      const params=cfg.params??={}
      for(let n of [1,2])params['out'+n]=signals.has(id+'_OUT'+n)
     }
    }
    return old;
   });
 }
 const timers:TimerDelta[]=[];
 for(const id of new Set([...changed].map(x=>x.split('_')[0]!).filter(x=>/^TIM\d+$/.test(x)))){
  const cfg=project.peripherals?.[id];
  if(!cfg?.mode)continue;
  const pins=(values:ProjectFile['pins'])=>new Map(Object.entries(values??{}).flatMap(([name,p])=>
    p.signal?.startsWith(id+'_')?[[p.signal,name] as const]:[]));
  const params=cfg.params??={},previous={...params};
  const oldPins=pins(before),newPins=pins(now),f1=project.device.id.includes('STM32F1');
  const updated=await linkedEdit<typeof params>('timer-pins',
    {id,params,f1,before:Object.fromEntries(oldPins),after:Object.fromEntries(newPins)},()=>{
      const next={...params};
      syncTimerPins(id,next,f1,oldPins,newPins);
      return next;
    });
  for(const [key,value] of Object.entries(updated))if(typeof value!=='object')params[key]=value;
  for(const [key,next] of Object.entries(params))if(next!==previous[key])
    timers.push({id,key,previous:previous[key],next});
 }
 return timers;
}


function lastPinEdit(project:ProjectFile){
 const last=pinHistory.at(-1);
 return last?.project===project && last.after===JSON.stringify(project.pins)
  && last.timers.every(t=>project.peripherals?.[t.id]?.params?.[t.key]===t.next)?last:undefined;
}
let mainWindow: BrowserWindow | null = null;
let startupProjectPath: string | null = (() => {
  const arg = process.argv.slice(1).find((item) => item.toLowerCase().endsWith('.mgproj'));
  return arg ? path.resolve(arg) : null;
})();
let splashWindow: BrowserWindow | null = null;

async function listPackDirs(base: string): Promise<string[]> {
  try {
    const entries = await readdir(base, { withFileTypes: true });
    return entries
      .filter((e) => e.isDirectory() && existsSync(path.join(base, e.name, 'pack.json')))
      .map((e) => path.join(base, e.name))
      .sort();
  } catch {
    return [];
  }
}

const recentProjectsFile = path.join(workspaceRoot, '.generated-projects.json');

async function readRecentPaths(): Promise<string[]> {
  try {
    const parsed = JSON.parse(await readFile(recentProjectsFile, 'utf8')) as unknown;
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

async function rememberRecent(projectFile: string): Promise<void> {
  const resolved = path.resolve(projectFile);
  const paths = [resolved, ...(await readRecentPaths()).filter((item) => path.resolve(item) !== resolved)].slice(0, 24);
  await mkdir(workspaceRoot, { recursive: true });
  await writeFile(recentProjectsFile, `${JSON.stringify(paths, null, 2)}\n`, 'utf8');
}

async function recentProjects(): Promise<RecentProject[]> {
  const out: RecentProject[] = [];
  for (const file of await readRecentPaths()) {
    try {
      const project = await readRecent(file);
      const info = await stat(file);
      out.push({
        name: project.name,
        path: file,
        deviceId: project.device?.id ?? '',
        modified: info.mtime.toISOString(),
      });
    } catch {
      // Ignore projects that were moved or deleted.
    }
  }
  return out;
}

const UPDATE_REPO = 'YH2021-cc/HiCode';
const UPDATE_MANIFEST_URL =
  process.env.HICODE_UPDATE_URL?.trim() ||
  `https://raw.githubusercontent.com/${UPDATE_REPO}/master/update.json`;

interface UpdateDelta {
  fromVersion?: string;
  assetUrl?: string;
  assetName?: string;
  sha256?: string;
  delete?: string[];
}

interface UpdateManifest {
  version?: string;
  notes?: string;
  publishedAt?: string;
  assetUrl?: string;
  assetName?: string;
  sha256?: string;
  delta?: UpdateDelta;
}

function versionParts(value: string): number[] {
  return String(value)
    .replace(/^v/i, '')
    .split(/[.+-]/)
    .slice(0, 3)
    .map((part) => Number.parseInt(part, 10) || 0);
}

function isNewerVersion(latest: string, current: string): boolean {
  const a = versionParts(latest);
  const b = versionParts(current);
  for (let i = 0; i < 3; i += 1) {
    const av = a[i] ?? 0;
    const bv = b[i] ?? 0;
    if (av !== bv) return av > bv;
  }
  return false;
}

/** 私有仓库或 API 限流时可放置令牌：环境变量 HICODE_GITHUB_TOKEN，或 userData/update-token.txt */
async function updateAuthToken(): Promise<string | undefined> {
  const env = (process.env.HICODE_GITHUB_TOKEN ?? process.env.GITHUB_TOKEN ?? '').trim();
  if (env) return env;
  try {
    const token = (await readFile(path.join(app.getPath('userData'), 'update-token.txt'), 'utf8')).trim();
    return token || undefined;
  } catch {
    return undefined;
  }
}

async function updateHeaders(extra: Record<string, string> = {}): Promise<Record<string, string>> {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'HiCode',
    ...extra,
  };
  const token = await updateAuthToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

function describeGithubFailure(status: number, headers: Headers): string {
  const remaining = headers.get('x-ratelimit-remaining');
  const resetAt = Number(headers.get('x-ratelimit-reset'));
  if (status === 403 && remaining === '0') {
    const when = Number.isFinite(resetAt) && resetAt > 0
      ? new Date(resetAt * 1000).toLocaleString('zh-CN', { hour12: false })
      : '稍后';
    return `GitHub API 限流（剩余 0 次），请 ${when} 后重试`;
  }
  if (status === 404) return '找不到发布仓库或 Release，请确认仓库已公开（或在 userData/update-token.txt 配置访问令牌）';
  if (status === 401) return '更新访问令牌无效';
  return `更新服务器返回 HTTP ${status}`;
}

/** 优先读静态 update.json：不经过 GitHub API，不会触发 60 次/小时的匿名限流 */
async function checkUpdateManifest(currentVersion: string): Promise<UpdateCheckResult | null> {
  try {
    const url = `${UPDATE_MANIFEST_URL}${UPDATE_MANIFEST_URL.includes('?') ? '&' : '?'}t=${Date.now()}`;
    const response = await net.fetch(url, {
      headers: { 'User-Agent': 'HiCode', 'Cache-Control': 'no-cache' },
    });
    if (!response.ok) return null;
    const data = (await response.json()) as UpdateManifest;
    const latestVersion = String(data.version ?? '').replace(/^v/i, '');
    if (!latestVersion || !data.assetUrl) return null;
    const current = String(currentVersion).replace(/^v/i, '');
    const useDelta = Boolean(
      data.delta?.fromVersion === current
      && data.delta?.assetUrl
      && data.delta?.sha256,
    );
    const chosen = useDelta ? data.delta! : data;
    return {
      ok: true,
      online: true,
      available: isNewerVersion(latestVersion, currentVersion),
      currentVersion,
      latestVersion,
      name: `HiCode v${latestVersion}`,
      notes: data.notes,
      assetUrl: chosen.assetUrl,
      assetName: chosen.assetName,
      assetSha256: chosen.sha256,
      deletePaths: useDelta ? (data.delta?.delete ?? []) : undefined,
      delta: useDelta,
      publishedAt: data.publishedAt,
    };
  } catch {
    return null;
  }
}

async function checkForUpdates(): Promise<UpdateCheckResult> {
  const currentVersion = app.getVersion();
  // 1) 静态清单：主力通道，无 API 限流
  const manifest = await checkUpdateManifest(currentVersion);
  if (manifest) return manifest;

  // 2) 回退到 GitHub API（私有仓库可配置令牌）
  try {
    const response = await net.fetch(`https://api.github.com/repos/${UPDATE_REPO}/releases/latest`, {
      headers: await updateHeaders(),
    });
    let data: {
      tag_name?: string;
      name?: string;
      body?: string;
      published_at?: string;
      assets?: Array<{ name?: string; browser_download_url?: string; digest?: string }>;
    };
    if (response.status === 404) {
      const listResponse = await net.fetch(`https://api.github.com/repos/${UPDATE_REPO}/releases`, {
        headers: await updateHeaders(),
      });
      if (!listResponse.ok) {
        return {
          ok: false,
          online: true,
          currentVersion,
          message: describeGithubFailure(listResponse.status, listResponse.headers),
        };
      }
      const releases = (await listResponse.json()) as Array<{
        tag_name?: string;
        name?: string;
        body?: string;
        published_at?: string;
        draft?: boolean;
        prerelease?: boolean;
        assets?: Array<{ name?: string; browser_download_url?: string; digest?: string }>;
      }>;
      const published = releases.find((item) => !item.draft && !item.prerelease) ?? releases[0];
      if (!published) return { ok: false, online: true, currentVersion, message: '尚未发布可用版本' };
      data = published;
    } else {
      if (!response.ok) {
        return {
          ok: false,
          online: true,
          currentVersion,
          message: describeGithubFailure(response.status, response.headers),
        };
      }
      data = (await response.json()) as typeof data;
    }
    const latestVersion = String(data.tag_name ?? '').replace(/^v/i, '');
    const assets = data.assets ?? [];
    const asset =
      assets.find((item) => /\.zip$/i.test(item.name ?? '')) ??
      assets.find((item) => /\.7z$/i.test(item.name ?? ''));
    const available = Boolean(latestVersion) && isNewerVersion(latestVersion, currentVersion);
    return {
      ok: true,
      online: true,
      available,
      currentVersion,
      latestVersion,
      name: data.name,
      notes: data.body,
      assetUrl: asset?.browser_download_url,
      assetName: asset?.name,
      assetSha256: asset?.digest?.replace(/^sha256:/i, ''),
      publishedAt: data.published_at,
    };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { ok: false, online: false, currentVersion, message: `网络错误：${reason}` };
  }
}

interface PendingUpdate {
  nowScript: string;
  deferScript: string;
}

let pendingUpdate: PendingUpdate | null = null;

function psQuote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

async function findFileRecursive(dir: string, name: string): Promise<string | null> {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isFile() && entry.name.toLowerCase() === name.toLowerCase()) return full;
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const found = await findFileRecursive(path.join(dir, entry.name), name);
    if (found) return found;
  }
  return null;
}

async function installUpdate(
  event: IpcMainInvokeEvent,
  assetUrl: string,
  version: string,
  sha256?: string,
  deletePaths?: string[],
  isDelta = false,
): Promise<UpdateInstallResult> {
  let stagingBase: string | undefined;
  let lastSent = 0;
  const report = (phase: 'download' | 'extract' | 'verify' | 'ready', percent: number, message: string) => {
    const now = Date.now();
    if (percent < 100 && now - lastSent < 80) return;
    lastSent = now;
    try {
      event.sender.send('mg:update-progress', { phase, percent, message });
    } catch {
      // 窗口关闭时忽略
    }
  };
  try {
    const target = new URL(assetUrl);
    if (target.protocol !== 'https:' || !['github.com', 'objects.githubusercontent.com', 'github-releases.githubusercontent.com'].includes(target.hostname)) {
      return { ok: false, message: '更新包地址不合法' };
    }
    report('download', 1, '正在连接更新服务器…');
    const response = await net.fetch(assetUrl, { headers: { 'User-Agent': 'HiCode' } });
    if (!response.ok) return { ok: false, message: `下载更新失败: HTTP ${response.status}` };

    const total = Number(response.headers.get('content-length') ?? 0);
    const chunks: Uint8Array[] = [];
    let received = 0;
    if (response.body) {
      const reader = response.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        chunks.push(value);
        received += value.byteLength;
        const percent = total > 0 ? Math.min(70, Math.max(2, Math.round((received / total) * 70))) : 30;
        const detail = total > 0
          ? `正在下载更新包 ${(received / 1024 / 1024).toFixed(1)} / ${(total / 1024 / 1024).toFixed(1)} MB`
          : `正在下载更新包 ${(received / 1024 / 1024).toFixed(1)} MB`;
        report('download', percent, detail);
      }
    }
    const data = Buffer.concat(chunks);
    if (data.length === 0) return { ok: false, message: '更新包为空，下载失败' };

    report('verify', 72, '正在校验更新包…');
    if (sha256 && /^[0-9a-f]{64}$/i.test(sha256)) {
      const actual = createHash('sha256').update(data).digest('hex');
      if (actual.toLowerCase() !== sha256.toLowerCase()) {
        return { ok: false, message: '更新包校验失败（SHA-256 不匹配），已取消安装' };
      }
    }

    const safeVersion = version.replace(/[^0-9A-Za-z._-]/g, '_');
    const installRoot = path.dirname(app.getPath('exe'));
    stagingBase = await mkdtemp(path.join(app.getPath('temp'), 'HiCode-update-'));
    const updateRoot = path.join(stagingBase, 'payload');
    const zipPath = path.join(stagingBase, 'update.zip');
    await mkdir(updateRoot, { recursive: true });
    await writeFile(zipPath, data);

    report('extract', 75, '正在解压更新包…');
    const extractScript = [
      "$ErrorActionPreference = 'Stop'",
      `$zip = ${psQuote(zipPath)}`,
      `$dest = ${psQuote(updateRoot)}`,
      'if (Test-Path -LiteralPath $dest) { Remove-Item -LiteralPath $dest -Recurse -Force }',
      'New-Item -ItemType Directory -Force -Path $dest | Out-Null',
      '$tar = Get-Command tar.exe -ErrorAction SilentlyContinue',
      'if ($tar) {',
      '  & $tar.Source -xf $zip -C $dest',
      '  if ($LASTEXITCODE -ne 0) {',
      "    Remove-Item -LiteralPath $dest -Recurse -Force -ErrorAction SilentlyContinue",
      '    New-Item -ItemType Directory -Force -Path $dest | Out-Null',
      '    Expand-Archive -LiteralPath $zip -DestinationPath $dest -Force',
      '  }',
      '} else {',
      '  Expand-Archive -LiteralPath $zip -DestinationPath $dest -Force',
      '}',
    ].join('\r\n');
    await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', extractScript], { windowsHide: true });
    await rm(zipPath, { force: true }).catch(() => undefined);

    report('extract', 92, isDelta ? '正在准备增量更新…' : '正在准备更新…');
    const exe = isDelta ? null : await findFileRecursive(updateRoot, 'HiCode.exe');
    if (!isDelta && !exe) throw new Error('更新包中没有 HiCode.exe');

    // 原地更新：等旧进程退出后，把新版本覆盖到当前安装目录，再从同一个 exe 路径启动。
    // 增量包只带变化文件，不包含 HiCode.exe，也不会覆盖用户数据目录。
    const stagingRoot = isDelta ? updateRoot : path.dirname(exe!);
    const installExe = app.getPath('exe');
    const safeDeletes = (deletePaths ?? [])
      .map((item) => String(item).replaceAll('\\', '/').replace(/^\.\//, ''))
      .filter((item) => item
        && !item.startsWith('/') && !item.includes(':')
        && !item.includes('..')
        && !item.startsWith('resources/app/packages/')
        && !item.startsWith('resources/app/workspace/'));
    const deleteFile = path.join(stagingBase, 'delete.json');
    await writeFile(deleteFile, '\uFEFF' + JSON.stringify(safeDeletes), 'utf8');
    const applyScript = path.join(stagingBase, 'apply.ps1');
    const scriptLines = [
      `$ErrorActionPreference = 'SilentlyContinue'`,
      `$src = ${psQuote(stagingRoot)}`,
      `$dst = ${psQuote(installRoot)}`,
      `$deleteFile = ${psQuote(deleteFile)}`,
      `$installExe = ${psQuote(installExe)}`,
      `$log = Join-Path $env:TEMP 'hicode-update-${safeVersion}.log'`,
      `"start $(Get-Date -Format o)" | Set-Content -LiteralPath $log`,
      `"src=$src" | Add-Content -LiteralPath $log`,
      `"dst=$dst" | Add-Content -LiteralPath $log`,
      'Set-Content -LiteralPath (Join-Path $PSScriptRoot "ready") -Value "ready"',
      `while (Get-Process -Id ${process.pid} -ErrorAction SilentlyContinue) { Start-Sleep -Milliseconds 300 }`,
      'while (Get-Process -Name HiCode -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $installExe }) { Start-Sleep -Milliseconds 300 }',
      'Start-Sleep -Milliseconds 1000',
      '$copied = $false',
      'for ($i = 0; $i -lt 60; $i++) {',
      '  $copyArgs = @(("{0}{1}{0}" -f [char]34,$src), ("{0}{1}{0}" -f [char]34,$dst))',
      '  $copyArgs += @("/E","/IS","/IT","/R:1","/W:1","/XD","packages","workspace","/NFL","/NDL","/NJH","/NJS","/NP")',
      '  $copy = Start-Process -FilePath "$env:SystemRoot\\System32\\robocopy.exe" -ArgumentList $copyArgs -WindowStyle Hidden -PassThru -Wait',
      '  $code = if ($copy) { $copy.ExitCode } else { 16 }',
      '  "attempt $i exit=$code" | Add-Content -LiteralPath $log',
      '  if ($code -lt 8) { $copied = $true; break }',
      '  Start-Sleep -Seconds 2',
      '}',
      'if ($copied -and (Test-Path -LiteralPath $installExe)) {',
      '  "success" | Add-Content -LiteralPath $log',
      '  if (Test-Path -LiteralPath $deleteFile) { $items = Get-Content -LiteralPath $deleteFile -Raw | ConvertFrom-Json; foreach ($rel in $items) { if ($rel) { Remove-Item -LiteralPath (Join-Path $dst $rel) -Force -ErrorAction SilentlyContinue } } }',
      '} else {',
      '  "copy failed; keep installed version" | Add-Content -LiteralPath $log',
      '  $markerDir = Join-Path $env:APPDATA "HiCode"',
      '  New-Item -ItemType Directory -Force -Path $markerDir | Out-Null',
      '  @{ src = $src; dst = $dst; log = $log; current = $installExe } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $markerDir "update-fallback.json")',
      '}',
      'if (Test-Path -LiteralPath $installExe) { Start-Process -FilePath $installExe -WorkingDirectory $dst }',
      'if ((Split-Path $PSScriptRoot -Leaf) -like "HiCode-update-*") { Remove-Item -LiteralPath $PSScriptRoot -Recurse -Force }',
    ];
    await writeFile(applyScript, '\uFEFF' + scriptLines.join('\r\n'), 'utf8');
    pendingUpdate = { nowScript: applyScript, deferScript: applyScript };

    stagingBase = undefined; // The helper owns the temporary directory after handoff.
    report('ready', 100, '更新已下载完成，可以重启安装');
    return { ok: true };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  } finally {
    if (stagingBase) await rm(stagingBase, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function finishUpdate(defer: boolean): Promise<UpdateInstallResult> {
  if (!pendingUpdate) return { ok: false, message: '没有待完成的更新' };
  const script = defer ? pendingUpdate.deferScript : pendingUpdate.nowScript;
  try {
    // A detached console can flash before PowerShell reads -WindowStyle.
    // Start the helper from a GUI host outside Electron's process group.
    const dir = path.dirname(script);
    const host = path.join(dir, 'launch.vbs');
    await writeFile(host, '\uFEFF' + [
      'Set shell = CreateObject("WScript.Shell")',
      'cmd = "powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File "',
      'shell.Run cmd & Chr(34) & WScript.Arguments(0) & Chr(34), 0, False',
    ].join('\r\n'), 'utf16le');
    const child = spawn('wscript.exe', ['//B', '//NoLogo', host, script],
      { windowsHide: true, detached: true, stdio: 'ignore', cwd: app.getPath('temp') });
    await new Promise<void>((resolve, reject) => {
      child.once('error', reject);
      child.once('spawn', resolve);
    });
    child.unref();
    const ready = path.join(dir, 'ready');
    for (let i = 0; i < 100 && !existsSync(ready); i++)
      await new Promise(resolve => setTimeout(resolve, 100));
    if (!existsSync(ready)) throw new Error('更新助手未启动，请检查 PowerShell 是否可用。');
    pendingUpdate = null;
    if (!defer) setTimeout(() => app.quit(), 700);
    return { ok: true };
  } catch (error) {
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}

async function showUpdateFallbackNotice(): Promise<void> {
  const marker = path.join(app.getPath('userData'), 'update-fallback.json');
  if (!existsSync(marker)) return;
  try {
    const info = JSON.parse(await readFile(marker, 'utf8')) as { src?: string; dst?: string; log?: string; current?: string };
    await dialog.showMessageBox({
      type: 'warning',
      title: '更新未完成',
      message: '更新未能写入原安装目录，程序没有切换到临时副本。',
      detail: `原安装目录：${info.dst ?? '未知'}\n当前程序：${info.current ?? app.getPath('exe')}\n日志：${info.log ?? '未知'}\n\n请重新运行安装包覆盖安装，或检查原目录是否可写。`,
      buttons: ['知道了'],
    });
  } catch {
    // 忽略损坏的标记文件
  } finally {
    await rm(marker, { force: true }).catch(() => undefined);
  }
}

async function appInfo(): Promise<AppInfo> {
  const installedDirs = await listPackDirs(packsRoot);
  const registryDirs = await listPackDirs(registryRoot);

  const packs: PackInfo[] = [];
  const devices: DeviceSummary[] = [];
  const installedIds = new Set<string>();

  const supportedStPacks = new Set(['st.stm32f0', 'st.stm32f1', 'st.stm32f4']);
  for (const dir of installedDirs) {
    const manifest = JSON.parse(await readFile(path.join(dir, 'pack.json'), 'utf8')) as {
      id: string;
      name?: string;
      displayName?: string;
      version: string;
      vendor?: string;
      description?: string;
      size?: string;
    };
    installedIds.add(manifest.id);
    let deviceCount = 0;
    try {
      const loaded = await loadPack(dir);
      deviceCount = loaded.devices.size;
      for (const device of loaded.devices.values()) {
        devices.push({
          id: device.id,
          name: (device as { displayName?: string }).displayName ?? device.id.split('/')[1] ?? device.id,
          family: device.family,
          core: device.core.arch,
          flashKB: Math.round(device.memory.flash / 1024),
          ramKB: Math.round(device.memory.ram / 1024),
          packages: device.packages.map((p) => p.name),
          packId: manifest.id,
          packName: manifest.displayName ?? manifest.name ?? manifest.id,
          coverage: device.coverage ?? 'unknown',
        });
      }
    } catch {
      deviceCount = 0;
    }
    packs.push({
      id: manifest.id,
      name: manifest.displayName ?? manifest.name ?? manifest.id,
      vendor: manifest.vendor ?? '',
      version: manifest.version,
      kind: deviceCount > 0 ? 'device' : 'middleware',
      installed: true,
      devices: deviceCount,
      description: manifest.description,
      size: manifest.size,
    });
  }

  for (const dir of registryDirs) {
    if (installedIds.has(path.basename(dir))) continue;
    try {
      const manifest = JSON.parse(await readFile(path.join(dir, 'pack.json'), 'utf8')) as {
        id: string;
        name?: string;
        displayName?: string;
        version: string;
        vendor?: string;
        description?: string;
        size?: string;
        contributes?: { devices?: string[] };
      };
      packs.push({
        id: manifest.id,
        name: manifest.displayName ?? manifest.name ?? manifest.id,
        vendor: manifest.vendor ?? '',
        version: manifest.version,
        kind: (manifest.contributes?.devices?.length ?? 0) > 0 ? 'device' : 'middleware',
        installed: false,
        devices: 0,
        description: manifest.description,
        size: manifest.size,
      });
    } catch {
      // 跳过损坏的包
    }
  }

  const recents = (await recentProjects())
    .sort((a, b) => b.modified.localeCompare(a.modified))
    .slice(0, 8);

  const has = (prefix: string) => packs.some((p) => p.installed && p.id.startsWith(`${prefix}.`));
  const brandMap = new Map(BRANDS.map((brand) => [brand.id, { ...brand, available: has(brand.id) }]));
  const palette = ['#22c55e', '#f59e0b', '#a78bfa', '#06b6d4', '#ef4444', '#84cc16'];
  for (const pack of packs.filter((item) => item.installed && item.kind === 'device')) {
    const prefix = pack.id.split('.')[0]!;
    if (!brandMap.has(prefix)) {
      brandMap.set(prefix, {
        id: prefix,
        name: pack.vendor || pack.name,
        subtitle: pack.name,
        color: palette[brandMap.size % palette.length]!,
        available: true,
      });
    }
  }

  return {
    brands: [...brandMap.values()],
    packs,
    devices: devices.sort((a, b) => b.name.localeCompare(a.name)),
    recents,
    version: app.getVersion(),
    packageDir,
  };
}

async function defaultSdkPath(family = 'STM32F4', adapter = ''): Promise<string> {
  const adapterSuffix = adapter.endsWith('f1') ? 'F1' : adapter.endsWith('f4') ? 'F4' : '';
  const suffix = adapterSuffix || (family.includes('F1') ? 'F1' : family.includes('F0') ? 'F0' : 'F4');
  const env = process.env[`MGCODE_SDK_${suffix}`];
  if (env) return env;
  try {
    const downloaded = (await readFile(path.join(root, `.mgcode-sdk-${suffix}`), 'utf8')).trim();
    if (downloaded) return downloaded;
  } catch {
    // 继续使用示例 SDK
  }
  const fallback = path.join(root, 'packages', `st.spl.${suffix.toLowerCase()}`);
  if (existsSync(fallback)) return fallback;
  try {
    const sample = JSON.parse(
      await readFile(path.join(root, 'examples/blinky/blinky.mgproj'), 'utf8'),
    ) as ProjectFile;
    return sample.sdk?.path ?? '';
  } catch {
    return '';
  }
}

export const SPL_LAYOUT: Record<string, { driver: string; device: string }> = {
  F0: { driver: 'STM32F0xx_StdPeriph_Driver', device: 'STM32F0xx' },
  F1: { driver: 'STM32F10x_StdPeriph_Driver', device: 'STM32F10x' },
  F2: { driver: 'STM32F2xx_StdPeriph_Driver', device: 'STM32F2xx' },
  F3: { driver: 'STM32F30x_StdPeriph_Driver', device: 'STM32F30x' },
  F4: { driver: 'STM32F4xx_StdPeriph_Driver', device: 'STM32F4xx' },
};

async function savePackageDir(_dir: string) {
  // 固件包目录固定跟随软件安装目录，不持久化绝对路径。
  packageDir = path.join(root, 'packages');
}

async function loadPackageDirSetting() {
  packageDir = path.join(root, 'packages');
}

async function findPackJson(dir: string): Promise<string | null> {
  if (existsSync(path.join(dir, 'pack.json'))) return dir;
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (existsSync(path.join(dir, entry.name, 'pack.json'))) {
      return path.join(dir, entry.name);
    }
  }
  return null;
}

async function openDevice(packId: string, deviceId: string): Promise<GuiState> {
  const pack = await loadPack(path.join(packsRoot, packId));
  const device = pack.devices.get(deviceId);
  if (!device) throw new Error(`器件未找到: ${deviceId}`);
  const pkg = device.packages[0];
  if (!pkg) throw new Error(`器件没有可用封装: ${deviceId}`);

  const short = device.id.split('/')[1] ?? 'device';
  const projectPath = path.join(workspaceRoot, short, `${short}.mgproj`);

  // 从芯片选择进入一律创建空白工程；旧配置保留为 .bak，历史工程从“最近工程”打开
  if (existsSync(projectPath)) {
    await copyFile(
      projectPath,
      `${projectPath}.${new Date().toISOString().replace(/[:.]/g, '-')}.bak`,
    );
  }

  const sdkPath = await defaultSdkPath(device.family, device.sdk?.adapter);
  const project: ProjectFile = nativeHost ? await nativeHost('new-project', {
    id:device.id, package:pkg.name, packId, version:pack.manifest.version,
    adapter:device.sdk?.adapter, sdkPath, maxHz:device.core.maxClockHz,
  }) as ProjectFile : {
    schema: 'mgcode.project/v2',
    name: short.toLowerCase(),
    device: { id: device.id, package: pkg.name, pack: `${packId}@${pack.manifest.version}` },
    sdk: { adapter: device.sdk?.adapter ?? 'st-spl-f4', path: sdkPath, mode: 'copy' },
    toolchain: { id: 'mdk', compiler: 'armcc', generateUnderRoot: false, heapSize: '0x200', stackSize: '0x400' },
    clocks: {
      sources: { HSE: { enabled: true, freq: 8_000_000 } },
      targets: { SYSCLK: device.core.maxClockHz },
    },
    pins: {},
    peripherals: {},
    codegen: { outputDir: 'generated', generateProject: true },
  };
  ctx = { project, projectPath };
  lastGeneratedFiles = [];
  await saveProject();
  return getState();
}

const DEFAULT_RCC: RccConfig = { hse: 'on', lse: false, lsi: false, css: false, mco: 'none', mcoDiv: 1 };
// Pinout changes and the RCC panel must select the same physical output.
function syncF1Mco(project: ProjectFile, pins: ProjectFile['pins']) {
  if (project.device.id.startsWith('st.stm32f4/')) {
    const rcc = { ...DEFAULT_RCC, ...project.rcc };
    for (const [pin,signal] of [['PA8','RCC_MCO_1'],['PC9','RCC_MCO_2']] as const) {
      const enabled = pins?.[pin]?.signal === signal;
      if ((project.pins?.[pin]?.signal === signal) === enabled) continue;
      if (pin === 'PA8') rcc.mco = enabled ? 'hsi' : 'none';
      else rcc.mco2 = enabled ? 'sysclk' : 'none';
      project.rcc = rcc;
    }
    return;
  }
  if (project.device.id.startsWith('st.stm32f0/')){
    const before = Object.values(project.pins??{}).some(p=>p.signal==='RCC_MCO');
    const after = Object.values(pins??{}).some(p=>p.signal==='RCC_MCO');
    if(before!==after)project.rcc={...DEFAULT_RCC,...project.rcc,mco:after?'hsi':'none'};
    return;
  }
  if (!project.device.id.startsWith('st.stm32f1/')) return;
  const wasMco = project.pins?.PA8?.signal === 'RCC_MCO';
  const isMco = pins?.PA8?.signal === 'RCC_MCO';
  if (wasMco === isMco) return;
  const rcc = { ...DEFAULT_RCC, ...project.rcc };
  project.rcc = { ...rcc, mco: isMco ? (rcc.mco === 'none' ? 'hsi' : rcc.mco) : 'none' };
}

const DEFAULT_SYS: SysConfig = { vectorTable: 'flash', vectorOffset: '0x0000', debug: 'swd' };

const DEFAULT_NVIC_CORE: NvicEntry[] = [
  { name: 'Non maskable interrupt', irq: 'NMI_IRQn', enabled: true, preempt: 0, sub: 0 },
  { name: 'Hard fault interrupt', irq: 'HardFault_IRQn', enabled: true, preempt: 0, sub: 0 },
  { name: 'Memory management fault', irq: 'MemManage_IRQn', enabled: true, preempt: 0, sub: 0 },
  {
    name: 'Pre-fetch fault, memory access fault',
    irq: 'BusFault_IRQn',
    enabled: true,
    preempt: 0,
    sub: 0,
  },
  {
    name: 'Undefined instruction or illegal state',
    irq: 'UsageFault_IRQn',
    enabled: true,
    preempt: 0,
    sub: 0,
  },
  {
    name: 'System service call via SWI instruction',
    irq: 'SVCall_IRQn',
    enabled: true,
    preempt: 0,
    sub: 0,
  },
  { name: 'Debug monitor', irq: 'DebugMon_IRQn', enabled: true, preempt: 0, sub: 0 },
  { name: 'Pendable request for system service', irq: 'PendSV_IRQn', enabled: true, preempt: 0, sub: 0 },
];

// A path normalized to lower case may still refer to the original file on Windows.
function sameProjectPath(a: string, b: string): boolean {
  const left = path.resolve(a);
  const right = path.resolve(b);
  return process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right;
}

// Native requests are serialized. Run the same IPC edits on a draft so a locked
// HCLK or a failed solver never writes an intermediate project to disk.
let clockDraft: ProjectContext | undefined;
export async function runClockEdit(change: (() => Promise<GuiState>) | ProjectFile, lockedHz: number) {
  const original = requireContext();
  const before = structuredClone(original.project);
  const previous = lastState;
  const draft = structuredClone(typeof change === 'function' ? before : change);
  if (draft.device.id !== before.device.id) throw new Error('时钟记录与工程不符');
  ctx = clockDraft = { ...original, project: draft };
  try {
    const state = typeof change === 'function' ? await change() : await getState();
    if (lockedHz && lockedHz !== state.clock.hclk) throw new Error('HCLK 已锁定为 ' + lockedHz / 1e6 + ' MHz，请先解除锁定');
    clockDraft = undefined;
    await saveProject();
    // Clock edits use an isolated draft. Keep pin undo tied to the same project.
    for (const edit of pinHistory) if (edit.project === original.project) edit.project = draft;
    state.canUndoPin = !!lastPinEdit(draft);
    return {state, before};
  } catch (err) {
    ctx = original;
    lastState = previous;
    throw err;
  } finally {
    clockDraft = undefined;
  }
}

function applyProjectPatch(original:ProjectFile,patch:ProjectPatch):ProjectFile {
    const project=structuredClone(original);
    if (patch.name) project.name = patch.name;
    if (patch.outputDir !== undefined) project.codegen = { ...project.codegen, outputDir: patch.outputDir };
    if (patch.sdkPath !== undefined) project.sdk.path = patch.sdkPath;
    if (patch.sdkMode) project.sdk.mode = patch.sdkMode;
    if (patch.sdkCopyAll !== undefined) project.sdk.copyAll = patch.sdkCopyAll;
    if (patch.rtosMode) project.middleware = { ...project.middleware, rtos: patch.rtosMode };
    if (patch.middleware) {
      const previous = project.middleware ?? {};
      const nextFree = { ...(previous.freertos ?? {}), ...(patch.middleware.freertos ?? {}) };
      nextFree.cmsisV2 = nextFree.cmsisV2 ?? previous.rtos === 'cmsis-rtos-v2';
      const nextLvgl = normalizeLvglConfig({ ...(previous.lvgl ?? {}), ...(patch.middleware.lvgl ?? {}) });
      checkTickOwner({ ...project, middleware: { freertos: nextFree } });
      project.middleware = {
        ...previous,
        ...patch.middleware,
        freertos: nextFree,
        lvgl: nextLvgl,
        rtos: nextFree.enabled ? (nextFree.cmsisV2 ? 'cmsis-rtos-v2' : 'freertos') : 'none',
      };
    }
    if (patch.structure) {
      project.codegen = { ...project.codegen, structure: patch.structure };
    }
    if (patch.codegenFlags) {
      project.codegen = { ...project.codegen, ...patch.codegenFlags };
    }
    if (patch.toolchain) {
      project.toolchain.id = patch.toolchain;
      project.toolchain.compiler = patch.toolchain === 'mdk' ? 'armcc' : 'gcc';
    }
    if (patch.compiler) project.toolchain.compiler = patch.compiler;
    if (patch.heapSize !== undefined) project.toolchain.heapSize = patch.heapSize;
    if (patch.stackSize !== undefined) project.toolchain.stackSize = patch.stackSize;
    if (patch.generateUnderRoot !== undefined) {
      project.toolchain.generateUnderRoot = patch.generateUnderRoot;
      project.codegen = {
        ...project.codegen,
        outputDir: patch.generateUnderRoot ? '.' : 'generated',
      };
    }
    return project;
}

async function linkedEdit<T>(op:string,input:unknown,reference:()=>T):Promise<T>{
  if(!nativeHost)return reference();
  const result=await nativeHost(op,input) as T;
  if(process.env.HICODE_VERIFY_CORE==='1'){
    const {isDeepStrictEqual}=await import('node:util');
    const expected=JSON.parse(JSON.stringify(reference()));
    if(!isDeepStrictEqual(result,expected))throw Error(op+' mismatch '+JSON.stringify([result,expected]));
  }
  return result;
}
type DmaRows=Parameters<typeof dmaVectors>[2];
type DmaInputs={instance:string;dma:DmaRows}[];
async function vectorRows(project:ProjectFile, requests:DmaInputs) {
  const original=()=>Object.fromEntries(requests.map(({instance,dma})=>[instance,dmaVectors(project,instance,dma)]));
  if(!nativeHost || !requests.length) return original();
  const rows=await nativeHost('dma-vectors',{device:project.device.id,peripherals:project.peripherals,requests}) as ReturnType<typeof original>;
  if(process.env.HICODE_VERIFY_CORE==='1'){
    const {isDeepStrictEqual}=await import('node:util');
    if(!isDeepStrictEqual(rows,JSON.parse(JSON.stringify(original())))) throw Error('Rust DMA vector mismatch '+project.device.id);
  }
  return rows;
}
async function changedVectors(project:ProjectFile,instance:string,dma:DmaRows){
  return (await vectorRows(project,[{instance,dma}]))[instance]!;
}

async function middlewareFiles(kind:'FreeRTOS'|'LVGL',source:string,options:FreeRtosCopyOptions|string[]|undefined) {
  const original=()=>kind==='LVGL'?listLvglFiles(source,options as string[]|undefined):listFreeRtosFiles(source,options as FreeRtosCopyOptions);
  if(!nativeHost) return original();
  const files=await nativeHost('middleware',{kind,source,options}) as string[];
  files.sort((a,b)=>a.localeCompare(b));
  if(process.env.HICODE_VERIFY_CORE==='1' && JSON.stringify(files)!==JSON.stringify(await original()))
    throw Error(kind+' source selection mismatch');
  return files;
}
async function previewDma2d(source:string,rel:string) {
  const original=async()=>lvglSplSource(rel,await readFile(path.join(source,rel),'utf8'));
  if(!nativeHost)return original();
  const code=await nativeHost('middleware',{kind:'LVGL',source,adapt:true}) as string;
  if(process.env.HICODE_VERIFY_CORE==='1' && code!==await original())throw Error('LVGL DMA2D adaptation mismatch');
  return code;
}

async function renderDesktopProject(resolved: ResolvedProject, lvglTemplate?: string) {
  const {CRC, IWDG, WWDG} = resolved.file.peripherals ?? {};
  const {dmaMemory,middleware} = resolved.file;
  const fr = middleware?.freertos;
  const lv = middleware?.lvgl;
  const nativeSpl = nativeHost && (dmaMemory?.length || fr?.enabled || lv?.enabled || [CRC,IWDG,WWDG].some(cfg=>cfg?.mode==='Enabled'))
    ? await nativeHost('spl', {
        family:resolved.device.family,
        dmaMemory,
        clock: resolved.clock,
        tickProject:fr?.enabled ? {device:resolved.file.device,peripherals:resolved.file.peripherals,middleware:{freertos:fr}} : undefined,
        tickBus: resolved.device.peripherals.find(item=>item.instance===fr?.tickSource)?.bus,
        freertos:fr?.enabled ? {tickSource:fr.tickSource,tickRate:fr.tickRate} : undefined,
        lvglTemplate:lv?.enabled ? lvglTemplate : undefined,
        lvglOptions:lv?.options,
        settings:CRC?.mode==='Enabled' ? crcSettings(resolved.device.id,CRC.params) : undefined,
        iwdg:IWDG?.mode==='Enabled' ? watchdogSettings('IWDG',IWDG.params) : undefined,
        wwdg:WWDG?.mode==='Enabled' ? {...watchdogSettings('WWDG',WWDG.params),
          ewi:watchdogIrq(WWDG,resolved.device.id,resolved.file.nvic?.priorityGroup).enabled} : undefined,
      }) as import('../../src/codegen/backends.js').NativeSpl : undefined;
  const files = nativeHost ? await renderNativeProject(resolved,{lvglTemplate,nativeSpl},nativeHost) : renderProject(resolved,{lvglTemplate});
  if (nativeHost && process.env.HICODE_VERIFY_CORE === '1') {
    const original = renderProject(resolved, {lvglTemplate});
    if (original.length !== files.length) throw Error("Rust SPL file count mismatch");
    for (const ref of original) {
      const source = files.find(f=>f.path===ref.path)?.content;
      const normalize = (code: string) => code.replaceAll('\r\n','\n').trim();
      if (source === undefined || normalize(source) !== normalize(ref.content))
        {
          const a=normalize(source??'').split('\n'),b=normalize(ref.content).split('\n');
          const line=b.findIndex((v,i)=>a[i]!==v);
          throw Error('Rust SPL mismatch '+resolved.device.id+' '+ref.path+' line '+(line+1)+' '+JSON.stringify([a[line],b[line]]));
        }
    }
  }
  return files;
}

async function saveProject(): Promise<void> {
  if (clockDraft && ctx === clockDraft) return;
  const { project, projectPath } = requireContext();
  const outputDir = outputDirOf(project, projectPath);
  const projectName = safeFolderName(project.name);
  const target = path.join(outputDir, `${projectName}.mgproj`);
  if (nativeHost) {
    await nativeHost('save', {path:target,record:project});
  } else {
    await mkdir(outputDir, { recursive: true });
    const staging = await mkdtemp(path.join(outputDir, '.hicode-save-'));
    const pending = path.join(staging, 'project.tmp');
    try {
      await writeFile(pending, JSON.stringify(project, null, 2) + '\n', 'utf8');
      await rename(pending, target);
    } finally {
      await rm(staging, { recursive: true, force: true }).catch(() => undefined);
    }
  }
  if (target !== projectPath) {
    const insideWorkspace = path.resolve(projectPath).startsWith(`${path.resolve(workspaceRoot)}${path.sep}`);
    ctx = { project, projectPath: target };
    if (insideWorkspace && !sameProjectPath(projectPath, target)) await rm(projectPath, { force: true }).catch(() => undefined);
  }
}

async function readRecent(file: string): Promise<ProjectFile> {
  const text = await readFile(file, 'utf8');
  return currentProject(JSON.parse(text));
}

function useExternalAudio(project: ProjectFile, o?: ClockOverrides | null) {
  const ports = project.peripherals;
  const key = ports?.SAI1?.params?.block === 'B' ? 'saiB' : 'saiA';
  return !!((ports?.I2S2?.mode || ports?.I2S3?.mode) && o?.i2sSource === 'external' ||
    ports?.SAI1?.mode && o?.[key] === 'external');
}

function currentProject(project: ProjectFile): ProjectFile {
  if (project?.schema !== 'mgcode.project/v2') throw new Error('仅支持 v2 工程，无法打开旧版工程。');
  if (!project.name || typeof project.name !== 'string' || !project.name.trim() ||
      typeof project.device?.id !== 'string' || typeof project.device.package !== 'string' ||
      typeof project.device.pack !== 'string' || !/^[-.\w]+(@[^/\\]+)?$/.test(project.device.pack) ||
      project.device.pack.startsWith('.') || !project.sdk?.adapter || typeof project.sdk.path !== 'string' ||
      !project.toolchain) throw new Error('工程缺少必要字段。');
  return project;
}

async function openRecent(file: string, record?: ProjectFile): Promise<GuiState> {
  const project = record === undefined ? await readRecent(file) : currentProject(record);
  const packId = project.device.pack.split('@')[0]!;
  const device = (await loadPack(path.join(packsRoot, packId))).devices.get(project.device.id);
  if (!device) throw new Error('当前器件库不支持 ' + project.device.id + '，原工程已保留。');
  const pkg = device.packages.find(p => p.name === project.device.package);
  if (!pkg || Object.keys(project.pins ?? {}).some(name => !pkg.pins.some(p => p.name === name))) {
    throw new Error('工程封装或引脚名称与当前器件库不匹配。');
  }
  const resolved = await resolveProject(project, { packsRoot });
  const previous = { ctx, lastState, lastGeneratedFiles };
  ctx = { project, projectPath: file };
  lastGeneratedFiles = [];
  try {
    const state = await getState(resolved);
    pinHistory.length = 0;
    return state;
  } catch (err) {
    ({ ctx, lastState, lastGeneratedFiles } = previous);
    throw err;
  }
}

function requireContext(): ProjectContext {
  if (!ctx) throw new Error('尚未打开工程');
  return ctx;
}

function safeFolderName(name: string): string {
  return name.replace(/[<>:\"/\\|?*]/g, '_').replace(/\.+$/, '').trim() || 'project';
}

function projectRootOf(project: ProjectFile, projectPath: string): string {
  const base = path.dirname(projectPath);
  const name = safeFolderName(project.name);
  return path.basename(base).toLowerCase() === name.toLowerCase() ? base : path.join(base, name);
}

function outputDirOf(project: ProjectFile, projectPath: string): string {
  return projectRootOf(project, projectPath);
}

const CATEGORY: Record<string, string> = {
  serial: 'Connectivity',
  spi: 'Connectivity',
  i2c: 'Connectivity',
  tim: 'Timers',
  adc: 'Analog',
  gpio: 'System Core',
};

async function getState(resolvedOverride?: ResolvedProject): Promise<GuiState> {
  const { project, projectPath } = requireContext();
  const resolved = resolvedOverride ?? await resolveProject(project, { packsRoot });

  const assigned = new Map(resolved.pins.map((p) => [p.name, p]));
  const ioPins = resolved.pkg.pins.filter((p) => p.type === 'io');

  const pins: GuiPin[] = ioPins.map((p) => {
    const current = assigned.get(p.name);
    const candidates = [
      ...new Set([
        ...(p.mux ?? []).map((m) => m.signal),
        'GPIO_Output',
        'GPIO_Input',
        ...(p.caps?.includes('analog') ? ['GPIO_Analog'] : []),
      ]),
    ];
    return {
      name: p.name,
      port: p.port ?? '?',
      index: p.index ?? 0,
      signal: current?.signal ?? null,
      label: current?.label,
      candidates,
      caps: p.caps,
      ft: p.ft,
      mode: current?.mode ?? 'unused',
      af: current?.af,
      pull: current?.pull,
      speed: current?.speed,
      otype: current?.otype,
      extiLine: current?.extiLine,
      extiMode: current?.extiMode,
      extiEdge: current?.extiEdge,
      extiPreempt: current?.extiPreempt,
      extiSub: current?.extiSub,
      init: current?.initHigh === undefined ? undefined : current.initHigh ? 'high' : 'low',
    };
  });

  const peripherals: GuiPeripheral[] = [];
  for (const dev of resolved.device.peripherals) {
    const ip = resolved.ipSpecs.get(dev.ip);
    const inferred = dev.instance.replace(/\d+$/, '').toUpperCase();
    const kind =
      ip?.kind ??
      (inferred === 'GPIO'
        ? 'gpio'
        : inferred === 'USART' || inferred === 'UART'
          ? 'serial'
          : inferred === 'SPI'
            ? 'spi'
            : inferred === 'I2C'
              ? 'i2c'
              : inferred === 'TIM'
                ? 'tim'
                : inferred === 'ADC'
                  ? 'adc'
                  : inferred === 'DAC'
                    ? 'dac'
                    : inferred.startsWith('I2C')
                      ? 'i2c'
                      : inferred.startsWith('SPI')
                        ? 'spi'
                        : inferred === 'I2S'
                        ? 'i2s'
                      : inferred === 'COMP'
                        ? 'comp'
                      : inferred === 'HDMI_CEC' || inferred === 'CEC'
                        ? 'cec'
                      : inferred === 'TSC' || inferred === 'TOUCHSENSING'
                        ? 'tsc'
                      : inferred === 'USB'
                        ? 'usb'
                      : inferred.startsWith('CAN')
                          ? 'can'
                          : inferred === 'ETH'
                            ? 'eth'
                            : inferred === 'RTC'
                              ? 'rtc'
                              : inferred === 'FSMC' || inferred === 'FMC'
                                ? 'fsmc'
                                : inferred === 'SDIO'
                                  ? 'sdio'
                                  : 'unknown');
    const cfg = project.peripherals?.[dev.instance];
    const inferredName = dev.instance.replace(/\d+$/, '').toUpperCase();
    const fallbackSerialModes =
      inferredName === 'USART' || inferredName === 'UART'
        ? [
            'Asynchronous',
            'Single Wire (Half-Duplex)',
            'Multiplexed',
            'IrDA',
            'LIN',
            'SmartCard',
          ].map((id) => ({ id }))
        : [];
    const availableModes: any[] = (['IRTIM', 'HDMI_CEC'].includes(dev.instance) && !ip?.modes?.length
      ? [{ id: 'Enabled' }] : ip?.modes ?? fallbackSerialModes).filter(
      (m) => !dev.excludeModes?.includes(m.id),
    );
    const modeSpec: any =
      availableModes.find((m) => m.id === cfg?.mode) ?? availableModes[0];
    const params: Record<string, unknown> = {};
    for (const [key, spec] of Object.entries(
      (modeSpec?.params ?? {}) as Record<string, any>,
    )) {
      params[key] = spec.default;
    }
    Object.assign(params, cfg?.params ?? {});
    const assignedPins = resolved.pins
      .filter((p) => p.signal.startsWith(`${dev.instance}_`) ||
        (dev.instance === 'IRTIM' && p.signal === 'IR_OUT') ||
        (dev.instance === 'HDMI_CEC' && p.signal === 'CEC'))
      .map((p) => p.name);
    const isF1 = resolved.device.family.startsWith('STM32F1');
    const isF0 = resolved.device.family.startsWith('STM32F0');
    if (isF1 && /^USB/.test(dev.instance)) continue;
    if (
      isF0 &&
      dev.instance === 'TOUCHSENSING' &&
      resolved.device.peripherals.some((peripheral) => peripheral.instance === 'TSC')
    ) {
      continue;
    }
    const dmaRows = cfg?.dma ?? [];
    const modelName = resolved.device.id.split('/')[1] ?? '';
    let deviceIrqs = dev.irq && dev.irq.length > 0 ? [...dev.irq] : [`${dev.instance}_IRQn`];
    if (isF1 && (dev.instance === 'CAN1' || dev.instance === 'CAN2')) {
      const n = dev.instance.slice(-1);
      deviceIrqs = [`CAN${n}_TX_IRQn`, `CAN${n}_RX0_IRQn`, `CAN${n}_RX1_IRQn`, `CAN${n}_SCE_IRQn`];
    }
    if (isF1 && dev.instance === 'ADC1' && modelName.startsWith('STM32F100')) {
      deviceIrqs = ['ADC1_IRQn'];
    }
    const irqRows = kind === 'tsc' && cfg?.mode ? [tscIrq(cfg)] : kind === 'usb' && (isF0 || /^USB_OTG_(FS|HS)$/.test(dev.instance))
      ? deviceIrqs.map(irq => {
          const saved = cfg?.irqs?.find(row => row.irq === irq);
          const wake = irq.includes('_WKUP_');
          return {
            name: dev.instance + (wake ? ' wake-up interrupt' : ' global interrupt'),
            irq,
            enabled: saved?.enabled ?? (!wake && !!cfg?.mode && cfg.params?.stackEnabled !== false),
            preempt: saved?.preempt ?? (isF0 ? 1 : 2),
            sub: saved?.sub ?? 0,
          };
        })
      : (
      cfg?.irqs ??
      (cfg?.nvic
        ? deviceIrqs.map((irq, index) => ({
            name: index === 0 ? `${dev.instance} global interrupt` : `${dev.instance} ${irq}`,
            irq,
            enabled: cfg.nvic?.enabled ?? false,
            preempt: cfg.nvic?.preempt ?? 0,
            sub: cfg.nvic?.sub ?? 0,
          }))
        : deviceIrqs.map((irq, index) => ({
            name: index === 0 ? `${dev.instance} global interrupt` : `${dev.instance} ${irq}`,
            irq,
            enabled: false,
            preempt: 0,
            sub: 0,
          })))
    ).filter(
      (entry) =>
        !(isF1 && entry.irq.startsWith('DMA') && !entry.irq.includes('Channel')),
    );

    const flashKB = Math.round(resolved.device.memory.flash / 1024);
    const dmaControllers = isF0
      ? ['DMA1']
      : !isF1
      ? ['DMA1', 'DMA2']
      : resolved.device.id.includes('F105') || resolved.device.id.includes('F107') || flashKB >= 256
        ? ['DMA1', 'DMA2']
        : ['DMA1'];

    peripherals.push({
      instance: dev.instance,
      category: CATEGORY[kind] ?? 'System Core',
      kind,
      active: Boolean(cfg?.mode),
      mode: cfg?.mode,
      modes: availableModes.map((m) => m.id),
      params,
      paramSpecs: Object.fromEntries(
        Object.entries((modeSpec?.params ?? {}) as Record<string, any>).map(
          ([key, spec]) => [
            key,
            { type: spec.type, values: spec.values, min: spec.min, max: spec.max, default: spec.default },
          ],
        ),
      ),
      pins: assignedPins,
      configurable: availableModes.length > 0,
      constants: cfg?.constants ?? [],
      nvic: cfg?.nvic ?? { enabled: false, preempt: 0, sub: 0 },
      dma: dmaRows,
      dmaControllers,
      irqs: irqRows,
    });
  }

  if (resolved.device.family.startsWith('STM32F1')) {
    for (const spi of ['SPI2', 'SPI3']) {
      if (!resolved.device.peripherals.some((dev) => dev.instance === spi)) continue;
      const i2s = `I2S${spi.slice(-1)}`;
      if (!(resolved.device as { i2s?: Record<string, boolean> }).i2s?.[i2s]) continue;
      const cfg = project.peripherals?.[i2s];
      const i2sPins = resolved.pins
        .filter((pin) => pin.signal.startsWith(`${i2s}_`))
        .map((pin) => pin.name);
      const flashKB = Math.round(resolved.device.memory.flash / 1024);
      const dmaControllers =
        resolved.device.id.includes('F105') || resolved.device.id.includes('F107') || flashKB >= 256
          ? ['DMA1', 'DMA2']
          : ['DMA1'];
      const irq = `${spi}_IRQn`;
      const { i2sMode } = i2sParams(cfg?.params);
      const isReceive = i2sMode.includes('-rx-');
      const dmaRequest = `${spi}_${isReceive ? 'RX' : 'TX'}`;
      const dmaRows = (cfg?.dma ?? []).filter((row) => row.request === dmaRequest);
      const dmaStream = String(dmaRows[0]?.stream ?? (isReceive ? (spi === 'SPI2' ? 'DMA1 Channel4' : 'DMA2 Channel1') : (spi === 'SPI2' ? 'DMA1 Channel5' : 'DMA2 Channel2')));
      const dmaMatch = dmaStream.match(/^(DMA\d+) Channel(\d+)$/);
      const dmaIrq = dmaMatch
        ? dmaMatch[1] === 'DMA2' && Number(dmaMatch[2]) >= 4
          ? 'DMA2_Channel4_5_IRQn'
          : `${dmaMatch[1]}_Channel${dmaMatch[2]}_IRQn`
        : '';
      const spiIrq = cfg?.irqs?.find((entry) => entry.irq === irq);
      const dmaIrqRow = dmaIrq ? cfg?.irqs?.find((entry) => entry.irq === dmaIrq) : undefined;
      const irqRows = [
        {
          name: `${spi} global interrupt`,
          irq,
          enabled: spiIrq?.enabled ?? false,
          preempt: spiIrq?.preempt ?? 0,
          sub: spiIrq?.sub ?? 0,
        },
        ...(dmaRows.length > 0 && dmaIrq
          ? [{
              name: dmaIrq === 'DMA2_Channel4_5_IRQn' ? 'DMA2 channel4 and channel5 global interrupts' : `${dmaMatch?.[1]} channel${dmaMatch?.[2]} global interrupt`,
              irq: dmaIrq,
              enabled: dmaIrqRow?.enabled ?? false,
              preempt: dmaIrqRow?.preempt ?? 0,
              sub: dmaIrqRow?.sub ?? 0,
            }]
          : []),
      ];
      peripherals.push({
        instance: i2s,
        category: 'Multimedia',
        kind: 'i2s',
        active: Boolean(cfg?.mode),
        mode: cfg?.mode,
        modes: ['Master Transmit', 'Master Receive', 'Slave Transmit', 'Slave Receive'],
        params: {
          i2sMode: 'half-tx-master',
          standard: 'philips',
          dataFormat: '16-16',
          mclk: false,
          audioFreq: 8000,
          cpol: 'low',
          ...(cfg?.params ?? {}),
        },
        paramSpecs: {
          i2sMode: { type: 'enum', values: ['half-tx-master', 'half-rx-master', 'half-tx-slave', 'half-rx-slave'], default: 'half-tx-master' },
          standard: { type: 'enum', values: ['philips', 'msb', 'lsb', 'pcm-short', 'pcm-long'], default: 'philips' },
          dataFormat: { type: 'enum', values: ['16-16', '16-32', '24-32', '32-32'], default: '16-16' },
          mclk: { type: 'bool', default: false },
          audioFreq: { type: 'int', min: 8000, max: 192000, default: 8000 },
          cpol: { type: 'enum', values: ['low', 'high'], default: 'low' },
        },
        pins: i2sPins,
        configurable: true,
        constants: cfg?.constants ?? [],
        nvic: cfg?.nvic ?? { enabled: false, preempt: 0, sub: 0 },
        dma: dmaRows,
        dmaControllers,
        irqs: irqRows,
      });
      // Keep the SPI entry visible. planActivation rejects simultaneous SPI/I2S use.
    }
  }

  if (resolved.device.family.startsWith('STM32F1') && (resolved.device as { usb?: string }).usb === 'fs') {
    const cfg = project.peripherals?.USB;
    const usbPins = resolved.pins
      .filter((pin) => pin.signal === 'USB_DM' || pin.signal === 'USB_DP')
      .map((pin) => pin.name);
    const configuredIrqs = cfg?.irqs ?? [];
    const baseIrqs = [
      { name: 'USB low priority or CAN RX0 interrupt', irq: 'USB_LP_CAN1_RX0_IRQn' },
      { name: 'USB high priority or CAN TX interrupt', irq: 'USB_HP_CAN1_TX_IRQn' },
      { name: 'USB wakeup interrupt', irq: 'USBWakeUp_IRQn' },
    ].map((entry) => {
      const found = configuredIrqs.find((irq) => irq.irq === entry.irq);
      return {
        ...entry,
        enabled: found?.enabled ?? (!!cfg?.mode && (entry.irq === 'USB_LP_CAN1_RX0_IRQn' || (entry.irq === 'USBWakeUp_IRQn' && !!cfg.params?.lowPower))),
        preempt: found?.preempt ?? 0,
        sub: found?.sub ?? 0,
      };
    });
    peripherals.push({
      instance: 'USB',
      category: 'Connectivity',
      kind: 'usb',
      active: Boolean(cfg?.mode),
      mode: cfg?.mode,
      modes: ['Device only'],
      params: {
        mode: 'device',
        speed: 'full',
        usbClass: 'hid',
        vid: '0x0483',
        pid: '0x5710',
        manufacturer: 'STMicroelectronics',
        product: 'HiCode HID Device',
        maxPower: 100,
        ...(cfg?.params ?? {}),
      },
      paramSpecs: {
        mode: { type: 'enum', values: ['device'], default: 'device' },
        speed: { type: 'enum', values: ['full'], default: 'full' },
        usbClass: { type: 'enum', values: ['hid','keyboard','custom','cdc'], default: 'hid' },
        vid: { type: 'string', default: '0x0483' },
        pid: { type: 'string', default: '0x5710' },
        manufacturer: { type: 'string', default: 'STMicroelectronics' },
        product: { type: 'string', default: 'HiCode HID Device' },
        maxPower: { type: 'int', min: 0, max: 500, default: 100 },
      },
      pins: usbPins,
      configurable: true,
      constants: cfg?.constants ?? [],
      nvic: cfg?.nvic ?? { enabled: false, preempt: 0, sub: 0 },
      dma: [],
      dmaControllers: [],
      irqs: baseIrqs,
    });
  }

  const isF1Family = resolved.device.family.startsWith('STM32F1');
  const isF4Family = resolved.device.family.startsWith('STM32F4');
  if ((isF1Family || (isF4Family && (resolved.device as { usb?: string }).usb === 'otg')) && (resolved.device as { usb?: string }).usb === 'otg' && !resolved.device.peripherals.some((p) => p.instance === 'USB_OTG_FS')) {
    const cfg = project.peripherals?.USB_OTG_FS;
    const otgPins = resolved.pins
      .filter((pin) => pin.signal.startsWith('USB_OTG_FS_'))
      .map((pin) => pin.name);
    const configured = cfg?.irqs ?? [];
    const found = configured.find((irq) => irq.irq === 'OTG_FS_IRQn');
    peripherals.push({
      instance: 'USB_OTG_FS',
      category: 'Connectivity',
      kind: 'usb',
      active: Boolean(cfg?.mode),
      mode: cfg?.mode,
      modes: isF4Family ? ['Device', 'Host'] : ['Device', 'Host', 'OTG'],
      params: {
        usbRole: 'device',
        speed: 'full',
        vbusSensing: true,
        sofOutput: false,
        usbClass: 'hid',
        vid: '0x0483',
        pid: '0x5710',
        manufacturer: 'STMicroelectronics',
        product: 'HiCode USB OTG Device',
        maxPower: 100,
        ...(cfg?.params ?? {}),
      },
      paramSpecs: {
        usbRole: { type: 'enum', values: ['device', 'host', 'otg'], default: 'device' },
        speed: { type: 'enum', values: ['full'], default: 'full' },
        vbusSensing: { type: 'bool', default: true },
        sofOutput: { type: 'bool', default: false },
        usbClass: { type: 'enum', values: ['hid'], default: 'hid' },
        vid: { type: 'string', default: '0x0483' },
        pid: { type: 'string', default: '0x5710' },
        manufacturer: { type: 'string', default: 'STMicroelectronics' },
        product: { type: 'string', default: 'HiCode USB OTG Device' },
        maxPower: { type: 'int', min: 0, max: 500, default: 100 },
      },
      pins: otgPins,
      configurable: true,
      constants: cfg?.constants ?? [],
      nvic: cfg?.nvic ?? { enabled: false, preempt: 0, sub: 0 },
      dma: [],
      dmaControllers: ['DMA1'],
      irqs: [{
        name: 'OTG FS interrupt',
        irq: 'OTG_FS_IRQn',
        enabled: found?.enabled ?? (isF1Family && !!cfg?.mode),
        preempt: found?.preempt ?? 0,
        sub: found?.sub ?? 0,
      }, {
        name: 'OTG FS wakeup interrupt',
        irq: 'OTG_FS_WKUP_IRQn',
        enabled: (cfg?.irqs ?? []).find((irq) => irq.irq === 'OTG_FS_WKUP_IRQn')?.enabled ?? false,
        preempt: (cfg?.irqs ?? []).find((irq) => irq.irq === 'OTG_FS_WKUP_IRQn')?.preempt ?? 0,
        sub: (cfg?.irqs ?? []).find((irq) => irq.irq === 'OTG_FS_WKUP_IRQn')?.sub ?? 0,
      }],
    });
  }

  if (isF4Family && (resolved.device as { usbHs?: boolean }).usbHs && !resolved.device.peripherals.some((p) => p.instance === 'USB_OTG_HS')) {
    const cfg = project.peripherals?.USB_OTG_HS;
    const pins = resolved.pins.filter((pin) => pin.signal.startsWith('USB_OTG_HS_')).map((pin) => pin.name);
    const irqs = cfg?.irqs ?? [];
    peripherals.push({
      instance: 'USB_OTG_HS',
      category: 'Connectivity',
      kind: 'usb',
      active: Boolean(cfg?.mode),
      mode: cfg?.mode,
      modes: ['Device', 'Host'],
      params: {
        usbRole: 'device',
        speed: 'high',
        vbusSensing: true,
        sofOutput: false,
        usbClass: 'hid',
        vid: '0x0483',
        pid: '0x5711',
        manufacturer: 'STMicroelectronics',
        product: 'HiCode USB HS Device',
        maxPower: 100,
        ...(cfg?.params ?? {}),
      },
      paramSpecs: {
        usbRole: { type: 'enum', values: ['device', 'host'], default: 'device' },
        speed: { type: 'enum', values: ['high'], default: 'high' },
        vbusSensing: { type: 'bool', default: true },
        sofOutput: { type: 'bool', default: false },
        usbClass: { type: 'enum', values: ['hid'], default: 'hid' },
        vid: { type: 'string', default: '0x0483' },
        pid: { type: 'string', default: '0x5711' },
        manufacturer: { type: 'string', default: 'STMicroelectronics' },
        product: { type: 'string', default: 'HiCode USB HS Device' },
        maxPower: { type: 'int', min: 0, max: 500, default: 100 },
      },
      pins,
      configurable: true,
      constants: cfg?.constants ?? [],
      nvic: cfg?.nvic ?? { enabled: false, preempt: 0, sub: 0 },
      dma: [],
      dmaControllers: [],
      irqs: [{
        name: 'OTG HS interrupt',
        irq: 'OTG_HS_IRQn',
        enabled: irqs.find((irq) => irq.irq === 'OTG_HS_IRQn')?.enabled ?? false,
        preempt: irqs.find((irq) => irq.irq === 'OTG_HS_IRQn')?.preempt ?? 0,
        sub: irqs.find((irq) => irq.irq === 'OTG_HS_IRQn')?.sub ?? 0,
      }],
    });
  }

  if ((isF1Family || isF4Family) && (resolved.device as { eth?: boolean }).eth && !resolved.device.peripherals.some((p) => p.instance === 'ETH')) {
    const cfg = project.peripherals?.ETH;
    const ethPins = resolved.pins.filter((pin) => pin.signal.startsWith('ETH_')).map((pin) => pin.name);
    const configured = cfg?.irqs ?? [];
    const found = configured.find((irq) => irq.irq === 'ETH_IRQn');
    peripherals.push({
      instance: 'ETH',
      category: 'Connectivity',
      kind: 'eth',
      active: Boolean(cfg?.mode),
      mode: cfg?.mode,
      modes: ['Enabled'],
      params: {
        interface: 'rmii',
        phyType: 'dp83848',
        phyAddress: 1,
        phyReset: false,
        phyResetPin: 'none',
        autoNegotiation: true,
        speed: '100',
        duplex: 'full',
        macAddress: '00:00:00:00:00:00',
        ...(cfg?.params ?? {}),
      },
      paramSpecs: {
        interface: { type: 'enum', values: ['rmii', 'mii'], default: 'rmii' },
        phyType: { type: 'enum', values: ['dp83848', 'lan8720', 'ksz8081', 'generic'], default: 'dp83848' },
        phyAddress: { type: 'int', min: 0, max: 31, default: 1 },
        phyReset: { type: 'bool', default: false },
        phyResetPin: { type: 'string', default: 'none' },
        autoNegotiation: { type: 'bool', default: true },
        speed: { type: 'enum', values: ['10', '100'], default: '100' },
        duplex: { type: 'enum', values: ['half', 'full'], default: 'full' },
        macAddress: { type: 'string', default: '00:00:00:00:00:00' },
      },
      pins: ethPins,
      configurable: true,
      constants: cfg?.constants ?? [],
      nvic: cfg?.nvic ?? { enabled: false, preempt: 0, sub: 0 },
      dma: [],
      dmaControllers: [],
      irqs: [{ name: 'Ethernet interrupt', irq: 'ETH_IRQn', enabled: found?.enabled ?? false, preempt: found?.preempt ?? 0, sub: found?.sub ?? 0 }],
    });
  }

  const profile = routing(resolved.device.id);
  const vectors=profile ? await vectorRows(project,peripherals.filter(p=>p.dma.length || project.peripherals?.[p.instance]?.irqs?.length).map(({instance,dma})=>({instance,dma}))) : {};
  if(profile) for(const p of peripherals){
    p.dmaControllers=[...new Set(Object.keys(profile.slots).map(s=>s.split(' ')[0]!))];
    const saved = p.instance==='RTC' && project.peripherals?.RTC
      ? rtcInterrupts(project.peripherals.RTC,project.device.id,project.nvic?.priorityGroup).rows
      : vectors[p.instance]??[];
    const names=vectorNames(resolved.device.id,p.instance,p.dma);
    const rows=names.flatMap(({irq,name})=>{
      const entries=saved.filter(x=>x.irq===irq);
      if(entries.length)return entries.map(x=>({...x,name:x.source?x.name:name}));
      const previous=p.irqs.find(x=>x.irq===irq);
      return [{enabled:false,preempt:0,sub:0,...previous,irq,name}];
    });
    const params=project.peripherals?.[p.instance]?.params;
    if(/^TIM\d+$/.test(p.instance)&&params?.updateInterrupt){
      const update=rows.find(x=>!x.irq.startsWith('DMA')&&(!['TIM1','TIM8'].includes(p.instance)||x.irq.includes('_UP')));
      if(update)Object.assign(update,{enabled:true,preempt:Number(params.updatePreempt)||0,sub:Number(params.updateSub)||0});
    }
    const watchdog = project.peripherals?.WWDG;
    if (p.instance === 'WWDG' && watchdog) {
      const irq = watchdogIrq(watchdog, project.device.id, project.nvic?.priorityGroup);
      p.irqs = [irq];
      p.params = { ...params, ewi: irq.enabled, ewiPreempt: irq.preempt, ewiSub: irq.sub };
    } else p.irqs=rows;
  }
  const pllNode = resolved.clockSpec.nodes.find((n) => n.type === 'pll');
  const range = (min = 0, max = 0) => Array.from({ length: max - min + 1 }, (_, i) => min + i);
  const mParam = (pllNode?.params?.M ?? {}) as { min?: number; max?: number };
  const nParam = (pllNode?.params?.N ?? {}) as { min?: number; max?: number };
  const pParam = (pllNode?.params?.P ?? {}) as { values?: number[] };
  const qParam = (pllNode?.params?.Q ?? {}) as { min?: number; max?: number };
  const ahbNode = resolved.clockSpec.nodes.find((n) => n.id === 'AHB');
  const apb1Node = resolved.clockSpec.nodes.find((n) => n.id === 'APB1');
  const apb2Node = resolved.clockSpec.nodes.find((n) => n.id === 'APB2');

  const errors = resolved.diagnostics.some((d) => d.severity === 'error');
  const files = errors ? [] : lastGeneratedFiles;
  const outputDir = outputDirOf(project, projectPath);

  const state: GuiState = {
    project: {
      name: project.name,
      path: projectPath,
      deviceId: resolved.device.id,
      deviceName:
        (resolved.device as { displayName?: string }).displayName ??
        resolved.device.id.split('/')[1] ??
        resolved.device.id,
      family: resolved.device.family,
      flashKB: Math.round(resolved.device.memory.flash / 1024),
      packageName: resolved.pkg.name,
      pack: project.device.pack,
      packCoverage: resolved.device.coverage ?? 'unknown',
      sdkPath: project.sdk.path ?? '',
      sdkMode: project.sdk.mode ?? 'copy',
      toolchain: project.toolchain.id === 'mdk' ? 'mdk' : 'cmake-gcc',
      compiler: project.toolchain.compiler === 'armcc' ? 'armcc' : 'gcc',
      heapSize: project.toolchain.heapSize ?? '0x200',
      stackSize: project.toolchain.stackSize ?? '0x400',
      generateUnderRoot: project.toolchain.generateUnderRoot ?? false,
      sdkLabel: resolved.device.family.startsWith('STM32F0')
        ? `STM32F0 StdPeriph 1.6.0（来自器件包 ${project.device.pack.split('@')[0]}）`
        : resolved.device.family.startsWith('STM32F1')
        ? `STM32F1 StdPeriph 3.6.1（来自器件包 ${project.device.pack.split('@')[0]}）`
        : `STM32F4 StdPeriph 1.9.0（来自器件包 ${project.device.pack.split('@')[0]}）`,
      sdkCopyAll: project.sdk.copyAll ?? false,
      rtosMode: project.middleware?.freertos?.enabled || (project.middleware?.rtos ?? 'none') !== 'none' ? (project.middleware?.freertos?.cmsisV2 === false ||
        (project.middleware?.freertos?.cmsisV2 == null && project.middleware?.rtos === 'freertos') ? 'freertos' : 'cmsis-rtos-v2') : 'none',
      middlewareConfig: {
        freertos: {
          enabled: project.middleware?.freertos?.enabled ?? ((project.middleware?.rtos ?? 'none') !== 'none'),
          cmsisV2: project.middleware?.freertos?.cmsisV2 ?? (resolved.device.family !== 'STM32F0' && project.middleware?.rtos !== 'freertos'),
          version: project.middleware?.freertos?.version ?? '202406.05 LTS',
          tickSource: project.middleware?.freertos?.tickSource ?? 'systick',
          heapSize: project.middleware?.freertos?.heapSize ?? (resolved.device.family === 'STM32F0'
            ? Math.min(15360, Math.floor(resolved.device.memory.ram / 2)) : 15360),
          tickRate: project.middleware?.freertos?.tickRate ?? 1000,
          maxPriorities: project.middleware?.freertos?.maxPriorities ?? 7,
          cmsisStackSize: project.middleware?.freertos?.cmsisStackSize ?? 1024,
          useTimers: project.middleware?.freertos?.useTimers ?? true,
          useMutexes: project.middleware?.freertos?.useMutexes ?? true,
          useRecursiveMutexes: project.middleware?.freertos?.useRecursiveMutexes ?? true,
          useCountingSemaphores: project.middleware?.freertos?.useCountingSemaphores ?? true,
          useTraceFacility: project.middleware?.freertos?.useTraceFacility ?? false,
          checkStackOverflow: project.middleware?.freertos?.checkStackOverflow ?? true,
          useIdleHook: project.middleware?.freertos?.useIdleHook ?? false,
          useTickHook: project.middleware?.freertos?.useTickHook ?? false,
          useMallocFailedHook: project.middleware?.freertos?.useMallocFailedHook ?? false,
          maxTaskNameLen: project.middleware?.freertos?.maxTaskNameLen ?? 16,
          minimalStackSize: project.middleware?.freertos?.minimalStackSize ?? 128,
          queueRegistrySize: project.middleware?.freertos?.queueRegistrySize ?? 8,
          tasks: project.middleware?.freertos?.tasks ?? [{ 'Task Name': 'defaultTask', Priority: 'osPriorityIdle', 'Stack Size (Words)': '128', 'Entry Function': 'StartDefaultTask', 'Code Generation': 'Default', Parameter: 'NULL', Allocation: 'Dynamic', 'Buffer Name': 'NULL', 'Control Block Name': 'NULL' }],
          queues: project.middleware?.freertos?.queues ?? [],
          timers: project.middleware?.freertos?.timers ?? [],
          binarySemaphores: project.middleware?.freertos?.binarySemaphores ?? [],
          countingSemaphores: project.middleware?.freertos?.countingSemaphores ?? [],
          mutexes: project.middleware?.freertos?.mutexes ?? [],
          recursiveMutexes: project.middleware?.freertos?.recursiveMutexes ?? [],
          events: project.middleware?.freertos?.events ?? [],
          options: project.middleware?.freertos?.options ?? {},
          includeParams: project.middleware?.freertos?.includeParams ?? { vTaskPrioritySet: true, uxTaskPriorityGet: true, vTaskDelete: true, vTaskCleanUpResources: false, vTaskSuspend: true, xTaskDelayUntil: true, vTaskDelay: true, xTaskGetSchedulerState: true, xTaskResumeFromISR: true, xQueueGetMutexHolder: true, xSemaphoreGetMutexHolder: false, pcTaskGetTaskName: false, uxTaskGetStackHighWaterMark: true, xTaskGetCurrentTaskHandle: true, eTaskGetState: true, xEventGroupSetBitFromISR: false, xTimerPendFunctionCall: true, xTaskAbortDelay: false, xTaskGetHandle: false, uxTaskGetStackHighWaterMark2: false },
          userConstants: project.middleware?.freertos?.userConstants ?? [],
        },
        lvgl: normalizeLvglConfig(project.middleware?.lvgl),
      },
      structure: project.codegen?.structure ?? 'legacy',
      codegenFlags: {
        peripheralPair: project.codegen?.peripheralPair ?? true,
        backupGenerated: project.codegen?.backupGenerated ?? false,
        keepUserCode: project.codegen?.keepUserCode ?? true,
        deleteUnused: project.codegen?.deleteUnused ?? true,
      },
    },
    clock: {
      source: resolved.clock.source,
      hseHz: project.clocks?.sources?.HSE?.freq ?? 8_000_000,
      pll3: resolved.clock.pll3,
      i2s2Source: resolved.clock.i2s2Source,
      i2s3Source: resolved.clock.i2s3Source,
      i2s2Hz: resolved.clock.i2s2Hz,
      i2s3Hz: resolved.clock.i2s3Hz,
      inputHz: resolved.clock.inputHz,
      sysclk: resolved.clock.sysclk,
      hclk: resolved.clock.hclk,
      pclk1: resolved.clock.pclk1,
      pclk2: resolved.clock.pclk2,
      branches: resolved.f0Tree ?? resolved.f4Tree,
      pllM: resolved.clock.pll.m,
      pllN: resolved.clock.pll.n,
      pllP: resolved.clock.pll.p,
      pllQ: resolved.clock.pll.q,
      ahbDiv: resolved.clock.ahbDiv,
      apb1Div: resolved.clock.apb1Div,
      apb2Div: resolved.clock.apb2Div,
      flashLatency: resolved.clock.flashLatency,
      xtpre: resolved.clock.xtpre ?? 1,
      adcDiv: resolved.clock.adcDiv ?? 6,
      usbDiv: resolved.clock.usbDiv ?? 1.5,
      usbHz: resolved.clock.usbHz,
    },
    clockOverrides: resolved.file.clocks?.overrides ?? {},
    clockLimits: {
      sysclk: Math.min(
        Number(resolved.clockSpec.nodes.find((node) => node.id === 'SYSCLK')?.max ?? 72_000_000),
        resolved.device.core.maxClockHz,
      ),
      hclk: Math.min(
        Number(resolved.clockSpec.nodes.find((node) => node.id === 'AHB')?.max ?? 72_000_000),
        resolved.device.core.maxClockHz,
      ),
      pclk1: resolved.device.family.startsWith('STM32F4') ? f4Profile(resolved.device.id).apb1 : Math.min(
        Number(resolved.clockSpec.nodes.find((node) => node.id === 'APB1')?.max ?? 36_000_000),
        resolved.device.core.maxClockHz,
      ),
      pclk2: resolved.device.family.startsWith('STM32F4') ? f4Profile(resolved.device.id).apb2 : Math.min(
        Number(resolved.clockSpec.nodes.find((node) => node.id === 'APB2')?.max ?? 72_000_000),
        resolved.device.core.maxClockHz,
      ),
      deviceMax: resolved.device.core.maxClockHz,
    },
    clockAllowed: {
      m: range(mParam.min ?? 2, mParam.max ?? 63),
      n: range(nParam.min ?? 50, nParam.max ?? 432),
      p: pParam.values ?? [2, 4, 6, 8],
      q: range(qParam.min ?? 2, qParam.max ?? 15),
      ahb: ahbNode?.div ?? [1],
      apb1: apb1Node?.div ?? [1],
      apb2: apb2Node?.div ?? [1],
    },
    canUndoPin:!!lastPinEdit(project),
    packagePins:resolved.pkg.pins.map(p=>({name:p.name,number:p.number,io:p.type==='io'})),
    pins,
    uarts: resolved.uarts.map((u) => ({
      instance: u.instance,
      bus: u.bus,
      baudRate: u.baudRate,
      tx: u.pins.tx?.name ?? '',
      rx: u.pins.rx?.name ?? '',
    })),
    peripherals,
    dmaMemory:project.dmaMemory??[],
    objectConfigs: (project.peripherals ?? {}) as Record<string, { mode?: string; params?: Record<string, unknown> }>,
    nvic: {
      handlers:project.nvic?.handlers,initEnabled:project.nvic?.initEnabled,order:project.nvic?.order,usesRtos:project.nvic?.usesRtos,
      priorityGroup: project.nvic?.priorityGroup ?? 4,
      forceDma: project.nvic?.forceDma ?? false,
      core: DEFAULT_NVIC_CORE.filter(e=>!resolved.device.family.startsWith("STM32F0")||/^(NMI|HardFault|SVCall|PendSV)_IRQn$/.test(e.irq)).map((entry) => {
        const saved = project.nvic?.core?.find((item) => item.irq === entry.irq);
        return saved ? { ...entry, ...saved, enabled: true } : entry;
      }),
    },
    rcc: { ...DEFAULT_RCC, ...(resolved.file.rcc ?? {}) },
    sys: { ...DEFAULT_SYS, ...(project.sys ?? {}) },
    diagnostics: resolved.diagnostics.map((d) => ({
      severity: d.severity,
      code: d.code,
      message: d.message,
    })),
    files,
    outputDir,
    outputDirRel: path.relative(path.dirname(projectPath), outputDir) || '.',
  };
  lastState = state;
  return state;
}

async function createWindow(): Promise<void> {
  const shotPath = process.env.MGCODE_SHOT;

  mainWindow = new BrowserWindow({
    width: 1500,
    height: 940,
    show: false,
    frame: false,
    backgroundColor: '#eef3f8',
    autoHideMenuBar: true,
    title: 'HiCode',
    icon: path.join(root, 'app', 'icon.ico'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });

  if (!shotPath) {
    const splashIcon = (await readFile(path.join(root, 'app', 'icon.png'))).toString('base64');
    splashWindow = new BrowserWindow({
      width: 520,
      height: 300,
      frame: false,
      resizable: false,
      show: true,
      skipTaskbar: true,
      alwaysOnTop: true,
      transparent: true,
      backgroundColor: '#00000000',
      thickFrame: false,
      hasShadow: false,
      icon: path.join(root, 'app', 'icon.png'),
    });
    const splashHtml = `<!doctype html><html><head><meta charset="utf-8"><style>
      html,body{margin:0;height:100%;background:transparent;overflow:hidden;font-family:system-ui,sans-serif}
      .wrap{margin:0;height:100%;box-sizing:border-box;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:22px;background:#eef3f8;border-radius:18px;overflow:hidden}
      .icon{width:112px;height:112px;object-fit:contain;border-radius:24px;filter:drop-shadow(0 14px 24px rgba(37,99,235,.22))}
      .bar{width:170px;height:3px;border-radius:3px;background:#dbe4f0;overflow:hidden}
      .bar i{display:block;height:100%;width:40%;border-radius:3px;background:#2563eb;animation:s 1.1s ease-in-out infinite}
      @keyframes s{0%{transform:translateX(-100%)}100%{transform:translateX(320%)}}
    </style></head><body><div class="wrap">
      <img class="icon" src="data:image/png;base64,${splashIcon}" alt="HiCode"/>
      <div class="bar"><i></i></div>
    </div></body></html>`;
    void splashWindow.loadURL(
      `data:text/html;charset=UTF-8,${encodeURIComponent(splashHtml)}`,
    );
  }

  ipcMain.once('mg:ready', async () => {
    const splash = splashWindow;
    splashWindow = null;
    if (!shotPath && mainWindow && !mainWindow.isDestroyed()) {
      try {
        await mainWindow.webContents.executeJavaScript(
          'new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
        );
      } catch {
        // ignore paint synchronization failures
      }
    }
    if (splash && !splash.isDestroyed()) {
      await new Promise<void>((resolve) => {
        splash.once('closed', () => resolve());
        splash.close();
      });
    }
    if (!shotPath && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
      mainWindow.focus();
    }
  });

  mainWindow.webContents.on('did-fail-load', (_event, code, description) => {
    console.error(`[mgcode] renderer load failed: ${code} ${description}`);
  });

  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    console.error('[renderer-gone]', JSON.stringify(details));
  });
  mainWindow.webContents.on('console-message', (event) => {
    if (event.level === 'error' || event.level === 'warning') {
      console.error('[renderer-console]', `${event.message} (${event.sourceId}:${event.lineNumber})`);
    }
  });
  mainWindow.webContents.on('preload-error', (_event, preloadPath, error) => {
    console.error('[preload-error]', preloadPath, error?.message ?? error);
  });

  if (shotPath) {
    ipcMain.once('mg:ready', async () => {
      await new Promise((r) => setTimeout(r, 700));
      const flow = process.env.MGCODE_SHOT_FLOW ?? 'start';
      const uiDevice = process.env.MGCODE_UI_DEVICE ?? '';
      if (flow !== 'start') {
        await mainWindow!.webContents.executeJavaScript(`(async () => {
          const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
          const uiDevice = ${JSON.stringify(uiDevice)};
          if (uiDevice) {
            const input = document.querySelector(".home-search input");
            if (input) {
              const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;
              setter.call(input, uiDevice);
              input.dispatchEvent(new Event("input", { bubbles: true }));
              await sleep(800);
              const cards = [...document.querySelectorAll(".home-device, .device-card")];
              const card = cards.find((el) => el.textContent.includes(uiDevice)) ?? cards[0];
              card?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
              await sleep(1500);
            }
            return;
          }
          if ('${flow}' === 'home') {
            await sleep(1800);
            return;
          }
          if ('${flow}' === 'lvgl' || '${flow}' === 'lvgl-dirs' || '${flow}' === 'lvgl-conf') {
            const input = document.querySelector('.home-search input');
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
            if (input) {
              setter.call(input, 'STM32F103ZET6');
              input.dispatchEvent(new Event('input', { bubbles: true }));
              await sleep(900);
              document.querySelector('.home-device, .device-card')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
              await sleep(1500);
            }
            document.querySelectorAll('.config-tab')[0]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(700);
            const filter = document.querySelector('.pinout-pane-search input');
            if (filter) {
              setter.call(filter, 'LVGL');
              filter.dispatchEvent(new Event('input', { bubbles: true }));
              await sleep(500);
            }
            [...document.querySelectorAll('.tree-group')]
              .find((el) => el.textContent.includes('Middleware'))
              ?.querySelector('.tree-group-head')
              ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(500);
            const item = [...document.querySelectorAll('.tree-item')].find((el) => el.textContent.trim().startsWith('LVGL'));
            item?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(1200);
            if ('${flow}' === 'lvgl-dirs') {
              const nav = [...document.querySelectorAll('.lvgl-nav-item')].find((el) => el.textContent.includes('工程目录'));
              nav?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
              await sleep(900);
            }
            if ('${flow}' === 'lvgl-conf') {
              [...document.querySelectorAll('.lvgl-foot-actions .btn')]
                .find((el) => el.textContent.includes('lv_conf'))
                ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
              await sleep(900);
            }
            return;
          }
          if ('${flow}' === 'f0-clock') {
            const input = document.querySelector('.home-search input');
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
            if (input) {
              setter.call(input, 'STM32F072CBTx');
              input.dispatchEvent(new Event('input', { bubbles: true }));
              await sleep(800);
              document.querySelector('.home-device')?.click();
              await sleep(1500);
            }
            document.querySelectorAll('.config-tab')[1]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(800);
            return;
          }
          if ('${flow}' === 'f0-panel') {
            const input = document.querySelector('.home-search input');
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
            if (input) {
              setter.call(input, 'STM32F072CBTx');
              input.dispatchEvent(new Event('input', { bubbles: true }));
              await sleep(800);
              document.querySelector('.home-device')?.click();
              await sleep(1500);
            }
            const panel = ${JSON.stringify(process.env.MGCODE_UI_PANEL ?? 'USB')};
            const [panelName, panelTab] = panel.split(':');
            const filter = document.querySelector('.pinout-pane-search input');
            if (filter) {
              setter.call(filter, panelName);
              filter.dispatchEvent(new Event('input', { bubbles: true }));
              await sleep(500);
            }
            const item = [...document.querySelectorAll('.tree-item')].find((el) =>
              el.textContent.trim().startsWith(panelName),
            );
            item?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(700);
            if (panelTab) {
              const tab = [...document.querySelectorAll('.uart-tabs button')].find((el) =>
                el.textContent.includes(panelTab === 'dma' ? 'DMA Settings' : panelTab),
              );
              tab?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
              await sleep(500);
            }
            return;
          }
          if ('${flow}' === 'f107-clock') {
            const input = document.querySelector('.home-search input');
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
            if (input) {
              setter.call(input, 'STM32F107VCT6');
              input.dispatchEvent(new Event('input', { bubbles: true }));
              await sleep(800);
              document.querySelector('.home-device')?.click();
              await sleep(1400);
            }
            document.querySelectorAll('.config-tab')[1]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(700);
            return;
          }
          if ('${flow}' === 'usb-otg') {
            const input = document.querySelector('.home-search input');
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
            if (input) {
              setter.call(input, 'STM32F107VCT6');
              input.dispatchEvent(new Event('input', { bubbles: true }));
              await sleep(800);
              document.querySelector('.home-device')?.click();
              await sleep(1400);
            }
            const filter = document.querySelector('.pinout-pane-search input');
            if (filter) {
              setter.call(filter, 'USB_OTG_FS');
              filter.dispatchEvent(new Event('input', { bubbles: true }));
              await sleep(400);
            }
            const item = [...document.querySelectorAll('.tree-item')].find((el) =>
              el.textContent.trim().startsWith('USB_OTG_FS'),
            );
            item?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(600);
            return;
          }
          if ('${flow}' === 'usb') {
            const input = document.querySelector('.home-search input');
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
            if (input) {
              setter.call(input, 'STM32F103ZET6');
              input.dispatchEvent(new Event('input', { bubbles: true }));
              await sleep(800);
              document.querySelector('.home-device')?.click();
              await sleep(1400);
            }
            const filter = document.querySelector('.pinout-pane-search input');
            if (filter) {
              setter.call(filter, 'USB');
              filter.dispatchEvent(new Event('input', { bubbles: true }));
              await sleep(400);
            }
            const item = [...document.querySelectorAll('.tree-item')].find((el) =>
              el.textContent.trim().startsWith('USB'),
            );
            item?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(600);
            return;
          }
          if ('${flow}' === 'i2s2' || '${flow}' === 'i2s2-dma' || '${flow}' === 'i2s2-switch') {
            const input = document.querySelector('.home-search input');
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
            if (input) {
              setter.call(input, 'STM32F103ZET6');
              input.dispatchEvent(new Event('input', { bubbles: true }));
              await sleep(800);
              document.querySelector('.home-device')?.click();
              await sleep(1400);
            }
            const filter = document.querySelector('.pinout-pane-search input');
            if (filter) {
              setter.call(filter, 'I2S2');
              filter.dispatchEvent(new Event('input', { bubbles: true }));
              await sleep(400);
            }
            const item = [...document.querySelectorAll('.tree-item')].find((el) =>
              el.textContent.trim().startsWith('I2S2'),
            );
            item?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(600);
            if ('${flow}' === 'i2s2-dma' || '${flow}' === 'i2s2-switch') {
              const enable = document.querySelector('.generic-enable input[type="checkbox"]');
              if (enable && !enable.checked) {
                enable.dispatchEvent(new MouseEvent('click', { bubbles: true }));
                await sleep(900);
              }
              const dmaTab = [...document.querySelectorAll('.uart-tabs button')].find((el) =>
                el.textContent.includes('DMA Settings'),
              );
              dmaTab?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
              await sleep(400);
              const add = [...document.querySelectorAll('.form-actions .btn')].find(
                (el) => el.textContent.trim() === 'Add',
              );
              add?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
              await sleep(700);
              if ('${flow}' === 'i2s2-switch') {
                const paramsTab = [...document.querySelectorAll('.uart-tabs button')].find((el) =>
                  el.textContent.includes('Parameter Settings'),
                );
                paramsTab?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
                await sleep(400);
                const modeRow = [...document.querySelectorAll('.config-modal .watchdog-row')].find((row) =>
                  row.textContent.includes('Transmission Mode'),
                );
                modeRow?.querySelector('.dropdown-trigger')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
                await sleep(300);
                const option = [...document.querySelectorAll('.dropdown-menu.portal .dropdown-item')].find((el) =>
                  el.textContent.includes('Half-Duplex Receive Only Master'),
                );
                option?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
                await sleep(900);
                const dmaTab = [...document.querySelectorAll('.uart-tabs button')].find((el) =>
                  el.textContent.includes('DMA Settings'),
                );
                dmaTab?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
                await sleep(500);
                const addRx = [...document.querySelectorAll('.form-actions .btn')].find(
                  (el) => el.textContent.trim() === 'Add',
                );
                addRx?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
                await sleep(700);
              }
            }
            return;
          }
          const pickDropdown = async (selector, text) => {
            const trigger = document.querySelector(selector);
            if (!trigger) return;
            trigger.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(300);
            const item = [...document.querySelectorAll('.dropdown-menu.portal .dropdown-item')].find(
              (el) => el.textContent.trim() === text,
            );
            item?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(900);
          };
          if ('${flow}' === 'f4-clock') {
            const input = document.querySelector('.home-search input');
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
            if (input) {
              setter.call(input, 'STM32F407ZGTx');
              input.dispatchEvent(new Event('input', { bubbles: true }));
              await sleep(800);
              document.querySelector('.home-device')?.click();
              await sleep(1500);
            }
            document.querySelectorAll('.config-tab')[1]?.click();
            await sleep(800);
            return;
          }
          if ('${flow}' === 'generate-progress') {
            const input = document.querySelector('.home-search input');
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
            if (input) {
              setter.call(input, 'STM32F103ZET6');
              input.dispatchEvent(new Event('input', { bubbles: true }));
              await sleep(800);
              document.querySelector('.home-device')?.click();
              await sleep(1400);
            }
            document.querySelectorAll('.config-tab')[2]?.click();
            await sleep(500);
            document.querySelector('.pm-actions .btn.primary')?.click();
            await sleep(250);
            return;
          }
          if ('${flow}' === 'generate-run' || '${flow}' === 'generate-f103') {
            if ('${flow}' === 'generate-f103') {
              const input = document.querySelector('.home-search input');
              const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
              if (input) {
                setter.call(input, 'STM32F103ZET6');
                input.dispatchEvent(new Event('input', { bubbles: true }));
                await sleep(800);
                document.querySelector('.home-device')?.click();
                await sleep(1400);
              }
            }
            document.querySelectorAll('.config-tab')[2]?.click();
            await sleep(500);
            document.querySelector('.pm-actions .btn.primary')?.click();
            await sleep(4000);
            return;
          }
          if (['bga', 'lqfp144', 'lqfp208', 'bga216'].includes('${flow}')) {
            const name = '${flow}' === 'bga' ? 'STM32F401CBYx' : '${flow}' === 'lqfp144' ? 'STM32F103ZET6' : '${flow}' === 'lqfp208' ? 'STM32F429BETx' : 'STM32F429NEHx';
            const input = document.querySelector('.home-search input');
            const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
            setter.call(input, name);
            input.dispatchEvent(new Event('input', { bubbles: true }));
            await sleep(700);
            document.querySelector('.home-device')?.click();
            await sleep(1000);
            return;
          }
          document.querySelector('[data-brand="st"]')?.click();
          await sleep(600);
          if (
            [
              'config',
              'project',
              'clock',
              'usart',
              'usart-on',
              'codegen',
              'files',
              'chip-menu',
              'chip-label',
              'chip-label-set',
              'chip-search',
              'chip-search-lower',
              'modal',
              'uart-dropdown',
              'uart-tabs',
              'uart-dma-rx',
              'uart-dma-stream5',
              'uart-oversampling',
              'uart-reset',
              'uart4',
              'gpio-dialog',
              'gpio-object',
              'iwdg',
              'iwdg-off',
              'wwdg',
              'dma',
              'dma-add',
              'nvic',
              'connectivity',
              'rcc',
              'sys',
              'adc',
              'adc-dma',
              'adc-gpio',
              'adc2',
              'adc3',
              'dac',
              'dac-dma',
              'dac-gpio',
              'dac-nvic',
              'pwr',
              'bkp',
              'flash',
              'dropdown-audit',
              'uart-gpio',
              'uart-nvic',
              'uart-irda',
              'generic-rtc',
              'rtc',
              'tim1',
              'tim6',
              'i2c1',
              'i2c-smbus',
              'i2c-gpio',
              'i2c-dma',
              'i2c2-gpio',
              'i2c3-gpio',
              'can1',
              'can2',
              'can1-gpio',
              'can2-gpio',
              'fsmc',
              'fsmc-gpio',
              'fsmc-object',
              'eth',
              'eth-gpio',
              'f407-config',
              'f103-config',
              'f103-rtc',
              'f103-adc',
              'f103-open-rtc',
              'f103-open-adc',
              'f103-open-i2c',
              'f103-open-dma',
              'f103-open-tim',
              'f103-open-usart',
              'spi1',
              'spi-gpio',
              'spi-dma',
              'spi2-gpio',
              'spi3-gpio',
              'chip-body',
              'chip-assign',
              'chip-drag',
              'chip-gpio',
              'dropdown',
            ].includes(
              '${flow}',
            )
          ) {
            document.querySelector('.home-device, .device-card')?.click();
            await sleep(900);
          }
          if ('${flow}' === 'project') {
            document.querySelectorAll('.config-tab')[2]?.click();
            await sleep(400);
          }
          if ('${flow}' === 'codegen' || '${flow}' === 'files') {
            document.querySelectorAll('.config-tab')[2]?.click();
            await sleep(300);
            const index = '${flow}' === 'codegen' ? 1 : 2;
            document.querySelectorAll('.pm-nav button')[index]?.click();
            await sleep(400);
          }
          if ('${flow}' === 'clock') {
            document.querySelectorAll('.config-tab')[1]?.click();
            await sleep(400);
          }
          if ('${flow}' === 'usart' || '${flow}' === 'usart-on') {
            const group = document.querySelectorAll('.tree-group')[3];
            group?.querySelector('.tree-group-head')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(300);
            group?.querySelector('.tree-item')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(400);
            if ('${flow}' === 'usart-on') {
              await pickDropdown('.config-modal .uart-mode-row .dropdown-trigger', 'Asynchronous');
            }
          }
          if ('${flow}' === 'dropdown') {
            document.querySelectorAll('.config-tab')[2]?.click();
            await sleep(400);
            document
              .querySelector('.field-row .dropdown-trigger')
              ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(400);
          }
          if ('${flow}' === 'chip-menu' || '${flow}' === 'chip-label') {
            const pin = document.querySelector('[data-pin="PF10"]');
            if (pin) {
              const rect = pin.getBoundingClientRect();
              const options = {
                bubbles: true,
                clientX: rect.left + rect.width / 2,
                clientY: rect.top + rect.height / 2,
              };
              if ('${flow}' === 'chip-menu') {
                pin.dispatchEvent(new MouseEvent('click', options));
                await sleep(500);
              } else {
                pin.dispatchEvent(new MouseEvent('click', options));
                await sleep(300);
                const option = [...document.querySelectorAll('.pin-menu button')].find((el) =>
                  el.textContent.includes('GPIO_Output'),
                );
                option?.click();
                await sleep(600);
                pin.dispatchEvent(new MouseEvent('contextmenu', options));
                await sleep(500);
              }
            }
          }
          if ('${flow}' === 'chip-search') {
            const input = document.querySelector('.chip-search input');
            if (input) {
              const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
              setter.call(input, 'PF10');
              input.dispatchEvent(new Event('input', { bubbles: true }));
              await sleep(700);
            }
          }
          if ('${flow}' === 'chip-search-lower') {
            const input = document.querySelector('.chip-search input');
            if (input) {
              const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
              setter.call(input, 'pa9');
              input.dispatchEvent(new Event('input', { bubbles: true }));
              await sleep(700);
            }
          }
          if ('${flow}' === 'chip-label-set') {
            const pin = document.querySelector('[data-pin="PF10"]');
            if (pin) {
              const rect = pin.getBoundingClientRect();
              const options = {
                bubbles: true,
                clientX: rect.left + rect.width / 2,
                clientY: rect.top + rect.height / 2,
              };
              pin.dispatchEvent(new MouseEvent('click', options));
              await sleep(300);
              const option = [...document.querySelectorAll('.pin-menu button')].find((el) =>
                el.textContent.includes('GPIO_Output'),
              );
              option?.click();
              await sleep(600);
              pin.dispatchEvent(new MouseEvent('contextmenu', options));
              await sleep(400);
              const input = document.querySelector('.label-menu input');
              if (input) {
                const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
                setter.call(input, 'LED');
                input.dispatchEvent(new Event('input', { bubbles: true }));
                await sleep(200);
                const save = [...document.querySelectorAll('.label-menu button')].find(
                  (el) => el.textContent.trim() === '保存',
                );
                save?.click();
                await sleep(700);
              }
            }
          }
          if ('${flow}' === 'modal') {
            const group = document.querySelectorAll('.tree-group')[3];
            group?.querySelector('.tree-group-head')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(300);
            group?.querySelector('.tree-item')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(500);
            await pickDropdown('.config-modal .uart-mode-row .dropdown-trigger', 'Asynchronous');
          }
          if ('${flow}' === 'uart-dma-rx') {
            const group = document.querySelectorAll('.tree-group')[3];
            group?.querySelector('.tree-group-head')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(300);
            group?.querySelector('.tree-item')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(500);
            const tab = [...document.querySelectorAll('.uart-tabs button')].find((el) =>
              el.textContent.includes('DMA Settings'),
            );
            tab?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(400);
            const add = [...document.querySelectorAll('.uart-pane .btn')].find((el) =>
              el.textContent.includes('Add Request'),
            );
            add?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(500);
            const row = document.querySelector('.dma-row');
            row?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(300);
            row?.querySelector('.dropdown-trigger')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(500);
          }
          if ('${flow}' === 'uart-dma-stream5') {
            const group = document.querySelectorAll('.tree-group')[3];
            group?.querySelector('.tree-group-head')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(300);
            group?.querySelector('.tree-item')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(500);
            const dmaTab = [...document.querySelectorAll('.uart-tabs button')].find((el) =>
              el.textContent.includes('DMA Settings'),
            );
            dmaTab?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(400);
            const row = document.querySelector('.dma-row');
            row?.querySelector('.dropdown-trigger')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(400);
            const option = [...document.querySelectorAll('.dropdown-menu.portal .dropdown-item')].find(
              (el) => el.textContent.trim() === 'DMA2 Stream5',
            );
            option?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(900);
            const nvicTab = [...document.querySelectorAll('.uart-tabs button')].find((el) =>
              el.textContent.includes('NVIC Settings'),
            );
            nvicTab?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(600);
          }
          if ('${flow}' === 'uart4') {
            const group = document.querySelectorAll('.tree-group')[3];
            group?.querySelector('.tree-group-head')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(300);
            const item = [...group.querySelectorAll('.tree-item')].find(
              (el) => el.textContent.trim() === 'UART4',
            );
            item?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(500);
            document
              .querySelector('.config-modal .uart-mode-row .dropdown-trigger')
              ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(500);
          }
          if ('${flow}' === 'connectivity') {
            document
              .querySelectorAll('.tree-group')[3]
              ?.querySelector('.tree-group-head')
              ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(600);
          }
          if ('${flow}' === 'pwr' || '${flow}' === 'bkp' || '${flow}' === 'flash') {
            const group = document.querySelectorAll('.tree-group')[0];
            if (!group?.querySelector('.tree-item')) {
              group?.querySelector('.tree-group-head')?.dispatchEvent(
                new MouseEvent('click', { bubbles: true }),
              );
              await sleep(300);
            }
            const label =
              '${flow}' === 'pwr' ? 'PWR' : '${flow}' === 'bkp' ? 'BKP' : 'FLASH';
            const item = [...(group?.querySelectorAll('.tree-item') ?? [])].find(
              (el) => el.textContent.trim() === label,
            );
            item?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(500);
          }
          if ('${flow}' === 'adc' || '${flow}' === 'adc2' || '${flow}' === 'adc3' || '${flow}' === 'adc-dma' || '${flow}' === 'adc-gpio' || '${flow}' === 'dac' || '${flow}' === 'dac-dma' || '${flow}' === 'dac-gpio' || '${flow}' === 'dac-nvic') {
            const target =
              '${flow}' === 'dac' || '${flow}' === 'dac-dma' || '${flow}' === 'dac-gpio' || '${flow}' === 'dac-nvic'
                ? 'DAC'
                : '${flow}' === 'adc2'
                  ? 'ADC2'
                  : '${flow}' === 'adc3'
                    ? 'ADC3'
                    : 'ADC1';
            const group = document.querySelectorAll('.tree-group')[1];
            group
              ?.querySelector('.tree-group-head')
              ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(300);
            const item = [...(group?.querySelectorAll('.tree-item') ?? [])].find(
              (el) => el.textContent.trim() === target,
            );
            item?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(600);
            if ('${flow}' === 'dac-dma' || '${flow}' === 'dac-gpio' || '${flow}' === 'dac-nvic') {
              const enable = document.querySelector('.adc-enable-row input[type="checkbox"]');
              if (enable && !enable.checked) {
                enable.dispatchEvent(new MouseEvent('click', { bubbles: true }));
                await sleep(700);
              }
              const tabName =
                '${flow}' === 'dac-dma'
                  ? 'DMA Settings'
                  : '${flow}' === 'dac-nvic'
                    ? 'NVIC Settings'
                    : 'GPIO Settings';
              const tab = [...document.querySelectorAll('.uart-tabs button')].find((el) =>
                el.textContent.includes(tabName),
              );
              tab?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
              await sleep(500);
            }
            if ('${flow}' === 'adc-dma' || '${flow}' === 'adc-gpio') {
              const enable = document.querySelector('.adc-enable-row input[type="checkbox"]');
              if (enable && !enable.checked) {
                enable.dispatchEvent(new MouseEvent('click', { bubbles: true }));
                await sleep(800);
              }
              const tabName = '${flow}' === 'adc-dma' ? 'DMA Settings' : 'GPIO Settings';
              const tab = [...document.querySelectorAll('.uart-tabs button')].find((el) =>
                el.textContent.includes(tabName),
              );
              tab?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
              await sleep(600);
              if ('${flow}' === 'adc-dma') {
                const add = [...document.querySelectorAll('.form-actions .btn')].find(
                  (el) => el.textContent.trim() === 'Add',
                );
                add?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
                await sleep(700);
              }
            }
          }
          if ('${flow}' === 'rcc' || '${flow}' === 'sys') {
            const name = '${flow}' === 'rcc' ? 'RCC' : 'SYS';
            const group = document.querySelectorAll('.tree-group')[0];
            const item = [...group.querySelectorAll('.tree-item')].find(
              (el) => el.textContent.trim() === name,
            );
            item?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(600);
          }
          if ('${flow}' === 'nvic') {
            const group = document.querySelectorAll('.tree-group')[0];
            const item = [...group.querySelectorAll('.tree-item')].find(
              (el) => el.textContent.trim() === 'NVIC',
            );
            item?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(700);
          }
          if ('${flow}' === 'dma-add') {
            const group = document.querySelectorAll('.tree-group')[0];
            const item = [...group.querySelectorAll('.tree-item')].find(
              (el) => el.textContent.trim() === 'DMA',
            );
            item?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(600);
            const rows = [...document.querySelectorAll('.dma-row')];
            rows[1]?.querySelector('.icon-btn')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(700);
            const add = [...document.querySelectorAll('.form-actions .btn')].find(
              (el) => el.textContent.trim() === 'Add',
            );
            add?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(400);
            const confirm = [...document.querySelectorAll('.dma-add-bar .btn')].find(
              (el) => el.textContent.trim() === 'Add',
            );
            confirm?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(900);
          }
          if ('${flow}' === 'dma') {
            const group = document.querySelectorAll('.tree-group')[0];
            const item = [...group.querySelectorAll('.tree-item')].find(
              (el) => el.textContent.trim() === 'DMA',
            );
            item?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(600);
            document.querySelector('.dma-row')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(400);
          }
          if ('${flow}' === 'iwdg-off') {
            const group = document.querySelectorAll('.tree-group')[0];
            const item = [...group.querySelectorAll('.tree-item')].find(
              (el) => el.textContent.trim() === 'IWDG',
            );
            item?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(500);
            const enable = document.querySelector('.watchdog-config .generic-enable input');
            if (enable && enable.checked) {
              enable.dispatchEvent(new MouseEvent('click', { bubbles: true }));
              await sleep(500);
            }
          }
          if ('${flow}' === 'iwdg' || '${flow}' === 'wwdg') {
            const name = '${flow}' === 'iwdg' ? 'IWDG' : 'WWDG';
            const group = document.querySelectorAll('.tree-group')[0];
            const item = [...group.querySelectorAll('.tree-item')].find(
              (el) => el.textContent.trim() === name,
            );
            item?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(500);
            const enable = document.querySelector('.watchdog-config .generic-enable input');
            if (enable && !enable.checked) {
              enable.dispatchEvent(new MouseEvent('click', { bubbles: true }));
              await sleep(500);
            }
            if (name === 'WWDG') {
              const rows = [...document.querySelectorAll('.watchdog-row')];
              const ewiBlock = rows.find((el) => el.textContent.includes('Early Wakeup Interrupt'));
              const ewi = ewiBlock?.querySelector('input[type="checkbox"]');
              if (ewi && !ewi.checked) {
                ewi.dispatchEvent(new MouseEvent('click', { bubbles: true }));
                await sleep(500);
              }
            }
          }
          if ('${flow}' === 'gpio-object') {
            const group = document.querySelectorAll('.tree-group')[0];
            const item = [...group.querySelectorAll('.tree-item')].find(
              (el) => el.textContent.trim() === 'GPIO',
            );
            item?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(600);
          }
          if ('${flow}' === 'gpio-dialog') {
            const group = document.querySelectorAll('.tree-group')[3];
            group?.querySelector('.tree-group-head')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(300);
            group?.querySelector('.tree-item')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(500);
            await pickDropdown('.config-modal .uart-mode-row .dropdown-trigger', 'Asynchronous');
            const gpioTab = [...document.querySelectorAll('.uart-tabs button')].find((el) =>
              el.textContent.includes('GPIO Settings'),
            );
            gpioTab?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(400);
            document.querySelector('.gpio-row')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(500);
          }
          if ('${flow}' === 'uart-reset') {
            const group = document.querySelectorAll('.tree-group')[3];
            group?.querySelector('.tree-group-head')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(300);
            group?.querySelector('.tree-item')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(500);
            const dmaTab = [...document.querySelectorAll('.uart-tabs button')].find((el) =>
              el.textContent.includes('DMA Settings'),
            );
            dmaTab?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(400);
            const reset = [...document.querySelectorAll('.uart-toolbar .btn')].find((el) =>
              el.textContent.includes('Reset Configuration'),
            );
            reset?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(900);
          }
          if ('${flow}' === 'uart-oversampling') {
            const group = document.querySelectorAll('.tree-group')[3];
            group?.querySelector('.tree-group-head')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(300);
            group?.querySelector('.tree-item')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(500);
            const row = [...document.querySelectorAll('.uart-row')].find((el) =>
              el.textContent.includes('Over Sampling'),
            );
            const trigger = row?.querySelector('.dropdown-trigger');
            trigger?.scrollIntoView({ block: 'center' });
            await sleep(300);
            trigger?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(500);
          }
          if ('${flow}' === 'uart-nvic') {
            const group = document.querySelectorAll('.tree-group')[3];
            group?.querySelector('.tree-group-head')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(300);
            group?.querySelector('.tree-item')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(500);
            const tab = [...document.querySelectorAll('.uart-tabs button')].find((el) =>
              el.textContent.includes('NVIC Settings'),
            );
            tab?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(600);
          }
          if ('${flow}' === 'uart-tabs') {
            const group = document.querySelectorAll('.tree-group')[3];
            group?.querySelector('.tree-group-head')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(300);
            group?.querySelector('.tree-item')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(500);
            const tab = [...document.querySelectorAll('.uart-tabs button')].find((el) =>
              el.textContent.includes('DMA Settings'),
            );
            tab?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(400);
            const add = [...document.querySelectorAll('.uart-pane .btn')].find((el) =>
              el.textContent.includes('Add Request'),
            );
            add?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(500);
          }
          if ('${flow}' === 'uart-gpio') {
            const group = document.querySelectorAll('.tree-group')[3];
            group?.querySelector('.tree-group-head')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(300);
            group?.querySelector('.tree-item')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(500);
            await pickDropdown('.config-modal .uart-mode-row .dropdown-trigger', 'Asynchronous');
            const tab = [...document.querySelectorAll('.uart-tabs button')].find((el) =>
              el.textContent.includes('GPIO Settings'),
            );
            tab?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(400);
          }
          if ('${flow}' === 'uart-irda') {
            const group = document.querySelectorAll('.tree-group')[3];
            group?.querySelector('.tree-group-head')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(300);
            group?.querySelector('.tree-item')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(500);
            await pickDropdown('.config-modal .uart-mode-row .dropdown-trigger', 'IrDA');
            const row = [...document.querySelectorAll('.uart-row')].find((el) =>
              el.textContent.includes('IrDA Mode'),
            );
            row?.querySelector('.dropdown-trigger')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(500);
          }
          if ('${flow}' === 'spi2-gpio' || '${flow}' === 'spi3-gpio') {
            const group = document.querySelectorAll('.tree-group')[3];
            if (!group?.querySelector('.tree-item')) {
              group?.querySelector('.tree-group-head')?.dispatchEvent(
                new MouseEvent('click', { bubbles: true }),
              );
              await sleep(300);
            }
            const target = '${flow}' === 'spi2-gpio' ? 'SPI2' : 'SPI3';
            const item = [...(group?.querySelectorAll('.tree-item') ?? [])].find(
              (el) => el.textContent.startsWith(target),
            );
            item?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(400);
            const enable = document.querySelector('.generic-enable input[type="checkbox"]');
            if (enable && !enable.checked) {
              enable.dispatchEvent(new MouseEvent('click', { bubbles: true }));
              await sleep(700);
            }
            const tab = [...document.querySelectorAll('.uart-tabs button')].find((el) =>
              el.textContent.includes('GPIO Settings'),
            );
            tab?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(500);
          }
          if ('${flow}' === 'f103-rtc' || '${flow}' === 'f103-adc') {
            document.querySelector('.select-screen .icon-btn')?.click();
            await sleep(700);
            const recent = [...document.querySelectorAll('.recent-item')].find((el) =>
              el.textContent.toLowerCase().includes('f103c8'),
            );
            recent?.click();
            await sleep(1500);
            const group = document.querySelectorAll('.tree-group')[2];
            group?.querySelector('.tree-group-head')?.dispatchEvent(
              new MouseEvent('click', { bubbles: true }),
            );
            await sleep(300);
            const target = '${flow}' === 'f103-rtc' ? 'RTC' : 'ADC1';
            const item = [...(group?.querySelectorAll('.tree-item') ?? [])].find(
              (el) => el.textContent.trim() === target,
            );
            item?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(900);
          }
          if ('${flow}' === 'f103-open-tim' || '${flow}' === 'f103-open-usart') {
            const isTim = '${flow}' === 'f103-open-tim';
            const group = document.querySelectorAll('.tree-group')[isTim ? 2 : 3];
            group?.querySelector('.tree-group-head')?.dispatchEvent(
              new MouseEvent('click', { bubbles: true }),
            );
            await sleep(300);
            const target = isTim ? 'TIM1' : 'USART1';
            const item = [...(group?.querySelectorAll('.tree-item') ?? [])].find(
              (el) => el.textContent.trim().startsWith(target),
            );
            item?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(600);
            if (isTim) {
              const body = document.querySelector('.config-modal-body');
              if (body) body.scrollTop = body.scrollHeight;
              await sleep(500);
            } else {
              await pickDropdown('.config-modal .uart-mode-row .dropdown-trigger', 'Asynchronous');
              await sleep(900);
            }
          }
          if ('${flow}' === 'f103-open-dma') {
            const item = [...document.querySelectorAll('.tree-item')].find(
              (el) => el.textContent.trim() === 'DMA',
            );
            item?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(800);
          }
          if ('${flow}' === 'f103-open-i2c') {
            const group = document.querySelectorAll('.tree-group')[3];
            group?.querySelector('.tree-group-head')?.dispatchEvent(
              new MouseEvent('click', { bubbles: true }),
            );
            await sleep(300);
            const item = [...(group?.querySelectorAll('.tree-item') ?? [])].find(
              (el) => el.textContent.trim() === 'I2C1',
            );
            item?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(600);
            const enable = document.querySelector('.generic-enable input[type="checkbox"]');
            if (enable && !enable.checked) {
              enable.dispatchEvent(new MouseEvent('click', { bubbles: true }));
              await sleep(900);
            }
            const tab = [...document.querySelectorAll('.uart-tabs button')].find((el) =>
              el.textContent.includes('DMA Settings'),
            );
            tab?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(600);
          }
          if ('${flow}' === 'f103-open-rtc' || '${flow}' === 'f103-open-adc') {
            const group = document.querySelectorAll('.tree-group')[
              '${flow}' === 'f103-open-adc' ? 1 : 2
            ];
            group?.querySelector('.tree-group-head')?.dispatchEvent(
              new MouseEvent('click', { bubbles: true }),
            );
            await sleep(300);
            const target = '${flow}' === 'f103-open-rtc' ? 'RTC' : 'ADC1';
            const item = [...(group?.querySelectorAll('.tree-item') ?? [])].find(
              (el) => el.textContent.trim() === target,
            );
            item?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(900);
          }
          if ('${flow}' === 'f103-config') {
            document.querySelector('[data-brand="st"]')?.click();
            await sleep(700);
            const device = [...document.querySelectorAll('.device-card')].find((el) =>
              el.textContent.includes('STM32F103C8'),
            );
            device?.click();
            await sleep(1400);
          }
          if ('${flow}' === 'f407-config') {
            document.querySelector('[data-brand="st"]')?.click();
            await sleep(700);
            const device = [...document.querySelectorAll('.device-card')].find((el) =>
              el.textContent.includes('STM32F407ZGT6'),
            );
            device?.click();
            await sleep(1400);
          }
          if ('${flow}' === 'eth' || '${flow}' === 'eth-gpio') {
            const input = document.querySelector('.home-search input');
            const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
            if (input) {
              setter.call(input, 'STM32F107VCT6');
              input.dispatchEvent(new Event('input', { bubbles: true }));
              await sleep(800);
              document.querySelector('.home-device')?.click();
              await sleep(1400);
            }
            const group = document.querySelectorAll('.tree-group')[3];
            if (!group?.querySelector('.tree-item')) {
              group?.querySelector('.tree-group-head')?.dispatchEvent(
                new MouseEvent('click', { bubbles: true }),
              );
              await sleep(300);
            }
            const item = [...(group?.querySelectorAll('.tree-item') ?? [])].find(
              (el) => el.textContent.trim() === 'ETH',
            );
            item?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(400);
            if ('${flow}' === 'eth-gpio') {
              const enable = document.querySelector('.generic-enable input[type="checkbox"]');
              if (enable && !enable.checked) {
                enable.dispatchEvent(new MouseEvent('click', { bubbles: true }));
                await sleep(800);
              }
              const tab = [...document.querySelectorAll('.uart-tabs button')].find((el) =>
                el.textContent.includes('GPIO Settings'),
              );
              tab?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
              await sleep(500);
            }
          }
          if ('${flow}' === 'fsmc-object') {
            const group = document.querySelectorAll('.tree-group')[3];
            if (!group?.querySelector('.tree-item')) {
              group?.querySelector('.tree-group-head')?.dispatchEvent(
                new MouseEvent('click', { bubbles: true }),
              );
              await sleep(300);
            }
            const item = [...(group?.querySelectorAll('.tree-item') ?? [])].find(
              (el) => el.textContent.trim() === 'FSMC',
            );
            item?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(500);
          }
          if ('${flow}' === 'fsmc' || '${flow}' === 'fsmc-gpio') {
            const group = document.querySelectorAll('.tree-group')[3];
            if (!group?.querySelector('.tree-item')) {
              group?.querySelector('.tree-group-head')?.dispatchEvent(
                new MouseEvent('click', { bubbles: true }),
              );
              await sleep(300);
            }
            const item = [...(group?.querySelectorAll('.tree-item') ?? [])].find(
              (el) => el.textContent.trim() === 'FSMC',
            );
            item?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(400);
            if ('${flow}' === 'fsmc-gpio') {
              const enable = document.querySelector('.generic-enable input[type="checkbox"]');
              if (enable && !enable.checked) {
                enable.dispatchEvent(new MouseEvent('click', { bubbles: true }));
                await sleep(800);
              }
              const tab = [...document.querySelectorAll('.uart-tabs button')].find((el) =>
                el.textContent.includes('GPIO Settings'),
              );
              tab?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
              await sleep(500);
            }
          }
          if ('${flow}' === 'can1' || '${flow}' === 'can2' || '${flow}' === 'can1-gpio' || '${flow}' === 'can2-gpio') {
            const group = document.querySelectorAll('.tree-group')[3];
            if (!group?.querySelector('.tree-item')) {
              group?.querySelector('.tree-group-head')?.dispatchEvent(
                new MouseEvent('click', { bubbles: true }),
              );
              await sleep(300);
            }
            const target = '${flow}'.startsWith('can2') ? 'CAN2' : 'CAN1';
            const item = [...(group?.querySelectorAll('.tree-item') ?? [])].find(
              (el) => el.textContent.startsWith(target),
            );
            item?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(400);
            if ('${flow}'.endsWith('-gpio')) {
              const enable = document.querySelector('.generic-enable input[type="checkbox"]');
              if (enable && !enable.checked) {
                enable.dispatchEvent(new MouseEvent('click', { bubbles: true }));
                await sleep(700);
              }
              const tab = [...document.querySelectorAll('.uart-tabs button')].find((el) =>
                el.textContent.includes('GPIO Settings'),
              );
              tab?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
              await sleep(500);
            }
          }
          if (
            '${flow}' === 'i2c1' ||
            '${flow}' === 'i2c-smbus' ||
            '${flow}' === 'i2c-gpio' ||
            '${flow}' === 'i2c-dma' ||
            '${flow}' === 'i2c2-gpio' ||
            '${flow}' === 'i2c3-gpio'
          ) {
            const group = document.querySelectorAll('.tree-group')[3];
            if (!group?.querySelector('.tree-item')) {
              group?.querySelector('.tree-group-head')?.dispatchEvent(
                new MouseEvent('click', { bubbles: true }),
              );
              await sleep(300);
            }
            const target =
              '${flow}' === 'i2c2-gpio'
                ? 'I2C2'
                : '${flow}' === 'i2c3-gpio'
                  ? 'I2C3'
                  : 'I2C1';
            const item = [...(group?.querySelectorAll('.tree-item') ?? [])].find(
              (el) => el.textContent.startsWith(target),
            );
            item?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(400);
            if (
              '${flow}' === 'i2c-smbus' ||
              '${flow}' === 'i2c-gpio' ||
              '${flow}' === 'i2c-dma' ||
              '${flow}' === 'i2c2-gpio' ||
              '${flow}' === 'i2c3-gpio'
            ) {
              const enable = document.querySelector('.generic-enable input[type="checkbox"]');
              if (enable && !enable.checked) {
                enable.dispatchEvent(new MouseEvent('click', { bubbles: true }));
                await sleep(700);
              }
              if ('${flow}' === 'i2c-smbus') {
                const modeRow = [...document.querySelectorAll('.config-modal .watchdog-row')].find((row) =>
                  row.textContent.includes('I2C Mode'),
                );
                modeRow?.querySelector('.dropdown-trigger')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
                await sleep(300);
                const option = [...document.querySelectorAll('.dropdown-menu.portal .dropdown-item')].find(
                  (el) => el.textContent.includes('SMBus-Alert-mode'),
                );
                option?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
                await sleep(900);
                return;
              }
              const tabName = '${flow}' === 'i2c-dma' ? 'DMA Settings' : 'GPIO Settings';
              const tab = [...document.querySelectorAll('.uart-tabs button')].find((el) =>
                el.textContent.includes(tabName),
              );
              tab?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
              await sleep(500);
              if ('${flow}' === 'i2c-dma') {
                const add = [...document.querySelectorAll('.form-actions .btn')].find(
                  (el) => el.textContent.trim() === 'Add',
                );
                add?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
                await sleep(500);
              }
            }
          }
          if ('${flow}' === 'spi1' || '${flow}' === 'spi-gpio' || '${flow}' === 'spi-dma') {
            const group = document.querySelectorAll('.tree-group')[3];
            if (!group?.querySelector('.tree-item')) {
              group?.querySelector('.tree-group-head')?.dispatchEvent(
                new MouseEvent('click', { bubbles: true }),
              );
              await sleep(300);
            }
            const item = [...(group?.querySelectorAll('.tree-item') ?? [])].find(
              (el) => el.textContent.startsWith('SPI1'),
            );
            item?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(500);
            if ('${flow}' === 'spi-gpio' || '${flow}' === 'spi-dma') {
              const enable = document.querySelector('.generic-enable input[type="checkbox"]');
              if (enable && !enable.checked) {
                enable.dispatchEvent(new MouseEvent('click', { bubbles: true }));
                await sleep(700);
              }
              const tabName = '${flow}' === 'spi-gpio' ? 'GPIO Settings' : 'DMA Settings';
              const tab = [...document.querySelectorAll('.uart-tabs button')].find((el) =>
                el.textContent.includes(tabName),
              );
              tab?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
              await sleep(500);
              if ('${flow}' === 'spi-dma') {
                const add = [...document.querySelectorAll('.form-actions .btn')].find(
                  (el) => el.textContent.trim() === 'Add',
                );
                add?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
                await sleep(600);
              }
            }
          }
          if ('${flow}' === 'tim1' || '${flow}' === 'tim6') {
            const group = document.querySelectorAll('.tree-group')[2];
            if (!group?.querySelector('.tree-item')) {
              group?.querySelector('.tree-group-head')?.dispatchEvent(
                new MouseEvent('click', { bubbles: true }),
              );
              await sleep(300);
            }
            const item = [...(group?.querySelectorAll('.tree-item') ?? [])].find(
              (el) => el.textContent.startsWith('${flow}' === 'tim1' ? 'TIM1' : 'TIM6'),
            );
            item?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(500);
          }
          if ('${flow}' === 'generic-rtc') {
            const group = document.querySelectorAll('.tree-group')[2];
            group?.querySelector('.tree-group-head')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(400);
            const item = [...group.querySelectorAll('.tree-item')].find(
              (el) => el.textContent.trim() === 'RTC',
            );
            item?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(500);
          }
          if ('${flow}' === 'uart-dropdown') {
            const group = document.querySelectorAll('.tree-group')[3];
            group?.querySelector('.tree-group-head')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(300);
            group?.querySelector('.tree-item')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(500);
            document
              .querySelector('.config-modal .uart-mode-row .dropdown-trigger')
              ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(500);
          }
          if ('${flow}' === 'rtc') {
            const group = document.querySelectorAll('.tree-group')[2];
            group?.querySelector('.tree-group-head')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(500);
          }
          if ('${flow}' === 'chip-body') {
            const body = document.querySelector('.chip-body');
            if (body) {
              const rect = body.getBoundingClientRect();
              const options = {
                bubbles: true,
                clientX: rect.left + rect.width / 2,
                clientY: rect.top + rect.height / 2,
                pointerId: 1,
                button: 0,
              };
              body.dispatchEvent(new PointerEvent('pointerdown', options));
              body.dispatchEvent(new PointerEvent('pointerup', options));
              body.dispatchEvent(new MouseEvent('click', options));
              await sleep(800);
            }
          }
          if ('${flow}' === 'chip-assign') {
            const pin = document.querySelector('[data-pin="PF10"]');
            if (pin) {
              const rect = pin.getBoundingClientRect();
              pin.dispatchEvent(
                new MouseEvent('click', {
                  bubbles: true,
                  clientX: rect.left + rect.width / 2,
                  clientY: rect.top + rect.height / 2,
                }),
              );
              await sleep(400);
              const option = [...document.querySelectorAll('.pin-menu button')].find((el) =>
                el.textContent.includes('GPIO_Output'),
              );
              option?.click();
              await sleep(1400);
            }
          }
          if ('${flow}' === 'chip-gpio') {
            const pin = document.querySelector('[data-pin="PA4"]');
            if (pin) {
              const rect = pin.getBoundingClientRect();
              pin.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 }));
              await sleep(500);
              const option = [...document.querySelectorAll('.pin-menu button')].find((el) => el.textContent.includes('GPIO_Input'));
              option?.click();
              await sleep(800);
            }
          }
          if ('${flow}' === 'chip-drag') {
            const svg = document.querySelector('.chip-svg');
            if (svg) {
              const rect = svg.getBoundingClientRect();
              const start = {
                bubbles: true,
                clientX: rect.left + rect.width / 2,
                clientY: rect.top + rect.height / 2,
                pointerId: 2,
                button: 0,
              };
              svg.dispatchEvent(new PointerEvent('pointerdown', start));
              svg.dispatchEvent(
                new PointerEvent('pointermove', { ...start, clientX: start.clientX + 120, clientY: start.clientY + 60 }),
              );
              svg.dispatchEvent(
                new PointerEvent('pointerup', { ...start, clientX: start.clientX + 120, clientY: start.clientY + 60 }),
              );
              await sleep(800);
            }
          }
          if ('${flow}' === 'pm') {
            document.querySelector('.pm-button')?.click();
            await sleep(500);
          }
          if ('${flow}' === 'pm-f4') {
            document.querySelector('.pm-button')?.click();
            await sleep(500);
            document.querySelectorAll('.modal-tabs button')[1]?.click();
            await sleep(500);
            const card = [...document.querySelectorAll('.pack-card')].find((el) =>
              el.textContent.includes('STM32F4'),
            );
            card?.querySelector('.btn.primary')?.dispatchEvent(
              new MouseEvent('click', { bubbles: true }),
            );
            await sleep(120000);
          }
          if ('${flow}' === 'pm-available') {
            document.querySelector('.pm-button')?.click();
            await sleep(500);
            document.querySelectorAll('.modal-tabs button')[1]?.click();
            await sleep(400);
          }
          if ('${flow}' === 'pm-install') {
            document.querySelector('.pm-button')?.click();
            await sleep(500);
            document.querySelectorAll('.modal-tabs button')[1]?.click();
            await sleep(400);
            document.querySelector('.pack-card .btn')?.click();
            await sleep(2500);
          }
        })()`);
      }
      if (flow === 'dropdown-audit') {
        const audit = await mainWindow!.webContents.executeJavaScript(`(async () => {
          const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
          const results = [];
          const auditScope = async (scope) => {
            const triggers = [...document.querySelectorAll('.dropdown-trigger')].filter((t) => !t.disabled);
            for (const trigger of triggers) {
              trigger.scrollIntoView({ block: 'center' });
              await sleep(120);
              trigger.dispatchEvent(new MouseEvent('click', { bubbles: true }));
              await sleep(160);
              const menu = document.querySelector('.dropdown-menu.portal');
              const label = (trigger.textContent || '').trim().slice(0, 40);
              if (!menu) {
                results.push({ scope, label, error: 'menu did not open' });
                continue;
              }
              const r = menu.getBoundingClientRect();
              results.push({
                scope,
                label,
                top: Math.round(r.top),
                bottom: Math.round(r.bottom),
                left: Math.round(r.left),
                right: Math.round(r.right),
                vh: window.innerHeight,
                vw: window.innerWidth,
                clipped:
                  r.top < -1 ||
                  r.left < -1 ||
                  r.bottom > window.innerHeight + 1 ||
                  r.right > window.innerWidth + 1,
              });
              window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
              await sleep(90);
            }
          };

          const group = document.querySelectorAll('.tree-group')[3];
          group?.querySelector('.tree-group-head')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
          await sleep(300);
          group?.querySelector('.tree-item')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
          await sleep(500);
          await auditScope('uart-params');

          for (const name of ['User Constants', 'NVIC Settings', 'DMA Settings', 'GPIO Settings']) {
            const tab = [...document.querySelectorAll('.uart-tabs button')].find((b) => b.textContent.includes(name));
            tab?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(400);
            if (name === 'DMA Settings') {
              for (let i = 0; i < 2; i += 1) {
                const add = [...document.querySelectorAll('.uart-pane .btn')].find((el) =>
                  el.textContent.includes('Add Request'),
                );
                if (!add || add.disabled) break;
                add.dispatchEvent(new MouseEvent('click', { bubbles: true }));
                await sleep(400);
              }
            }
            await auditScope('uart-' + name);
          }
          document.querySelector('.config-modal .icon-btn')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
          await sleep(300);
          document.querySelectorAll('.config-tab')[1]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
          await sleep(500);
          await auditScope('clock');
          document.querySelectorAll('.config-tab')[2]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
          await sleep(500);
          await auditScope('project');
          document.querySelectorAll('.config-tab')[0]?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
          await sleep(500);
          const timers = document.querySelectorAll('.tree-group')[2];
          timers?.querySelector('.tree-group-head')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
          await sleep(300);
          const rtc = [...(timers?.querySelectorAll('.tree-item') ?? [])].find(
            (el) => el.textContent.trim() === 'RTC',
          );
          rtc?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
          await sleep(500);
          const enable = document.querySelector('.generic-enable input[type="checkbox"]');
          if (enable && !enable.checked) {
            enable.dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await sleep(600);
          }
          await auditScope('generic-rtc');
          return results;
        })()`);
        await writeFile('app/shots/dropdown-audit.json', JSON.stringify(audit, null, 2));
        console.log(
          '[dropdown-audit]',
          JSON.stringify({
            total: audit.length,
            clipped: (audit as { clipped?: boolean }[]).filter((x) => x.clipped).length,
          }),
        );
      }
      mainWindow!.showInactive();
      await new Promise((r) => setTimeout(r, 500));
      const image = await mainWindow!.webContents.capturePage();
      await writeFile(shotPath, image.toPNG());
      app.quit();
    });
  }

  if (process.env.MGCODE_SMOKE) {
    ipcMain.once('mg:ready', async () => {
      const result = await mainWindow!.webContents.executeJavaScript(`(async () => {
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        document.querySelector('[data-brand="st"]')?.click();
        await sleep(600);
        const device = [...document.querySelectorAll('.device-card')].find((el) =>
          el.textContent.includes('STM32F407ZGT6'),
        );
        device?.click();
        await sleep(1000);
        const pin = document.querySelector('[data-pin="PF10"]');
        if (pin) {
          const rect = pin.getBoundingClientRect();
          pin.dispatchEvent(
            new MouseEvent('click', {
              bubbles: true,
              clientX: rect.left + rect.width / 2,
              clientY: rect.top + rect.height / 2,
            }),
          );
        }
        await sleep(300);
        const cand = [...document.querySelectorAll('.pin-menu button')].find((el) =>
          el.textContent.includes('GPIO_Input'),
        );
        cand?.click();
        await sleep(800);
        const kv = [...document.querySelectorAll('.kv')].map((el) => el.textContent);
        document.querySelector('.btn-generate')?.click();
        await sleep(1800);
        const toast = document.querySelector('.toast')?.textContent ?? null;
        return {
          kv,
          pinClass: document.querySelector('[data-pin="PF10"]')?.getAttribute('class') ?? null,
          toast,
          flashToast: null,
          device: document.querySelector('.device-title strong')?.textContent ?? null,
        };
      })()`);
      console.log(`SMOKE_RESULT ${JSON.stringify(result)}`);
      app.quit();
    });
  }

  await mainWindow.loadFile(path.join(__dirname, '../dist/renderer/index.html'), {
    query: {
      ...(process.env.MGCODE_OPEN_PROJECT ? { open: process.env.MGCODE_OPEN_PROJECT } : {}),
    },
  });
}

export async function downloadMiddleware(id:string, middlewareRoot:string, progressSink:(progress:unknown)=>void):Promise<InstallPackResult> {
  const item = availableMiddleware(id);
  if (!item) return { ok: false, message: '此中间件暂未开放' };
  if (!/^https?:\/\//i.test(item.url)) return { ok: false, message: '中间件下载地址无效' };
  const target = path.join(middlewareRoot, item.id);
  const temp = path.join(middlewareRoot, `.${item.id}-download`);
  const zipPath = path.join(temp, 'middleware.zip');
  const extractDir = path.join(temp, 'extract');
  const notify = (progress: { phase: 'download' | 'extract' | 'install' | 'done'; percent?: number; message?: string }) => {
    try {
      progressSink({ id: item.id, ...progress });
    } catch {
      // 窗口关闭时忽略
    }
  };
  try {
    await mkdir(temp, { recursive: true });
    await mkdir(middlewareRoot, { recursive: true });
    notify({ phase: 'download', percent: 2, message: '连接下载源…' });
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 300_000);
    let response: Response;
    try {
      response = await net.fetch(item.url, { signal: controller.signal });
    } finally {
      clearTimeout(timeout);
    }
    if (!response.ok) return { ok: false, message: `下载失败: HTTP ${response.status}` };
    const total = Number(response.headers.get('content-length')) || 0;
    const chunks: Uint8Array[] = [];
    let received = 0;
    if (response.body) {
      const reader = response.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        chunks.push(value);
        received += value.byteLength;
        const percent = total > 0 ? Math.min(70, 5 + Math.round((received / total) * 65)) : undefined;
        notify({ phase: 'download', percent, message: `${(received / 1024 / 1024).toFixed(1)} MB${total > 0 ? ` / ${(total / 1024 / 1024).toFixed(1)} MB` : ''}` });
      }
    } else {
      chunks.push(new Uint8Array(await response.arrayBuffer()));
      received = chunks[0]!.byteLength;
    }
    await writeFile(zipPath, Buffer.concat(chunks));
    notify({ phase: 'extract', percent: 75, message: '解压中间件…' });
    await rm(extractDir, { recursive: true, force: true });
    await mkdir(extractDir, { recursive: true });
    const quote = (value: string) => `'${value.replace(/'/g, "''")}'`;
    await execFileAsync('powershell.exe', [
      '-NoProfile',
      '-Command',
      `Expand-Archive -LiteralPath ${quote(zipPath)} -DestinationPath ${quote(extractDir)} -Force`,
    ], { windowsHide: true });
    const entries = await readdir(extractDir, { withFileTypes: true });
    const onlyDir = entries.length === 1 && entries[0]?.isDirectory() ? entries[0].name : null;
    notify({ phase: 'install', percent: 90, message: '写入 packages/middleware…' });
    await rm(target, { recursive: true, force: true });
    await mkdir(target, { recursive: true });
    if (onlyDir) {
      await cp(path.join(extractDir, onlyDir), target, { recursive: true });
    } else {
      await cp(extractDir, target, { recursive: true });
    }
    if (item.id.includes('cmsis-v2')) {
      notify({ phase: 'install', percent: 94, message: '安装 CMSIS-RTOS v2 封装…' });
      const cmsisDir = path.join(target, 'CMSIS_RTOS_V2');
      await mkdir(cmsisDir, { recursive: true });
      for (const file of CMSIS_V2_FILES) {
        const content = await fetchGithubFile(file.repo, file.ref, file.path);
        await writeFile(path.join(cmsisDir, file.dest), content);
      }
    }
    await rm(temp, { recursive: true, force: true });
    notify({ phase: 'done', percent: 100, message: '下载完成' });
    return { ok: true, message: `已下载 ${item.name} ${item.version} 到 ${target}` };
  } catch (error) {
    await rm(temp, { recursive: true, force: true }).catch(() => undefined);
    return { ok: false, message: error instanceof Error ? error.message : String(error) };
  }
}

type ActivationChange = { instance: string; mode: string | null; resetSerial?: boolean; routeTimerChannels?: boolean; routeDacChannels?: boolean; routeAdcChannels?: boolean; params?: Record<string, unknown> };

// Standalone desktop reference and development oracle. Never mutate the live project.
export function referencePeripheralEdit(backup:ProjectFile,snapshot:GuiState,payload:ActivationChange):ProjectFile {
  const project=structuredClone(backup);
  const plan=planActivation(project,snapshot,payload);
  project.peripherals = plan.peripherals;
  project.pins = plan.pins;
  if (!plan.memory) {
    const existing=project.peripherals[payload.instance];
    if (payload.mode === null || payload.mode === '' || payload.mode === 'Disabled') {
      delete project.peripherals[payload.instance];
      if (project.device.id.startsWith('st.stm32f1/') && project.clocks?.overrides) {
        if (payload.instance === 'I2S2') delete project.clocks.overrides.i2s2Source;
        if (payload.instance === 'I2S3') delete project.clocks.overrides.i2s3Source;
      }
      for (const [pinName, pinCfg] of Object.entries(project.pins ?? {})) {
        if (ownsSignal(payload.instance,pinCfg.signal)) delete project.pins?.[pinName];
      }
    } else {
      const existing = project.peripherals[payload.instance];
      project.peripherals[payload.instance] = {
        ...existing,
        mode: payload.mode,
        params: { ...existing?.params, ...payload.params },
      };
    }
    if (payload.mode && payload.mode!=='Disabled') {
      if (payload.instance==='DCMI') {
        const params = project.peripherals.DCMI!.params ??= {};
        const mode = cameraMode(params);
        Object.assign(params,{dcmiMode:mode.value,syncMode:mode.sync,dataWidth:mode.width});
        if(mode.sync==='embedded')params.jpeg=false;
      }
      if (payload.instance==='SDIO') {
        const cfg=project.peripherals.SDIO!;
        const {mode,...params}=sdioSettings(cfg);
        cfg.mode=mode;
        Object.assign(cfg.params??={},params);
        if(!cfg.irqs?.some(q=>q.irq==='SDIO_IRQn'))
          (cfg.irqs??=[]).unshift({irq:'SDIO_IRQn',name:'SDIO global interrupt',enabled:false,preempt:0,sub:0});
      }
      if (tscPort.test(payload.instance)) {
        const cfg=project.peripherals[payload.instance]!;
        delete cfg.params!.tscRoute;
        delete cfg.params!.tscValue;
        cfg.irqs=[tscIrq(cfg)];
      }
      if (auxiliary.test(payload.instance)) {
        const cfg = project.peripherals[payload.instance]!;
        const params = cfg.params ??= {};
        // The authoritative pad is in project.pins, including manual assignments.
        delete params.routePin;
        if (comparator.test(payload.instance) && !params.inverting)
          params.inverting = Object.values(project.pins).some(p=>p.signal===payload.instance+'_INM') ? 'io' : '1_4vref';
        syncAuxIrq(project,payload.instance);
      }
      if (payload.instance === 'RTC') {
        const cfg = project.peripherals.RTC!;
        normalizeRtc(cfg,project.device.id,project.nvic?.priorityGroup);
      }
      if (payload.instance === 'WWDG') {
        const cfg = project.peripherals.WWDG!;
        cfg.irqs = [watchdogIrq(cfg, project.device.id, project.nvic?.priorityGroup)];
      }
      if (payload.routeAdcChannels && /^ADC\d*$/.test(payload.instance)) {
        const shared = payload.params ?? {};
        if (project.device.id.includes('STM32F1') && shared.clockPrescaler) {
          const adcDiv = Number(String(shared.clockPrescaler).slice(3));
          if (adcDiv === 2 || adcDiv === 4 || adcDiv === 6 || adcDiv === 8) {
            project.clocks = { ...project.clocks, overrides: { ...project.clocks?.overrides, adcDiv } };
          }
        }
        const dualF1 = project.device.id.includes('STM32F1') && payload.instance !== 'ADC3';
        if (dualF1 || project.device.id.includes('STM32F4')) {
          for (const [key, adc] of Object.entries(project.peripherals)) {
            if (!/^ADC\d+$/.test(key) || adc.mode !== 'Enabled') continue;
            if (dualF1 && key === 'ADC3') continue;
            for (const field of dualF1 ? ['commonMode'] : ['clockPrescaler', 'commonMode', 'dmaAccessMode', 'twoSamplingDelay']) {
              if (field in shared) (adc.params ??= {})[field] = shared[field];
            }
            if (key === 'ADC1' && adc.dma?.length) {
              const width = adcGroup(adc.params).width;
              const previous = adcGroup(backup.peripherals?.ADC1?.params).width;
              if (width || previous) {
                for (const row of adc.dma) {
                  row.periphDataWidth = row.memDataWidth = width ?? 'halfword';
                  row.direction = 'p2m';
                  row.periphInc = false;
                }
              }
            }
          }
        }
      }
      if (payload.resetSerial && /^U(S)?ART\d+$/.test(payload.instance)) {
        const serial = project.peripherals[payload.instance]!;
        serial.params = { ...payload.params };
        serial.constants = [];
        serial.dma = [];
        serial.irqs = [];
        serial.nvic = {enabled:false, preempt:0, sub:0};
      }
      if (payload.instance === 'SAI1') {
        const sai=project.peripherals.SAI1!;
        const params=sai.params??{};
        const enabled=saiBlocks(params);
        if(sai.dma){
          sai.dma=sai.dma.filter(d=>enabled.some(b=>d.request==='SAI1_'+b));
          for(const d of sai.dma)d.direction=saiRx(params,d.request)?'p2m':'m2p';
          sai.irqs=dmaVectors(project,'SAI1',sai.dma);
          params.useDma=sai.dma.length>0;
        }
      }
      if (/^TIM\d+$/.test(payload.instance) && existing?.dma?.length) {
        const current = project.peripherals[payload.instance]!;
        const before = backup.peripherals?.[payload.instance]?.params;
        const dma = existing.dma.flatMap(row => {
          const request = timerDmaRequest(row.request, before);
          return timerDmaRow({ ...row, request }, current.params) ?? [];
        });
        current.irqs = dmaVectors(project, payload.instance, dma);
        current.dma = dma;
      }
      if (/^U(S)?ART\d+$/.test(payload.instance) && !payload.resetSerial && existing?.dma?.length) {
        const current = project.peripherals[payload.instance]!;
        const dir = current.params?.dataDirection;
        if (dir==='tx'||dir==='rx') {
          const dma = existing.dma.filter(row=>row.request.endsWith('_'+dir.toUpperCase()));
          current.irqs = dmaVectors(project, payload.instance, dma);
          current.dma = dma;
        }
      }
      if (/^(SPI|I2S)\d+$/.test(payload.instance) && existing?.dma?.length) {
        const current = project.peripherals[payload.instance]!;
        const { suffix, width } = busDma(payload.instance, current.params);
        const before = busDma(payload.instance, existing.params).width;
        const dma = existing.dma.filter(row => row.request.endsWith(suffix)).map(row =>
          before !== width ? { ...row, periphDataWidth: width,
            memDataWidth: row.memDataWidth === before ? width : row.memDataWidth } : row);
        current.irqs = dmaVectors(project, payload.instance, dma);
        current.dma = dma;
      }
      if (payload.routeDacChannels && /^DAC1?$/.test(payload.instance)) {
        const dac = project.peripherals[payload.instance]!;
        if (payload.params?.out1Underrun || payload.params?.out2Underrun) {
          const key = 'TIM6_DAC_IRQn';
          const shared = snapshot.peripherals.find(p => p.instance === payload.instance)?.irqs.find(q => q.irq === key);
          if (shared) {
            dac.irqs = [...(dac.irqs ?? []).filter(q => q.irq !== key), { ...shared, enabled: true }];
          }
        }
      } else if (payload.instance === 'DAC') {
        const dac = project.peripherals.DAC;
        if (dac) {
          const irqs = [...(dac.irqs ?? [])].filter((entry) => entry.irq !== 'DAC_IRQn');
          if (!irqs.some((entry) => entry.irq === 'TIM6_DAC_IRQn')) {
            irqs.push({
              name: 'TIM6 global interrupt, DAC1 and DAC2 underrun error interrupts',
              irq: 'TIM6_DAC_IRQn',
              enabled: false,
              preempt: 0,
              sub: 0,
            });
          }
          if (dac.params?.externalTrigger) {
            if (!irqs.some((entry) => entry.irq === 'EXTI9_5_IRQn')) {
              irqs.push({
                name: 'EXTI Line 9-5 interrupt',
                irq: 'EXTI9_5_IRQn',
                enabled: Boolean(dac.params.extiInterrupt),
                preempt: Number(dac.params.extiPreempt) || 0,
                sub: Number(dac.params.extiSub) || 0,
              });
            }
          } else {
            dac.irqs = irqs.filter((entry) => entry.irq !== 'EXTI9_5_IRQn');
          }
          if (dac.params?.externalTrigger) dac.irqs = irqs;
        }
      }
    }
  }
  if (project.device.id.startsWith('st.stm32f4/') && project.clocks?.overrides) {
    const o = project.clocks.overrides;
    const audio = project.peripherals.I2S2?.mode || project.peripherals.I2S3?.mode;
    if (!audio) delete o.i2sSource;
  }
    if (project.device.id.startsWith('st.stm32f4/') && /^(I2S[23]|SAI1)$/.test(payload.instance)) {
      const pins = project.pins ??= {};
      if (useExternalAudio(project, project.clocks?.overrides)) {
        if (pins.PC9 && pins.PC9.signal !== 'I2S_CKIN') throw new Error('PC9 已分配给 '+pins.PC9.signal);
        pins.PC9 = {...pins.PC9, signal:'I2S_CKIN'};
      } else if (pins.PC9?.signal==='I2S_CKIN' && useExternalAudio(backup, backup.clocks?.overrides)) delete pins.PC9;
    }
  return project;
}

export function registerProjectHandlers(ipcMain: Pick<typeof import("electron").ipcMain, "handle">) {
  ipcMain.handle('mg:info', () => appInfo());
  ipcMain.handle('mg:preview-files', async () => {
    try {
      const { project } = requireContext();
      const nativePreview = process.env.HICODE_GPUI_ART === '1';
      const roots: Record<string, string> = {};
      const resolved = await resolveProject(project, { packsRoot });
      const errors = resolved.diagnostics.filter((diagnostic) => diagnostic.severity === 'error');
      if (errors.length > 0) return { ok: false, files: [], error: errors.map((item) => item.message).join('; ') };
      const lvConfig = project.middleware?.lvgl;
      const lvVersion = (lvConfig?.version ?? 'v8.4.0').replace(/^v/, '');
      const lvSourceDir = path.join(middlewareDir, `lvgl-${lvVersion}`);
      let lvglTemplate = '';
      if (lvConfig?.enabled && existsSync(path.join(lvSourceDir, 'lv_conf_template.h'))) {
        lvglTemplate = await readFile(path.join(lvSourceDir, 'lv_conf_template.h'), 'utf8');
      }
      const generated = await renderDesktopProject(resolved, lvglTemplate);
      const lvFiles = lvConfig?.enabled ? await middlewareFiles('LVGL',lvSourceDir,lvConfig.dirs) : [];
      const mdk = generated.find(file => file.path === 'MDK-ARM/Project.uvprojx');
      if (mdk && lvConfig?.enabled && lvFiles.length) mdk.content = includeMdkLvgl(mdk.content, lvFiles);
      const files: PreviewFile[] = generated.map((file) => ({ path: file.path.replaceAll('\\', '/'), content: file.content, source: 'generated' }));
      if (lvConfig?.enabled && existsSync(lvSourceDir)) {
        const seen = new Set(files.map((file) => file.path));
        roots.lvgl = lvSourceDir;
        for (const rel of lvFiles) {
          const previewPath = `Middlewares/LVGL/${rel}`;
          if (!seen.has(previewPath)) {
            // Keep the one SPL-adapted source identical to the file copied at generation.
            const content = nativePreview && rel === 'src/draw/stm32_dma2d/lv_gpu_stm32_dma2d.c'
              ? await previewDma2d(lvSourceDir,rel) : undefined;
            files.push({ path: previewPath, source: 'lvgl' as const, content });
            seen.add(previewPath);
          }
        }
      }
      const frConfig = project.middleware?.freertos;
      if (frConfig?.enabled) {
        const frVersion = String(frConfig.version ?? '202406.05 LTS').replace(/\s*LTS$/i, '').replaceAll('.', '-');
        const frSource = freeRtosSource(middlewareDir, frVersion, Boolean(frConfig.cmsisV2));
        const frFamily: FreeRtosCopyOptions['family'] = String(resolved.device.family).startsWith('STM32F0')
          ? 'F0'
          : String(resolved.device.family).startsWith('STM32F1')
            ? 'F1'
            : 'F4';
        if (existsSync(frSource)) {
          const frOptions: FreeRtosCopyOptions = {
            compiler: project.toolchain?.id === 'mdk' ? 'mdk' : 'gcc',
            family: frFamily,
            port: freeRtosPortForCore(resolved.device.core),
            cmsisV2: Boolean(frConfig.cmsisV2),
            heap: String(frConfig.options?.heapScheme ?? 'heap_4'),
          };
          const seen = new Set(files.map((file) => file.path));
          roots.freertos = frSource;
          for (const rel of await middlewareFiles('FreeRTOS',frSource,frOptions)) {
            const previewPath = `Middlewares/FreeRTOS/${rel}`;
            if (!seen.has(previewPath)) {
              files.push({ path: previewPath, source: 'freertos' as const });
              seen.add(previewPath);
            }
          }
        }
      }
      return { ok: true, files, previewRoots: nativePreview ? roots : undefined };
    } catch (error) {
      return { ok: false, files: [], error: error instanceof Error ? error.message : String(error) };
    }
  });
  ipcMain.handle('mg:read-preview-file', async (_event, payload: { path?: string }) => {
    try {
      const rel = String(payload?.path ?? '').replaceAll('\\', '/');
      const { project } = requireContext();
      let source = '';
      let prefix = '';
      if (rel.startsWith('Middlewares/LVGL/')) {
        const lvConfig = project.middleware?.lvgl;
        if (!lvConfig?.enabled) return { ok: false, error: 'LVGL 未启用' };
        const lvVersion = (lvConfig.version ?? 'v8.4.0').replace(/^v/, '');
        source = path.resolve(middlewareDir, `lvgl-${lvVersion}`);
        prefix = 'Middlewares/LVGL/';
      } else if (rel.startsWith('Middlewares/FreeRTOS/')) {
        const frConfig = project.middleware?.freertos;
        if (!frConfig?.enabled) return { ok: false, error: 'FreeRTOS 未启用' };
        const frVersion = String(frConfig.version ?? '202406.05 LTS').replace(/\s*LTS$/i, '').replaceAll('.', '-');
        source = freeRtosSource(middlewareDir, frVersion, Boolean(frConfig.cmsisV2));
        prefix = 'Middlewares/FreeRTOS/';
      } else {
        return { ok: false, error: '该文件来自 SDK 或构建系统，生成代码后可在此查看' };
      }
      const target = path.resolve(source, rel.slice(prefix.length));
      if (target !== source && !target.startsWith(source + path.sep)) return { ok: false, error: '路径不合法' };
      const textExtensions = new Set(['.c', '.h', '.txt', '.md', '.json', '.cmake', '.mk', '.py', '.yml', '.yaml', '.s', '.ld', '.in', '.rst', '.sh', '.bat', '.cfg', '.conf', '.xml']);
      if (!textExtensions.has(path.extname(target).toLowerCase())) return { ok: false, error: '二进制文件，生成后会复制到工程中' };
      const info = await stat(target);
      if (info.size > 2 * 1024 * 1024) return { ok: false, error: '文件较大，生成后可查看' };
      const content = await readFile(target, 'utf8');
      return { ok: true, content: prefix === 'Middlewares/LVGL/' ? lvglSplSource(rel.slice(prefix.length), content) : content };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });
  ipcMain.handle('mg:check-updates', () => checkForUpdates());
  ipcMain.handle('mg:install-update', (event, payload: { assetUrl: string; version: string; sha256?: string; deletePaths?: string[]; delta?: boolean }) => installUpdate(event, payload.assetUrl, payload.version, payload.sha256, payload.deletePaths, Boolean(payload.delta)));
  ipcMain.handle('mg:finish-update', (_event, payload: { defer?: boolean }) => finishUpdate(Boolean(payload?.defer)));

  ipcMain.handle('mg:take-startup-project', () => {
    const project = startupProjectPath;
    startupProjectPath = null;
    return project;
  });

  ipcMain.handle('mg:open-device', (_event, payload: { packId: string; deviceId: string }) =>
    openDevice(payload.packId, payload.deviceId),
  );

  ipcMain.handle('mg:remove-recent', async (_event, file: string) => {
    const target = path.resolve(file).toLowerCase();
    const paths = (await readRecentPaths()).filter(p => path.resolve(p).toLowerCase() !== target);
    await writeFile(recentProjectsFile, JSON.stringify(paths, null, 2) + '\n', 'utf8');
    return (await recentProjects()).sort((a, b) => b.modified.localeCompare(a.modified)).slice(0, 8);
  });
  ipcMain.handle('mg:open-recent', (_event, payload: { path: string; record?: ProjectFile }) => openRecent(payload.path, payload.record));
  ipcMain.handle('mg:refresh-state', () => getState());

  ipcMain.handle(
    'mg:assign-many',
    async (_event, payload: { entries: { pin: string; signal: string | null }[] }) => {
      const { project } = requireContext();
      const candidate = structuredClone(project);
      candidate.pins=await linkedEdit<NonNullable<ProjectFile['pins']>>('edit-pins',
        {pins:project.pins,entries:payload.entries,batch:true},()=>{
          if (!candidate.pins) candidate.pins = {};
          for (const entry of payload.entries) {
            if (entry.signal) {
              const used=candidate.pins[entry.pin]?.signal;
              if(used&&used!==entry.signal&&!payload.entries.some(x=>x.pin===entry.pin&&!x.signal))throw new Error("引脚冲突："+entry.pin+" 已用于 "+used+"，请先解除占用");
              for (const [name, cfg] of Object.entries(candidate.pins)) {
                if (name !== entry.pin && cfg.signal === entry.signal && !entry.signal.startsWith('GPIO_')) delete candidate.pins[name];
              }
              candidate.pins[entry.pin] = { ...candidate.pins[entry.pin], signal: entry.signal };
            } else {
              delete candidate.pins[entry.pin];
            }
          }
          return candidate.pins;
        });
      await validatePinEdit(candidate,project.pins);
      try {
        await resolveProject(candidate, { packsRoot });
      } catch (error) {
        throw new Error(`引脚/功能冲突，修改已取消：${error instanceof Error ? error.message : String(error)}`);
      }
      syncF1Mco(project, candidate.pins);
      project.pins = candidate.pins;
      await saveProject();
      return getState();
    },
  );

  ipcMain.handle('mg:undo-pin', async () => {
    const {project}=requireContext();
    const last=lastPinEdit(project);
    if(!last)throw new Error('引脚已更改，无法撤销');
    const restored=structuredClone({...project,pins:last.before});await syncPinChannels(restored,project.pins);
    // Restore only parameters changed by the pin edit. Preserve unrelated timer settings.
    for(const {id,key,previous} of last.timers){
      const params=restored.peripherals![id]!.params!;
      if(previous===undefined)delete params[key];else params[key]=previous;
    }
    await resolveProject(restored,{packsRoot});project.peripherals=restored.peripherals;
    syncF1Mco(project,last.before);
    project.pins=last.before;
    pinHistory.pop();
    await saveProject();
    return getState();
  });

  ipcMain.handle('mg:assign', async (_event, payload: { pin: string; signal: string | null }) => {
    const { project } = requireContext();
    const candidate = structuredClone(project);
    candidate.pins=await linkedEdit<NonNullable<ProjectFile['pins']>>('edit-pins',
      {pins:project.pins,entries:[payload],batch:false},()=>{
        if (!candidate.pins) candidate.pins = {};
        if (payload.signal) {
          for (const [name, cfg] of Object.entries(candidate.pins)) {
            if (name !== payload.pin && cfg.signal === payload.signal && !payload.signal.startsWith('GPIO_')) delete candidate.pins[name];
          }
          const next = { ...candidate.pins[payload.pin], signal: payload.signal };
          if (next.signal !== project.pins?.[payload.pin]?.signal) {
            delete next.extiAutoInput;
            delete next.extiLine;
            delete next.extiMode;
            delete next.extiEdge;
          }
          candidate.pins[payload.pin] = next;
        } else {
          delete candidate.pins[payload.pin];
        }
        return candidate.pins;
      });
    const timers=await syncPinChannels(candidate,project.pins);
    try {
      await resolveProject(candidate, { packsRoot });
    } catch (error) {
      throw new Error(`引脚/功能冲突，修改已取消：${error instanceof Error ? error.message : String(error)}`);
    }
    if(!lastPinEdit(project))pinHistory.length=0;
    pinHistory.push({project,timers,before:structuredClone(project.pins),after:JSON.stringify(candidate.pins)});
    if(pinHistory.length>20)pinHistory.shift();
    syncF1Mco(project, candidate.pins);
    project.pins = candidate.pins;
    project.peripherals=candidate.peripherals;
    await saveProject();
    return getState();
  });

  ipcMain.handle('mg:update-project', async (_event, patch: ProjectPatch) => {
    const current = requireContext();
    const { project } = current;
    if (patch.projectDir || patch.name) {
      const name = safeFolderName(patch.name || project.name);
      const file = patch.projectDir ? path.join(path.resolve(patch.projectDir), path.basename(current.projectPath)) : current.projectPath;
      const target = path.join(projectRootOf({ ...project, name }, file), name + '.mgproj');
      if (!sameProjectPath(current.projectPath, target) && existsSync(target)) throw new Error('目标工程已存在，请选择其他目录或名称');
    }
    const candidate = nativeHost
      ? await nativeHost('patch-project',{project,patch}) as ProjectFile
      : applyProjectPatch(project,patch);
    if (!nativeHost&&patch.middleware) checkTickOwner(candidate);
    if (nativeHost && process.env.HICODE_VERIFY_CORE==='1') {
      const {isDeepStrictEqual}=await import('node:util');
      if (!isDeepStrictEqual(candidate, JSON.parse(JSON.stringify(applyProjectPatch(project,patch)))))
        throw Error('Rust project linkage mismatch '+Object.keys(patch).join(', '));
    }
    const previousPath=current.projectPath;
    const previous={...project};
    try {
      Object.assign(project,candidate);
      if (patch.projectDir) {
        const dir = path.resolve(patch.projectDir);
        await mkdir(dir, { recursive: true });
        current.projectPath = path.join(projectRootOf(project, path.join(dir, path.basename(current.projectPath))), safeFolderName(project.name) + '.mgproj');
      }
      await saveProject();
    } catch(error) {
      current.projectPath=previousPath;
      for(const key of Object.keys(project)) if (!(key in previous)) Reflect.deleteProperty(project,key);
      Object.assign(project,previous);
      throw error;
    }
    return getState();
  });

  ipcMain.handle('mg:set-label', async (_event, payload: { pin: string; label: string }) => {
    const { project } = requireContext();
    const cfg = project.pins?.[payload.pin];
    if (!cfg) throw new Error('请先为该引脚分配功能');
    const label=payload.label.trim();
    await validatePinEdit({...project,pins:{...project.pins,[payload.pin]:{...cfg,label}}},project.pins,true);
    if (payload.label.trim()) cfg.label = payload.label.trim();
    else delete cfg.label;
    await saveProject();
    if (lastState) {
      const pins = lastState.pins.map((pin) => pin.name === payload.pin ? { ...pin, label: cfg.label } : pin);
      lastState = { ...lastState, pins, canUndoPin: !!lastPinEdit(project) };
      return lastState;
    }
    return getState();
  });

  ipcMain.handle('mg:set-rcc', async (_event, patch: Partial<RccConfig>) => {
    const { project } = requireContext();
    project.pins ??= {};
    const oscillators = patch.hse!==undefined||patch.lse!==undefined||patch.mco!==undefined
      ? oscillatorRoute(await getState(),{...DEFAULT_RCC,...project.rcc,...patch}) : [];
    for(const {pin,signal} of oscillators){
      const used=project.pins[pin]?.signal;
      if(signal&&used&&used!==signal)throw new Error('引脚冲突：'+pin+' 已用于 '+used);
    }
    if (project.device.id.startsWith('st.stm32f4/')) {
      const pins = {...project.pins};
      for (const [pin,signal,source] of [['PA8','RCC_MCO_1',patch.mco],['PC9','RCC_MCO_2',patch.mco2]] as const) {
        if (source === undefined) continue;
        if (source !== 'none') {
          if (pins[pin] && pins[pin].signal !== signal) throw new Error('引脚冲突：'+pin+' 已分配给 '+pins[pin].signal);
          pins[pin] = {...pins[pin],signal};
        } else if (pins[pin]?.signal === signal) delete pins[pin];
      }
      project.pins = pins;
    }
    if(project.device.id.startsWith('st.stm32f0/')){
      if(patch.mco!==undefined){
        const pins=project.pins??={};
        if(patch.mco==='none'){
          for(const pin of ['PA8','PA9'])if(pins[pin]?.signal==='RCC_MCO')delete pins[pin];
        }else if(pins.PA9?.signal!=='RCC_MCO'){
          if(pins.PA8 && pins.PA8.signal!=='RCC_MCO')throw new Error('引脚冲突：PA8 已分配给 '+pins.PA8.signal);
          pins.PA8={...pins.PA8,signal:'RCC_MCO'};
        }
      }
      if(patch.hse==='off'){
        patch.css=false;
        if(project.rcc?.mco==='hse')patch.mco='hsi';
        project.clocks={...project.clocks,overrides:{...project.clocks?.overrides,source:'HSI',sysSource:'HSI',xtpre:2,n:12}};
      }
    }
    if (project.device.id.startsWith('st.stm32f1/') && patch.mco !== undefined) {
      const pins = project.pins ??= {};
      if (patch.mco !== 'none') {
        if (pins.PA8 && pins.PA8.signal !== 'RCC_MCO') throw new Error('引脚冲突：PA8 已分配给 ' + pins.PA8.signal);
        pins.PA8 = { ...pins.PA8, signal:'RCC_MCO' };
      } else if (pins.PA8?.signal === 'RCC_MCO') delete pins.PA8;
    }
    if (project.device.id.startsWith('st.stm32f1/') && patch.hse === 'off') {
      patch.css = false;
      if (['hse','xt1','pll2','pll3','pll3div2'].includes(project.rcc?.mco ?? 'none')) patch.mco = 'hsi';
      project.clocks = { ...project.clocks, overrides: {
        ...project.clocks?.overrides, source: 'HSI', sysSource: 'HSI', n: undefined, xtpre: 1,
        prediv1Source: 'HSE', i2s2Source: 'sysclk', i2s3Source: 'sysclk',
      } };
    }
    for(const {pin,signal} of oscillators){
      if(signal)project.pins[pin]={signal};
      else delete project.pins[pin];
    }
    project.rcc = { ...DEFAULT_RCC, ...(project.rcc ?? {}), ...patch };
    await saveProject();
    return getState();
  });

  ipcMain.handle('mg:set-exti-line', async (_event, change: LineChange) => {
    const { project } = requireContext();
    const candidate = {...project};
    setExtiLine(candidate,await getState(),change);
    await syncPinChannels(candidate,project.pins);
    await resolveProject(candidate,{packsRoot});
    project.pins=candidate.pins;
    await saveProject();
    return getState();
  });

  ipcMain.handle('mg:set-sys', async (_event, patch: Partial<SysConfig>) => {
    const { project } = requireContext();
    if(patch.debug!==undefined)setDebugPins(project,await getState(),patch.debug);
    project.sys = { ...DEFAULT_SYS, ...(project.sys ?? {}), ...patch };
    await saveProject();
    return getState();
  });

  ipcMain.handle(
    'mg:set-nvic',
    async (_event, patch: { handlers?:Record<string,boolean>; initEnabled?:Record<string,boolean>; order?:string[]; usesRtos?:Record<string,boolean>; priorityGroup?: number; forceDma?: boolean; core?: NvicEntry[] }) => {
      const { project } = requireContext();
      const replacement=await linkedEdit<ProjectFile>('apply-nvic',{project,patch},()=>{
        const project=structuredClone(requireContext().project);
        if (!project.nvic) project.nvic = {};
        if(patch.handlers)project.nvic.handlers=patch.handlers;
        if(patch.initEnabled)project.nvic.initEnabled=patch.initEnabled;
        if(patch.order)project.nvic.order=[...new Set(patch.order)];
        if(patch.usesRtos)project.nvic.usesRtos=patch.usesRtos;
        if (patch.priorityGroup !== undefined){
          project.nvic.priorityGroup=Math.max(0,Math.min(4,patch.priorityGroup));
          const max=limits(project.device.id,project.nvic.priorityGroup);
          for(const cfg of Object.values(project.peripherals??{})){
            for(const irq of [...(cfg.irqs??[]),...(cfg.nvic?[cfg.nvic]:[])]){
              irq.preempt=Math.min(irq.preempt,max.preempt);irq.sub=Math.min(irq.sub,max.sub);
            }
            for(const [key,v] of Object.entries(cfg.params??{}))if(typeof v==='number'&&/(Preempt|Sub)$/.test(key))cfg.params![key]=Math.min(v,key.endsWith('Sub')?max.sub:max.preempt);
          }
          for(const pin of Object.values(project.pins??{})){
            if(pin.extiPreempt!==undefined)pin.extiPreempt=Math.min(pin.extiPreempt,max.preempt);
            if(pin.extiSub!==undefined)pin.extiSub=Math.min(pin.extiSub,max.sub);
          }
        }
        if (patch.forceDma !== undefined) project.nvic.forceDma = patch.forceDma;
        if (patch.core !== undefined) project.nvic.core = patch.core;
        return project;
      });
      const previous={...project};
      Object.assign(project,replacement);
      try { await saveProject(); }
      catch(error) {
        if (!previous.nvic) delete project.nvic;
        Object.assign(project,previous);
        throw error;
      }
      return getState();
    },
  );

  ipcMain.handle('mg:set-pin-attrs', async (_event, payload: { pin: string; patch: Record<string, unknown> }) => {
    const { project } = requireContext();
    const cfg = project.pins?.[payload.pin];
    if (!cfg) throw new Error('请先为该引脚分配功能');
    await validatePinEdit({...project,pins:{...project.pins,[payload.pin]:{...cfg,...payload.patch}}},project.pins,true);
    Object.assign(cfg, payload.patch);
    await saveProject();
    return getState();
  });

  ipcMain.handle(
    'mg:set-peripheral',
    async (
      _event,
      payload: ActivationChange,
    ) => {
      const { project } = requireContext();
      const backup = structuredClone(project);
      const snapshot = lastState?.project.deviceId === project.device.id ? lastState : await getState();
      const candidate=await linkedEdit<ProjectFile>('activate',{
        change:payload,device:project.device.id,family:snapshot.project.family,project,
        package:project.device.package,rcc:project.rcc,
        shared:snapshot.peripherals.find(p=>p.instance===payload.instance)?.irqs,
        supported:snapshot.peripherals.some(p=>p.instance===payload.instance),
        prepared:{pins:project.pins??{},peripherals:project.peripherals??{},memory:false},
        pads:snapshot.pins.map(({name,candidates})=>({name,candidates}))
      },()=>referencePeripheralEdit(backup,snapshot,payload));
      try {
        Object.assign(project,candidate);
        if(!nativeHost||process.env.HICODE_VERIFY_CORE==='1'){
          checkUsbPads(project);
          checkTickOwner(project);
        }
        const state = await getState();
        await saveProject();
        return state;
      } catch (error) {
        for (const key of Object.keys(project)) {
          delete (project as unknown as Record<string, unknown>)[key];
        }
        Object.assign(project, backup);
        throw new Error(
          `引脚/功能冲突，修改已取消：${error instanceof Error ? error.message : String(error)}`,
        );
      }
    },
  );

  ipcMain.handle(
    'mg:set-peripheral-config',
    async (
      _event,
      payload: {
        instance: string;
        sourceOnly?: boolean;
        patch: {
          constants?: { name: string; value: string }[];
          nvic?: { enabled: boolean; preempt: number; sub: number };
          dma?: { request: string; stream: string; direction: string; priority: string }[];
          irqs?: { name: string; irq: string; enabled: boolean; preempt: number; sub: number }[];
        };
      },
    ) => {
      const {project:live}=requireContext();
      const project=structuredClone(live);
      const {instance,patch}=payload;
      const dma=patch.dma && await linkedEdit<DmaRows>('plan-dma',
        {project,instance,rows:patch.dma},()=>planDma(project,instance,patch.dma!));
      if(instance==='MEMTOMEM'&&dma){
        project.dmaMemory=dma;
      }else{
        const cfg=project.peripherals?.[instance];
        if(!cfg)throw new Error('请先启用该外设');

        if(patch.constants)cfg.constants=patch.constants;
        if(patch.nvic)cfg.nvic=patch.nvic;
        if(instance==='RTC' && patch.irqs) normalizeRtc(cfg,project.device.id,project.nvic?.priorityGroup);
        if(patch.irqs)cfg.irqs=patch.irqs;
        if(dma){
          if(!patch.irqs)cfg.irqs=await changedVectors(project,instance,dma);
          cfg.dma=dma;
          if(instance==='SAI1'||instance==='DCMI') (cfg.params??={}).useDma=dma.length>0;
        }
        if(patch.irqs){
          const edits=patch.irqs;
          const original=()=>{
            const cfg=project.peripherals![instance]!;
              const max=limits(project.device.id,project.nvic?.priorityGroup??4);
              for(const row of edits){
                row.preempt=Math.min(max.preempt,Math.max(0,Math.trunc(row.preempt)||0));
                row.sub=Math.min(max.sub,Math.max(0,Math.trunc(row.sub)||0));
                if ((auxiliary.test(instance)||tscPort.test(instance)) && !row.irq.startsWith('DMA'))
                  (cfg.params??={}).interrupt=row.enabled;
                if (instance === 'WWDG' && row.irq === 'WWDG_IRQn') {
                  Object.assign(cfg.params ??= {}, { ewi:row.enabled, ewiPreempt:row.preempt, ewiSub:row.sub });
                }
                if(instance==='RTC'&&!('source' in row&&row.source)){
                  applyRtcVector(cfg.params??={},project.device.id,row);
                }
                if(/^TIM\d+$/.test(instance)&&!row.irq.startsWith('DMA')&&(!['TIM1','TIM8'].includes(instance)||row.irq.includes('_UP'))){
                  Object.assign(cfg.params??={},{updateInterrupt:row.enabled,updatePreempt:row.preempt,updateSub:row.sub});
                }
                for(const [id,other] of Object.entries(project.peripherals??{})){
                  if(id===instance||!other.mode)continue;
                  if(!vectorNames(project.device.id,id,other.dma??[]).some(x=>x.irq===row.irq))continue;
                  const same=(other.irqs??=[]).filter(x=>x.irq===row.irq);
                  if (project.device.id.includes('STM32F0') && /^(ADC1_COMP|CEC_CAN)_IRQn$/.test(row.irq)) {
                    // Enabling one source must not enable a peer. A global disable masks every source.
                    const maskAll=!payload.sourceOnly&&!row.enabled;
                    for (const copy of same) Object.assign(copy,{enabled:copy.enabled&&!maskAll,preempt:row.preempt,sub:row.sub});
                    if (maskAll && auxiliary.test(id)) (other.params??={}).interrupt=false;
                    continue;
                  }
                  if(!same.length)other.irqs.push({...row,source:undefined});
                  else for(const copy of same)Object.assign(copy,{enabled:row.enabled,preempt:row.preempt,sub:row.sub});
                }
              }
            return project.peripherals!;
          };
          project.peripherals=await linkedEdit<NonNullable<ProjectFile['peripherals']>>('sync-irqs',{
            device:project.device.id,group:project.nvic?.priorityGroup??4,instance,sourceOnly:payload.sourceOnly,
            peripherals:project.peripherals,irqs:edits
          },original);
          if(dma){
            const current=project.peripherals[instance]!;
            current.irqs=await changedVectors(project,instance,dma);
          }
        }
      }
      if((patch.irqs||dma)&&project.middleware?.freertos?.enabled){
        if(nativeHost)await nativeHost('tick-owner',project);
        if(!nativeHost||process.env.HICODE_VERIFY_CORE==='1')checkTickOwner(project);
      }
      const previous={...live};
      Object.assign(live,project);
      try { await saveProject(); }
      catch(error){
        if(!previous.dmaMemory)delete live.dmaMemory;
        Object.assign(live,previous);
        throw error;
      }
      return getState();
    },
  );

  ipcMain.handle('mg:set-clock', async (_event, overrides: ClockOverrides | null) => {
    const { project: current } = requireContext();
    const candidate = await linkedEdit<ProjectFile>('edit-clock', {project:current,...{kind:'overrides',overrides}}, () => {
      const project = structuredClone(current);
      if (project.device.id.startsWith('st.stm32f4/')) {
        const pins = project.pins ??= {};
        const external = useExternalAudio(project, overrides);
        if (external) {
          if (pins.PC9 && pins.PC9.signal !== 'I2S_CKIN') throw new Error('PC9 已分配给 '+pins.PC9.signal);
          pins.PC9 = {...pins.PC9,signal:'I2S_CKIN'};
        } else if (pins.PC9?.signal==='I2S_CKIN' && useExternalAudio(project, project.clocks?.overrides)) delete pins.PC9;
      }
      if (overrides === null) {
        if (project.clocks) delete project.clocks.overrides;
      } else {
        project.clocks = { ...project.clocks, overrides };
      }
      return project;
    });
    Object.assign(current,candidate);
    await saveProject();
    return getState();
  });

  ipcMain.handle('mg:set-hse-frequency', async (_event, payload: { freqHz: number }) => {
    const { project: current } = requireContext();
    const candidate = await linkedEdit<ProjectFile>('edit-clock', {project:current,...{kind:'hse',freqHz:payload.freqHz}}, () => {
      const project = structuredClone(current);
      const freq = Math.round(payload.freqHz);
      const f1 = project.device.id.startsWith('st.stm32f1/');
      const profile = f1Profile(project.device.id);
      const f4 = project.device.id.startsWith('st.stm32f4/');
      const f0 = project.device.id.startsWith('st.stm32f0/');
      const bypass = (f0 || f1 || f4) && project.rcc?.hse === 'bypass';
      const min = bypass ? 1 : profile.hseMin;
      const max = f0 ? 32 : f4 ? (bypass ? 50 : 26) : bypass ? profile.bypassMax : profile.hseMax;
      if (!Number.isFinite(freq) || freq < min * 1e6 || freq > max * 1e6) {
        throw new Error(`HSE 输入频率必须在 ${min}–${max} MHz`);
      }
      project.clocks = {
        ...project.clocks,
        sources: {
          ...(project.clocks?.sources ?? {}),
          HSE: { enabled: true, freq },
        },
      };
      return project;
    });
    Object.assign(current,candidate);
    await saveProject();
    return getState();
  });

  ipcMain.handle('win:control', (event, action: 'minimize' | 'maximize' | 'close') => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return;
    if (action === 'minimize') win.minimize();
    if (action === 'maximize') {
      if (win.isMaximized()) win.unmaximize();
      else win.maximize();
    }
    if (action === 'close') win.close();
  });

  ipcMain.handle('mg:generate', async (event): Promise<GenerateResult> => {
    const progress = (percent: number, label: string) => event.sender.send('mg:generate-progress', { percent, label });
    try {
      progress(5, '准备生成工程');
      const { project, projectPath } = requireContext();
      progress(15, '解析工程与外设配置');
      const resolved = await resolveProject(project, { packsRoot });
      const errors = resolved.diagnostics.filter((d) => d.severity === 'error');
      if (errors.length > 0) {
        return { ok: false, error: errors.map((e) => e.message).join('; ') };
      }
      progress(30, '生成源文件内容');
      const lvConfig = project.middleware?.lvgl;
      const lvVersion = (lvConfig?.version ?? 'v8.4.0').replace(/^v/, '');
      const lvSourceDir = path.join(middlewareDir, `lvgl-${lvVersion}`);
      let lvglTemplate = '';
      if (lvConfig?.enabled && !existsSync(path.join(lvSourceDir, 'lv_conf_template.h'))) {
        return { ok: false, error: `LVGL ${lvConfig.version ?? ''} 未安装，请先在包管理器中安装该版本` };
      }
      if (lvConfig?.enabled) {
        lvglTemplate = await readFile(path.join(lvSourceDir, 'lv_conf_template.h'), 'utf8');
      }
      const fr = project.middleware?.freertos;
      const frVersion = (fr?.version ?? '202406.05 LTS').replace(/\s*LTS$/i, '').replaceAll('.', '-');
      const frSource = fr?.enabled ? freeRtosSource(middlewareDir, frVersion, Boolean(fr.cmsisV2)) : '';
      const frFamily: FreeRtosCopyOptions['family'] = String(resolved.device.family).startsWith('STM32F0')
        ? 'F0'
        : String(resolved.device.family).startsWith('STM32F1')
          ? 'F1'
          : 'F4';
      const frOptions: FreeRtosCopyOptions = {
        compiler: project.toolchain?.id === 'mdk' ? 'mdk' : 'gcc',
        family: frFamily,
        port: freeRtosPortForCore(resolved.device.core),
        cmsisV2: Boolean(fr?.cmsisV2),
        heap: String(fr?.options?.heapScheme ?? 'heap_4'),
      };
      if (fr?.enabled) {
        const required = ['include/FreeRTOS.h', 'tasks.c', 'queue.c', 'list.c', 'timers.c', 'event_groups.c', 'stream_buffer.c',
          `portable/${frOptions.compiler === 'mdk' ? 'RVDS' : 'GCC'}/${frOptions.port}/port.c`];
        if (frOptions.cmsisV2) required.push('CMSIS_RTOS_V2/cmsis_os2.c');
        if (fr.options?.useFwPackHeap !== 'Disabled') required.push(`portable/MemMang/${frOptions.heap}.c`);
        const missing = required.find(file => !existsSync(path.join(frSource, file)));
        if (missing) return { ok: false, error: `FreeRTOS ${frVersion} 缺少 ${missing}，请先在包管理器中安装完整版本` };
      }
      const files = await renderDesktopProject(resolved, lvglTemplate);
      const mdk = files.find(file => file.path === 'MDK-ARM/Project.uvprojx');
      if (mdk && lvConfig?.enabled) mdk.content = includeMdkLvgl(mdk.content, await middlewareFiles('LVGL',lvSourceDir,lvConfig.dirs));
      lastGeneratedFiles = files.map((file) => ({ path: file.path, content: file.content }));
      const outDir = outputDirOf(project, projectPath);
      await saveProject();
      const projectList = files.find((file) => file.path === 'CMakeLists.txt')?.content ?? files.find((file) => file.path === 'MDK-ARM/Project.uvprojx')?.content ?? '';
      const neededSources = new Set(
        [...projectList.matchAll(/(?:stm32f10x|stm32f4xx)_[a-z0-9_]+\.c|misc\.c/g)].map((match) => match[0]),
      );
      const neededHeaders = new Set(
        [...neededSources].map((name) => name.replace(/\.c$/, '.h')),
      );
      neededHeaders.add('misc.h');
      const confFile = files.find(
        (file) => file.path === 'Core/Inc/stm32f10x_conf.h' || file.path === 'Core/Inc/stm32f4xx_conf.h',
      );
      if (confFile) confFile.content = filterConfIncludes(confFile.content, neededHeaders);
      progress(45, '准备厂商依赖文件');
      const vendor = await planSdkFiles(resolved, neededSources, neededHeaders);
      progress(60, '写入工程文件');
      const result = await writeFiles(outDir, files, {
        generatorVersion: '0.1.0',
        deviceId: resolved.device.id,
        vendor,
        keepUser: project.codegen?.keepUserCode ?? true,
        backupAll: project.codegen?.backupGenerated ?? false,
        deleteUnused: project.codegen?.deleteUnused ?? true,
      });
      progress(85, '复制中间件');
      const mw = project.middleware ?? {};
      const lv = mw.lvgl;
      const frCopied = fr?.enabled
        ? nativeHost ? await nativeHost('middleware',{kind:'FreeRTOS',source:frSource,out:outDir,options:frOptions}) as boolean
          : await copyFreeRtosMiddleware(frSource, outDir, frOptions)
        : false;
      const lvCopied = lv?.enabled
        ? nativeHost ? await nativeHost('middleware',{kind:'LVGL',source:lvSourceDir,out:outDir,options:lv.dirs}) as boolean
          : await copyLvglMiddleware(lvSourceDir, outDir, lv.dirs)
        : false;

      progress(100, '生成完成');
      await rememberRecent(requireContext().projectPath);
      return {
        ok: true,
        outDir,
        appFiles: files.length,
        vendorFiles: vendor.length + (frCopied ? 1 : 0) + (lvCopied ? 1 : 0),
        statuses: result.statuses.map((s) => ({ path: s.path, status: s.status })),
      };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  });

  ipcMain.handle('mg:flash', async () => {
    try {
      const { project, projectPath } = requireContext();
      const resolved = await resolveProject(project, { packsRoot });
      const outDir = outputDirOf(project, projectPath);
      const artifact = path.join(outDir, 'build', `${project.name}.elf`);
      if (!existsSync(artifact)) {
        return { ok: false, message: '未找到固件，请先点击“生成代码”并编译' };
      }
      const family = resolved.device.family.startsWith('STM32F0')
        ? 'f0'
        : resolved.device.family.toLowerCase().includes('f1')
          ? 'f1'
          : 'f4';
      const result = await flashDevice({ artifact, family });
      return {
        ok: result.ok,
        message: result.ok ? '烧录完成，板卡已复位运行' : result.output.trim().split('\n').slice(-3).join('\n'),
      };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) };
    }
  });

  ipcMain.handle('mg:get-pack-catalog', async () => {
    return JSON.parse(
      await readFile(path.join(registryRoot, 'catalog.json'), 'utf8'),
    ) as unknown;
  });

  ipcMain.handle('mg:get-firmware-catalog', async () => {
    const catalog = JSON.parse(
      await readFile(path.join(registryRoot, 'firmware-catalog.json'), 'utf8'),
    ) as {
      brands: Array<{
        id: string;
        name: string;
        firmwares: Array<{ id: string; family: string; name: string; version: string; url: string; size?: string }>;
      }>;
    };
    return {
      brands: catalog.brands.map((brand) => ({
        ...brand,
        firmwares: brand.firmwares.map((firmware) => {
          const target = path.join(packageDir, firmware.id);
          return { ...firmware, installed: existsSync(path.join(target, 'Libraries')), path: target };
        }),
      })),
    };
  });

  ipcMain.handle('mg:import-firmware', async (event, payload: { firmware: { id: string; family: string; version: string } }): Promise<InstallPackResult> => {
    const layout = SPL_LAYOUT[payload.firmware.family];
    if (!layout) return { ok: false, message: `不支持的 SPL 系列: ${payload.firmware.family}` };
    const picked = await dialog.showOpenDialog(mainWindow!, {
      title: '选择 ST 标准库 ZIP',
      properties: ['openFile'],
      filters: [{ name: 'ZIP', extensions: ['zip'] }],
    });
    if (picked.canceled || !picked.filePaths[0]) return { ok: false, message: '已取消导入' };
    await savePackageDir(packageDir);
    const result = await installFirmwareArchive({
      packageDir,
      root,
      firmware: payload.firmware,
      zipPath: picked.filePaths[0],
      layout,
      notify: (progress) => { try { event.sender.send('mg:firmware-progress', { id: payload.firmware.id, ...progress }); } catch { /* ignore */ } },
    });
    return result.ok ? { ok: true, message: result.message, info: await appInfo() } : { ok: false, message: result.message };
  });

  ipcMain.handle(
    'mg:download-firmware',
    async (
      event,
      payload: {
        firmware: { id: string; family: string; version: string; url: string };
        dir: string;
      },
    ): Promise<InstallPackResult> => {
      const { firmware } = payload;
      const layout = SPL_LAYOUT[firmware.family];
      if (!layout) return { ok: false, message: `不支持的 SPL 系列: ${firmware.family}` };
      const dir = packageDir;
      const target = path.join(dir, firmware.id);
      const temp = path.join(dir, `.${firmware.id}-download`);
      const zipPath = path.join(temp, 'firmware.zip');
      const extractDir = path.join(temp, 'extract');
      const notify = (progress: {
        phase: 'download' | 'extract' | 'install' | 'done';
        percent?: number;
        message?: string;
      }) => {
        try {
          event.sender.send('mg:firmware-progress', {
            id: firmware.id,
            ...progress,
          });
        } catch {
          // 窗口关闭时忽略
        }
      };
      try {
        await mkdir(temp, { recursive: true });
        await savePackageDir(dir);
        notify({ phase: 'download', percent: 2, message: '连接下载源…' });
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 180_000);
        let response: Response;
        try {
          response = await net.fetch(firmware.url, { signal: controller.signal });
        } finally {
          clearTimeout(timeout);
        }
        if (!response.ok) return { ok: false, message: `下载失败: HTTP ${response.status}` };
        const total = Number(response.headers.get('content-length')) || 0;
        const chunks: Uint8Array[] = [];
        let received = 0;
        if (response.body) {
          const reader = response.body.getReader();
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            if (!value) continue;
            chunks.push(value);
            received += value.byteLength;
            const percent =
              total > 0 ? Math.min(70, 5 + Math.round((received / total) * 65)) : undefined;
            notify({
              phase: 'download',
              percent,
              message: `${(received / 1024 / 1024).toFixed(1)} MB${
                total > 0 ? ` / ${(total / 1024 / 1024).toFixed(1)} MB` : ''
              }`,
            });
          }
        } else {
          chunks.push(new Uint8Array(await response.arrayBuffer()));
          received = chunks[0]!.byteLength;
        }
        await writeFile(zipPath, Buffer.concat(chunks));
        notify({ phase: 'extract', percent: 75, message: '解压固件包…' });
        await rm(extractDir, { recursive: true, force: true });
        await mkdir(extractDir, { recursive: true });
        const quote = (value: string) => `'${value.replace(/'/g, "''")}'`;
        await execFileAsync('powershell.exe', [
          '-NoProfile',
          '-Command',
          `Expand-Archive -LiteralPath ${quote(zipPath)} -DestinationPath ${quote(extractDir)} -Force`,
        ]);
        const rootEntry = (await readdir(extractDir, { withFileTypes: true })).find(
          (entry) => entry.isDirectory() && existsSync(path.join(extractDir, entry.name, 'CMSIS')),
        );
        if (!rootEntry) return { ok: false, message: '固件包中未找到 CMSIS 目录' };
        const repo = path.join(extractDir, rootEntry.name);
        notify({ phase: 'install', percent: 88, message: '整理 SPL SDK 目录…' });
        await rm(target, { recursive: true, force: true });
        await mkdir(path.join(target, 'Libraries/CMSIS/Include'), { recursive: true });
        await mkdir(path.join(target, 'Libraries/CMSIS/Device/ST', layout.device), {
          recursive: true,
        });
        await mkdir(path.join(target, 'Libraries', layout.driver), { recursive: true });
        await cp(path.join(repo, 'CMSIS/Include'), path.join(target, 'Libraries/CMSIS/Include'), {
          recursive: true,
        });
        await cp(
          path.join(repo, 'CMSIS/Device/ST', layout.device),
          path.join(target, 'Libraries/CMSIS/Device/ST', layout.device),
          { recursive: true },
        );
        await cp(
          path.join(repo, layout.driver),
          path.join(target, 'Libraries', layout.driver),
          { recursive: true },
        );
        await writeFile(path.join(root, `.mgcode-sdk-${firmware.family}`), target, 'utf8');
        await rm(temp, { recursive: true, force: true });
        notify({ phase: 'done', percent: 100, message: '下载完成' });
        return {
          ok: true,
          message: `已下载 STM32${firmware.family} SPL 到 ${target}`,
          info: await appInfo(),
        };
      } catch (error) {
        await rm(temp, { recursive: true, force: true }).catch(() => undefined);
        return { ok: false, message: error instanceof Error ? error.message : String(error) };
      }
    },
  );

  ipcMain.handle('mg:uninstall-firmware', async (_event, payload: { id: string }) => {
    const id = path.basename(String(payload.id));
    if (!id || id !== payload.id) return { ok: false, message: '固件包 ID 无效' };
    const target = path.join(packageDir, id);
    await rm(target, { recursive: true, force: true });
    return { ok: true, message: `已删除固件包 ${id}`, info: await appInfo() };
  });

  ipcMain.handle('mg:uninstall-middleware', async (_event, payload: { id: string }) => {
    const id = path.basename(String(payload.id));
    if (!id || id !== payload.id) return { ok: false, message: '中间件 ID 无效' };
    if (!availableMiddleware(id)) return { ok: false, message: '此中间件暂未开放' };
    const target = path.join(middlewareDir, id);
    await rm(target, { recursive: true, force: true });
    return { ok: true, message: `已删除中间件 ${id}`, info: await appInfo() };
  });

  ipcMain.handle('mg:get-installed-middleware', async () => {
    const dir = middlewareDir;
    try {
      const entries = await readdir(dir, { withFileTypes: true });
      return Object.fromEntries(
        entries
          .filter((entry) => entry.isDirectory())
          .map((entry) => [entry.name, !entry.name.includes('cmsis-v2') || existsSync(path.join(dir, entry.name, 'CMSIS_RTOS_V2', 'cmsis_os2.c'))]),
      );
    } catch {
      return {};
    }
  });

  ipcMain.handle('mg:lvgl-dirs', async (_event, payload: { version?: string }): Promise<LvglDirListResult> => {
    const version = String(payload?.version ?? '').replace(/^v/, '');
    if (!/^\d+\.\d+\.\d+$/.test(version)) {
      return { ok: false, dirs: [], error: 'LVGL 版本号无效' };
    }
    const source = path.join(middlewareDir, `lvgl-${version}`);
    if (!existsSync(source)) return { ok: false, dirs: [], error: `LVGL ${version} 未安装` };
    try {
      const entries = await readdir(source, { withFileTypes: true });
      const dirs: LvglDirListResult['dirs'] = [];
      const rootFiles: string[] = [];
      for (const entry of entries) {
        if (entry.name.startsWith('.')) continue;
        if (entry.isFile()) {
          rootFiles.push(entry.name);
          continue;
        }
        if (!entry.isDirectory()) continue;
        dirs.push({
          path: entry.name,
          sizeBytes: await lvglDirSize(path.join(source, entry.name)),
          required: LVGL_REQUIRED_DIRS.includes(entry.name),
          desc: lvglDirDesc(entry.name),
          ...(lvglDirTag(entry.name) ? { tag: lvglDirTag(entry.name)! } : {}),
        });
      }
      dirs.sort((a, b) => Number(b.required) - Number(a.required) || a.path.localeCompare(b.path));
      return { ok: true, dirs, source, rootFiles };
    } catch (error) {
      return { ok: false, dirs: [], error: error instanceof Error ? error.message : String(error) };
    }
  });

  ipcMain.handle('mg:download-middleware', async (event, payload: {item:{id:string}}) => {
    const result = await downloadMiddleware(payload.item.id, middlewareDir, progress => event.sender.send('mg:firmware-progress', progress));
    return result.ok ? {...result, info:await appInfo()} : result;
  });

  ipcMain.handle('mg:choose-package-dir', async () => {
    await mkdir(packageDir, { recursive: true });
    return packageDir;
  });

  ipcMain.handle('mg:open-external', async (_event, payload: { url: string }) => {
    if (!/^https?:\/\//i.test(payload.url)) throw new Error('只允许打开 HTTP/HTTPS 下载链接');
    await shell.openExternal(payload.url);
  });

  ipcMain.handle('mg:open-package-dir', async () => {
    await mkdir(packageDir, { recursive: true });
    const error = await shell.openPath(packageDir);
    return error || packageDir;
  });

  ipcMain.handle(
    'mg:download-pack',
    async (
      _event,
      payload: { pack: { id: string; url: string; version: string }; dir: string },
    ): Promise<InstallPackResult> => {
      const id = payload.pack.id.trim();
      if (!/^[a-z0-9-]+\.[a-z0-9-]+$/.test(id)) {
        return { ok: false, message: '器件包 ID 格式不正确' };
      }
      const dir = packageDir;
      try {
        await mkdir(dir, { recursive: true });
        await savePackageDir(dir);
        const zipName = `${id}-${payload.pack.version}.zip`;
        const zipPath = path.join(dir, zipName);
        if (payload.pack.url.startsWith('bundled://')) {
          const bundled = path.join(
            registryRoot,
            'downloads',
            path.basename(payload.pack.url.replace('bundled://', '')),
          );
          if (!existsSync(bundled)) {
            return { ok: false, message: `内置器件包不存在: ${bundled}` };
          }
          await copyFile(bundled, zipPath);
        } else {
          const response = await net.fetch(payload.pack.url);
          if (!response.ok) {
            return { ok: false, message: `下载失败: HTTP ${response.status}` };
          }
          await writeFile(zipPath, Buffer.from(await response.arrayBuffer()));
        }
        const extractDir = path.join(dir, `${id}-extract`);
        await rm(extractDir, { recursive: true, force: true });
        await mkdir(extractDir, { recursive: true });
        const quote = (value: string) => `'${value.replace(/'/g, "''")}'`;
        await execFileAsync('powershell.exe', [
          '-NoProfile',
          '-Command',
          `Expand-Archive -LiteralPath ${quote(zipPath)} -DestinationPath ${quote(extractDir)} -Force`,
        ]);
        const packRoot = await findPackJson(extractDir);
        if (!packRoot) {
          return { ok: false, message: '压缩包中没有找到 pack.json' };
        }
        const target = path.join(packsRoot, id);
        await rm(target, { recursive: true, force: true });
        await cp(packRoot, target, { recursive: true });
        await rm(extractDir, { recursive: true, force: true });
        return {
          ok: true,
          message: `已下载并安装 ${id}（${zipName} 保存在 ${dir}）`,
          info: await appInfo(),
        };
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : String(error) };
      }
    },
  );

  ipcMain.handle('mg:install-pack', async (_event, payload: { id: string }): Promise<InstallPackResult> => {
    const id = payload.id.trim();

    if (!/^[a-z0-9-]+\.[a-z0-9-]+$/.test(id)) {
      return { ok: false, message: '包 ID 格式应为 publisher.name，例如 mw.freertos' };
    }
    const source = path.join(registryRoot, id);
    if (!existsSync(source)) {
      return { ok: false, message: `本地仓库中未找到 ${id}（当前为演示仓库）` };
    }
    const target = path.join(packsRoot, id);
    if (existsSync(target)) {
      return { ok: false, message: `${id} 已安装` };
    }
    try {
      await cp(source, target, { recursive: true });
      return { ok: true, message: `已安装 ${id}`, info: await appInfo() };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) };
    }
  });

  ipcMain.handle('mg:open-path', async (_event, target: string) => {
    try {
      const { project, projectPath } = requireContext();
      const outDir = outputDirOf(project, projectPath);
      const resolved = path.resolve(String(target));
      if (!resolved.startsWith(path.resolve(outDir) + path.sep) && resolved !== path.resolve(outDir)) {
        return { ok: false, message: '只能打开当前工程输出目录内的文件' };
      }
      if (!existsSync(resolved)) return { ok: false, message: `文件不存在: ${resolved}` };
      const error = await shell.openPath(resolved);
      return { ok: !error, message: error || undefined };
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : String(error) };
    }
  });

  ipcMain.handle('mg:open-output', async () => {
    const { project, projectPath } = requireContext();
    const dir = outputDirOf(project, projectPath);
    await mkdir(dir, { recursive: true });
    await shell.openPath(dir);
  });

  ipcMain.handle('mg:choose-directory', async () => {
    const result = await dialog.showOpenDialog({
      title: '选择工程位置',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled) return null;
    return result.filePaths[0] ?? null;
  });

}

app.whenReady().then(async () => {
  registerProjectHandlers(ipcMain);
  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    app.quit();
    return;
  }
  app.on('second-instance', (_event, argv) => {
    const project = argv.find((item) => item.toLowerCase().endsWith('.mgproj'));
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
      if (project) mainWindow.webContents.send('mg:open-project', path.resolve(project));
    }
  });

  await loadPackageDirSetting();
  await createWindow();
  await showUpdateFallbackNotice();

  app.on('activate', async () => {
    if (BrowserWindow.getAllWindows().length === 0) await createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
