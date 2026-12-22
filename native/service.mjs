import {createInterface} from 'node:readline'
import {registerProjectHandlers} from '../app/electron/main.ts'
import {f0Mul, f0Pre, f0Profile, f0Sys} from '../src/solver/f0Profile.ts'
import {f1Profile} from '../src/solver/f1Profile.ts'
function clockProfile({project,clockOverrides:o,clock,rcc}) {
  const {family,deviceId}=project
  const f0=family==='STM32F0'
  const f1=family==='STM32F1'
  const sources=['HSI']
  if(rcc.hse!=='off')sources.push('HSE')
  if(f0&&f0Profile(deviceId).hsi48)sources.push('HSI48')
  const sys=f0?f0Sys(o):o.sysSource??'PLL'
  const profile=f1?f1Profile(deviceId):null
  return {sources,sys,sysChoices:['PLL',...sources],
    pre:f1?(clock.source==='HSE'?profile.pre:[]):f0&&(f0Profile(deviceId).prediv||clock.source==='HSE')?f0Pre:[],
    mul:f1?profile.mul:f0?f0Mul:[]}
}
const handlers = new Map()
const allowed=new Set([
  'info','open-device','open-recent','refresh-state','remove-recent','assign','assign-many','undo-pin',
  'set-label','set-pin-attrs','set-peripheral','set-peripheral-config','set-nvic','set-rcc','set-sys',
  'set-clock','set-hse-frequency','update-project','preview-files','generate','get-firmware-catalog',
  'get-installed-middleware','get-pack-catalog'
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
      if(action==='set-peripheral' && /^TIM\d+$/.test(payload.instance))payload.routeTimerChannels=true
      const result=await fn({sender:{send(){}}},payload)
      if(result?.project?.deviceId && result.clock)result.nativeClock=clockProfile(result)
      reply={result}
    }catch(e){reply={error:String(e.message||e)}}
    process.stdout.write(JSON.stringify(reply)+'\n')
  }
}
serve()

