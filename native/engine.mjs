// Transitional engine: run the same project handlers without starting Chromium.
import {build} from 'esbuild'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
const root=fileURLToPath(new URL('../',import.meta.url))
await build({
  absWorkingDir:root,platform:'node',format:'cjs',target:'node20',bundle:true,
  logOverride:{'empty-import-meta':'silent'},
  entryPoints:['native/service.mjs'], outfile:'native/target/engine.cjs',
  alias:{electron:path.join(root,'native/platform.mjs')},
  banner:{js:"process.env.MGCODE_ROOT = require('path').resolve(__dirname,'../..');"}
})
