// Check only disposable projects under a private workspace.
import {build} from 'esbuild'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {createInterface} from 'node:readline'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'

const timersOnly=process.argv.includes('--timers')
let helpers
if(timersOnly){
  const bundle=await build({stdin:{contents:`export {syncTimerPins} from './app/shared/activation.ts'
    export {timerModel} from './native/timer.mjs'`,resolveDir:process.cwd()},bundle:true,write:false,platform:'node',format:'esm'})
  helpers=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
}
let timerCount=0,pads=0
const runCounts={}
function verifyTimerPads(state){
  for(const port of state.peripherals.filter(p=>/^TIM\d+$/.test(p.instance))){
    timerCount++
    const id=port.instance,model=helpers.timerModel(state,port)
    for(const pin of state.pins)for(const signal of pin.candidates){
      if(!signal.startsWith(id+'_'))continue
      const suffix=signal.slice(id.length+1)
      const ch=/^CH([1-4])(N?)$/.exec(suffix)
      if(!ch&&!['ETR','BKIN'].includes(suffix))continue
      const params={},before=new Map(),after=new Map([[signal,pin.name]])
      if(ch?.[2]){
        const main=signal.slice(0,-1)
        const candidates=state.pins.filter(p=>p.candidates.includes(main))
        if(!candidates.length)continue
        const partner=candidates.find(p=>state.project.family!=='STM32F1'||id!=='TIM1'||p.name===(pin.name.startsWith('PE')?'PE'+(7+2*Number(ch[1])):'PA'+(7+Number(ch[1]))))
        if(!partner)continue
        before.set(main,partner.name)
        after.set(main,partner.name)
        params['ch'+ch[1]+'Mode']='pwm'
      }
      helpers.syncTimerPins(id,params,state.project.family==='STM32F1',before,after)
      const label=signal+' '+pin.name
      if(ch){
        assert.ok(model.channels.some(c=>c.n===Number(ch[1])),label)
        assert.equal(params['ch'+ch[1]+'Mode'],'pwm',label)
        if(ch[2])assert.equal(params['ch'+ch[1]+'Complementary'],true,label)
      }else if(suffix==='BKIN'){
        assert.ok(model.extra.some(f=>f.key==='breakEnable'),label)
        assert.equal(params.breakEnable,true,label)
      }else{
        assert.ok(model.base.find(f=>f.key==='clockSource').options.some(o=>o.value==='etr'),label)
        assert.equal(params.clockSource,'etr',label)
      }
      pads++
    }
  }
}
async function timerPins(call,state){
  verifyTimerPads(state)
  const ids=state.peripherals.map(p=>p.instance)
  const instance=['TIM1','TIM3','TIM2','TIM4','TIM8','TIM14'].find(id=>ids.includes(id)&&state.pins.some(p=>p.candidates.includes(id+'_CH1')&&!p.signal&&!p.extiMode))
  assert.ok(instance,'no available timer with CH1')
  runCounts[instance]=(runCounts[instance]??0)+1
  const port=s=>s.peripherals.find(p=>p.instance===instance)
  const edit=(key,value)=>call('timer-change',{instance,key,value})
  const option=(s,key)=>port(s).route.options.find(o=>o.signal===instance+'_'+key&&!o.busy&&!o.reason)
  const select=o=>call('assign-route',{instance,pin:o.pin,signal:o.signal})
  const start=await call('set-peripheral',{instance,mode:'Enabled'})
  const first=option(start,'CH1')
  assert.ok(first)
  const premature=port(start).route.options.find(o=>o.signal===instance+'_CH1N'&&!o.busy)
  if(premature){
    assert.ok(premature.reason)
    await assert.rejects(select(premature),/请先配置/)
  }
  let live=await select(first)
  assert.equal(port(live).params.ch1Mode,'pwm')
  const checks=[['CH1N','ch1Complementary',true,'TIM_OutputNState_Enable'],
    ['BKIN','breakEnable',true,'TIM_Break_Enable'],['ETR','clockSource','etr','TIM_ETRClockMode2Config('+instance+',']]
  const tokens=['TIM_OC1Init('+instance+',']
  for(const [signal,key,value,token] of checks){
    const next=option(live,signal)
    if(!next){
      assert.ok(!port(live).route.options.some(o=>o.signal===instance+'_'+signal&&!o.busy),signal+' missing')
      continue
    }
    live=await select(next)
    assert.equal(port(live).params[key],value)
    tokens.push(token)
  }
  const result=await call('preview-files')
  assert.ok(result.ok,result.error)
  const text=result.files.filter(f=>/stl_tim(?:_TIM\d+)?\.c$/i.test(f.path)).map(f=>f.content).join('\n')
  for(const token of tokens)assert.ok(text.includes(token),token)
  for(let n=0;n<tokens.length;n++)live=await call('undo-pin')
  assert.deepEqual(port(live).route.linked,[])
  const capture=await edit('ch1Mode','Input Capture')
  const pin=capture.pins.find(p=>p.signal===instance+'_CH1').name
  await call('assign',{pin,signal:null})
  const restored=await call('undo-pin')
  assert.equal(port(restored).params.ch1Mode,'input')
  assert.ok(port(restored).route.linked.includes(pin))
  await call('set-peripheral',{instance,mode:null})
}

async function check(index){
  const root=await mkdtemp(join(tmpdir(),'hicode-project-'))
  const engine=spawn(process.execPath,['native/target/engine.cjs'],{
    env:{...process.env,MGCODE_WORKSPACE:root},stdio:['pipe','pipe','inherit'],windowsHide:true
  })
  const done=once(engine,'exit')
  const lines=createInterface({input:engine.stdout})[Symbol.asyncIterator]()
  async function call(action,payload){
    engine.stdin.write(JSON.stringify({action,payload})+'\n')
    const result=JSON.parse((await lines.next()).value)
    if(result.error)throw Error(result.error)
    return result.result
  }
  const counts={}
  try{
    const {devices}=await call('info')
    const quick=process.argv.includes('--quick')
    const chips=devices.filter(d=>!quick||/STM32F(072CBTx|103C8Tx|407ZGTx)$/.test(d.id))
    for(const d of chips.filter((_,i)=>i%3===index)){
      try{
        const state=await call('open-device',{deviceId:d.id,packId:d.packId,initializePins:true})
        if(process.argv.includes('--timers')){
          await timerPins(call,state)
          counts[d.family]=(counts[d.family]??0)+1
          continue
        }
        const path=state.project.path
        const initial=await readFile(path)
        const locked=await call('clock-lock',{enabled:true})
        assert.equal(locked.lockedHz,state.clock.hclk)
        await assert.rejects(call('set-clock',{...state.clockOverrides,ahbDiv:2}),/锁定/)
        assert.deepEqual(await readFile(path),initial)
        const divisor=locked.controls.findIndex(c=>c.name==='tickDiv')
        assert.ok(divisor>=0)
        const divided=await call('clock-change',{index:divisor,value:locked.controls[divisor].values.at(-1)})
        assert.equal(divided.clockOverrides.tickDiv,8)
        assert.equal(divided.clock.hclk,state.clock.hclk)
        const reset=await call('clock-undo')
        assert.deepEqual(reset.clockOverrides,state.clockOverrides)
        await call('clock-lock',{enabled:false})
        const slower=await call('set-clock',{...state.clockOverrides,ahbDiv:2})
        assert.equal(slower.clock.hclk,state.clock.hclk/2)
        assert.equal((await call('clock-undo')).clock.hclk,state.clock.hclk)
        const free=state.pins.find(p=>/^P[A-Z]\d+$/.test(p.name)&&!p.signal&&p.candidates.includes('GPIO_Output'))
        assert.ok(free)
        const assigned=await call('assign',{pin:free.name,signal:'GPIO_Output'})
        assert.ok(assigned.canUndoPin)
        assert.ok((await call('set-clock',{...state.clockOverrides,ahbDiv:2})).canUndoPin)
        assert.ok((await call('clock-undo')).canUndoPin)
        const restored=await call('undo-pin')
        assert.ok(!restored.pins.find(p=>p.name===free.name).signal)
        // Test the same candidate selection used by the native pin inspector.
        const instance=state.peripherals.find(p=>/^ADC\d*$/.test(p.instance)).instance
        const adc=s=>s.peripherals.find(p=>p.instance===instance)
        const active=await call('set-peripheral',{instance,mode:'Enabled'})
        const route=adc(active).route
        assert.equal(route.linked.length,1)
        const {pin,signal}=route.options.find(o=>!o.busy&&/_IN\d+$/.test(o.signal))
        const select=()=>call('assign-route',{instance,pin,signal})
        const occupied=await call('assign',{pin,signal:'GPIO_Output'})
        assert.ok(adc(occupied).route.options.some(o=>o.pin===pin&&o.signal===signal&&o.busy==='GPIO_Output'))
        const protectedState=await readFile(path)
        await assert.rejects(select(),/占用/)
        assert.deepEqual(await readFile(path),protectedState)
        await call('undo-pin')
        const assignedAdc=adc(await select())
        assert.ok(assignedAdc.route.linked.includes(pin))
        assert.equal(assignedAdc.adc.ranks.length,2)
        await assert.rejects(select(),/占用/)
        assert.equal(adc(await call('undo-pin')).adc.ranks.length,1)
        await call('set-peripheral',{instance,mode:null})
        const dir=join(root,'工程位置',d.id.split('/').at(-1))
        const changed=await call('update-project',{projectDir:dir,structure:'current',generateUnderRoot:true,toolchain:'cmake-gcc',sdkMode:'copy',sdkCopyAll:false})
        assert.ok(changed.project.path.startsWith(dir))
        const saved=await call('open-recent',{path:changed.project.path})
        assert.equal(saved.project.generateUnderRoot,true)
        assert.equal(saved.project.structure,'current')
        assert.equal(saved.project.toolchain,'cmake-gcc')
        for(const structure of ['current','legacy']){
          if(structure==='legacy')await call('update-project',{structure,toolchain:'mdk'})
          const result=await call('preview-files')
          assert.ok(result.ok,result.error)
          assert.ok(result.files.some(f=>f.path.endsWith('main.c')&&f.content))
        }
        counts[d.family]=(counts[d.family]??0)+1
      }catch(e){throw Error(d.id+' '+e.stack)}
    }
    return counts
  }finally{
    engine.stdin.end()
    await done
    await rm(root,{recursive:true,force:true})
  }
}
const counts={}
for(const result of await Promise.all([0,1,2].map(check))){
  for(const [family,n] of Object.entries(result))counts[family]=(counts[family]??0)+n
}
assert.equal(Object.values(counts).reduce((a,b)=>a+b,0),process.argv.includes('--quick')?3:340)
if(timersOnly)console.log({timerCount,pads,runCounts})
console.log(timersOnly?'Timer pin assignment, SPL preview and undo passed':'Clock locking, undo, pin routing, project location, CMake / MDK preview passed',counts)
