import {syncTimerPins} from '../app/shared/activation.ts'
import {routes,match as matchesPin} from '../app/shared/pinRoutes.ts'
import {initialPins,systemPages,systemChange} from './system.mjs'
import {attachMemory,memoryChange} from './memory.mjs'
import {ethChange,ethModel} from '../app/shared/eth.ts'
import {sdioChange,sdioModel} from '../app/shared/sdio.ts'
import {touchChange,touchModel} from '../app/shared/tsc.ts'
import {auxiliary} from '../src/core/f0aux.ts'
import {auxiliaryChange,auxiliaryModel} from './f0aux.mjs'
import {crcChange,crcModel} from './crc.mjs'
import {rtcActivation,rtcChange,rtcModel} from './rtc.mjs'
import {watchdogModel,watchdogChange} from './watchdog.mjs'
import {dacModel,dacChange} from './dac.mjs'
import {i2cModel,i2cChange} from './i2c.mjs'
import {busDma} from '../src/core/spi.ts'
import {spiModel,spiChange} from './spi.mjs'
import {adcGroup,timerDmaRequest} from '../src/core/routes.ts'
import {timerModel,timerChange} from './timer.mjs'
import {activateAdc,adcChange,adcModel} from './adc.mjs'
import {vectors,vectorChange} from './nvic.mjs'
import {canModel,canChange} from './can.mjs'
import {serialModel,serialChange} from './serial.mjs'
import {packageRequest} from './packages.mjs'
import {editor,toggle} from './middleware.mjs'
import {usbPages} from './usb.mjs'
import {layout} from './clock-layout.mjs'
import {drawing} from './drawing.mjs'
import {requests} from './host.mjs'
import {nativeHost,bindHost} from '../src/core/nativeHost.ts'
import {isDeepStrictEqual} from 'node:util'
import {registerProjectHandlers,runClockEdit} from '../app/electron/main.ts'
import {f4Clocks, f4Target} from "../src/solver/f4Profile.ts"
import {f0Branches,f0Target,f0Usb,f0Mul, f0Pre, f0Profile, f0Sys} from '../src/solver/f0Profile.ts'
import {f1Profile,f1Aux,f1Pre,f1Target} from '../src/solver/f1Profile.ts'
function clockProfile({project,clockOverrides:o,clock,rcc,peripherals,objectConfigs,pins}) {
  const active=id=>peripherals.find(p=>p.instance===id)?.active ?? (!!objectConfigs[id]?.mode && objectConfigs[id].mode!=='Disabled')
  const rtcSource=objectConfigs.RTC?.params?.clockSource??'lse'
  const has=signal=>pins.some(p=>p.candidates.includes(signal))
  const {family,deviceId}=project
  const f0=family==='STM32F0'
  const f1=family==='STM32F1'
  const sources=['HSI']
  if(rcc.hse!=='off')sources.push('HSE')
  if(f0&&f0Profile(deviceId).hsi48)sources.push('HSI48')
  const sys=f0?f0Sys(o):o.sysSource??'PLL'
  const profile=f1?f1Profile(deviceId):null
  const branches=clock.branches??(f0?f0Branches(deviceId,o,rcc,rtcSource,active)
    :f1?profile:f4Clocks(deviceId,o,rcc,clock.inputHz/clock.pllM,active,objectConfigs.SAI1?.params, objectConfigs.LTDC?.params))
  return {branches,rtcSource,lsePin:has('RCC_OSC32_IN'),usbSource:f0?f0Usb(o):null,
    sources,sys,sysChoices:['PLL',...sources],
    pre:f1?(clock.source==='HSE'?profile.pre:[]):f0&&(f0Profile(deviceId).prediv||clock.source==='HSE')?f0Pre:[],
    mul:f1?profile.mul:f0?f0Mul:[]}
}
// Resolve an exact HCLK before mutating the open project.
function targetPlan(state,hz) {
  const {project:{deviceId:id,family},clock:c,clockOverrides:o,rcc,clockLimits}=state
  const {branches:b,usbSource}=clockProfile(state)
  const source=rcc.hse==='off'&&c.source==='HSE'?'HSI':c.source
  const ext=c.hseHz
  const on=name=>state.peripherals.some(p=>p.instance===name&&p.active)||!!state.objectConfigs[name]?.mode
  if(!Number.isSafeInteger(hz)||hz<=0||hz>clockLimits.deviceMax)throw Error('HCLK 超出芯片范围')
  let plan
  if(family==='STM32F0'){
    plan=f0Target(id,source,ext,hz,b.usb&&usbSource==='pll')
  }else{
    const f1=family==='STM32F1'
    const usb=f1?b.usb&&(on('USB')||on('USB_OTG_FS')):b.usb
    if(f1){
      const use2=b.cl&&source==='HSE'&&o.prediv1Source==='PLL2'
      const feed=ext/(o.pll3Prediv2??Math.max(1,Math.ceil(ext/5e6)))*(o.pll2Mul??8)
      if(!use2||(feed>=40e6&&feed<=74e6))
        plan=f1Target(id,source,use2?feed:ext,hz,clockLimits.deviceMax,usb,c.ahbDiv)
      if(!plan&&b.cl&&source==='HSE'){
        search:for(const div of f1Pre){
          if(ext/div<3e6||ext/div>5e6)continue
          for(const n of f1Aux){
            const input=ext/div*n
            if(input<40e6||input>74e6)continue
            const candidate=f1Target(id,source,input,hz,clockLimits.deviceMax,usb)
            if(candidate){
              plan={...candidate,prediv1Source:'PLL2',pll3Prediv2:div,pll2Mul:n}
              break search
            }
          }
        }
      }
    }else plan=f4Target(id,source,ext,hz,usb,usb||b.rng||b.sdio)
    const hsi=f1?8e6:16e6
    if(!plan&&!usb&&(hz===hsi||hz===ext))
      plan={sysSource:hz===hsi?'HSI':'HSE',ahbDiv:1,apb1Div:1,apb2Div:1}
  }
  if(!plan||(plan.sysSource==='HSE'&&rcc.hse==='off'))
    throw Error('当前输入源和 USB 时钟约束下无法精确达到目标 HCLK，已保留原设置。')
  return {...o,...plan}
}
const handlers = new Map()
const allowed=new Set([
  'info','open-device','open-recent','refresh-state','remove-recent','assign','assign-many','undo-pin',
  'set-exti-line','set-label','set-pin-attrs','set-peripheral','set-peripheral-config','set-nvic','set-rcc','set-sys',
  'set-clock','set-hse-frequency','update-project','preview-files','generate','get-firmware-catalog',
  'get-installed-middleware','get-pack-catalog'
])
registerProjectHandlers({handle(name,fn){handlers.set(name,fn)}})
console.log = console.error
const input=requests(bindHost)
let diagram,usb,lockedHz=0
let history=[]
async function attachRoutes(state){
  const result=[]
  for(const port of state.peripherals){
    const id=port.instance
    if(!port.active){
      const linked=state.pins.filter(p=>matchesPin(id,p.signal)).map(p=>p.name)
      result.push({...port,route:{linked,missing:[],options:[]}})
      continue
    }
    const {linked,missing,options}=routes(state,id)
    const route={linked:linked.map(p=>p.name),missing,options:[]}
    const timer=/^TIM\d+$/.test(id)?new Map(linked.map(p=>[p.signal,p.name])):null
    if(!linked.length || missing.length || /^(ADC|DAC|TIM|TSC|COMP|FMC|FSMC|RTC)/.test(id)){
      for(const {p,x} of options){
        const busy=p.signal||(p.extiMode?'EXTI':'')
        let reason=''
        if(timer&&!busy&&(!nativeHost||process.env.HICODE_VERIFY_CORE==='1')){
          try{
            syncTimerPins(id,{...port.params},state.project.family==='STM32F1',timer,new Map(timer).set(x,p.name))
          }catch(error){reason=error.message}
        }
        route.options.push({pin:p.name,signal:x,busy,reason})
      }
    }
    if(timer&&nativeHost){
      const available=route.options.filter(o=>!o.busy)
      if(available.length){
        const reasons=await nativeHost('timer-pins',{id,params:port.params??{},f1:state.project.family==='STM32F1',
          before:Object.fromEntries(timer),options:available.map(({pin,signal})=>({pin,signal}))})
        available.forEach((o,i)=>{
          if(process.env.HICODE_VERIFY_CORE==='1'&&reasons[i]!==o.reason)
            throw Error('Timer mismatch '+JSON.stringify([state.project.deviceId,o,reasons[i]]))
          o.reason=reasons[i]
        })
      }
    }
    result.push({...port,route})
  }
  return result
}
async function linkedClock(state){
  if(!nativeHost)return clockProfile(state)
  const {project,clockOverrides:o,clock,rcc,objectConfigs:c,pins,peripherals}=state
  const rtcSource=c.RTC?.params?.clockSource??'lse'
  const result=await nativeHost('clock-profile',{id:project.deviceId,o,rcc,source:clock.source,
    branches:clock.branches,rtcSource,rtc:rtcSource,lsePin:pins.some(p=>p.candidates.includes('RCC_OSC32_IN')),
    input:clock.inputHz/clock.pllM,active:peripherals.filter(p=>p.active).map(p=>p.instance),
    sai:c.SAI1?.params,display:c.LTDC?.params})
  if(process.env.HICODE_VERIFY_CORE==='1'&&!isDeepStrictEqual(result,JSON.parse(JSON.stringify(clockProfile(state)))))
    throw Error('Clock profile mismatch '+project.deviceId+' '+JSON.stringify([result,clockProfile(state)]))
  return result
}
async function vectorsFor(state,edit){
  const original=()=>edit?vectorChange(state,edit):vectors(state)
  if(!nativeHost)return original()
  const {project,nvic,sys,pins,peripherals}=state
  const result=await nativeHost('nvic',{
    project:{family:project.family,deviceId:project.deviceId},rtos:project.middlewareConfig?.freertos?.enabled,
    nvic,sys:{systick:sys.systick},edit,pins:pins.filter(p=>p.extiMode==='interrupt'),
    peripherals:peripherals.filter(p=>p.active).map(({instance,irqs,dma,params})=>({instance,irqs,dma,params:instance==='RTC'?params:undefined}))
  })
  if(process.env.HICODE_VERIFY_CORE==='1'){
    const expected=JSON.parse(JSON.stringify(original()))
    if(!isDeepStrictEqual(result,expected)){
      const j=result.findIndex((v,i)=>!isDeepStrictEqual(v,expected[i]))
      throw Error('NVIC mismatch '+project.deviceId+' '+JSON.stringify([result[j],expected[j]]))
    }
  }
  return result
}
const directoryCache=new Map()
let lastPackageKey
async function serve(){
  for await (const line of input){
    let reply
    try{
      let {action,payload}=JSON.parse(line)
      if(process.env.HICODE_VERIFY_CORE==='1'&&action==='activation-fixtures'){
        const {fixtures}=await import('./activation-fixtures.mjs')
        const result=fixtures(await handlers.get('mg:refresh-state')({}))
        process.stdout.write(JSON.stringify({result})+'\n')
        continue
      }
      const clockEdit=['clock-change','target-hclk','set-clock','set-hse-frequency','set-rcc','clock-undo'].includes(action)
      if(action==='clock-lock'){
        const state=await handlers.get('mg:refresh-state')({})
        lockedHz=payload.enabled?state.clock.hclk:0
        action='clock-layout'
      }
      if(!clockEdit&&!['open-recent','clock-layout','refresh-state','info','preview-files'].includes(action)){
        lockedHz=0
        history=[]
      }
      if(action==='assign-route'){
        const {instance,pin,signal}=payload
        // Revalidate on the live project before invoking the manual pin assignment handler.
        const state=await handlers.get('mg:refresh-state')({})
        const port=state.peripherals.find(p=>p.instance===instance)
        const valid=port?.active && routes(state,instance).options.some(({p,x})=>
          p.name===pin && x===signal && !p.signal && !p.extiMode)
        if(!valid)throw Error('候选引脚不可用或已占用，请重新选择')
        payload={pin,signal}
        action='assign'
      }
      if(action==='packages'||action==='package-change'){
        const progress=value=>process.stdout.write(JSON.stringify({progress:value})+'\n')
        const result=await packageRequest(handlers,action==='package-change'?payload:null,progress)
        directoryCache.clear()
        process.stdout.write(JSON.stringify({result})+'\n')
        continue
      }
      let middlewareId
      if(action==='middleware-edit'||action==='middleware-toggle'||action==='middleware-pages'){
        const {id,key,value}=payload
        if(!['FreeRTOS','LVGL'].includes(id))throw Error('不支持的中间件')
        const state=await handlers.get('mg:refresh-state')({})
        const installed=await handlers.get('mg:get-installed-middleware')({})
        const version=state.project.middlewareConfig.lvgl.version
        if(id==='LVGL'&&action!=='middleware-toggle'&&!directoryCache.has(version)){
          const info=await handlers.get('mg:lvgl-dirs')({},{version})
          if(info.ok)directoryCache.set(version,info.dirs)
        }
        if(action==='middleware-pages'){
          process.stdout.write(JSON.stringify({result:editor(state,id,installed,directoryCache.get(version)).pages})+'\n')
          continue
        }
        const middleware=action==='middleware-toggle'?toggle(state,id,value,installed):editor(state,id,installed,directoryCache.get(version)).change(key,value)
        middlewareId=id
        payload={middleware}
        action='update-project'
      }
      if(action==='system-change'){
        const state=await handlers.get('mg:refresh-state')({})
        ;[action,payload]=systemChange(state,payload)
      }
      if(action==='dac-change'){
        payload=dacChange(await handlers.get('mg:refresh-state')({}),payload)
        action='set-peripheral'
      }
      if(action==='i2c-change'){
        payload=i2cChange(await handlers.get('mg:refresh-state')({}),payload)
        action='set-peripheral'
      }
      if(action==='spi-change'){
        payload=spiChange(await handlers.get('mg:refresh-state')({}),payload)
        action='set-peripheral'
      }
      if(action==='timer-change'){
        payload=timerChange(await handlers.get('mg:refresh-state')({}),payload)
        action='set-peripheral'
      }
      if(action==='adc-change'||(action==='set-peripheral'&&/^ADC\d*$/.test(payload.instance)&&payload.mode==='Enabled')){
        const state=await handlers.get('mg:refresh-state')({})
        if(action==='adc-change')payload=adcChange(state,payload)
        payload=activateAdc(state,payload)
        action='set-peripheral'
      }
      if(action==='memory-change'){
        payload=memoryChange(await handlers.get('mg:refresh-state')({}),payload)
        action='set-peripheral'
      }
      if(action==='eth-change'){
        payload=ethChange(await handlers.get('mg:refresh-state')({}),payload)
        action='set-peripheral'
      }
      if(action==='sdio-change'){
        payload=sdioChange(await handlers.get('mg:refresh-state')({}),payload)
        action='set-peripheral'
      }
      if(action==='tsc-change'){
        payload=touchChange(await handlers.get('mg:refresh-state')({}),payload)
        action='set-peripheral'
      }
      if(action==='aux-change'){
        payload=auxiliaryChange(await handlers.get('mg:refresh-state')({}),payload)
        action='set-peripheral'
      }
      if(action==='crc-change'){
        payload=crcChange(await handlers.get('mg:refresh-state')({}),payload)
        action='set-peripheral'
      }
      if(action==='watchdog-change'){
        const state=await handlers.get('mg:refresh-state')({})
        ;({action,payload}=watchdogChange(state,payload))
      }
      if(action==='nvic-change'){
        const state=await handlers.get('mg:refresh-state')({})
        const edits=await vectorsFor(state,payload)
        for(const edit of edits.slice(0,-1))await handlers.get('mg:'+edit.action)({},edit.payload)
        ;({action,payload}=edits.at(-1))
      }
      if(action==='serial-change'||action==='can-change'){
        const state=await handlers.get('mg:refresh-state')({})
        ;({action,payload}=(action==='can-change'?canChange:serialChange)(state,payload))
      }
      if(action==='usb-edit'){
        const {id,key,value}=payload
        const patch=usb?.[id]?.change(key,value)
        if(!patch)throw Error('USB 参数无效，请检查格式、范围和当前模式')
        payload={instance:id,mode:'Enabled',params:patch}
        action='set-peripheral'
      }
      if(action==='clock-layout'){
        const state=await handlers.get('mg:refresh-state')({})
        diagram=layout(state)
        process.stdout.write(JSON.stringify({result:{...diagram.model,lockedHz,undoCount:history.length}})+'\n')
        continue
      }
      if(action==='clock-change'){
        if(!diagram)throw Error('时钟配置已更改，请重新载入时钟树')
        ;({action,payload}=diagram.change(payload.index,payload.value))
      }
      if(action==='target-hclk'){
        const state=await handlers.get('mg:refresh-state')({})
        if(nativeHost){
          const {project:{deviceId:id,family},clock:c,clockOverrides:overrides,rcc,clockLimits}=state
          const {branches:b,usbSource}=await linkedClock(state)
          const on=name=>state.peripherals.some(p=>p.instance===name&&p.active)||!!state.objectConfigs[name]?.mode
          const usb=!!b.usb&&(family==='STM32F0'?usbSource==='pll':family==='STM32F1'?(on('USB')||on('USB_OTG_FS')):true)
          const hseOff=rcc.hse==='off'
          const source=hseOff&&c.source==='HSE'?'HSI':c.source
          const args={id,family,hz:payload.hz,max:clockLimits.deviceMax,ext:c.hseHz,source,hseOff,usb,
            current:c.ahbDiv,overrides,limit48:!!(b.rng||b.sdio)}
          const plan={...overrides,...await nativeHost('pll',args)}
          if(process.env.HICODE_VERIFY_CORE==='1'&&!isDeepStrictEqual(plan,targetPlan(state,payload.hz)))
            throw Error('Rust PLL mismatch '+id+' '+JSON.stringify(plan))
          payload=plan
        }else payload=targetPlan(state,payload.hz)
        action='set-clock'
      }
      if(action==='rtc-change'||(action==='set-peripheral'&&payload.instance==='RTC'&&payload.mode&&payload.mode!=='Disabled')){
        const state=await handlers.get('mg:refresh-state')({})
        if(action==='rtc-change')({action,payload}=rtcChange(state,payload))
        rtcActivation(state,payload)
      }
      const undo=action==='clock-undo'
      if(undo){
        if(!history.length)throw Error('没有可撤销的时钟修改')
        action='refresh-state'
      }
      const fn=handlers.get('mg:'+action)
      if(!allowed.has(action)||!fn)throw new Error('Unsupported command: '+action)
      if(action==='set-peripheral' && /^DAC1?$/.test(payload.instance))payload.routeDacChannels=true
      if(action==='set-peripheral' && /^TIM\d+$/.test(payload.instance))payload.routeTimerChannels=true
      const invoke=()=>fn({sender:{send(){}}},payload)
      let result
      if(clockEdit){
        const {state,before}=await runClockEdit(undo?history.at(-1):invoke,lockedHz)
        result=state
        if(undo)history.pop()
        else history=[...history.slice(-19),before]
      }else result=await invoke()
      if(action==='open-device'&&payload.initializePins){
        const entries=initialPins(result)
        if(entries.length)result=await handlers.get('mg:assign-many')({},{entries})
      }
      const fr=payload?.middleware?.freertos
      if(middlewareId==='FreeRTOS'&&fr.enabled&&result.sys?.systick?.enabled){
        result=await handlers.get('mg:set-sys')({}, {systick:{...result.sys.systick,enabled:false,delay:false,interrupt:false}})
      }
      if(result?.project?.deviceId && result.clock){
        result.nativeClock=await linkedClock(result)
        result.nativeVectors=await vectorsFor(result)
        for(const p of result.peripherals)attachMemory(result,p)
        for(const p of result.peripherals)if(p.active&&p.instance==='ETH')p.eth=ethModel(result,p)
        for(const p of result.peripherals)if(p.active&&p.instance==='SDIO')p.sdio=sdioModel(result,p)
        for(const p of result.peripherals)if(p.active&&p.kind==='tsc')p.touch=touchModel(result,p)
        for(const p of result.peripherals)if(p.active&&auxiliary.test(p.instance))p.auxiliary=auxiliaryModel(result,p)
        for(const p of result.peripherals)if(p.instance==='CRC'&&p.active)p.crc=crcModel(result,p)
        for(const p of result.peripherals)if(p.instance==='RTC'&&p.active)p.rtc=rtcModel(result,p)
        for(const p of result.peripherals)if(['IWDG','WWDG'].includes(p.instance)&&p.active)p.watchdog=watchdogModel(result,p)
        for(const p of result.peripherals)if(p.kind==='dac'&&p.active)p.dac=dacModel(result,p)
        for(const p of result.peripherals)if(p.kind==='i2c'&&p.active)p.i2c=i2cModel(result,p)
        for(const p of result.peripherals)if(['spi','i2s'].includes(p.kind)&&p.active){
          p.spi=spiModel(result,p)
          p.busDma=busDma(p.instance,p.params)
        }
        for(const p of result.peripherals)if(p.kind==='tim'&&p.active){
          if(p.dma)p.dma=p.dma.map(d=>({...d,request:timerDmaRequest(d.request,p.params)}))
          p.timer=timerModel(result,p)
        }
        for(const p of result.peripherals)if(p.kind==='adc'&&p.active){
          p.adc=adcModel(result,p)
          const group=adcGroup(p.params)
          if(group.width&&group.members.includes(p.instance))
            p.busDma={width:group.width,blocked:p.instance!=='ADC1'}
        }
        for(const p of result.peripherals)if(p.kind==='serial'&&p.active)p.serial=serialModel(result,p)
        for(const p of result.peripherals)if(p.kind==='can'&&p.active)p.can=canModel(result,p)
        usb=usbPages(result)
        result.nativeUsb=Object.fromEntries(Object.entries(usb).map(([id,u])=>[id,u.pages]))
        result={...result,peripherals:systemPages(result)}
        result.peripherals=await attachRoutes(result)
        diagram=null
      }
      if(result?.project?.deviceId && result.packagePins && process.env.HICODE_GPUI_ART==='1'){
        // The GPUI client retains the previous image until an updated SVG is available.
        const {deviceId,deviceName,packageName,family}=result.project
        const key=JSON.stringify([deviceId,deviceName,packageName,family,result.packagePins,
          result.pins.map(p=>[p.name,p.index,p.signal,p.extiMode,p.label])])
        if(key!==lastPackageKey || action==='open-device' || action==='open-recent'){
          result.packageArt=drawing(result)
          lastPackageKey=key
        }
      }
      if(action==='open-recent'){lockedHz=0;history=[]}
      reply={result}
    }catch(e){reply={error:String(e.message||e)}}
    process.stdout.write(JSON.stringify(reply)+'\n')
  }
}
serve()

