import assert from 'node:assert/strict'
import {spawnSync,execFileSync} from 'node:child_process'
import {readFile,writeFile,readdir,stat} from 'node:fs/promises'
import {join} from 'node:path'

async function buildMdk(root,d){
 const cwd=join(root,'MDK-ARM')
 const xml=await readFile(join(cwd,'Project.uvprojx'),'utf8')
 const core={STM32F0:0,STM32F1:3,STM32F4:4}[d.family]
 assert.ok(xml.includes('<AdsCpuType>"Cortex-M'+core+'"</AdsCpuType>'),'wrong core')
 if(core===4)assert.ok(xml.includes('FPU2')&&xml.includes('<RvdsVP>2'))
 const run=spawnSync('pwsh',['-NoProfile','-Command',
   "$p=Start-Process -FilePath $env:UV4_EXE -ArgumentList '-j0 -b Project.uvprojx -o build.log' -WorkingDirectory (Get-Location).Path -WindowStyle Hidden -PassThru -Wait;exit $p.ExitCode"
 ],{cwd,env:{...process.env,UV4_EXE:process.env.UV4_EXE||'UV4.exe'},windowsHide:true,timeout:600000})
 if(run.error)throw run.error
 const log=await readFile(join(cwd,'build.log'),'utf8')
 const size=log.match(/Program Size: Code=(\d+) RO-data=(\d+) RW-data=(\d+) ZI-data=(\d+)/)
 if(![0,1].includes(run.status)||!size||!log.includes(' - 0 Error(s)'))throw Error('UV4 '+run.status+' '+log.split(/\r?\n/).filter(l=>/error:|fatal|not found|cannot|L\d+E:/i.test(l)).slice(0,4).join(' ')+log.slice(-130))
 const axf=(await readdir(join(root,'build'))).find(n=>n.endsWith('.axf'))
 assert.ok(axf&&(await stat(join(root,'build',axf))).size>0)
 return {code:+size[1],ro:+size[2],rw:+size[3],zi:+size[4],warnings:Number(log.match(/(\d+) Warning\(s\)/)?.[1])}
}

async function buildGcc(root){
 const dir=join(root,'dual-gcc')
 const cmd=(bin,args)=>{try{return execFileSync(bin,args,{windowsHide:true,encoding:'utf8',timeout:600000,maxBuffer:32000000})}
 catch(e){throw Error(e.stdout?.slice(-900)||e.message)}}
 cmd('cmake',['-S',root,'-B',dir,'-G','Ninja'])
 cmd('cmake',['--build',dir,'--parallel','2'])
 const elf=(await readdir(dir)).find(f=>f.endsWith('.elf'))
 assert.ok(elf)
 const [text,data,bss]=cmd('arm-none-eabi-size',[join(dir,elf)]).trim().split('\n').at(-1).trim().split(/\s+/).map(Number)
 assert.ok(text>0&&data>=0&&bss>=0)
 return {flash:text+data,ram:data+bss}
}

export async function auditDual(call,d){
 const id=d.id
 const s=await call('open-device',{deviceId:id,packId:d.packId})
 if(process.argv.includes('--edge-build'))return edgeBuild(call,d,s)
 if(process.argv.includes('--limits'))return limits(call,d,s)
 const update=toolchain=>call('update-project',{toolchain,structure:'current',sdkMode:'copy',sdkCopyAll:false})
 const enable=(instance,params)=>call('set-peripheral',{instance,params,mode:instance==='USART1'?'Asynchronous':'Enabled'})
 await update('mdk')
 const adc=s.peripherals.find(p=>p.kind==='adc').instance
 const timer=s.peripherals.some(p=>p.instance==='TIM1')?'TIM1':'TIM2'
 const rtos=d.ramKB>=8&&d.flashKB>=32
 await enable('USART1',{baudRate:57600})
 await enable('TIM3',{prescaler:47,counterPeriod:999})
 await enable(adc)
 await enable('RTC',{clockSource:'lsi'})
 if(rtos){
   await call('middleware-toggle',{id:'FreeRTOS',value:true})
   const edit=(key,value)=>call('middleware-edit',{id:'FreeRTOS',key,value})
   await edit('heapSize',d.ramKB>=32?8192:3072)
   await edit('tickSource',timer)
   await assert.rejects(enable(timer),/时基冲突/)
 }
 const lvgl=process.argv.includes('--with-lvgl')
 if(lvgl){
   assert.ok(rtos,'select a device with enough memory for both middleware packages')
   await call('middleware-toggle',{id:'LVGL',value:true})
   await call('middleware-edit',{id:'LVGL',key:'LV_MEM_SIZE',value:8192})
 }
 const generate=async()=>{
   const g=await call('generate')
   assert.ok(g.ok,g.error)
   return g.outDir
 }
 const root=await generate()
 const file=join(root,'Core/Src/main.c')
 const marker='/* USER CODE BEGIN Includes */'
 const token='/* HiCode dual test '+d.name+' */'
 const repeat=process.argv.includes('--repeat-only')
 const body=repeat?token+'\r\n\r\n\r\nvoid STL_EXTI_Line1_Callback(void) { }  \r\n':token
 let original=await readFile(file,'utf8')
 if(lvgl){
   original=original.replace(marker,marker+'\n#include "lvgl.h"').replace('/* USER CODE BEGIN 2 */','/* USER CODE BEGIN 2 */\n    lv_init();')
   assert.ok(original.includes('lv_init();'))
 }
 assert.ok(original.includes(marker))
 await writeFile(file,original.replace(marker,marker+'\n'+body))
 const manual=join(root,'Core/Src/user_dual.c')
 await writeFile(manual,token)
 const check=async()=>{
   assert.equal(await generate(),root)
   const generated=await readFile(file,'utf8')
   if(lvgl)assert.ok(generated.includes('lv_init();')&&generated.includes('lvgl.h'))
   assert.equal(generated.split(token).length,2,'user block')
   assert.ok(generated.includes(body)&&generated.endsWith('\n'),'user bytes or missing newline')
   assert.equal(await readFile(manual,'utf8'),token)
 }
 await call('open-recent',{path:s.project.path})
 await enable('USART1',{baudRate:38400})
 await check()
 const sources=await readdir(join(root,'Core/Src'))
 const uart=sources.find(f=>/stl_(uart|usart)\.c/.test(f))
 assert.ok(uart&&(await readFile(join(root,'Core/Src',uart),'utf8')).includes('38400'),'baud rate')
 const mdk=repeat?null:await buildMdk(root,d)
 await update('cmake-gcc')
 await check()
 await check()
 if(repeat){
   console.log('REPEAT',JSON.stringify({id}))
   return
 }
 const gcc=await buildGcc(root)
 console.log('DUAL',JSON.stringify({id,adc,rtos,lvgl,timer:rtos?timer:null,mdk,gcc}))
}

async function limits(call,d,s){
 const id=d.id
 const min=/STM32F10[57]/.test(id)?3:4
 const max=d.family==='STM32F4'?26:d.family==='STM32F0'?32:/STM32F10[57]/.test(id)?25:/STM32F100/.test(id)?24:16
 const hse=freqHz=>call('set-hse-frequency',{freqHz})
 const reopen=()=>call('open-recent',{path:s.project.path})
 const preview=async()=>{
   const view=await call('preview-files')
   assert.ok(view.ok,view.error)
   const src=view.files.filter(f=>/\.[ch]$/.test(f.path)).map(f=>f.content).join('\n')
   const bad=src.match(/\b\d+\.\d+U[L]?\b/)
   assert.ok(!bad,'invalid integer '+bad?.[0])
   return src
 }
 const target=hz=>call('target-hclk',{hz})
 const change=async(name,value)=>{
   const controls=(await call('clock-layout')).controls
   return call('clock-change',{index:controls.findIndex(c=>c.name===name),value})
 }
 for(const hz of [min*1e6-1,max*1e6+1])await assert.rejects(hse(hz),/HSE/)
 for(const hz of [0,1,s.clockLimits.deviceMax+1])await assert.rejects(target(hz),/HCLK/)
 assert.equal((await reopen()).clock.hclk,s.clock.hclk)
 const edges=[]
 for(const mhz of [min,12,max]){
   const a=await hse(mhz*1e6)
   assert.equal(a.clock.hseHz,mhz*1e6)
   for(const k of ['sysclk','hclk','pclk1','pclk2']){
     if(a.clock[k])assert.ok(a.clock[k]<=s.clockLimits[k]+0.01,k+' limit '+a.clock[k])
   }
   edges.push(a.clock.hclk)
   await preview()
   assert.equal((await call('clock-undo')).clock.hseHz,s.clock.hseHz)
 }
 const high=await target(s.clockLimits.deviceMax)
 assert.equal(high.clock.hclk,s.clockLimits.deviceMax)
 const low=await change('ahbDiv','/512')
 assert.equal(low.clock.ahbDiv,512)
 assert.equal(low.clock.hclk,low.clock.sysclk/512)
 for(const k of ['apb1Div','apb2Div']){
   if(k==='apb2Div'&&d.family==='STM32F0')continue
   const v=await change(k,'/16')
   assert.equal(v.clock[k],16)
   assert.equal(v.clock[k==='apb1Div'?'pclk1':'pclk2'],low.clock.hclk/16)
 }
 await call('middleware-toggle',{id:'FreeRTOS',value:true})
 const edit=(key,value)=>call('middleware-edit',{id:'FreeRTOS',key,value})
 await edit('tickSource','systick')
 await edit('tickRate',1000)
 const re=await reopen()
 assert.equal(re.clock.hclk,low.clock.hclk)
 const src=await preview()
 assert.equal(Number(src.match(/configCPU_CLOCK_HZ\s+(\d+)U/)?.[1]),Math.round(low.clock.hclk))
 const timers=s.peripherals.filter(p=>/^TIM\d+$/.test(p.instance)).map(p=>p.instance)
 const tested=[]
 for(const timer of timers){
   await edit('tickSource',timer)
   await assert.rejects(call('set-peripheral',{instance:timer,mode:'Enabled'}),/时基冲突/)
   const v=await preview()
   assert.ok(v.includes('TIM_Cmd('+timer+', ENABLE)'),timer+' missing')
   tested.push(timer)
 }
 console.log('LIMITS',JSON.stringify({id,min,max,edges,high:high.clock.hclk,low:low.clock.hclk,tested}))
}


async function edgeBuild(call,d,s){
 const id=d.id
 const update=toolchain=>call('update-project',{toolchain,structure:'current',sdkMode:'copy',sdkCopyAll:false})
 const mdk=process.argv.includes('--edge-mdk')
 await update(mdk?'mdk':'cmake-gcc')
 await call('set-hse-frequency',{freqHz:12000000})
 for(const [name,value] of [['ahbDiv','/512'],['apb1Div','/16'],['apb2Div','/16']]){
   if(name==='apb2Div'&&d.family==='STM32F0')continue
   const index=(await call('clock-layout')).controls.findIndex(c=>c.name===name)
   await call('clock-change',{index,value})
 }
 const edit=(key,value)=>call('middleware-edit',{id:'FreeRTOS',key,value})
 const timer=s.peripherals.some(p=>p.instance==='TIM6')?'TIM6':s.peripherals.some(p=>p.instance==='TIM1')?'TIM1':'TIM2'
 const full=d.ramKB>=8&&d.flashKB>=32
 await call('set-peripheral',{instance:'TIM3',mode:'Enabled',params:{counterPeriod:255,prescaler:1}})
 await call('set-peripheral',{instance:'RTC',mode:'Enabled',params:{clockSource:'lsi'}})
 if(full){
   await call('middleware-toggle',{id:'FreeRTOS',value:true})
   await edit('heapSize',d.ramKB>=16?8192:3584)
   await edit('tickRate',100)
   await edit('tickSource',timer)
   if(d.family!=='STM32F0')await edit('cmsisV2',d.ramKB>=16?'CMSIS-RTOS v2':'FreeRTOS native')
   for(const k of ['tasks','queues','timers','countingSemaphores','binarySemaphores','mutexes','recursiveMutexes','events'])await edit(k+'-add')
   await edit('tasks/1/Task Name','sampleTask')
   await edit('queues/0/Queue Size','12')
 }
 const saved=await call('open-recent',{path:s.project.path})
 const c=saved.clock
 assert.ok(c.hseHz===12000000&&c.ahbDiv===512&&c.apb1Div===16)
 const gen=await call('generate')
 assert.ok(gen.ok,gen.error)
 if(full){
   const code=await readFile(join(gen.outDir,'Core/Src/freertos.c'),'utf8')
   assert.ok(code.includes('sampleTask')&&code.includes('TIM_Cmd('+timer+', ENABLE)'))
 }
 const metrics=mdk?await buildMdk(gen.outDir,d):await buildGcc(gen.outDir)
 console.log('EDGE',JSON.stringify({id,full,timer:full?timer:null,hclk:c.hclk,pclk:c.pclk1,mdk,metrics}))
}
