import { build } from 'esbuild';

const common = {
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node20',
  sourcemap: false,
  logLevel: 'info',
  logOverride: { 'empty-import-meta': 'silent' },
};

await build({
  ...common,
  entryPoints: ['app/electron/main.ts'],
  outfile: 'app/dist-electron/main.cjs',
  external: ['electron'],
  packages: 'external',
  banner: {
    js: "const path = require('path'); process.env.MGCODE_ROOT = process.env.MGCODE_ROOT || path.resolve(__dirname, '../..');",
  },
});

await build({
  ...common,
  entryPoints: ['app/electron/preload.ts'],
  outfile: 'app/dist-electron/preload.cjs',
  external: ['electron'],
});
