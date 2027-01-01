// Run against copies only. The service never receives an existing project path.
import {spawn} from 'node:child_process'
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createInterface} from 'node:readline'
import {once} from 'node:events'
import assert from 'node:assert/strict'

const temp=await mkdtemp(join(tmpdir(),'hicode-project-'))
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
 const devices=(await call('info')).devices
 for(const name of ['STM32F072CBTx','STM32F103C8Tx','STM32F407ZGTx']){
   const d=devices.find(x=>x.id.endsWith(name))
   const s=await call('open-device',{deviceId:d.id,packId:d.packId})
   assert.ok(s.packageArt?.includes('<svg'))
   assert.equal((await call('refresh-state')).packageArt,undefined)
   const original=JSON.parse(await readFile(s.project.path,'utf8'))
   const file=join(temp,name+'.mgproj')
   assert.equal(original.schema,'mgcode.project/v2')
   await writeFile(file,JSON.stringify(original))
   assert.equal((await open(file)).project.deviceId,d.id)
   await call('assign',{pin:'PA9',signal:'GPIO_Output'})
   const labeled=await call('set-label',{pin:'PA9',label:'UART_PIN'})
   assert.ok(labeled.packageArt?.includes('UART_PIN'))
   const bad=join(temp,'broken.mgproj')
   await call('clock-lock',{enabled:true})
   for(const invalid of ['{',JSON.stringify({...original,schema:'mgcode.project/v1'}),JSON.stringify({...original,sdk:{adapter:original.sdk.adapter}}),JSON.stringify({...original,device:{...original.device,id:'invalid'}}),JSON.stringify({...original,schema:'unknown'})]){
     await writeFile(bad,invalid)
     await assert.rejects(open(bad))
     assert.equal((await call('refresh-state')).project.deviceId,d.id)
     assert.equal((await call('clock-layout')).lockedHz,s.clock.hclk)
     assert.equal(await readFile(bad,'utf8'),invalid)
   }
   console.log('V2',d.id)
 }
 for(let i=0;i<500;i++){
   const state=await call('refresh-state')
   assert.ok(state.pins.length>0)
   if(i%10===0)assert.ok((await call('clock-layout')).controls.length>0)
   if(i%25===0)assert.ok((await call('preview-files')).ok)
 }
 times.sort((a,b)=>a-b)
 console.log('REFRESH',times.length,'p50',times[Math.floor(times.length*.5)],'p95',times[Math.floor(times.length*.95)])

}finally{
 child.stdin.end()
 await exited
 await rm(temp,{recursive:true,force:true})
}
