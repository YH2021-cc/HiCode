// Transitional engine: run the same project handlers without starting Chromium.
import {build} from 'esbuild'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
const root=fileURLToPath(new URL('../',import.meta.url))
// The shared TSX files also export browser wrappers. Fail if a live hook reaches GPUI.
const staticViews={name:'static-views',setup(b){
  b.onResolve({filter:/^react$/},()=>({path:'react',external:true,sideEffects:false}))
}}
const nodes={'react/jsx-runtime':path.join(root,'native/svg.mjs')}
const options={metafile:true,
  absWorkingDir:root,jsx:'automatic',define:{'process.env.NODE_ENV':JSON.stringify('production')},platform:'node',format:'cjs',target:'node20',bundle:true,
  logOverride:{'empty-import-meta':'silent'},
  entryPoints:['native/service.mjs'], outfile:'native/target/engine.cjs',
  loader:{'.css':'empty'},
  plugins:[staticViews,{name:'native-clock-canvas',setup(b){
    b.onResolve({filter:/^\.\/(PropertyPanel|Dropdown|GpioSettingsTable|RouteTab)$/},args=>/(F1UsbSettings|FsmcSection|SdramSection|DcmiPanel|SysTickConfig)\.tsx$/.test(args.importer)?{path:args.path,namespace:'usb-element'}:undefined)
    b.onLoad({filter:/.*/,namespace:'usb-element'},args=>({contents:args.path==='./RouteTab'?'export const RouteTab="RouteTab"':'export default '+JSON.stringify(args.path.slice(2))}))
    b.onResolve({filter:/^\.\/ClockDiagram$/},()=>({path:path.join(root,'native/scene.mjs')}))
  }}],
  alias:{...nodes,electron:path.join(root,'native/platform.mjs')},
  banner:{js:"process.env.MGCODE_ROOT = require('path').resolve(__dirname,'../..');"}
}
const result=await build(options)

const {writeFile}=await import('node:fs/promises')
const {createRequire}=await import('node:module')
// Keep the legacy renderer only in the development bundle used for differential tests.
const portable=await build({...options,
  outfile:'native/target/engine-portable.cjs',
  define:{...options.define,__HICODE_NATIVE_TEMPLATES__:'true','process.env.HICODE_VERIFY_CORE':'"0"'},
  plugins:[...options.plugins,{name:'rust-templates',setup(b){
    b.onResolve({filter:/^nunjucks$/},()=>({path:createRequire(import.meta.url).resolve('nunjucks'),sideEffects:false}))
  }}]
})
const art=await build({metafile:true,absWorkingDir:root,platform:'node',format:'cjs',bundle:true,plugins:[staticViews],alias:nodes,jsx:'automatic',define:{'process.env.NODE_ENV':JSON.stringify('production')},
  entryPoints:['native/drawing.mjs'],outfile:'native/target/art.cjs'})
const {drawing}=createRequire(import.meta.url)('./target/art.cjs')
await writeFile(path.join(root,'native/target/mini.svg'),drawing())

for(const bundle of [result,art,portable]){
  for(const output of Object.values(bundle.metafile.outputs)){
    for(const [name,input] of Object.entries(output.inputs)){
      if(!input.bytesInOutput)continue
      if(/node_modules\/(react|react-dom|electron)\//.test(name) ||
         (bundle===portable && name.includes('node_modules/nunjucks/')))throw Error('Unexpected runtime dependency '+name)
    }
  }
  for(const output of Object.values(bundle.metafile.outputs)){
    for(const dep of output.imports){
      if(/^(react|react-dom|electron)(\/|$)/.test(dep.path))throw Error('Unexpected import '+dep.path)
    }
  }
}
