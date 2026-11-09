import { launchElectron } from './launch-electron.mjs';

const out = process.argv[2] ?? 'app/shots/start.png';
const flow = process.argv[3] ?? 'start';
const theme = process.argv[4] ?? '';
const child = launchElectron({
  MGCODE_SHOT: out,
  MGCODE_SHOT_FLOW: flow,
  ...(theme ? { MGCODE_SHOT_THEME: theme } : {}),
});
child.on('exit', (code) => process.exit(code ?? 0));
