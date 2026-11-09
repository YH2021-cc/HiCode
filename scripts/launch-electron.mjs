import { spawn } from 'node:child_process';
import electronPath from 'electron';

/** 当前环境可能带 ELECTRON_RUN_AS_NODE=1（由宿主设置），启动 Electron 前必须移除 */
export function launchElectron(extraEnv = {}) {
  const env = { ...process.env, ...extraEnv };
  delete env.ELECTRON_RUN_AS_NODE;
  return spawn(electronPath, ['.'], { stdio: 'inherit', env });
}
