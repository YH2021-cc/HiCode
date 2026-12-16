import { launchElectron } from './launch-electron.mjs';

const out = process.argv[2] ?? 'app/shots/start.png';
const flow = process.argv[3] ?? 'start';
const child = launchElectron({
  MGCODE_SHOT: out,
  MGCODE_SHOT_FLOW: flow,
});
child.on('exit', (code) => process.exit(code ?? 0));
