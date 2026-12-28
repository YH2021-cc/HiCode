// Check only disposable projects under a private workspace.
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {createInterface} from 'node:readline'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'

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
console.log('Clock locking, undo, pin routing, project location, CMake / MDK preview passed',counts)
