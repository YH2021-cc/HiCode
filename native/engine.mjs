// Transitional engine: run the same project handlers without starting Chromium.
import {build} from 'esbuild'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
const root=fileURLToPath(new URL('../',import.meta.url))
await build({
  absWorkingDir:root,jsx:'automatic',define:{'process.env.NODE_ENV':JSON.stringify('production')},platform:'node',format:'cjs',target:'node20',bundle:true,
  logOverride:{'empty-import-meta':'silent'},
  entryPoints:['native/service.mjs'], outfile:'native/target/engine.cjs',
  loader:{'.css':'empty'},
  plugins:[{name:'native-clock-canvas',setup(b){
    b.onResolve({filter:/^\.\/(PropertyPanel|Dropdown|GpioSettingsTable|RouteTab)$/},args=>/(F1UsbSettings|FsmcSection|SdramSection|DcmiPanel|SysTickConfig)\.tsx$/.test(args.importer)?{path:args.path,namespace:'usb-element'}:undefined)
    b.onLoad({filter:/.*/,namespace:'usb-element'},args=>({contents:args.path==='./RouteTab'?'export const RouteTab="RouteTab"':'export default '+JSON.stringify(args.path.slice(2))}))
    b.onResolve({filter:/^\.\/F4ClockView$/},()=>({path:path.join(root,'native/scene.mjs')}))
  }}],
  alias:{electron:path.join(root,'native/platform.mjs')},
  banner:{js:"process.env.MGCODE_ROOT = require('path').resolve(__dirname,'../..');"}
})

await build({absWorkingDir:root,platform:'node',format:'cjs',bundle:true,target:'node20',
  entryPoints:['native/update.mjs'],outfile:'native/target/update.cjs'})
const {writeFile}=await import('node:fs/promises')
const {createRequire}=await import('node:module')
await build({absWorkingDir:root,platform:'node',format:'cjs',bundle:true,jsx:'automatic',define:{'process.env.NODE_ENV':JSON.stringify('production')},
  entryPoints:['native/drawing.mjs'],outfile:'native/target/art.cjs'})
const {drawing}=createRequire(import.meta.url)('./target/art.cjs')
await writeFile(path.join(root,'native/target/mini.svg'),drawing())
