// Integration check in a disposable workspace. Never write to a user's projects.
import {build} from 'esbuild'
import {createRequire} from 'node:module'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {mkdtemp,readFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
import assert from 'node:assert/strict'
const db=JSON.parse(await readFile("src/core/cube-routes.json","utf8"))
const temp=await mkdtemp(join(tmpdir(),'hicode-native-'))
const child=spawn(process.execPath,['native/target/engine.cjs'],{
  env:{...process.env,MGCODE_WORKSPACE:temp},stdio:['pipe','pipe','inherit'],windowsHide:true
})
const exited=once(child,'exit')
const lines=createInterface({input:child.stdout})[Symbol.asyncIterator]()
async function call(action,payload){
  child.stdin.write(JSON.stringify({action,payload})+'\n')
  const {value}=await lines.next()
  const response=JSON.parse(value)
  if(response.error)throw Error(action+': '+response.error)
  return response.result
}
try {
 const modulePath=join(temp,'serial.cjs')
 await build({entryPoints:['native/serial.mjs'],platform:'node',format:'cjs',bundle:true,outfile:modulePath})
 const {serialModel}=createRequire(import.meta.url)(modulePath)
 let instances=0,modes=0
 const {devices}=await call('info')
 assert.equal(devices.length,340)
 const counts={},failures=[]
 for(const d of devices){
  if(process.argv.includes('--quick')&&!/STM32F(072CBTx|103C8Tx|407ZGTx)$/.test(d.id))continue
  try{
   const state=await call('open-device',{deviceId:d.id,packId:d.packId})
   assert.equal(state.project.deviceId,d.id)
   assert.equal(JSON.parse(await readFile(state.project.path,'utf8')).device.id,d.id)
   if(process.platform==='win32'&&d.id.endsWith('STM32F072CBTx')){
     const alias=state.project.path.replace(/stm32f072cbtx.mgproj$/i,'STM32F072CBTx.mgproj')
     await call('open-recent',{path:alias})
     assert.equal(JSON.parse(await readFile(state.project.path,'utf8')).device.id,d.id)
   }
   assert.ok(state.pins.length&&state.packagePins.length)
   const ports=state.peripherals.filter(p=>p.kind==='serial')
   assert.ok(ports.length)
   for(const port of ports){
     const p={...port,params:port.params??{},mode:'Asynchronous'}
     const options=serialModel(state,p).mode[0].options
     assert.ok(options.some(o=>o.value==='Asynchronous'))
     for(const {value:mode} of options){
       if(/^UART/.test(p.instance))assert.ok(!['Synchronous','SmartCard'].includes(mode))
       const model=serialModel(state,{...p,mode})
       assert.equal(model.advanced.some(f=>f.key==='overSampling'),d.family!=='STM32F1')
       assert.ok(model.basic[0].value>0)
       for(const f of Object.values(model).flat())assert.ok(f.label&&f.value!=null,p.instance+' '+mode+' '+f.key)
       modes++
     }
     instances++
   }
   const preview=await call('preview-files')
   assert.ok(preview.ok,preview.error)
   assert.ok(preview.files.some(f=>f.path.endsWith('main.c')&&f.content))
   const diagram=await call('clock-layout')
   assert.ok(diagram.svg.includes('f1arr')&&diagram.labels.length>10)
   if(/STM32F(072CBTx|103C8Tx|407ZGTx)$/.test(d.id)){
    if(d.id.endsWith('STM32F407ZGTx'))assert.ok(diagram.labels.some(l=>l.text.trim()==='memory and DMA (MHz)'))
    const tick=diagram.controls.findIndex(c=>c.name==='tickDiv')
    assert.ok(tick>=0)
    const value=diagram.controls[tick].values.at(-1)
    const reduced=await call('clock-change',{index:tick,value})
    assert.equal(reduced.clockOverrides.tickDiv,8)
    await call('set-clock',null)
    const hz=({STM32F0:24000000,STM32F1:36000000,STM32F4:84000000})[d.family]
    const changed=await call('target-hclk',{hz})
    assert.equal(changed.clock.hclk,hz)
    await assert.rejects(call('target-hclk',{hz:999999999}),/HCLK/)
    assert.equal((await call('refresh-state')).clock.hclk,hz)
    await call('set-clock',null)
    const rtc=async clockSource=>call('set-peripheral',{instance:'RTC',mode:'Enabled',params:{clockSource}})
    const lsi=await rtc('lsi')
    assert.equal(lsi.nativeClock.rtcSource,'lsi')
    const cfg=lsi.objectConfigs.RTC.params
    if(d.family==='STM32F1')assert.equal(cfg.prescaler,39999)
    if(d.family==='STM32F0')assert.equal((cfg.asyncPrescaler+1)*(cfg.syncPrescaler+1),40000)
    await call('set-peripheral',{instance:'RTC',mode:null})
    const uart=await call('set-peripheral',{instance:'USART1',mode:'Asynchronous',params:{baudRate:9600}})
    assert.ok(uart.pins.some(p=>p.signal==='USART1_TX'))
    const restored=await call('open-recent',{path:uart.project.path})
    assert.equal(restored.objectConfigs.USART1.params.baudRate,9600)
    const serial=s=>s.peripherals.find(p=>p.instance==='USART1')
    const change=(key,value)=>call('serial-change',{instance:'USART1',key,value})
    assert.equal(serial(uart).serial.advanced.some(f=>f.key==='oneBitMethod'),d.family!=='STM32F1')
    assert.equal(serial(uart).serial.specific.length,0)
    await assert.rejects(change('baudRate',0))
    await assert.rejects(change('guardTime',7))
    const even=await change('parity','Even')
    assert.equal(even.objectConfigs.USART1.params.parity,'even')
    const lin=await change('mode','LIN')
    assert.ok(serial(lin).serial.specific.some(f=>f.key==='linBreak'))
    await change('linBreak','11 Bits')
    await change('mode','Asynchronous')
    await change('parity','None')
    await change('baudRate',57600)
    const profile=db.profiles[db.devices[d.id.split('/').at(-1)]]
    const stream=Object.keys(profile.routes.USART1_RX)[0]
    const config=patch=>call('set-peripheral-config',{instance:'USART1',patch})
    const interrupts=s=>s.peripherals.find(p=>p.instance==='USART1').irqs
    const addDma=()=>config({dma:[{request:'USART1_RX',stream,direction:'p2m',priority:'low',mode:'normal',memInc:true,periphInc:false}]})
    const dma=await addDma()
    const irqs=interrupts(dma)
    const row=irqs.find(r=>r.irq===profile.slots[stream])
    assert.ok(row)
    row.enabled=true
    row.preempt=1
    const irqState=await config({irqs})
    assert.ok(interrupts(irqState).some(r=>r.irq===row.irq&&r.enabled&&r.preempt===1))
    assert.ok(!interrupts(await config({dma:[]})).some(r=>r.irq===row.irq))
    await addDma()
    await config({irqs})
    await config({constants:[{name:'SERIAL_LIMIT',value:'16'}]})
    const saved=await call('open-recent',{path:uart.project.path})
    assert.equal(serial(saved).constants[0].name,'SERIAL_LIMIT')
    assert.equal(serial(saved).params.baudRate,57600)
    const removed=await change('reset')
    assert.equal(serial(removed).constants.length,0)
    assert.equal(serial(removed).dma.length,0)
    assert.equal(serial(removed).params.baudRate,serial(removed).paramSpecs.baudRate.default)
    assert.ok(!serial(removed).irqs.some(r=>r.enabled))
    await change('baudRate',9600)
    assert.ok(!interrupts(removed).some(r=>r.irq===row.irq))
    const timer=await call('set-peripheral',{instance:'TIM3',mode:'Enabled',params:{prescaler:71,counterPeriod:999,ch1Mode:'pwm',ch1Pulse:250}})
    assert.ok(timer.pins.some(p=>p.signal==='TIM3_CH1'))
    assert.equal(timer.objectConfigs.TIM3.params.ch1Pulse,250)
    const clear=await call('set-peripheral',{instance:'TIM3',mode:'Enabled',params:{ch1Mode:'disable'}})
    assert.ok(!clear.pins.some(p=>p.signal==='TIM3_CH1'))
    const tx=clear.pins.find(p=>p.candidates.includes('TIM3_CH1'))
    await call('assign',{pin:tx.name,signal:'GPIO_Output'})
    await assert.rejects(call('set-peripheral',{instance:'TIM3',mode:'Enabled',params:{ch1Mode:'pwm'}}),/冲突/)
    const after=await call('refresh-state')
    assert.equal(after.objectConfigs.TIM3.params.ch1Mode,'disable')
    assert.equal(after.pins.find(p=>p.name===tx.name).signal,'GPIO_Output')
    await call('assign',{pin:tx.name,signal:null})
    const gen=await call('generate')
    assert.ok(gen.ok,gen.error)
    const code=await readFile(join(gen.outDir,'Core','Src','main.c'),'utf8')
    assert.ok(code.includes('main('))
    const usb=state.peripherals.find(p=>['USB','USB_OTG_FS'].includes(p.instance)).instance
    const u=await call('set-peripheral',{instance:usb,mode:'Enabled'})
    const pages=u.nativeUsb[usb]
    assert.ok(pages.some(p=>p.rows.some(r=>r.code)))
    const vendor=pages.flatMap(p=>p.rows).find(r=>r.label==='Vendor ID')
    const edit=(key,value)=>call('usb-edit',{id:usb,key,value})
    await assert.rejects(edit(vendor.key,'xyz'),/USB/)
    const updated=await edit(vendor.key,'0x1234')
    assert.equal(updated.objectConfigs[usb].params.vid,'0x1234')
    if(d.family!=='STM32F0'){
      const off=await edit('stack','Disabled')
      assert.equal(off.objectConfigs[usb].params.stackEnabled,false)
      assert.ok(!off.nativeUsb[usb].some(p=>p.label==='Class Parameters'))
      const on=await edit('stack','Enabled')
      assert.equal(on.objectConfigs[usb].params.stackEnabled,true)
      assert.equal(on.objectConfigs[usb].params.vid,'0x1234')
      const field=pages.flatMap(p=>p.rows).find(r=>r.label==='Class For FS IP')
      const cdc=await edit(field.key,'CDC · Virtual COM Port')
      assert.equal(cdc.objectConfigs[usb].params.usbClass,'cdc')
      assert.ok(cdc.nativeUsb[usb].some(p=>p.rows.some(r=>r.label==='Baud Rate')))
      if(d.family==='STM32F4'){
        const host=await edit('Parameter Settings/Mode','Host Only')
        assert.ok(host.nativeUsb[usb].some(p=>p.label==='Host Class'))
      }
    }
    console.log(d.name,'USB OK')
    if(d.family==='STM32F4'&&process.argv.includes('--middleware')){
      for(const id of ['FreeRTOS','LVGL']){
        const toggle=value=>call('middleware-toggle',{id,value})
        const edit=(key,value)=>call('middleware-edit',{id,key,value})
        const get=async()=> (await call('middleware-pages',{id})).flatMap(p=>p.rows)
        const enabled=await toggle(true)
        assert.ok(enabled.project.middlewareConfig[id.toLowerCase()].enabled)
        const rows=await get()
        let expected
        if(id==='FreeRTOS'){
          expected=/^#define\s+configTICK_RATE_HZ\s+500U\b/m
          assert.ok(rows.some(r=>r.title==='FreeRTOS tasks'))
          await assert.rejects(edit('tickRate',0))
          await edit('tickRate',500)
          await edit('tasks-add')
          await edit('tasks/1/Task Name','sampleTask')
          assert.ok((await get()).some(r=>r.value==='sampleTask'))
          await edit('tasks-remove-1')
        }else{
          assert.ok(rows.length>100)
          const depth=rows.find(r=>r.key==='LV_COLOR_DEPTH')
          const value=depth.values.find(v=>v!==depth.value)
          expected=new RegExp('^\\s*#define\\s+LV_COLOR_DEPTH\\s+'+value+'\\b','m')
          const dir=rows.find(r=>r.key?.startsWith('dir/'))
          if(dir){
            await edit(dir.key,'Enabled')
            assert.ok((await get()).some(r=>r.key===dir.key&&r.value==='Enabled'))
            await edit(dir.key,dir.value)
          }
          await edit(depth.key,value)
          assert.ok((await get()).some(r=>r.key===depth.key&&String(r.value)===String(value)))
        }
        const again=await call('open-recent',{path:enabled.project.path})
        assert.ok(again.project.middlewareConfig[id.toLowerCase()].enabled)
        const gen=await call('generate')
        assert.ok(gen.ok,gen.error)
        const header=await readFile(join(gen.outDir,'Core','Inc',id==='FreeRTOS'?'FreeRTOSConfig.h':'lv_conf.h'),'utf8')
        assert.ok(expected.test(header),'missing generated macro '+expected)
        console.log(id,rows.length,'rows and generation OK')
        await toggle(false)
      }
    }
    console.log(d.name,'HCLK, RTC, USART1, DMA/NVIC, TIM3, conflicts and generation OK')
   }
   counts[d.family]=(counts[d.family]??0)+1
  }catch(e){failures.push([d.name,e.message]);console.error(d.name,e.message)}
 }
 console.log(counts,failures.length,'failures')
 assert.equal(failures.length,0)
 assert.equal(Object.values(counts).reduce((a,b)=>a+b,0),process.argv.includes('--quick')?3:340)
 console.log({instances,modes})
}finally{
 child.stdin.end()
 await exited
 await rm(temp,{recursive:true,force:true})
}
