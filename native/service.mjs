import {createInterface} from 'node:readline'
import {registerProjectHandlers} from '../app/electron/main.ts'
const handlers = new Map()
const allowed=new Set([
  'info','open-device','open-recent','refresh-state','remove-recent','assign','assign-many','undo-pin',
  'set-label','set-pin-config','set-peripheral','set-peripheral-config','set-nvic','set-rcc','set-sys',
  'set-clock','set-hse-frequency','update-project','preview-files','generate','get-firmware-catalog',
  'get-installed-middleware','get-pack-catalog','set-middleware'
])
registerProjectHandlers({handle(name,fn){handlers.set(name,fn)}})
console.log = console.error
const input=createInterface({input:process.stdin,crlfDelay:Infinity})
async function serve(){
  for await (const line of input){
    let reply
    try{
      const {action,payload}=JSON.parse(line)
      const fn=handlers.get('mg:'+action)
      if(!allowed.has(action)||!fn)throw new Error('Unsupported command: '+action)
      const result=await fn({sender:{send(){}}},payload)
      reply={result}
    }catch(e){reply={error:String(e.message||e)}}
    process.stdout.write(JSON.stringify(reply)+'\n')
  }
}
serve()
