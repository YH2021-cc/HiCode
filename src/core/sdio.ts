import type { PeripheralConfig, ProjectFile } from './types.js';

export const sdioModes = ['SD 1 bit', 'SD 4 bits Wide bus', 'MMC 1 bit', 'MMC 4 bits Wide bus', 'MMC 8 bits Wide bus'];

export function sdioSettings(cfg: PeripheralConfig) {
  const p = cfg.params ?? {};
  const legacy = String(p.busWidth);
  const mode = sdioModes.includes(cfg.mode) ? cfg.mode :
    legacy === '8' ? 'MMC 8 bits Wide bus' : legacy === '1' ? 'SD 1 bit' : 'SD 4 bits Wide bus';
  const busWidth = mode.includes('8') ? '8' : mode.includes('4') ? '4' : '1';
  const div = Number(p.clockDiv);
  return { mode, busWidth, clockDiv: Number.isInteger(div) ? Math.max(0,Math.min(255,div)) : 0,
    clockEdge: p.clockEdge === 'falling' ? 'falling' : 'rising',
    clockBypass: !!p.clockBypass, clockPowerSave: !!p.clockPowerSave, flowControl: !!p.flowControl };
}

export function sdioSignals(width: string) {
  return ['SDIO_CK', 'SDIO_CMD', ...Array.from({length:Number(width)}, (_,i) => 'SDIO_D'+i)];
}

// Keep the identification clock below 400 kHz, even for a multiple of 400 kHz.
export function sdioClocks(input: number, p: ReturnType<typeof sdioSettings>) {
  const initDiv = Math.max(0,Math.min(255, Math.floor(input / 400000) - 1));
  return { input, initDiv, identification: input/(initDiv+2), transfer: input/(p.clockBypass?1:p.clockDiv+2) };
}

export function checkSdioEdit(project: ProjectFile, before: ProjectFile['pins']) {
  const cfg = project.peripherals?.SDIO;
  if (!cfg?.mode || cfg.mode === 'Disabled') return;
  const needed = sdioSignals(sdioSettings(cfg).busWidth);
  const signals = (pins: ProjectFile['pins']) => Object.values(pins??{}).map(p=>p.signal).filter(s=>s.startsWith('SDIO_'));
  const old = signals(before), next = signals(project.pins);
  for (const s of needed) if (old.includes(s) && !next.includes(s))
    throw Error(s+' 正由 SDIO 使用，请先更改总线宽度或关闭 SDIO');
  for (const s of next) if (!needed.includes(s) && !old.includes(s))
    throw Error('当前 SDIO 模式不使用 '+s+'，请先在参数页切换模式');
}
