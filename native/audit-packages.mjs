// Exercise installation in a disposable copy of the engine with local ZIP responses only.
import {mkdtemp,mkdir,copyFile,writeFile,readFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {once} from 'node:events'
import {createInterface} from 'node:readline'
import {spawn,execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
const dir=await mkdtemp(join(tmpdir(),'hicode-pack-test-'))
let child
try{
  for(const sub of ['native/target','packs-registry','fixture/CMSIS/Include','fixture/CMSIS/Device/ST/STM32F0xx','fixture/STM32F0xx_StdPeriph_Driver'])
    await mkdir(join(dir,sub),{recursive:true})
  for(const file of ['native/target/engine.cjs','packs-registry/firmware-catalog.json'])await copyFile(file,join(dir,file))
  for(const file of ['CMSIS/Include/core.h','CMSIS/Device/ST/STM32F0xx/device.h','STM32F0xx_StdPeriph_Driver/driver.h','lvgl.h','tasks.c'])
    await writeFile(join(dir,'fixture',file),'test')
  execFileSync('powershell.exe',['-NoProfile','-Command','Compress-Archive -LiteralPath fixture -DestinationPath fixture.zip'],{cwd:dir,windowsHide:true})
  await writeFile(join(dir,'offline.cjs'),"global.fetch=async url=>url.startsWith('https://api.github.com/')?(require('node:fs').existsSync('fail')?new Response(null,{status:503}):Response.json({content:'dGVzdA=='})):new Response(require('node:fs').readFileSync('fixture.zip'))")
  child=spawn(process.execPath,['-r','./offline.cjs','native/target/engine.cjs'],{cwd:dir,env:{...process.env,NODE_PATH:join(process.cwd(),"node_modules"),MGCODE_ROOT:dir,MGCODE_WORKSPACE:join(dir,'workspace')},windowsHide:true,stdio:['pipe','pipe','inherit']})
  const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]()
  const phases=new Set()
  async function run(payload){
    child.stdin.write(JSON.stringify({action:payload?'package-change':'packages',payload})+'\n')
    for(;;){
      const line=JSON.parse((await lines.next()).value)
      if(line.progress){phases.add(line.progress.phase);continue}
      if(line.error)throw Error(line.error)
      assert.equal(line.result.directory,join(dir,'packages'))
      return line.result
    }
  }
  const data=await run()
  assert.ok(data.middleware.some(m=>m.disabled))
  for(const id of [data.middleware.find(m=>m.disabled).id,'..','st.spl.f0/../st.spl.f4'])
    await assert.rejects(run({id,operation:'remove',confirm:true}),/暂未开放/)
  const zip=join(dir,'fixture.zip')
  for(const [id,operation,group] of [['st.spl.f0','import','firmware'],['lvgl-8.4.0','download','middleware'],['freertos-202406-05-cmsis-v2','download','middleware']]){
    const installed=d=>d[group].find(m=>m.id===id).installed
    assert.ok(installed(await run({id,operation,zip})))
    await assert.rejects(run({id,operation:'remove'}),/确认/)
    await assert.rejects(run({id,operation,zip}),/确认/)
    if(id.startsWith('freertos')){
      await writeFile(join(dir,'fail'),'')
      await assert.rejects(run({id,operation,confirm:true}),/503/)
      assert.equal(await readFile(join(dir,'packages','middleware',id,'CMSIS_RTOS_V2/cmsis_os2.c'),'utf8'),'test')
    }
    if(group==='firmware'){
      await assert.rejects(run({id,operation,zip:join(dir,'missing.zip'),confirm:true}))
      assert.equal(await readFile(join(dir,'packages',id,'Libraries/CMSIS/Include/core.h'),'utf8'),'test')
    }
    assert.ok(!installed(await run({id,operation:'remove',confirm:true})))
  }
  for(const phase of ['download','extract','install','done'])assert.ok(phases.has(phase))
  console.log('Offline package install, progress, rejection, preservation and removal passed')
}finally{
  if(child&&child.exitCode===null){const done=once(child,'exit');child.stdin.end();await done}
  await rm(dir,{recursive:true,force:true})
}
