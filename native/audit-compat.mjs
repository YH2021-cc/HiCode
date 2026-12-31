// Run against copies only. The service never receives an existing project path.
import {spawn} from 'node:child_process'
import {mkdtemp,readFile,readdir,writeFile,mkdir,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createInterface} from 'node:readline'
import {once} from 'node:events'
import assert from 'node:assert/strict'

const temp=await mkdtemp(join(tmpdir(),'hicode-compat-'))
const child=spawn(process.execPath,['native/target/engine.cjs'],{
 env:{...process.env,MGCODE_WORKSPACE:temp,HICODE_GPUI_ART:'1'},stdio:['pipe','pipe','inherit'],windowsHide:true
})
const exited=once(child,'exit')
const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]()
const times=[]
async function call(action,payload){
 const t=performance.now()
 child.stdin.write(JSON.stringify({action,payload})+'\n')
 const {value}=await lines.next()
 const response=JSON.parse(value)
 if(response.error)throw Error(action+': '+response.error)
 if(action==='refresh-state')times.push(performance.now()-t)
 return response.result
}
const open=path=>call('open-recent',{path})
try{
 const examples=(await readdir('workspace',{recursive:true})).filter(x=>x.endsWith('.mgproj'))
 const devices=(await call('info')).devices
 let checked=0,failed=0,unsupported=0
 for(const file of examples){
   const bytes=await readFile(join('workspace',file))
   const dir=join(temp,'兼容 测试 '+checked++)
   await mkdir(dir)
   const path=join(dir,'copy.mgproj')
   await writeFile(path,bytes)
   try{
     const before=JSON.parse(bytes.toString().replace(/^\uFEFF/,''))
     if(!devices.some(d=>d.id===before.device.id)){
       await assert.rejects(open(path),/器件库不支持/)
       assert.deepEqual(await readFile(path),bytes)
       unsupported++
       continue
     }
     const state=await open(path)
     assert.equal(state.project.deviceId,before.device.id)
     assert.deepEqual(await readFile(path),bytes)
     const preview=await call('preview-files')
     assert.ok(preview.ok,preview.error)
     const next=await call('update-project',{heapSize:state.project.heapSize})
     assert.ok(next.project.path.startsWith(dir))
     const after=JSON.parse(await readFile(next.project.path,'utf8'))
     assert.deepEqual(after.pins,Object.fromEntries(Object.entries(before.pins).map(([k,v])=>[k.trim().replace(/\/OSC_(?:IN|OUT)$/, ''),v])))
     assert.deepEqual(after.peripherals,before.peripherals)
     assert.equal((await open(next.project.path)).project.deviceId,state.project.deviceId)
   }catch(e){failed++;console.log('FAIL',checked,e.message.slice(0,120))}
 }
 console.log('COPIES',checked,failed,unsupported)
 for(const name of ['STM32F072CBTx','STM32F103C8Tx','STM32F407ZGTx']){
   const d=devices.find(x=>x.id.endsWith(name))
   const s=await call('open-device',{deviceId:d.id,packId:d.packId})
   assert.ok(s.packageArt?.includes('<svg'))
   assert.equal((await call('refresh-state')).packageArt,undefined)
   const original=JSON.parse(await readFile(s.project.path,'utf8'))
   const file=join(temp,name+'-legacy.mgproj')
   delete original.sdk.path
   await writeFile(file,JSON.stringify(original))
   const read=await open(file)
   assert.equal(read.project.sdkPath,s.project.sdkPath,'missing legacy SDK path '+name)
   await writeFile(file,'\uFEFF'+JSON.stringify(original))
   assert.equal((await open(file)).project.deviceId,d.id)
   await call('assign',{pin:'PA9',signal:'GPIO_Output'})
   const labeled=await call('set-label',{pin:'PA9',label:'UART_PIN'})
   assert.ok(labeled.packageArt?.includes('UART_PIN'))
   const bad=join(temp,'broken.mgproj')
   await call('clock-lock',{enabled:true})
   for(const invalid of ['{',JSON.stringify({...original,device:{...original.device,id:'invalid'}}),JSON.stringify({...original,schema:'unknown'})]){
     await writeFile(bad,invalid)
     await assert.rejects(open(bad))
     assert.equal((await call('refresh-state')).project.deviceId,d.id)
     assert.equal((await call('clock-layout')).lockedHz,s.clock.hclk)
     assert.equal(await readFile(bad,'utf8'),invalid)
   }
   console.log('LEGACY',d.id)
 }
 for(let i=0;i<500;i++){
   const state=await call('refresh-state')
   assert.ok(state.pins.length>0)
   if(i%10===0)assert.ok((await call('clock-layout')).controls.length>0)
   if(i%25===0)assert.ok((await call('preview-files')).ok)
 }
 times.sort((a,b)=>a-b)
 console.log('REFRESH',times.length,'p50',times[Math.floor(times.length*.5)],'p95',times[Math.floor(times.length*.95)])
 assert.equal(failed,0)
}finally{
 child.stdin.end()
 await exited
 await rm(temp,{recursive:true,force:true})
}
