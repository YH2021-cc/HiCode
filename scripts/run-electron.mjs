import { launchElectron } from './launch-electron.mjs';

const child = launchElectron();
child.on('exit', (code) => process.exit(code ?? 0));
