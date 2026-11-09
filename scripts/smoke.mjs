import { spawn } from 'node:child_process';
import { mkdir, rm } from 'node:fs/promises';
import electronPath from 'electron';

// 在隔离目录中运行 GUI 冒烟测试，避免污染示例工程
await rm('.smoke', { recursive: true, force: true });
await mkdir('.smoke/workspace', { recursive: true });

const env = {
  ...process.env,
  MGCODE_WORKSPACE: '.smoke/workspace',
  MGCODE_SMOKE: '1',
};
delete env.ELECTRON_RUN_AS_NODE;

const child = spawn(electronPath, ['.'], { stdio: 'inherit', env });
child.on('exit', (code) => process.exit(code ?? 0));
