// Integration check in a disposable workspace. Never write to a user's projects.
import {auditDual} from './audit-dual.mjs'
import {auditSystem} from './audit-system.mjs'
import {auditMemory} from './audit-memory.mjs'
import {build} from 'esbuild'
import {createRequire} from 'node:module'
import {spawn,execFileSync} from 'node:child_process'
import {createInterface} from 'node:readline'
import {mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises'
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
// Exercise one live editor at a time so unrelated pin conflicts cannot hide a page.
async function auditEditors(state,counts){
 const count=k=>counts[k]=(counts[k]??0)+1
 const models={tsc:'touch',comp:'auxiliary',cec:'auxiliary',i2s:'spi',tim:'timer',dcmi:'camera',fsmc:'memory'}
 const instances={IWDG:'watchdog',WWDG:'watchdog',IRTIM:'auxiliary',CRC:'crc'}
 for(const p of state.peripherals){
   const {instance,kind}=p
   if(['GPIO','DMA','NVIC'].includes(instance)){count(instance);continue}
   if(p.system){assert.ok(p.system.length,instance);count(instance);continue}
   try{
     const s=await call('set-peripheral',{instance,mode:kind==='serial'?'Asynchronous':'Enabled'})
     const live=s.peripherals.find(v=>v.instance===instance)
     assert.ok(live.active,'inactive')
     const key=p.special?'special':instances[instance]??models[kind]??kind
     const model=kind==='usb'?s.nativeUsb[instance]:live[key]
     assert.ok(model&&typeof model==='object'&&(Object.keys(model).length||instance==='RNG'),'empty '+key)
     if(p.special){
       for(const f of model){
         assert.ok(f.key&&f.label&&f.value!=null,f.label)
         if(f.options.length)assert.ok(f.options.some(o=>o.text===f.value),f.key)
       }
     }
     count(key==='special'?instance:key)
     await call('set-peripheral',{instance,mode:null})
   }catch(e){throw Error(instance+' '+e.message)}
 }
}

async function auditUsb(state,counts){
 const family=state.project.family
 for(const {instance:id} of state.peripherals.filter(p=>/^USB(_OTG_(FS|HS))?$/.test(p.instance))){
   const toggle=mode=>call('set-peripheral',{instance:id,mode})
   const edit=(key,value)=>call('usb-edit',{id,key,value})
   const pins=s=>s.pins.filter(p=>p.signal?.startsWith(id+'_'))
   const preview=async()=>{
     const result=await call('preview-files')
     assert.ok(result.ok,id+' '+result.error)
     const code=result.files.filter(f=>/^Core\/Src\/.*\.c$/.test(f.path)).map(f=>f.content).join('\n')
     assert.doesNotMatch(code,/\bHAL_[A-Za-z]+/)
     return code
   }
   const start=await toggle('Enabled')
   const dp=pins(start).find(p=>p.signal===id+'_DP')
   assert.ok(dp&&pins(start).some(p=>p.signal===id+'_DM'),id+' DM/DP')
   assert.equal(start.clock.usbHz,48000000,id+' clock')
   assert.deepEqual(start.peripherals.find(p=>p.instance===id).route.missing,[])
   const saved=await readFile(state.project.path)
   await assert.rejects(call('assign',{pin:dp.name,signal:'GPIO_Output'}),/冲突/)
   assert.deepEqual(await readFile(state.project.path),saved)
   const pages=start.nativeUsb[id]
   assert.ok(pages.some(p=>p.rows.some(r=>r.code)))
   const vendor=pages.flatMap(p=>p.rows).find(r=>r.label==='Vendor ID')
   await assert.rejects(edit(vendor.key,'xyz'),/USB/)
   assert.equal((await edit(vendor.key,'0x1234')).objectConfigs[id].params.vid,'0x1234')
   const code=await preview()
   const irq=id==='USB'?(family==='STM32F0'?'USB':'USB_LP_CAN1_RX0'):id.slice(4)
   assert.equal(code.split('void '+irq+'_IRQHandler(').length,2,id+' missing or duplicate IRQ')
   if(family==='STM32F1'&&state.project.deviceId.includes('STM32F103')){
     const can=state.peripherals.find(p=>/^CAN1?$/.test(p.instance))
     if(can)await assert.rejects(call('set-peripheral',{instance:can.instance,mode:'Enabled'}),/SRAM/)
   }
   if(id!=='USB'){
     const key='Parameter Settings/'
     const host=await edit(key+'Mode','Host Only')
     assert.ok(host.nativeUsb[id].some(p=>p.label==='Host Class'))
     assert.match(await preview(),/USBH_Init/)
     const device=await edit(key+'Mode','Device Only')
     assert.ok(!device.nativeUsb[id].some(p=>p.label==='Host Class'))
     const vbus=state.pins.some(p=>p.candidates.includes(id+'_VBUS'))
     if(vbus){
       assert.ok(pins(await edit(key+'Activate VBUS','Enabled')).some(p=>p.signal===id+'_VBUS'))
       assert.ok(!pins(await edit(key+'Activate VBUS','Disabled')).some(p=>p.signal===id+'_VBUS'))
     }
     if(id==='USB_OTG_HS'){
       const ulpi=new Set(state.pins.flatMap(p=>p.candidates).filter(x=>x.startsWith(id+'_ULPI_')))
       if(ulpi.size===12){
         const ext=await edit(key+'Physical Interface','External ULPI PHY')
         assert.deepEqual(new Set(pins(ext).map(p=>p.signal)),ulpi)
         assert.deepEqual(ext.peripherals.find(p=>p.instance===id).route.missing,[])
         assert.match(await preview(),/GPIO_AF_OTG2_HS/)
         assert.equal(pins(await edit(key+'Physical Interface','Internal FS PHY')).length,2)
       }else await assert.rejects(edit(key+'Physical Interface','External ULPI PHY'))
     }
   }
   const reopened=await call('open-recent',{path:state.project.path})
   assert.equal(reopened.objectConfigs[id].params.vid,'0x1234')
   const off=await toggle(null)
   assert.deepEqual(pins(off),[])
   assert.equal(off.clock.hclk,state.clock.hclk,id+' restore clock')
   counts[id]=(counts[id]??0)+1
 }
}

async function auditEthernet(state){
 const id=state.project.deviceId
 const profile=db.profiles[db.devices[id.split('/').at(-1)]]
 const port=s=>s.peripherals.find(p=>p.instance==='ETH')
 const signals=s=>s.pins.filter(p=>p.signal?.startsWith('ETH_')).map(p=>p.signal).sort()
 const toggle=mode=>call('set-peripheral',{instance:'ETH',mode})
 const edit=(key,value)=>call('eth-change',{instance:'ETH',key,value})
 const assign=(pin,signal)=>call('assign',{pin,signal})
 const preview=async()=>{
   const gen=await call('preview-files')
   assert.ok(gen.ok,gen.error)
   return gen.files.filter(f=>f.path.includes('/stl_eth')).map(f=>f.content).join('\n')
 }
 assert.equal(!!port(state),'ETH_IRQn' in profile.vectors,id)
 if(!port(state))return 0
 const f1=id.includes('STM32F1')
 const full=process.argv.includes('--complex-network')||/STM32F(107VCTx|107RCTx|407ZGTx|429ZITx)$/.test(id)
 if(full){
   await assign('PA1','GPIO_Output')
   await assert.rejects(toggle('Enabled'),/PA1/)
   await assign('PA1',null)
 }
 const start=await toggle('Enabled')
 assert.equal(signals(start).length,9)
 assert.ok(port(start).eth.length===6&&port(start).eth.every(g=>g.fields.every(f=>f.hint&&f.value!=null)))
 assert.ok(port(start).irqs.some(q=>q.irq==='ETH_WKUP_IRQn'))
 const first=await preview()
 assert.match(first,/MediaInterface_RMII/)
 assert.doesNotMatch(first,/void ETH_IRQHandler|HAL_|while \(ETH_GetSoftwareResetStatus\(\) == SET\) \{\}/)
 if(full){
   const crs=start.pins.filter(p=>p.candidates.includes('ETH_CRS')).map(p=>p.name)
   assert.ok(crs.includes('PA0'))
   await assign('PA0','GPIO_Output')
   if(crs.length>1){
     const alternate=await edit('interface','MII')
     assert.ok(alternate.pins.some(p=>p.name==='PA0'&&p.signal==='GPIO_Output'))
     assert.ok(alternate.pins.some(p=>p.signal==='ETH_CRS'&&p.name!=='PA0'))
     await edit('interface','RMII')
     for(const pin of crs)if(pin!=='PA0')await assign(pin,'GPIO_Output')
   }
   await assert.rejects(edit('interface','MII'),/ETH_CRS/)
   assert.deepEqual(signals(await call('refresh-state')),signals(start))
   for(const pin of crs)await assign(pin,null)
   await assert.rejects(assign('PA1',null),/ETH_/)
   await assert.rejects(edit('macAddress','01:02:03:04:05:06'))
   await assert.rejects(edit('phyAddress',32))
   await edit('phyType','LAN8720')
   await assert.rejects(edit('interface','MII'),/LAN8720/)
   await edit('phyType','DP83848')
 }
 const wide=await edit('interface','MII')
 assert.equal(signals(wide).length,17)
 assert.ok(!signals(wide).includes('ETH_REF_CLK')&&signals(wide).includes('ETH_RX_CLK'))
 if(full){
   await edit('macAddress','02:12:34:56:78:90')
   await edit('autoNegotiation','Disabled')
   await edit('speed','10 Mbps')
   await edit('duplex','Half Duplex')
   await edit('vlanTag','Enabled')
   await edit('vlanId',111)
   await edit('rxDMABurst','16')
   await edit('phyResetPin','PB2')
   await assert.rejects(call('set-label',{pin:'PB2',label:'OTHER'}),/PHY/)
   await assert.rejects(call('set-pin-attrs',{pin:'PB2',patch:{init:'low'}}),/PHY/)
   if(f1&&state.pins.some(p=>p.name==='PD9')){
     await assign('PD9','GPIO_Output')
     await assert.rejects(edit('remap','Remap · Port D'),/PD9/)
     await assign('PD9',null)
     const remapped=await edit('remap','Remap · Port D')
     assert.ok(remapped.pins.some(p=>p.name==='PD9'&&p.signal==='ETH_RXD0'))
   }
 }
 for(const q of port(wide).irqs)await call('nvic-change',{irq:q.irq,key:'enabled',value:true})
 const code=await preview()
 for(const token of ['MediaInterface_MII','ETH_DMARxDescChainInit','ETH_DMATxDescChainInit','void ETH_IRQHandler','void ETH_WKUP_IRQHandler','ETH_Start();'])
   assert.ok(code.includes(token),id+' missing '+token)
 assert.ok(code.indexOf('ETH_DMARxDescChainInit')<code.indexOf('ETH_Start();'))
 if(full){
   for(const text of ['ETH_Speed_10M','ETH_Mode_HalfDuplex','ETH_VLANTagIdentifier = 111U','ETH_RxDMABurstLength_16Beat','0x02, 0x12, 0x34, 0x56, 0x78, 0x90','GPIO_ResetBits(GPIOB, GPIO_Pin_2)'])
     assert.ok(code.includes(text),id+' missing '+text)
   const again=await call('open-recent',{path:state.project.path})
   assert.equal(again.objectConfigs.ETH.params.vlanId,111)
 }
 const back=await edit('interface','RMII')
 assert.equal(signals(back).length,9)
 const end=await toggle(null)
 assert.deepEqual(signals(end),[])
 assert.ok(!end.pins.some(p=>p.label==='ETH_PHY_RESET'))
 return 1
}

async function auditSdio(state){
 const id=state.project.deviceId
 const profile=db.profiles[db.devices[id.split('/').at(-1)]]
 const port=s=>s.peripherals.find(p=>p.instance==='SDIO')
 const signals=s=>s.pins.filter(p=>p.signal?.startsWith('SDIO_')).map(p=>p.signal).sort()
 const toggle=mode=>call('set-peripheral',{instance:'SDIO',mode})
 const edit=(key,value)=>call('sdio-change',{instance:'SDIO',key,value})
 const config=dma=>call('set-peripheral-config',{instance:'SDIO',patch:{dma}})
 const pin=(pin,signal)=>call('assign',{pin,signal})
 assert.equal(!!port(state),state.pins.some(p=>p.candidates.includes('SDIO_CK')))
 if(!port(state))return 0
 const f1=id.includes('STM32F1')
 const full=process.argv.includes('--complex-network')||/STM32F(103ZETx|103RCTx|401RBTx|407ZGTx|429ZITx)$/.test(id)
 if(full){
   await pin('PC8','GPIO_Output')
   await assert.rejects(toggle('Enabled'),/PC8/)
   assert.deepEqual(signals(await call('refresh-state')),[])
   await pin('PC8',null)
 }
 const start=await toggle('Enabled')
 assert.equal(port(start).mode,'SD 4 bits Wide bus')
 const groups=port(start).sdio
 assert.ok(groups.length===2&&groups.flatMap(g=>g.fields).every(f=>f.hint&&f.value!=null))
 const modes=groups[0].fields[0].options.map(o=>o.text)
 assert.deepEqual(modes,['SD 1 bit','SD 4 bits Wide bus','MMC 1 bit','MMC 4 bits Wide bus','MMC 8 bits Wide bus'])
 if(full){
   await assert.rejects(pin('PC8',null),/SDIO_D0/)
   await pin('PB8','GPIO_Output')
   await assert.rejects(edit('mode',modes[4]),/PB8/)
   const unchanged=await call('refresh-state')
   assert.deepEqual(signals(unchanged),signals(start))
   assert.equal(port(unchanged).mode,port(start).mode)
   await pin('PB8',null)
 }
 const preview=async()=>{
   const r=await call('preview-files')
   assert.ok(r.ok,r.error)
   return r.files.find(f=>f.path==='Core/Src/stl_sdio.c').content
 }
 for(const mode of modes){
   const width=Number(mode.match(/\d/)[0])
   const a=await edit('mode',mode)
   assert.equal(port(a).mode,mode)
   assert.equal(port(a).params.busWidth,String(width))
   assert.deepEqual(signals(a),['SDIO_CK','SDIO_CMD',...Array.from({length:width},(_,i)=>'SDIO_D'+i)])
   if(full||width===8||process.argv.includes('--network')){
     const code=await preview()
     assert.ok(code.includes('sdio.SDIO_BusWide = SDIO_BusWide_'+width+'b;'))
     assert.equal(code.match(/GPIO_Init\(GPIO/g)?.length,width+2)
     assert.match(code,/SDIO_ClockCmd\(ENABLE\)/)
     const input=f1?a.clock.hclk:a.clock.inputHz*a.clock.pllN/a.clock.pllM/a.clock.pllQ
     const div=Number(code.match(/SDIO_ClockDiv = (\d+)U;/)[1])
     assert.ok(input/(div+2)<400000&&input/(div+2)>0)
     assert.doesNotMatch(code,/HAL_|0x20000000|STL_SDIO_DMA_BUFFER/)
   }
 }
 if(full){
   await assert.rejects(edit('clockDiv',256))
   await edit('clockDiv',4)
   await edit('clockBypass','Enabled')
   await assert.rejects(edit('clockDiv',3))
   await edit('clockBypass','Disabled')
   await edit('clockEdge','Falling Edge')
   await edit('clockPowerSave','Enabled')
   await edit('flowControl','Enabled')
   const rx={request:'SDIO_RX',stream:f1?'DMA2 Channel4':'DMA2 Stream3',priority:'high',direction:'m2p',memDataWidth:'byte'}
   const tx={...rx,request:'SDIO_TX',stream:f1?rx.stream:'DMA2 Stream6'}
   if(f1)await assert.rejects(config([rx,tx]),/DMA/)
   const withDma=await config(f1?[rx]:[rx,tx])
   const p=port(withDma)
   assert.ok(p.dma.every(r=>r.periphDataWidth==='word'&&r.memDataWidth==='word'&&!r.periphInc))
   assert.equal(p.dma[0].direction,'p2m')
   for(const dma of p.dma)assert.ok(p.irqs.some(i=>i.irq===profile.slots[dma.stream]))
   for(const r of p.irqs)await call('nvic-change',{irq:r.irq,key:'enabled',value:true})
   const saved=await call('open-recent',{path:state.project.path})
   assert.equal(port(saved).params.clockDiv,4)
   const code=await preview()
   for(const text of ['SDIO_ClockDiv = 4U','SDIO_ClockEdge_Falling','SDIO_ClockPowerSave_Enable',
     'SDIO_HardwareFlowControl_Enable','STL_SDIO_PrepareRxDMA','SDIO_IRQHandler(void)','DMA_MemoryDataSize_Word'])
     assert.ok(code.includes(text),text)
   if(!f1)assert.match(code,/STL_SDIO_PrepareTxDMA/)
   const gen=await call('generate')
   assert.ok(gen.ok,gen.error)
   const handlers=await readFile(join(gen.outDir,'Core','Src',f1?'stm32f10x_it.c':'stm32f4xx_it.c'),'utf8')
   for(const row of p.dma){
     const name=profile.slots[row.stream].replace(/_IRQn$/,'_IRQHandler')
     assert.ok(handlers.includes('void '+name+'(void)'),id+' missing '+name+' on disk')
   }
   assert.doesNotMatch(code,/0x20000000|STL_SDIO_DMA_BUFFER/)
   await config([])
 }
 const end=await toggle(null)
 assert.deepEqual(signals(end),[])
 return 1
}

async function auditTouch(state){
 const port=s=>s.peripherals.find(p=>p.kind==='tsc')
 const id=state.project.deviceId
 const pads=state.pins.flatMap(pin=>pin.candidates.filter(s=>/^TSC_G\d_IO\d$/.test(s)))
 assert.equal(!!port(state),pads.length>0,id)
 if(!port(state))return 0
 const instance=port(state).instance
 const full=process.argv.includes('--complex-aux')||/STM32F(042F6Px|051C8Tx|072CBTx|091RCTx)$/.test(id)
 const toggle=on=>call('set-peripheral',{instance,mode:on?'Enabled':null})
 const edit=(key,value)=>call('tsc-change',{instance,key,value})
 const assign=(pin,signal)=>call('assign',{pin,signal})
 const preview=async()=>{
   const files=await call('preview-files')
   assert.ok(files.ok,files.error)
   return files.files.filter(f=>/\.[ch]$/.test(f.path)&&f.path.startsWith('Core/')).map(f=>f.content).join('\n')
 }
 if(full){
   await assign('PA3','GPIO_Output')
   await assert.rejects(toggle(true),/PA3/)
   assert.ok(!(await call('refresh-state')).pins.find(p=>p.name==='PA0').signal)
   await assign('PA3',null)
 }
 const start=await toggle(true)
 const model=port(start).touch
 assert.ok(model.settings.length===2&&model.channels.length>0)
 for(const g of model.channels)for(const choice of g.fields[0].options.slice(1))
   assert.ok(pads.includes(choice.value))
 for(const f of model.settings.flatMap(g=>g.fields))assert.ok(f.hint&&f.value!=null)
 const pin=(s,signal)=>s.pins.find(p=>p.signal===signal)
 assert.equal(pin(start,'TSC_G1_IO4').otype,'opendrain')
 assert.equal(pin(start,'TSC_G1_IO1').otype,'pushpull')
 await edit('interrupt','Enabled')
 const code=await preview()
 assert.match(code,/TSC->IOSCR = 0x8U;/)
 assert.match(code,/TSC->CR = 0x77000001U;/)
 assert.match(code,/TSC->IER = 3U;/)
 assert.match(code,/GPIO_OType_OD/)
 assert.match(code,/GPIO_PinAFConfig\(GPIOA, GPIO_PinSource3, GPIO_AF_3\)/)
 assert.equal(code.match(/void TSC?_IRQHandler\(void\)\s*\{/g)?.length,1)
 assert.ok(code.includes('void '+(/STM32F05/.test(id)?'TS':'TSC')+'_IRQHandler(void)'))
 if(full){
   await assert.rejects(assign('PA3',null),/TSC|Touch Channels/)
   await assert.rejects(edit('TSC_G1_IO1','Disabled'),/TSC/)
   await assert.rejects(edit('ctpl','2 cycles'))
   await assert.rejects(edit('mcv','32767'))
   await assign('PA6','GPIO_Output')
   await assert.rejects(edit('sample2','PA6 · G2_IO3'),/PA6/)
   await assign('PA6',null)
   await edit('sample2','PA6 · G2_IO3')
   await edit('TSC_G1_IO2','Enabled')
   const swapped=await edit('sample1','PA1 · G1_IO2')
   assert.equal(pin(swapped,'TSC_G1_IO4').otype,'pushpull')
   assert.equal(pin(swapped,'TSC_G1_IO2').otype,'opendrain')
   await edit('pgpsc','HCLK / 8')
   await edit('ctph','1 cycle')
   await edit('ctpl','1 cycle')
   await edit('mcv','16383')
   await edit('spread','Enabled')
   await edit('ssd',127)
   await assert.rejects(edit('ssd',128))
   const syncPins=state.pins.filter(p=>p.candidates.includes('TSC_SYNC')).map(p=>p.name)
   const trigger=model.settings.flatMap(g=>g.fields).find(f=>f.key==='sync')
   assert.deepEqual(trigger.options.map(o=>o.value),['none',...syncPins])
   for(const pin of syncPins){
     const routed=await edit('sync',pin+' · TSC_SYNC')
     assert.deepEqual(routed.pins.filter(p=>p.signal==='TSC_SYNC').map(p=>p.name),[pin])
   }
   if(syncPins.length)await edit('rising','Rising Edge / High Level')
   else await assert.rejects(edit('sync','PB8 · TSC_SYNC'),/无效的 TSC 选项/)
   const saved=await call('open-recent',{path:state.project.path})
   assert.equal(port(saved).params.sample1,'TSC_G1_IO2')
   const multi=await preview()
   assert.match(multi,syncPins.length?/TSC->CR = 0xFF30CDU;/:/TSC->CR = 0xFF30C1U;/)
   assert.match(multi,/TSC->IOSCR = 0x42U;/)
   assert.ok(multi.includes('{ 0x11U, 0x3U }')&&multi.includes('{ 0x8U, 0x1U }'))
   assert.match(multi,/STL_TSC_BANK_COUNT 2U/)
   const back=await edit('pgpsc','HCLK / 1')
   assert.equal(port(back).params.ctpl,3)
   assert.ok(!pin(await edit('sample2','Disabled'),'TSC_G2_IO3'))
   const off=await call('nvic-change',{irq:'TSC_IRQn',key:'enabled',value:false})
   assert.equal(port(off).params.interrupt,false)
   assert.doesNotMatch(await preview(),/void TSC?_IRQHandler\(void\)|TSC->IER = 3U|NVIC_IRQChannel = TSC?_IRQn/)
 }
 const end=await toggle(false)
 assert.ok(!end.pins.some(p=>p.signal?.startsWith('TSC_')))
 return 1
}

async function auditAuxiliary(state,counts) {
 const id=state.project.deviceId
 const f1=id.includes('STM32F100')
 const full=process.argv.includes('--complex-aux')||/STM32F(051C8Tx|072CBTx|091RCTx|100RBTx)$/.test(id)
 const ids=state.peripherals.map(p=>p.instance).filter(k=>/^(COMP[12]|IRTIM|HDMI_CEC)$/.test(k))
 if(!ids.length)return
 const enable=(instance,on)=>call('set-peripheral',{instance,mode:on?'Enabled':null})
 const edit=(instance,key,value)=>call('aux-change',{instance,key,value})
 const port=(s,k)=>s.peripherals.find(p=>p.instance===k)
 const pin=(s,x)=>s.pins.find(p=>p.signal===x)?.name
 const gpio=(name,used)=>call('assign',{pin:name,signal:used?'GPIO_Output':null})
 const preview=async()=>{
   const files=await call('preview-files')
   assert.ok(files.ok,files.error)
   return files.files.filter(f=>f.path.endsWith('.c')).map(f=>f.content).join('\n')
 }
 if(full&&ids.includes('COMP1')){
   await gpio('PA1',true)
   await assert.rejects(enable('COMP1',true),/PA1/)
   assert.ok(!port(await call('refresh-state'),'COMP1').active)
   await gpio('PA1',false)
 }
 for(const k of ids){
   const s=await enable(k,true)
   const fields=port(s,k).auxiliary.flatMap(g=>g.fields)
   assert.ok(fields.length>2&&fields.every(f=>f.hint&&f.value!=null))
   if(full){
     const required=k.startsWith('COMP')?[k+'_INP',k+'_INM']:[k==='IRTIM'?'IR_OUT':'CEC']
     for(const signal of required){
       const pad=pin(s,signal)
       await assert.rejects(gpio(pad,false),new RegExp(signal))
       await assert.rejects(gpio(pad,true),new RegExp(signal))
       assert.equal(pin(await call('refresh-state'),signal),pad)
     }
   }
   if(k.startsWith('COMP')){
     const first=k==='COMP1'
     assert.equal(pin(s,k+'_INP'),first?'PA1':'PA3')
     assert.equal(pin(s,k+'_INM'),first?'PA0':'PA2')
     assert.equal(fields.find(f=>f.key==='inverting').options.some(o=>o.value==='dac2'),
       state.pins.some(p=>p.candidates.includes('DAC_OUT2')))
     await edit(k,'interrupt','Enabled')
     if(first){
       assert.equal(pin(await edit(k,'inverting','1/2 VREFINT'),'COMP1_INM'),undefined)
       await edit(k,'edge','Rising / Falling')
       if(full){
         await gpio('PA6',true)
         await assert.rejects(edit(k,'routePin','PA6'),/PA6/)
         await gpio('PA6',false)
         assert.equal(pin(await edit(k,'routePin','PA6'),'COMP1_OUT'),'PA6')
       }
     }
   }else if(k==='IRTIM'){
     const pb9=state.pins.some(p=>p.name==='PB9'&&p.candidates.includes('IR_OUT'))
     assert.equal(pin(s,'IR_OUT'),pb9?'PB9':'PA13')
     const mux=/STM32F09[18]/.test(id)
     assert.equal(fields.some(f=>f.key==='envelope'),mux)
     if(mux)await edit(k,'envelope','USART1')
     else if(full)await assert.rejects(edit(k,'envelope','USART1'))
   }else{
     assert.ok(pin(s,'CEC'))
     assert.equal(fields.some(f=>f.key==='prescaler'),f1)
     await edit(k,'interrupt','Enabled')
     if(f1){
       if(full)await edit(k,'routePin','PB10')
       await edit(k,'address',3)
     }else{
       await edit(k,'ownAddress',14)
       if(full){
         await assert.rejects(edit(k,'ownAddress',15))
         await edit(k,'stopReception','Enabled')
         await edit(k,'listen','Enabled')
         await assert.rejects(edit(k,'stopReception','Enabled'))
       }
     }
   }
   counts[k]=(counts[k]??0)+1
 }
 const code=await preview()
 if(ids.includes('COMP1')){
   assert.match(code,/COMP_InvertingInput_1_2VREFINT/)
   assert.match(code,/EXTI_Trigger_Rising_Falling/)
   assert.equal(code.match(/void ADC1_COMP_IRQHandler\(void\)/g)?.length,1)
   assert.equal(code.match(/NVIC_IRQChannel = ADC1_COMP_IRQn;/g)?.length,1)
   assert.match(code,/EXTI_GetITStatus\(EXTI_Line21\)/)
   assert.match(code,/EXTI_GetITStatus\(EXTI_Line22\)/)
   if(full){
     await edit('COMP1','interrupt','Disabled')
     await call('nvic-change',{irq:'ADC1_COMP_IRQn',key:'preempt',value:2})
     const saved=await call('open-recent',{path:state.project.path})
     assert.equal(port(saved,'COMP1').params.interrupt,false)
     assert.equal(port(saved,'COMP2').irqs[0].preempt,2)
     const partial=await preview()
     assert.doesNotMatch(partial,/EXTI_GetITStatus\(EXTI_Line21\)/)
     assert.match(partial,/EXTI_GetITStatus\(EXTI_Line22\)/)
   }
 }
 if(ids.includes('HDMI_CEC')){
   assert.ok(code.includes('void '+(f1||/STM32F05/.test(id)?'CEC':'CEC_CAN')+'_IRQHandler(void)'))
   assert.ok(code.includes('CEC_OwnAddressConfig('+(f1?3:14)+'U);'))
   if(f1){
     assert.ok(code.includes('CEC_SetPrescaler('+(Math.round(state.clock.pclk1/20000)-1)+'U);'))
     assert.match(code,/GPIO_Mode_AF_OD/)
     if(full)assert.match(code,/GPIO_PinRemapConfig\(GPIO_Remap_CEC, ENABLE\)/)
   }else{
     assert.match(code,/GPIO_OType_OD/)
     assert.match(code,/CEC_ClearITPendingBit\(CEC_IT_RXEND\)/)
     if(full)assert.match(code,/CEC_StopReception_Off/)
   }
 }
 if(ids.includes('IRTIM')){
   assert.match(code,/STL_IRTIM_Init\(\);/)
   assert.equal(code.includes('SYSCFG_IRDAEnvSelection('),/STM32F09[18]/.test(id))
 }
 if(id.endsWith('STM32F072CBTx')){
   const adc=state.peripherals.find(p=>/^ADC\d*$/.test(p.instance)).instance
   await call('set-peripheral',{instance:adc,mode:'Enabled',params:{channels:[{channel:'7'}]}})
   const shared=(key,value)=>call('nvic-change',{irq:'ADC1_COMP_IRQn',key,value})
   const local=(source,value)=>call('nvic-change',{irq:'ADC1_COMP_IRQn',key:'enabled',source,value})
   const localAdc=await local(adc,true)
   assert.ok(!port(localAdc,'COMP1').params.interrupt)
   assert.ok(port(localAdc,'COMP2').params.interrupt)
   assert.equal(port(localAdc,adc).irqs.find(r=>r.irq==='ADC1_COMP_IRQn').preempt,2)
   await local('COMP1',true)
   const active=await shared('preempt',1)
   for(const k of [adc,'COMP1','COMP2'])assert.equal(port(active,k).irqs.find(r=>r.irq==='ADC1_COMP_IRQn').preempt,1)
   const combined=await preview()
   assert.equal(combined.match(/void ADC1_COMP_IRQHandler\(void\)/g)?.length,1)
   assert.match(combined,/ADC_IT_EOC/)
   for(const n of [21,22])assert.ok(combined.includes('EXTI_GetITStatus(EXTI_Line'+n+')'))
   const single=await local('COMP2',false)
   assert.ok(port(single,'COMP1').params.interrupt)
   assert.ok(!port(single,'COMP2').params.interrupt)
   assert.ok(port(single,adc).irqs.some(r=>r.irq==='ADC1_COMP_IRQn'&&r.enabled))
   const off=await shared('enabled',false)
   for(const k of [adc,'COMP1','COMP2'])assert.ok(!port(off,k).irqs.some(r=>r.irq==='ADC1_COMP_IRQn'&&r.enabled))
   await enable(adc,false)
   await enable('CAN',true)
   const bus=(key,value,source)=>call('nvic-change',{irq:'CEC_CAN_IRQn',key,value,source})
   await bus('preempt',3)
   await bus('enabled',true,'CAN')
   const canOnly=await bus('enabled',false,'HDMI_CEC')
   assert.equal(port(canOnly,'HDMI_CEC').params.interrupt,false)
   const can=port(canOnly,'CAN').irqs.find(r=>r.irq==='CEC_CAN_IRQn')
   assert.ok(can.enabled&&can.preempt===3)
   await bus('enabled',false)
   await enable('CAN',false)
 }
 if(f1&&full){
   const cec=(key,value)=>call('nvic-change',{irq:'CEC_IRQn',key,value})
   await cec('sequence',true)
   const ordered=await preview()
   assert.match(ordered,/NVIC_EnableIRQ\(CEC_IRQn\)/)
   assert.doesNotMatch(ordered,/NVIC_IRQChannel = CEC_IRQn/)
   await cec('handlers',false)
   assert.match(await preview(),/#if 0 [^\n]*\nvoid CEC_IRQHandler/)
   await cec('handlers',true)
   await cec('sequence',false)
 }
 for(const k of ids)await enable(k,false)
 const end=await call('refresh-state')
 assert.ok(!end.pins.some(p=>/^(COMP[12]_|CEC$|IR_OUT$)/.test(p.signal)))
}
async function auditCrc(state){
 const id=state.project.deviceId
 const f0=id.includes('STM32F0'),custom=/STM32F0(71|72|78|91|98)/.test(id)
 const fields=s=>s.peripherals.find(p=>p.instance==='CRC').crc[0].fields
 const edit=(key,value)=>call('crc-change',{instance:'CRC',key,value})
 const initial=await call('set-peripheral',{instance:'CRC',mode:'Enabled'})
 assert.equal(fields(initial).some(f=>f.key==='polynomial'),custom)
 assert.equal(fields(initial).some(f=>f.key==='initial'),f0)
 if(custom){
   await edit('width','16-bit')
   await edit('polynomial',32773)
   await assert.rejects(edit('polynomial',65537))
   await assert.rejects(edit('polynomial',16))
 }else if(id.includes('STM32F042'))await assert.rejects(edit('width','8-bit'))
 if(f0){
   await edit('initial',42)
   await edit('reverseIn','Byte')
   await edit('reverseOut','Enabled')
 }
 const preview=await call('preview-files')
 assert.ok(preview.ok,preview.error)
 const crc=preview.files.find(f=>f.path.endsWith('stl_crc.c')).content
 assert.ok(crc.includes('CRC_ResetDR();'))
 assert.ok(preview.files.some(f=>f.path.endsWith('main.c')&&f.content.includes('STL_CRC_Init();')))
 assert.equal(crc.includes('CRC_SetPolynomial('),custom)
 assert.equal(crc.includes('CRC_PolynomialSizeSelect('),custom)
 if(custom)assert.ok(crc.includes('CRC_PolSize_16')&&crc.includes('CRC_SetPolynomial(32773U)'))
 assert.equal(crc.includes('CRC_SetInitRegister(42U)'),f0)
 assert.equal(crc.includes('CRC_ReverseInputData_8bits'),f0)
 assert.equal(crc.includes('CRC_ReverseOutputDataCmd(ENABLE)'),f0)
 if(process.argv.includes('--core-peripherals')){
   const restored=fields(await call('open-recent',{path:state.project.path}))
   if(custom)assert.equal(restored.find(f=>f.key==='polynomial').value,32773)
   if(f0)assert.equal(restored.find(f=>f.key==='initial').value,42)
 }
 if(id.includes('STM32F072CBTx')){
   const saved=await call('open-recent',{path:state.project.path})
   assert.equal(fields(saved).find(f=>f.key==='polynomial').value,32773)
   for(const n of [7,8,16,32]){
     const r=await edit('width',n+'-bit')
     assert.equal(fields(r).find(f=>f.key==='initial').value,2**n-1)
   }
 }
 await call('set-peripheral',{instance:'CRC',mode:null})
 return Number(custom)
}
async function auditRtc(state,full) {
 const {deviceId:id,family}=state.project
 const f1=family==='STM32F1', f4=family==='STM32F4'
 const port=s=>s.peripherals.find(p=>p.instance==='RTC')
 const field=(s,key)=>Object.values(port(s).rtc).flat().flatMap(c=>c.fields).find(f=>f.key===key)
 const edit=(key,value)=>call('rtc-change',{instance:'RTC',key,value})
 const vector=(irq,key,value)=>call('nvic-change',{irq,key,value})
 const lse=state.pins.some(p=>p.candidates.includes('RCC_OSC32_IN'))
 const irq=f1?'RTCAlarm_IRQn':f4?'RTC_Alarm_IRQn':'RTC_IRQn'
 const start=await call('set-peripheral',{instance:'RTC',mode:'Enabled',params:{
    alarmAEnable:true,alarmAInterrupt:true,...(f4?{alarmBEnable:true,alarmBInterrupt:true}:{})
 }})
 assert.equal(start.nativeClock.rtcSource,lse?'lse':'lsi')
 assert.ok(start.nativeVectors.some(q=>q.irq===irq&&q.enabled))
 assert.equal(!!field(start,'prescaler'),f1)
 assert.equal(!!field(start,'alarmBEnable'),f4)
 assert.equal(!!field(start,'output'),lse)
 assert.equal(!!field(start,'wakeupEnable'),f4||/STM32F0(30.C|70.B|71|72|78|91|98)/.test(id))
 assert.equal(!!field(start,'timestampEnable'),!f1&&lse)
 for(const card of Object.values(port(start).rtc).flat()){
   assert.ok(card.title&&card.fields.length)
   for(const f of card.fields)assert.ok(f.label&&f.hint&&f.value!=null,f.key)
 }
 const preview=await call('preview-files')
 assert.ok(preview.ok,preview.error)
 const code=preview.files.filter(f=>f.path.endsWith('.c')).map(f=>f.content).join('\n')
 assert.ok(code.includes('STL_RTC_Init();'))
 assert.match(code,/EXTI_ClearITPendingBit\(EXTI_Line17\)/)
 assert.ok(code.includes('RTC_ITConfig('+(f1?'RTC_IT_ALR':'RTC_IT_ALRA')+', ENABLE)'))
 assert.equal(code.includes('RTC_AlarmCmd(RTC_Alarm_B, ENABLE)'),f4)
 assert.equal(code.split('NVIC_IRQChannel = '+irq+';').length,2)
 if(full){
   await assert.rejects(edit(f1?'prescaler':'asyncPrescaler',f1?1048576:128))
   if(lse) await edit('clockSource',f4?'LSI · 32 kHz':'LSI · 40 kHz')
   if(f1){
     await edit('prescaler',0)
     await edit('secondInterrupt','Enabled')
     await edit('alarmValue',4294967295)
   }else{
     await edit('timeHour',23)
     const twelve=await edit('hourFormat','12-hour')
     assert.equal(field(twelve,'timeHour').value,11)
     assert.equal(field(twelve,'timeAmPm').value,'PM')
     await edit('dateDay',31)
     assert.equal(field(await edit('dateMonth',2),'dateDay').value,29)
     assert.equal(field(await edit('dateYear',1),'dateDay').value,28)
     if(field(start,'wakeupEnable')){
       await edit('wakeupEnable','Enabled')
       await edit('wakeupInterrupt','Enabled')
     }
   }
   if(lse){
     await call('assign',{pin:'PC13',signal:'GPIO_Output'})
     await assert.rejects(edit('calibrationOutput','Enabled'),/冲突/)
     if(f4)await assert.rejects(vector('TAMP_STAMP_IRQn','enabled',true),/冲突/)
     assert.equal((await call('refresh-state')).pins.find(p=>p.name==='PC13').signal,'GPIO_Output')
     await call('assign',{pin:'PC13',signal:null})
     const out=await edit('calibrationOutput','Enabled')
     assert.ok(out.pins.some(p=>p.signal?.startsWith('RTC_')))
     await edit('calibrationOutput','Disabled')
     if(!f1){
       if(f4){
         const stamp=await vector('TAMP_STAMP_IRQn','enabled',true)
         assert.equal(stamp.pins.find(p=>p.name==='PC13').signal,'RTC_AF1')
       }else{
         await edit('timestampEnable','Enabled')
         await edit('timestampInterrupt','Enabled')
       }
     }
   }
   const priority=await vector(irq,'preempt',2)
   assert.equal(priority.nativeVectors.find(q=>q.irq===irq).preempt,2)
   const saved=await call('open-recent',{path:state.project.path})
   assert.equal(saved.nativeVectors.find(q=>q.irq===irq).preempt,2)
   assert.equal(field(saved,'alarmAInterrupt').value,'Enabled')
   const updated=await call('preview-files')
   assert.ok(updated.ok,updated.error)
   const c=updated.files.filter(f=>f.path.endsWith('.c')).map(f=>f.content).join('\n')
   if(f1) assert.ok(c.includes('RTC_SetPrescaler(0U)')&&c.includes('RTC_SetAlarm(4294967295U)'))
   else{
     assert.ok(c.includes('time.RTC_H12 = RTC_H12_PM'))
     if(lse)assert.ok(c.includes('RTC_ClearITPendingBit(RTC_IT_TS)'))
     if(field(start,'wakeupEnable'))assert.ok(c.includes('RTC_ClearITPendingBit(RTC_IT_WUT)'))
   }
   const off=await vector(irq,'enabled',false)
   assert.equal(field(off,'alarmAInterrupt').value,'Disabled')
   if(f4)assert.equal(field(off,'alarmBInterrupt').value,'Disabled')
 }
 const end=await call('set-peripheral',{instance:'RTC',mode:null})
 assert.ok(!port(end).active)
}
async function auditWatchdogs(state,full) {
 const f0 = state.project.family === 'STM32F0'
 const enable = (instance,on) => call('set-peripheral',{instance,mode:on?'Enabled':null})
 const edit = (instance,key,value) => call('watchdog-change',{instance,key,value})
 const vector = (key,value) => call('nvic-change',{irq:'WWDG_IRQn',key,value})
 const port = (s,id) => s.peripherals.find(p=>p.instance===id)
 const irq = s => s.nativeVectors.find(q=>q.irq==='WWDG_IRQn')
 const code = async () => {
   const r = await call('preview-files')
   assert.ok(r.ok,r.error)
   return r.files.filter(f=>f.path.endsWith('.c')).map(f=>f.content).join('\n')
 }
 const independent = port(await enable('IWDG',true),'IWDG').watchdog
 assert.equal(independent.basic.some(f=>f.key==='window'),f0)
 assert.equal(independent.timeout,state.project.family==='STM32F4'?'512 ms':'409.6 ms')
 const start = await enable('WWDG',true)
 assert.deepEqual(irq(start).owners,['WWDG'])
 assert.equal(irq(start).enabled,false)
 assert.equal(port(start,'WWDG').watchdog.fraction,47/64)
 const ready = await edit('WWDG','ewi','Enabled')
 assert.equal(irq(ready).enabled,true)
 assert.ok(port(ready,'WWDG').watchdog.basic.some(f=>f.key==='ewiPreempt'))
 assert.equal(port(ready,'WWDG').watchdog.basic.some(f=>f.key==='ewiSub'),!f0)
 for(const id of ['IWDG','WWDG']){
   const m=port(ready,id).watchdog
   for(const field of [...m.basic,...m.timing]) assert.ok(field.label && field.hint && field.value!=null)
 }
 const enabled=await code()
 assert.match(enabled,/IWDG_SetReload\(4095U\)/)
 assert.match(enabled,/WWDG_EnableIT\(\)/)
 assert.equal(enabled.match(/NVIC_IRQChannel = WWDG_IRQn/g)?.length,1)
 assert.equal(enabled.match(/void WWDG_IRQHandler\(void\)\s*\{[^}]*WWDG_ClearFlag\(\)/g)?.length,1)
 if(full){
   await edit('IWDG','prescaler','16')
   await edit('IWDG','reload',2047)
   await assert.rejects(edit('IWDG','reload',4096))
   await assert.rejects(edit('IWDG','prescaler','3'))
   if(f0) await edit('IWDG','window',1023)
   else await assert.rejects(edit('IWDG','window',1023))
   await edit('WWDG','prescaler','8')
   await edit('WWDG','counter',112)
   await edit('WWDG','window',96)
   await assert.rejects(edit('WWDG','counter',63))
   await assert.rejects(edit('WWDG','window',128))
   assert.equal(irq(await edit('WWDG','ewiPreempt',2)).preempt,2)
   await vector('preempt',1)
   const saved=await call('open-recent',{path:state.project.path})
   const windowed=port(saved,'WWDG').watchdog
   assert.equal(windowed.basic.find(f=>f.key==='ewiPreempt').value,1)
   assert.equal(windowed.fraction,16/49)
   assert.equal(port(saved,'IWDG').watchdog.fraction,f0?0.5:0)
   const custom = await code()
   assert.match(custom,/WWDG_SetPrescaler\(WWDG_Prescaler_8\)/)
   assert.match(custom,/WWDG_SetWindowValue\(96U\)/)
   assert.match(custom,/WWDG_Enable\(112U\)/)
   assert.match(custom,/IWDG_SetReload\(2047U\)/)
   assert.match(custom,/IWDG_FLAG_RVU/)
   if(f0) {
     assert.match(custom,/IWDG_SetWindowValue\(1023U\)/)
     assert.doesNotMatch(custom,/IWDG_ReloadCounter\(\)/)
     assert.ok(custom.indexOf('IWDG_Enable();')<custom.indexOf('IWDG_WriteAccessCmd('))
   }
   await vector('initEnabled',false)
   assert.doesNotMatch(await code(),/NVIC_IRQChannel = WWDG_IRQn/)
   await vector('initEnabled',true)
   const off=await vector('enabled',false)
   assert.equal(port(off,'WWDG').watchdog.basic.find(f=>f.key==='ewi').value,'Disabled')
   assert.doesNotMatch(await code(),/WWDG_EnableIT\(|void WWDG_IRQHandler\(/)
   assert.equal(port(await vector('enabled',true),'WWDG').params.ewi,true)
 }
 await enable('IWDG',false)
 const stopped=await enable('WWDG',false)
 assert.ok(!irq(stopped)?.owners.length)
 return 2
}
async function auditDac(state, full) {
 const ports = state.peripherals.filter(p => /^DAC1?$/.test(p.instance))
 let count = 0
 for (const {instance,kind} of ports) {
   assert.equal(kind,'dac')
   const port = s => s.peripherals.find(p=>p.instance===instance)
   const edit = (key,value) => call('dac-change',{instance,key,value})
   const pins = s => s.pins.filter(p=>p.signal?.startsWith(instance+'_OUT')).map(p=>p.name).sort()
   const preview = async () => {
     const r = await call('preview-files')
     assert.ok(r.ok,r.error)
     return r.files.filter(f=>f.path.endsWith('.c')).map(f=>f.content).join('\n')
   }
   const start = await call('set-peripheral',{instance,mode:'Enabled'})
   const model = port(start).dac
   const dual = state.pins.some(p=>p.candidates.includes(instance+'_OUT2'))
   count += dual ? 2 : 1
   assert.equal(!!model.out2.length,dual)
   assert.deepEqual(pins(start),['PA4'])
   const irq = port(start).irqs.some(q=>q.irq==='TIM6_DAC_IRQn')
   assert.equal(model.out1.some(f=>f.key==='out1Underrun'),irq)
   for(const field of Object.values(model).flat())assert.ok(field.label && field.hint && field.options.length)
   const triggers = model.out1.find(f=>f.key==='out1Trigger').options.map(o=>o.value)
   if (/STM32F10[13]/.test(state.project.deviceId)) assert.ok(!triggers.includes('t3trgo'))
   const first = await preview()
   assert.match(first,/DAC_Cmd\(DAC_Channel_1, ENABLE\)/)
   assert.doesNotMatch(first,/DAC_Cmd\(DAC_Channel_2, ENABLE\)/)
   if(dual) {
     if(full) {
       await call('assign',{pin:'PA5',signal:'GPIO_Output'})
       await assert.rejects(edit('out2','Enabled'),/冲突/)
       assert.deepEqual(pins(await call('refresh-state')),['PA4'])
       await call('assign',{pin:'PA5',signal:null})
     }
     assert.deepEqual(pins(await edit('out2','Enabled')),['PA4','PA5'])
     assert.deepEqual(pins(await edit('out1','Disabled')),['PA5'])
   } else await assert.rejects(edit('out2','Enabled'))
   const n = dual ? 2 : 1, k = 'out'+n
   await edit(k+'Trigger','Software Trigger')
   await edit(k+'Wave','Noise Wave')
   await edit(k+'Amplitude','31')
   const noise = await preview()
   assert.match(noise,/DAC_LFSRUnmask_Bits4_0/)
   assert.match(noise,/DAC_Trigger_Software/)
   assert.doesNotMatch(noise,/dac_trigger_[12]\(/)
   if(dual) assert.doesNotMatch(noise,/DAC_Cmd\(DAC_Channel_1, ENABLE\)/)
   if(full) {
     const ext = state.pins.filter(p=>p.candidates.includes(instance+'_EXTI9')).map(p=>p.name).sort()
     await call('assign',{pin:ext[0],signal:'GPIO_Output'})
     await assert.rejects(edit(k+'Trigger','EXTI Line 9'),/冲突/)
     await call('assign',{pin:ext[0],signal:null})
     await edit(k+'Trigger','EXTI Line 9')
     await edit('extiPin',ext.at(-1))
     await edit('extiEdge','Falling Edge')
     await edit(k+'Wave','Triangle Wave')
     if(irq) await edit(k+'Underrun','Enabled')
     const reopened = await call('open-recent',{path:state.project.path})
     assert.equal(reopened.pins.find(p=>p.label==='DAC_EXTI9')?.name,ext.at(-1))
     assert.equal(port(reopened).params[k+'Amplitude'],'31')
     const routes = db.profiles[db.devices[state.project.deviceId.split('/').at(-1)]].routes
     const request = Object.keys(routes).find(x=>x.startsWith('DAC') && x.endsWith(String(n)))
     if(model.common.some(f=>f.key==='tim67DacDmaRemap')) await edit('tim67DacDmaRemap','DMA1 Channel 3 / 4')
     const [stream,channel] = Object.entries(routes[request])[0]
     const dma = [{request,stream,channel,direction:'m2p',mode:'normal',memInc:true,periphDataWidth:'halfword',memDataWidth:'halfword'}]
     await call('set-peripheral-config',{instance,patch:{dma}})
     await assert.rejects(edit(k,'Disabled'),/DMA/)
     if(irq) {
       const t = await call('set-peripheral',{instance:'TIM6',mode:'Enabled'})
       const irqs = t.peripherals.find(p=>p.instance==='TIM6').irqs.map(q=>({...q,enabled:true}))
       await call('set-peripheral-config',{instance:'TIM6',patch:{irqs}})
     }
     const code = await preview()
     assert.match(code,/DAC_TriangleAmplitude_31/)
     assert.match(code,/EXTI_Mode_Event/)
     assert.match(code,/EXTI_Trigger_Falling/)
     assert.ok(code.includes('DAC->DHR12R'+n))
     assert.ok(code.indexOf('DMA_Cmd(')>=0 && code.indexOf('DMA_Cmd(')<code.indexOf('DAC_DMACmd(DAC_Channel_'+n))
     assert.equal(code.includes('DAC_ITConfig(DAC_Channel_'+n),irq)
     if(irq) {
       assert.equal(code.match(/void TIM6_DAC_IRQHandler\(void\)\s*\{/g)?.length,1)
       assert.match(code,/TIM_ClearITPendingBit\(TIM6, TIM_IT_Update\)/)
       assert.ok(code.includes('DAC_ClearITPendingBit(DAC_Channel_'+n))
       await call('set-peripheral',{instance:'TIM6',mode:null})
     }
   }
   const stopped = await call('set-peripheral',{instance,mode:null})
   assert.deepEqual(pins(stopped),[])
   assert.ok(!stopped.pins.some(p=>p.label==='DAC_EXTI9'))
 }
 return count
}
// Exercise the same project handlers used by the GPUI DMA and middleware pages.
async function auditStageOne(state,stats){
  const {deviceId,family,path}=state.project
  const f4=family==='STM32F4',f0=family==='STM32F0'
  const build=process.argv.includes('--compile-stage')
  const bump=k=>stats[k]=(stats[k]??0)+1
  const profile=db.profiles[db.devices[deviceId.split('/').at(-1)]]
  const patch=(instance,patch)=>call('set-peripheral-config',{instance,patch})
  const enable=(instance,on)=>call('set-peripheral',{instance,mode:on?'Enabled':null})
  const open=()=>call('open-recent',{path})
  const preview=async()=>{
    const result=await call('preview-files')
    assert.ok(result.ok,result.error)
    return result.files.filter(f=>/^Core\/.*\.[ch]$/.test(f.path)).map(f=>f.content).join('\n')
  }
  const adc=state.peripherals.find(p=>p.kind==='adc').instance
  const request=Object.keys(profile.routes).find(k=>/^ADC1?$/.test(k))
  const stream=Object.keys(profile.routes[request])[0]
  const irq=profile.slots[stream]
  const port=s=>s.peripherals.find(p=>p.instance===adc)
  const setMemory=dma=>patch('MEMTOMEM',{dma})
  const row={request:'MEMTOMEM',priority:'high',mode:'normal',memInc:true,periphInc:true,
    memDataWidth:'halfword',periphDataWidth:'halfword',direction:'m2m',useFifo:f4}
  const slots=Object.keys(profile.routes.MEMTOMEM)
  const mem=slots.filter(s=>s!==stream).slice(0,2).map(stream=>({...row,stream}))
  assert.equal(mem.length,2)
  if(build)await call('update-project',{toolchain:'cmake-gcc',structure:'current',sdkMode:'copy',sdkCopyAll:false})
  await setMemory(mem)
  const copies=await preview()
  assert.ok(copies.includes('#include "stl_dma_memory.h"'))
  for(const {stream} of mem){
    const signature='void STL_'+stream.replace(' ','_')+'_Copy(void *dst, const void *src, uint16_t count)'
    assert.ok(copies.includes(signature+';')&&copies.includes(signature+'\n{'))
  }
  assert.ok(copies.includes(f4?'DMA_DIR_MemoryToMemory':'DMA_M2M_Enable'))
  await assert.rejects(setMemory([mem[0],mem[0]]),/冲突/)
  await assert.rejects(setMemory([{...mem[0],doubleBuffer:true}]))
  assert.equal((await open()).dmaMemory.length,2)
  if(build){await compileCurrent();console.log('ARM GCC OK',deviceId,'MemToMem')}
  await enable(adc,true)
  const dma={...row,request,stream,direction:'p2m',periphInc:false,doubleBuffer:f4,...(f4?{buffer:'0x20000800',buffer2:'0x20001000'}:{})}
  const update=d=>patch(adc,{dma:[d]})
  await setMemory([{...row,stream}])
  await assert.rejects(update(dma),/冲突/)
  await setMemory(mem)
  const active=await update(dma)
  assert.ok(active.nativeVectors.some(q=>q.irq===irq&&q.owners.includes(adc)))
  if(f4){
    assert.equal(port(active).dma[0].mode,'circular')
    await assert.rejects(update({...dma,buffer2:'0x20001001'}),/对齐/)
    await assert.rejects(update({...dma,buffer2:'0X20000800U'}),/相同/)
    const source=await preview()
    assert.ok(source.includes('0x20000800')&&source.includes('DMA_DoubleBufferModeConfig(')&&source.includes('0x20001000'))
    assert.equal(port(await open()).dma[0].buffer2,'0x20001000')
    await update({...dma,doubleBuffer:false,mode:'normal'})
    assert.ok(!(await preview()).includes('DMA_DoubleBufferModeConfig('))
    bump('double')
  }else await assert.rejects(update({...dma,doubleBuffer:true}),/双缓冲/)
  await call('nvic-change',{irq,key:'enabled',value:true})
  const handler=profile.vectors[irq]
  const saved=await open()
  assert.ok(handler&&port(saved).irqs.some(q=>q.irq===irq&&q.enabled))
  assert.ok(saved.nativeVectors.find(q=>q.irq===irq)?.enabled)
  assert.match(await preview(),/DMA_ITConfig\(/)
  const released=await patch(adc,{dma:[]})
  assert.ok(!released.nativeVectors.some(q=>q.irq===irq&&q.owners.includes(adc)))
  await enable(adc,false)
  await setMemory([])
  assert.ok(!(await preview()).includes('_Copy(void *dst'))
  bump('dmaNvic')
  if(f4)for(const [instance,defaultRequest,width] of [
    ['USART1','USART1_TX','byte'],['I2C1','I2C1_RX','byte'],['SPI1','SPI1_TX','byte'],
    ['I2S2','SPI2_TX','halfword'],['SAI1','SAI1_A','halfword'],['SDIO','SDIO_RX','word'],
    ['DCMI','DCMI','word']
  ]){
    if(!state.peripherals.some(p=>p.instance===instance))continue
    const live=await call('set-peripheral',{instance,mode:instance==='USART1'?'Asynchronous':'Enabled'})
    const bus=live.peripherals.find(p=>p.instance===instance).busDma
    const request=bus?.suffix?defaultRequest.replace(/_TX$/,bus.suffix):defaultRequest
    const stream=Object.keys(profile.routes[request]??{})[0]
    assert.ok(stream,request)
    const row={request,stream,direction:request.endsWith('_RX')||instance==='DCMI'?'p2m':'m2p',
      priority:'high',mode:'normal',doubleBuffer:true,memInc:true,periphInc:false,
      periphDataWidth:width,memDataWidth:width}
    await patch(instance,{dma:[row]})
    const source=await preview()
    assert.ok(source.includes('DMA_DoubleBufferModeConfig('+stream.replace(' ','_')),request)
    assert.ok(source.includes('DMA_DoubleBufferModeCmd('+stream.replace(' ','_')),request)
    if(build){await compileCurrent();console.log('ARM GCC OK',deviceId,request)}
    if(instance==='SDIO'){
      assert.ok(source.includes('STL_SDIO_PrepareRxDMA(uint32_t *buffer, uint16_t words, uint32_t *buffer2)'))
      await patch(instance,{dma:[{...row,buffer2:'0x20001000'}]})
      const fixed=await preview()
      assert.ok(fixed.includes('STL_SDIO_PrepareRxDMA(uint32_t *buffer, uint16_t words)'))
      assert.ok(fixed.includes('buffer2 = (uint32_t *)536875008U'))
      if(build){await compileCurrent();console.log('ARM GCC OK',deviceId,'SDIO fixed')}
    }
    await patch(instance,{dma:[]})
    await enable(instance,false)
    bump('double'+instance)
  }
  for(const {instance} of state.peripherals.filter(p=>p.kind==='usb')){
    await enable(instance,true)
    await patch(instance,{constants:[{name:'USB_TEST_PACKET',value:'64U'}]})
    const saved=await open()
    assert.equal(saved.peripherals.find(p=>p.instance===instance).constants[0].value,'64U')
    assert.match(await preview(),/#define USB_TEST_PACKET 64U/)
    if(build){await compileCurrent();console.log('ARM GCC OK',deviceId,instance,'constants')}
    await patch(instance,{constants:[]})
    assert.ok(!(await preview()).includes('USB_TEST_PACKET'))
    await enable(instance,false)
    bump('usbConstants')
  }
  const toggle=value=>call('middleware-toggle',{id:'FreeRTOS',value})
  const api=cmsis=>call('middleware-edit',{id:'FreeRTOS',key:'cmsisV2',value:cmsis?'CMSIS-RTOS v2':'FreeRTOS native'})
  await toggle(true)
  for(const cmsis of [false,true]){
    await api(cmsis)
    await toggle(false)
    await toggle(true)
    const saved=await open()
    assert.equal(saved.project.middlewareConfig.freertos.cmsisV2,cmsis)
    assert.equal(saved.project.rtosMode,cmsis?'cmsis-rtos-v2':'freertos')
    const source=await preview()
    assert.match(source,cmsis?/osThreadNew\(/:/xTaskCreate(?:Static)?\(/)
    if(!cmsis)assert.doesNotMatch(source,/\bosKernelStart\(/)
    if(build){await compileCurrent();console.log('ARM GCC OK',deviceId,cmsis?'CMSIS':'native')}
    bump(cmsis?'cmsis':'native')
  }
  await toggle(false)
  if(build&&f0){await compileCurrent();console.log('ARM GCC OK',deviceId,'USB and RTOS disabled')}
}

async function compileCurrent(reportId){
  const gen=await call('generate')
  assert.ok(gen.ok,gen.error)
  const buildDir=join(gen.outDir,'build-test')
  const cmake=args=>{
    try{execFileSync('cmake',args,{windowsHide:true,encoding:'utf8',timeout:120000})}
    catch(e){throw Error([e.message,e.stdout?.split('\n').filter(line=>/error:|undefined reference|FAILED/.test(line)).slice(0,15).join('\n'),e.stdout?.slice(-1200),e.stderr?.slice(-1200)].join('\n'))}
  }
  cmake(['-S',gen.outDir,'-B',buildDir,'-G','Ninja'])
  assert.match(await readFile(join(buildDir,'build.ninja'),'utf8'),/arm-none-eabi-gcc|mcpu=cortex/)
  cmake(['--build',buildDir,'--parallel','3'])
  if(reportId){
    const elf=(await readdir(buildDir)).find(f=>f.endsWith('.elf'))
    assert.ok(elf,'Missing ELF')
    const size=execFileSync('arm-none-eabi-size',[join(buildDir,elf)],{windowsHide:true,encoding:'utf8'})
    const [text,data,bss]=size.trim().split('\n').at(-1).trim().split(/\s+/).map(Number)
    assert.ok(text>0&&data>=0&&bss>=0)
    return {id:reportId,flash:text+data,ram:data+bss}
  }
}

async function auditAdcGroups(state,compile=false) {
  const {deviceId}=state.project
  const f1=state.project.family==='STM32F1'
  const port=(s,id='ADC1')=>s.peripherals.find(p=>p.instance===id)
  const edit=(key,value)=>call('adc-change',{instance:'ADC1',key,value})
  const enable=(instance,channel)=>call('set-peripheral',{instance,mode:'Enabled',params:{
    channels:[{channel:String(channel),samplingTime:f1?'6':'56'}],dmaContinuous:true}})
  const initial=await enable('ADC1',0)
  await assert.rejects(edit('dmaAccessMode','DMA mode 2'))
  const count=state.peripherals.filter(p=>p.kind==='adc').length
  if(count===1){
    assert.equal(port(initial).adc.common.find(f=>f.key==='commonMode').options.length,1)
    return count
  }
  const slots=db.profiles[db.devices[deviceId.split('/').at(-1)]].routes
  const assign=instance=>{
    const [stream,channel]=Object.entries(slots[instance])[0]
    const dma=[{request:instance,stream,channel,direction:'p2m',mode:'circular',memInc:true,
      periphDataWidth:'halfword',memDataWidth:'halfword',bufferSize:32,doubleBuffer:!f1}]
    return call('set-peripheral-config',{instance,patch:{dma}})
  }
  await assign('ADC1')
  await edit('commonMode',f1?'Regular simultaneous':'Dual regular simultaneous')
  const missing=await call('preview-files')
  assert.ok(!missing.ok&&missing.error.includes('ADC2'))
  const second=await enable('ADC2',1)
  if(f1){
    assert.equal(port(second,'ADC2').params.commonMode,'regsim')
    assert.equal(port(second).dma[0].periphDataWidth,'word')
    assert.equal(port(second).dma[0].memDataWidth,'word')
    if(compile)await call('update-project',{toolchain:'cmake-gcc',structure:'current',sdkMode:'copy',sdkCopyAll:false})
    const result=await call('preview-files')
    assert.ok(result.ok,result.error)
    const code=result.files.find(f=>f.path.endsWith('/stl_adc.c')).content
    const main=result.files.find(f=>f.path.endsWith('/main.c')).content
    assert.ok(main.indexOf('STL_ADC2_Init();')>=0&&main.indexOf('STL_ADC2_Init();')<main.indexOf('STL_ADC1_Init();'))
    assert.ok(code.includes('ADC_Mode_RegSimult;')&&code.includes('ADC_Mode_Independent;'))
    assert.ok(code.includes('ADC_ExternalTrigConvCmd(ADC2, ENABLE)'))
    assert.ok(code.includes('&ADC1->DR')&&code.includes('DMA_PeripheralDataSize_Word'))
    assert.ok(code.includes('STL_ADC1_DMA_BUFFER[128]'))
    assert.ok(!code.includes('ADC_SoftwareStartConvCmd(ADC2'))
    if(compile){
      await compileCurrent()
      console.log('ARM GCC OK',deviceId,'2 ADCs shared DMA')
    }
    const independent=await call('adc-change',{instance:'ADC2',key:'commonMode',value:'Independent mode'})
    assert.equal(port(independent).params.commonMode,'independent')
    assert.equal(port(independent).dma[0].periphDataWidth,'halfword')
    return count
  }
  await assign('ADC2')
  await assert.rejects(edit('dmaAccessMode','DMA mode 2'),/ADC2/)
  await call('set-peripheral-config',{instance:'ADC2',patch:{dma:[]}})
  if(compile)await call('update-project',{toolchain:'cmake-gcc',structure:'current',sdkMode:'copy',sdkCopyAll:false})
  for(let n=2;n<=count;n++){
    if(n===3){
      await enable('ADC3',2)
      await edit('commonMode','Triple regular simultaneous')
    }
    for(const mode of [1,2,3]){
      const live=await edit('dmaAccessMode','DMA mode '+mode)
      const width=mode===2?'word':'halfword'
      assert.equal(port(live).dma[0].periphDataWidth,width)
      assert.equal(port(live).dma[0].memDataWidth,width)
      assert.equal(port(live).busDma.width,width)
      assert.equal(port(live,'ADC'+n).busDma.blocked,true)
      await assert.rejects(assign('ADC2'),/ADC1/)
      const result=await call('preview-files')
      assert.ok(result.ok,result.error)
      const code=result.files.find(f=>f.path.endsWith('/stl_adc.c')).content
      const main=result.files.find(f=>f.path.endsWith('/main.c')).content
      assert.equal(code.match(/ADC_CommonInit\(/g)?.length,1)
      assert.ok(code.includes('ADC_DMAAccessMode_'+mode))
      assert.ok(code.includes(n===2?'ADC_DualMode_RegSimult':'ADC_TripleMode_RegSimult'))
      assert.ok(code.includes('ADC_MultiModeDMARequestAfterLastTransferCmd(ENABLE)'))
      assert.ok(code.includes('&ADC->CDR'))
      assert.ok(code.includes('STL_ADC1_DMA_BUFFER_2['+(mode===2?128:64)+']'))
      assert.equal(code.match(/ADC_SoftwareStartConv\(/g)?.length,1)
      assert.ok(code.includes('ADC_SoftwareStartConv(ADC1)'))
      for(let i=2;i<=n;i++){
        const slave=main.indexOf('STL_ADC'+i+'_Init();')
        assert.ok(slave>=0&&slave<main.indexOf('STL_ADC1_Init();'))
      }
      if(compile&&mode===2){
        await compileCurrent()
        console.log('ARM GCC OK',deviceId,n+' ADCs shared DMA')
      }
    }
  }
  const independent=await edit('commonMode','Independent mode')
  assert.equal(port(independent).params.dmaAccessMode,'disabled')
  assert.equal(port(independent).dma[0].periphDataWidth,'halfword')
  const result=await call('preview-files')
  assert.ok(result.ok,result.error)
  const code=result.files.find(f=>f.path.endsWith('/stl_adc.c')).content
  assert.ok(code.includes('&ADC1->DR')&&!code.includes('&ADC->CDR'))
  assert.equal(code.match(/ADC_SoftwareStartConv\(/g)?.length,count)
  return count
}

async function auditResourcePairs(state){
  const {deviceId:id,path,family}=state.project
  const present=name=>state.peripherals.some(p=>p.instance===name)
  const change=(instance,on)=>call('set-peripheral',{instance,mode:on?(instance==='USART1'?'Asynchronous':'Enabled'):null})
  const packed=s=>s.pins.filter(p=>p.signal).map(p=>[p.name,p.signal])
  const pairs=[]
  async function conflict(first,second,pattern){
    if(!present(first)||!present(second))return
    for(const [a,b] of [[first,second],[second,first]]){
      const before=await change(a,true)
      await assert.rejects(change(b,true),pattern)
      const saved=await call('open-recent',{path})
      assert.deepEqual(packed(saved),packed(before),a+' pins')
      assert.deepEqual(saved.peripherals.map(p=>p.instance),state.peripherals.map(p=>p.instance),a+' changed peripheral order')
      assert.ok(saved.peripherals.find(p=>p.instance===a).active&&!saved.peripherals.find(p=>p.instance===b).active,a+' vs '+b)
      await change(a,false)
    }
    pairs.push(first+'/'+second)
  }
  for(const p of state.peripherals.filter(p=>/^I2S\d+$/.test(p.instance)))
    await conflict(p.instance.replace('I2S','SPI'),p.instance,/同一硬件接口/)
  if(id.includes('STM32F103'))await conflict('USB',present('CAN')?'CAN':'CAN1',/SRAM/)
  if(family==='STM32F4')await conflict('USB_OTG_FS','USB_OTG_HS',/单个 USB/)
  if(family==='STM32F0'&&/^(TSSOP20|UFQFPN28)$/.test(state.project.packageName)&&present('USB')){
    await conflict('USB','USART1',/冲突|共用/)
    await change('USB',true)
    for(const pin of ['PA9','PA10'])await assert.rejects(call('assign',{pin,signal:'GPIO_Output'}),/冲突/)
    await change('USB',false)
  }
  const absent=['TIM1','TIM2','TIM8','TIM15','TIM17'].find(name=>!present(name))
  if(absent)await assert.rejects(change(absent,true),/不支持 TIM/)
  if(/STM32F07[128]/.test(id)){
    await change('I2C1',true)
    const dma=(rx,tx)=>call('set-peripheral-config',{instance:'I2C1',patch:{dma:[
      {request:'I2C1_RX',stream:'DMA1 Channel'+rx,direction:'p2m',priority:'low',memInc:true},
      {request:'I2C1_TX',stream:'DMA1 Channel'+tx,direction:'m2p',priority:'low',memInc:true}
    ]}})
    await dma(3,2)
    await assert.rejects(dma(3,6),/重映射冲突/)
    await assert.rejects(dma(7,2),/重映射冲突/)
    const saved=await call('open-recent',{path})
    assert.deepEqual(saved.objectConfigs.I2C1.dma.map(d=>d.stream),['DMA1 Channel3','DMA1 Channel2'])
    await dma(7,6)
    const preview=await call('preview-files')
    assert.ok(preview.ok,preview.error)
    assert.ok(preview.files.some(f=>f.content?.includes('SYSCFG_DMARemap_I2C1')))
    pairs.push('I2C1 RX/TX')
  }
  console.log('PAIRS',JSON.stringify({id,pairs,absent}))
}

async function auditTickBudget(d,state){
  const timer=state.peripherals.some(p=>p.instance==='TIM1')?'TIM1':'TIM2'
  const edit=(key,value,id='FreeRTOS')=>call('middleware-edit',{id,key,value})
  const sys=value=>call('system-change',{instance:'SysTick',key:'enabled',value})
  const io=mode=>call('set-peripheral',{instance:timer,mode})
  const old=await sys(true)
  assert.ok(old.sys.systick.enabled)
  await call('middleware-toggle',{id:'FreeRTOS',value:true})
  const tree=await call('clock-layout')
  const divided=await call('clock-change',{index:tree.controls.findIndex(c=>c.name==='ahbDiv'),value:'/2'})
  assert.equal(divided.clock.hclk,divided.clock.sysclk/2)
  assert.ok(!divided.sys.systick.enabled)
  await assert.rejects(sys(true),/FreeRTOS/)
  await io('Enabled')
  await assert.rejects(edit('tickSource',timer),/时基冲突/)
  await io(null)
  await edit('tickSource',timer)
  await assert.rejects(io('Enabled'),/时基冲突/)
  await assert.rejects(sys(true),/FreeRTOS/)
  await call('middleware-toggle',{id:'LVGL',value:true})
  await assert.rejects(edit('LV_MEM_SIZE',-1,'LVGL'),/正整数/)
  const over=await edit('LV_MEM_SIZE',d.ramKB*1024,'LVGL')
  assert.ok(over.diagnostics.some(x=>x.code==='MIDDLEWARE_RAM_BUDGET'))
  await edit('LV_MEM_SIZE',8192,'LVGL')
  await edit('heapSize',4096)
  const saved=await call('open-recent',{path:state.project.path})
  assert.equal(saved.project.middlewareConfig.freertos.tickSource,timer)
  assert.equal(saved.diagnostics.some(x=>x.code==='MIDDLEWARE_FLASH_BUDGET'),d.flashKB<=32)
  assert.equal(saved.diagnostics.some(x=>x.code==='MIDDLEWARE_RAM_BUDGET'),d.ramKB*1024<=13824)
  for(const clock of [timer,'systick']){
    if(clock==='systick')await edit('tickSource',clock)
    const view=await call('preview-files')
    assert.ok(view.ok,view.error)
    const src=name=>view.files.find(f=>f.path.endsWith('/'+name)).content
    const header=src('FreeRTOSConfig.h')
    assert.ok(/configTOTAL_HEAP_SIZE\s+.*4096U/.test(header))
    assert.equal(Number(header.match(/configCPU_CLOCK_HZ\s+(\d+)/)?.[1]),saved.clock.hclk)
    assert.equal(src('freertos.c').includes('void vPortSetupTimerInterrupt(void)'),clock!=='systick')
    assert.ok(!src('stl_system_config.c').includes('SysTick_Config('))
  }
  await io('Enabled')
  console.log('TICK',JSON.stringify({id:d.id,hclk:saved.clock.hclk,timer}))
}

async function compileRtos(call,d,state){
  const id=d.id
  const enable=instance=>call('set-peripheral',{instance,mode:instance==='USART1'?'Asynchronous':'Enabled'})
  const edit=(key,value,which='FreeRTOS')=>call('middleware-edit',{id:which,key,value})
  const systick=process.argv.includes('--rtos-systick')
  const override=process.argv.find(v=>v.startsWith('--rtos-timer='))?.split('=')[1]
  const tick=systick?'systick':override??(state.peripherals.some(p=>p.instance==='TIM1')?'TIM1':'TIM2')
  const adc=state.peripherals.find(p=>p.kind==='adc').instance
  await call('update-project',{toolchain:'cmake-gcc',structure:'current',sdkMode:'copy',sdkCopyAll:false})
  await enable('USART1')
  await enable(adc)
  await enable('TIM3')
  await call('middleware-toggle',{id:'FreeRTOS',value:true})
  await assert.rejects(edit('tickSource','TIM3'),/时基冲突/)
  await edit('tickSource',tick)
  if(systick){
    const tree=await call('clock-layout')
    await call('clock-change',{index:tree.controls.findIndex(c=>c.name==='ahbDiv'),value:'/2'})
  }else await assert.rejects(enable(tick),/时基冲突/)
  await call('middleware-toggle',{id:'LVGL',value:true})
  const small=d.ramKB<96
  if(small){
    await edit('heapSize',4096)
    await edit('LV_MEM_SIZE',8192,'LVGL')
  }
  const cmsis=d.ramKB>=32
  await edit('cmsisV2',cmsis?'CMSIS-RTOS v2':'FreeRTOS native')
  const saved=await call('open-recent',{path:state.project.path})
  assert.equal(saved.project.middlewareConfig.freertos.tickSource,tick)
  if(!systick)assert.ok(!saved.peripherals.find(p=>p.instance===tick).active)
  const gen=await call('generate')
  assert.ok(gen.ok,gen.error)
  const root=gen.outDir
  const src=await readFile(join(root,'Core/Src/freertos.c'),'utf8')
  const irq=systick?'SysTick_IRQn':src.includes('NVIC_EnableIRQ((IRQn_Type)17)')?'TIM6_IRQn':src.match(/NVIC_EnableIRQ\((TIM\w+_IRQn)\)/)?.[1]
  assert.ok(irq&&(systick||src.includes('void vPortSetupTimerInterrupt(void)')),'missing tick setup')
  if(tick==='TIM1')assert.ok(irq.includes('_UP_'),irq)
  const cfg=await readFile(join(root,'Core/Inc/FreeRTOSConfig.h'),'utf8')
  assert.equal(Number(cfg.match(/configCPU_CLOCK_HZ\s+(\d+)/)?.[1]),saved.clock.hclk)
  const lv=await readFile(join(root,'Core/Inc/lv_conf.h'),'utf8')
  assert.ok(cfg.split('\n').some(l=>l.includes('configTOTAL_HEAP_SIZE')&&l.includes(String(small?4096:15360))),'heap')
  assert.ok(lv.split('\n').some(l=>l.includes('define LV_MEM_SIZE')&&l.includes(small?'8192':'48')),'pool')
  const dir=join(root,'build-rtos')
  const cmake=args=>execFileSync('cmake',args,{encoding:'utf8',windowsHide:true,timeout:600000,maxBuffer:32*1024*1024})
  const flags='-Wl,--print-memory-usage,-u,lv_init,-u,lv_timer_handler,-u,lv_tick_inc'+(cmsis?',-u,osKernelGetSysTimerCount':'')
  const cache=process.argv.includes('--reuse-lvgl')
  const hook=join(temp,'lv-objects.cmake')
  if(cache)await writeFile(hook,await readFile('native/audit-lvgl.cmake'))
  cmake(['-S',root,'-B',dir,'-G','Ninja','-DCMAKE_EXE_LINKER_FLAGS='+flags,
    ...(cache?['-DCMAKE_PROJECT_INCLUDE='+hook.replaceAll('\\','/'),'--no-warn-unused-cli','-DCMAKE_NINJA_FORCE_RESPONSE_FILE=ON']:[])])
  let output,overflow=false
  try{output=cmake(['--build',dir,'--parallel','3'])}
  catch(e){
    output=e.stdout||''
    if(!/overflowed by/.test(output)||/undefined reference|multiple definition|fatal error|\.c:\d+:\d+: error:/.test(output))
      throw Error(output.split('\n').filter(l=>/error:|undefined reference|multiple definition|FAILED/.test(l)).slice(0,6).join('\n')||e.message)
    overflow=true
  }
  const manifest=await readFile(join(dir,'lv-cache.txt'),'utf8').catch(()=>null)
  if(cache&&manifest){
    const [path,...objects]=manifest.trim().split(/\r?\n/)
    assert.ok(objects.length>0)
    await writeFile(path,'set(cached '+objects.map(f=>JSON.stringify(f)).join(' ')+')')
  }
  const usage=name=>{
    const m=output.match(new RegExp('(?:^|\\n)\\s*'+name+':\\s+([\\d.]+)\\s+([KMG]?)B'))
    assert.ok(m,'no '+name+' usage: '+output.slice(-340))
    return Math.round(Number(m[1])*1024**['','K','M','G'].indexOf(m[2]))
  }
  const flash=usage('FLASH'),ram=usage('RAM')
  if(!overflow){
    const elf=(await readdir(dir)).find(n=>n.endsWith('.elf'))
    const nm=execFileSync('arm-none-eabi-nm',[join(dir,elf)],{windowsHide:true,encoding:'utf8'})
    for(const sym of ['lv_init','lv_timer_handler','lv_tick_inc','vTaskStartScheduler',...(cmsis?['osKernelGetSysTimerCount','OS_Tick_GetCount']:[]),...(systick?['SysTick_Handler']:['vPortSetupTimerInterrupt',irq.replace('IRQn','IRQHandler')])])
      assert.ok(nm.split(/\r?\n/).some(line=>line.endsWith(' T '+sym)),sym+' missing in ELF '+nm.split(/\r?\n/).filter(line=>line.includes(sym)).join(','))
  }
  console.log('RTOS',JSON.stringify({id,adc,irq,small,cmsis,flash,ram,flashKB:d.flashKB,ramKB:d.ramKB,overflow}))
}

async function compileMixed(state){
  const {deviceId,path,family}=state.project
  const profile=db.profiles[db.devices[deviceId.split('/').at(-1)]]
  const routes=profile.routes
  const enable=(instance,params)=>call('set-peripheral',{instance,mode:instance==='USART1'?'Asynchronous':'Enabled',params})
  const setDma=(instance,dma)=>call('set-peripheral-config',{instance,patch:{dma}})
  const reopen=()=>call('open-recent',{path})
  const port=(s,id)=>s.peripherals.find(p=>p.instance===id)
  await call('update-project',{toolchain:'cmake-gcc',structure:'current',sdkMode:'copy',sdkCopyAll:false})
  const hz=state.clock.hclk/2
  await call('target-hclk',{hz})
  await assert.rejects(call('target-hclk',{hz:999999999}),/HCLK/)
  const uart=await enable('USART1',{baudRate:57600})
  const tx=uart.pins.find(p=>p.signal==='USART1_TX').name
  await assert.rejects(call('assign',{pin:tx,signal:'GPIO_Output'}),/冲突/)
  const active=['USART1']
  const blocked=[]
  for(const instance of ['SPI1','I2C1']){
    if(!port(state,instance))continue
    try{await enable(instance);active.push(instance)}
    catch(e){
      if(!/冲突/.test(e.message))throw e
      assert.ok(!port(await reopen(),instance).active)
      blocked.push(instance)
    }
  }
  const adc=state.peripherals.find(p=>p.kind==='adc').instance
  await enable(adc)
  const tim=port(state,'TIM1')?'TIM1':'TIM2'
  await enable(tim,{prescaler:47,counterPeriod:999,triggerOutput:'update'})
  await enable('RTC',{clockSource:'lsi'})
  const pins=(await call('refresh-state')).pins
  const timerPin=pins.find(p=>p.candidates.includes('TIM3_CH1')&&p.signal?.startsWith('SPI1_'))
  if(timerPin&&port(state,'TIM3')){
    try{
      const pwm=await enable('TIM3',{ch1Mode:'pwm',ch1Pulse:50,counterPeriod:999})
      assert.ok(pwm.pins.some(p=>p.signal==='TIM3_CH1'&&p.name!==timerPin.name))
      active.push('TIM3')
    }catch(e){
      if(!/冲突/.test(e.message))throw e
      assert.ok(!port(await reopen(),'TIM3').active)
      blocked.push('TIM3')
    }
    assert.equal((await reopen()).pins.find(p=>p.name===timerPin.name).signal,timerPin.signal)
  }
  const used=new Map()
  const streams=[]
  let collisions=0
  const buses=active.filter(id=>!id.startsWith('TIM'))
  if(family==='STM32F0')buses.sort((a,b)=>Number(b==='SPI1')-Number(a==='SPI1'))
  for(const instance of buses){
    const dma=[]
    for(const tail of ['RX','TX']){
      const request=instance+'_'+tail
      const slots=Object.keys(routes[request]??{})
      const busy=slots.find(x=>used.has(x)&&used.get(x)!==instance)
      if(busy){
        await assert.rejects(setDma(instance,[{request,stream:busy,channel:routes[request][busy],
          direction:tail==='TX'?'m2p':'p2m',mode:'normal',priority:'high',memInc:true}]),/DMA 通道冲突/)
        assert.equal(port(await call('refresh-state'),instance).dma.length,0)
        collisions++
      }
      const stream=slots.find(x=>!used.has(x))
      if(!stream)continue
      const row={request,stream,channel:routes[request][stream],direction:tail==='TX'?'m2p':'p2m',mode:'normal',priority:'high',memInc:true}
      dma.push(row)
      used.set(stream,instance)
      streams.push(row)
    }
    if(dma.length)await setDma(instance,dma)
  }
  const shared=streams.find(r=>Object.hasOwn(routes.MEMTOMEM,r.stream))
  assert.ok(shared)
  const mem={request:'MEMTOMEM',stream:shared.stream,mode:'normal',priority:'low',direction:'m2m',memInc:true,periphInc:true,useFifo:family==='STM32F4'}
  await assert.rejects(setDma('MEMTOMEM',[mem]),/DMA 通道冲突/)
  const enabled=await call('nvic-change',{key:'forceDma',value:true})
  const irq=profile.slots[shared.stream]
  assert.ok(enabled.nativeVectors.some(r=>r.irq===irq&&r.forced))
  await assert.rejects(call('nvic-change',{key:'enabled',irq,value:false}),/系统管理/)
  const saved=await reopen()
  assert.equal(saved.clock.hclk,hz)
  assert.equal(saved.pins.find(p=>p.name===tx).signal,'USART1_TX')
  assert.equal(saved.dmaMemory.length,0)
  for(const instance of [...active,adc,tim,'RTC'])assert.ok(port(saved,instance).active,instance)
  for(const {stream,request} of streams){
    const vector=saved.nativeVectors.find(r=>r.irq===profile.slots[stream])
    assert.ok(vector?.forced&&vector.requests.some(r=>r.name===request),request+' vector')
  }
  const preview=await call('preview-files')
  assert.ok(preview.ok,preview.error)
  const code=preview.files.filter(f=>f.path.endsWith('.c')).map(f=>f.content).join('\n')
  for(const vector of new Set(streams.map(r=>profile.slots[r.stream]))){
    const handler=vector.replace(/_IRQn$/,'_IRQHandler')
    assert.equal(code.split('void '+handler+'(').length-1,1,handler)
  }
  const metrics=await compileCurrent(deviceId)
  console.log('MIXED',JSON.stringify({...metrics,active:[...active,adc,tim,'RTC'],blocked,hz,collisions,dma:streams.map(r=>r.request),vectors:new Set(streams.map(r=>profile.slots[r.stream])).size}))
}

async function compileDeep(state){
  const {deviceId,family}=state.project
  const f1=family==='STM32F1',f0=family==='STM32F0'
  const enable=(instance,params)=>call('set-peripheral',{instance,mode:'Enabled',params})
  const available=signal=>state.pins.some(p=>p.candidates.includes(signal))
  await call('update-project',{toolchain:'cmake-gcc',structure:'current',sdkMode:'copy',sdkCopyAll:false})
  await enable('RTC',{clockSource:'lsi',alarmAEnable:true,alarmAInterrupt:true,
    ...(f1?{secondInterrupt:true,alarmValue:2345678}:{dataFormat:'bcd',timeHour:21,alarmASubSecondMask:'ss14_5'}),
    ...(family==='STM32F4'?{alarmBEnable:true,alarmBInterrupt:true,wakeupEnable:true,wakeupInterrupt:true}:{})})
  await enable('IWDG',{prescaler:16,reload:2047,...(f0?{window:1023}:{})})
  await enable('WWDG',{prescaler:8,window:96,counter:112})
  await call('watchdog-change',{instance:'WWDG',key:'ewi',value:'Enabled'})
  const adc=state.peripherals.find(p=>p.kind==='adc').instance
  const a=await enable(adc,{analogWatchdog:true,watchdogLow:47,watchdogHigh:3890})
  const edit=(key,value)=>call('adc-change',{instance:adc,key,value})
  if(!f0){
    await edit('nbrOfConversion',2)
    await edit('injectedCount',3)
    await edit('injectedSample1',f1?'71.5 Cycles':'144 Cycles')
    await edit('discontinuous','Enabled')
  }else await edit('sample0','71.5 Cycles')
  const tim=state.peripherals.some(p=>p.instance==='TIM1')?'TIM1':'TIM2'
  if(tim==='TIM2'){
    await assert.rejects(enable('TIM1'),/不支持 TIM1/)
    assert.ok(!(await call('refresh-state')).objectConfigs.TIM1)
  }
  const event=a.peripherals.find(p=>p.instance===adc).adc.regular.find(f=>f.key==='extTrigger').options.find(o=>tim==='TIM1'&&(o.value==='t1trgo'||o.value==='t1cc1'))
  if(event)await edit('extTrigger',event.text)
  const dac=state.peripherals.find(p=>p.kind==='dac')?.instance
  if(dac){
    await enable(dac,{out1:true,out1Trigger:'t6trgo',out1Wave:'triangle',out1Amplitude:'31'})
    await enable('TIM6',{prescaler:47,counterPeriod:999,triggerOutput:'update'})
  }
  const routes=db.profiles[db.devices[deviceId.split('/').at(-1)]].routes
  async function addDma(instance,request,direction,group=request){
    const [stream,channel]=Object.entries(routes[group])[0]
    const dma=[{request,stream,channel,direction,mode:'circular',memInc:true,periphDataWidth:'halfword',memDataWidth:'halfword',
      doubleBuffer:family==='STM32F4',bufferSize:32}]
    await call('set-peripheral-config',{instance,patch:{dma}})
  }
  if(dac)await addDma(dac,Object.keys(routes).find(k=>/^DAC.*1$/.test(k)),'m2p')
  await addDma(adc,Object.keys(routes).find(k=>/^ADC1?$/.test(k)),'p2m')
  const timer={prescaler:23,counterPeriod:999,triggerOutput:'update',counterMode:'center3',deadTime:22,
    ...(tim==='TIM1'&&available('TIM1_CH1')?{ch1Mode:'pwm',ch1Compare:'pwm2',ch1Pulse:250,ch1Complementary:available('TIM1_CH1N')}:{})}
  await enable(tim,timer)
  if(tim==='TIM2')await addDma(tim,'TIM2_UP','m2p')
  else if(timer.ch1Mode)await addDma('TIM1','TIM1_CH1','m2p')
  else{
    await assert.rejects(addDma('TIM1','TIM1_CH1','m2p'),/启用对应定时器通道/)
    await addDma('TIM1','TIM1_UP','m2p','TIM1_CH3/UP')
  }
  const preview=await call('preview-files')
  assert.ok(preview.ok,preview.error)
  const code=preview.files.filter(f=>f.path.endsWith('.c')).map(f=>f.content).join('\n')
  assert.ok(code.includes('TIM_DMACmd('+tim+', '+(timer.ch1Mode?'TIM_DMA_CC1':'TIM_DMA_Update')+', ENABLE)'))
  assert.ok(code.includes(tim+'->'+(timer.ch1Mode?'CCR1':'ARR')))
  for(const name of [adc,tim,...(dac?[f0?dac:'DAC1']:[])]){
    assert.ok(code.includes('STL_'+name+'_DMA_BUFFER'+(f0?'_0':'')+'[64]'),name+' DMA storage')
    if(family==='STM32F4')assert.ok(code.includes('STL_'+name+'_DMA_BUFFER_2[64]'),name+' double buffer')
  }
  if(f0){
    assert.ok(code.includes('ADC_DMARequestModeConfig(ADC1, ADC_DMAMode_Circular)'))
    const tim=preview.files.find(f=>f.path.endsWith('/stl_tim_TIM1.c')).content
    assert.ok(tim.indexOf('DMA_Cmd(')>=0&&tim.indexOf('DMA_Cmd(')<tim.indexOf('TIM_DMACmd(')&&tim.indexOf('TIM_DMACmd(')<tim.indexOf('TIM_Cmd('))
  }
  for(const token of ['TIM_CounterMode_CenterAligned3','WWDG_EnableIT(','IWDG_SetReload(2047U)','RTC_ITConfig(','ADC_AnalogWatchdogThresholdsConfig(',...(dac?['DAC_Cmd(','DAC_DMACmd(']:[])])
    assert.ok(code.includes(token),token)
  const metrics=await compileCurrent(deviceId)
  console.log('DEEP',JSON.stringify({...metrics,adc,dac,tim}))
  console.log('ARM GCC OK',deviceId,adc,dac??'no DAC','TIM RTC IWDG WWDG')
}

async function withKernel(state){
  if(!process.argv.includes('--with-rtos'))return
  const timer=state.peripherals.some(p=>p.instance==='TIM1')?'TIM1':'TIM2'
  await call('middleware-toggle',{id:'FreeRTOS',value:true})
  await call('middleware-edit',{id:'FreeRTOS',key:'tickSource',value:timer})
  await call('middleware-edit',{id:'FreeRTOS',key:'heapSize',value:4096})
}

async function compileSpecial(state){
  await withKernel(state)
  await call('update-project',{toolchain:'cmake-gcc',structure:'current',sdkMode:'copy',sdkCopyAll:false})
  for(const instance of ['SAI1','LTDC','DMA2D']){
    const live=await call('set-peripheral',{instance,mode:'Enabled'})
    const pin=live.peripherals.find(p=>p.instance===instance).route.linked[0]
    if(pin)await call('set-pin-attrs',{pin,patch:{pull:'down',speed:'low'}})
  }
  for(const [key,value] of [['pixelClockHz',25000000],['layer1Format','ARGB8888'],['layer1Address',0xc0000000],['layer1Alpha',187]])
    await call('system-change',{instance:'LTDC',key,value})
  await compileCurrent()
  console.log('ARM GCC OK',state.project.deviceId,'LTDC + DMA2D + SAI1')
  const routes=db.profiles[db.devices[state.project.deviceId.split('/').at(-1)]].routes
  const [stream,channel]=Object.entries(routes.SAI1_A)[0]
  const dma=[{request:'SAI1_A',stream,channel,direction:'m2p',mode:'normal',memInc:true,periphDataWidth:'halfword',memDataWidth:'halfword'}]
  await call('set-peripheral-config',{instance:'SAI1',patch:{dma}})
  const gen=await call('preview-files')
  assert.ok(gen.files.some(f=>f.path.endsWith('/stl_sai.c')&&f.content.includes('SAI_DMACmd(')))
  await compileCurrent()
  console.log('ARM GCC OK',state.project.deviceId,'LTDC + DMA2D + SAI1 DMA')
}

async function compileNetwork(state){
  await withKernel(state)
  await call('update-project',{toolchain:'cmake-gcc',structure:'current',sdkMode:'copy',sdkCopyAll:false})
  for(const {instance} of state.peripherals.filter(p=>/^(CAN[0-9]*|USB(_OTG_(FS|HS))?|SDIO|ETH)$/.test(p.instance))){
    await call('set-peripheral',{instance,mode:'Enabled'})
    await compileCurrent()
    console.log('ARM GCC OK',state.project.deviceId,instance)
    if(instance.startsWith('USB_OTG_')){
      await call('usb-edit',{id:instance,key:'Parameter Settings/Mode',value:'Host Only'})
      await compileCurrent()
      console.log('ARM GCC OK',state.project.deviceId,instance,'Host')
    }
    await call('set-peripheral',{instance,mode:null})
  }
}

async function auditBusStorage(state){
  const {deviceId,path}=state.project
  const routes=db.profiles[db.devices[deviceId.split('/').at(-1)]].routes
  const compile=process.argv.includes('--compile-storage')
  if(compile)await call('update-project',{toolchain:'cmake-gcc',structure:'current',sdkMode:'copy',sdkCopyAll:false})
  let transfers=0
  for(const instance of ['USART1','SPI1','I2C1','I2S2']){
    if(!state.peripherals.some(p=>p.instance===instance))continue
    const audio=instance.startsWith('I2S')
    const dma=[]
    for(const tail of audio?['TX']:['RX','TX']){
      const request=instance.replace('I2S','SPI')+'_'+tail
      const stream=Object.keys(routes[request]??{}).find(s=>!dma.some(d=>d.stream===s))
      if(!stream)continue
      dma.push({request,stream,channel:routes[request][stream],direction:tail==='TX'?'m2p':'p2m',mode:'normal',priority:'low',memInc:true})
    }
    if(!dma.length)continue
    try{
      await call('set-peripheral',{instance,mode:instance==='USART1'?'Asynchronous':'Enabled'})
      await call('set-peripheral-config',{instance,patch:{dma}})
      const saved=await call('open-recent',{path})
      assert.equal(saved.peripherals.find(p=>p.instance===instance).dma.length,dma.length)
      const view=await call('preview-files')
      assert.ok(view.ok,view.error)
      const source=view.files.filter(f=>/^Core\/Src\/stl_(uart|spi|i2c|i2s).*\.c$/i.test(f.path)).map(f=>f.content).join('\n')
      const buffers=[...source.matchAll(/uint8_t (STL_\w+_DMA_BUFFER(?:_\d+)?)\[(\d+)\] __attribute__\(\(weak, aligned\(4\)\)\);/g)]
      assert.equal(new Set(buffers.map(m=>m[1])).size,dma.length,'independent storage')
      const sizes=[...source.matchAll(/DMA_BufferSize = (\d+)U?;/g)].map(m=>+m[1])
      assert.equal(sizes.length,dma.length)
      for(const [i,[,symbol,length]] of buffers.entries()){
        assert.ok(+length>=sizes[i]*(audio?2:1),symbol+' capacity')
        assert.ok(source.split(symbol).length>=4,symbol+' not referenced')
      }
      assert.doesNotMatch(source,/\bHAL_|0x20000000/)
      if(compile)await compileCurrent()
      transfers+=dma.length
      await call('set-peripheral',{instance,mode:null})
    }catch(e){e.message=instance+' '+e.message;throw e}
  }
  assert.ok(transfers>0)
  return transfers
}

async function compileBuses(state){
  await call('update-project',{toolchain:'cmake-gcc',structure:'current',sdkMode:'copy',sdkCopyAll:false})
  for(const instance of ['I2C1','SPI1','I2S2']){
    if(state.peripherals.some(p=>p.instance===instance))
      await call('set-peripheral',{instance,mode:'Enabled'})
  }
  const instance='USART1'
  for(const [mode,params] of [
    ['Asynchronous',{flowControl:'rtscts',dataDirection:'rx_tx'}],
    ['Single Wire (Half-Duplex)',{flowControl:'none',dataDirection:'rx_tx'}],
    ['Asynchronous',{flowControl:'none',dataDirection:'rx'}]
  ]){
    await call('set-peripheral',{instance,mode,params})
    await compileCurrent()
    console.log('ARM GCC OK',state.project.deviceId,mode,params.dataDirection)
  }
}

async function auditSerialPins(state,instance='USART1'){
  const edit=(key,value)=>call('serial-change',{instance,key,value})
  const port=s=>s.peripherals.find(p=>p.instance===instance)
  const pins=s=>s.pins.filter(p=>p.signal?.startsWith(instance+'_')).map(p=>p.signal.slice(instance.length+1)).sort()
  const code=async()=>{
    const view=await call('preview-files')
    assert.ok(view.ok,view.error)
    return view.files.filter(f=>/stl_uart.*\.c$/i.test(f.path)).map(f=>f.content).join('\n')
  }
  const start=await call('set-peripheral',{instance,mode:'Asynchronous'})
  assert.deepEqual(pins(start),['RX','TX'])
  const tx=start.pins.find(p=>p.signal===instance+'_TX').name
  await assert.rejects(call('assign',{pin:tx,signal:'GPIO_Output'}),/冲突/)
  const profile=db.profiles[db.devices[state.project.deviceId.split('/').at(-1)]]
  const stream=Object.keys(profile.routes[instance+'_TX']??{})[0]
  const txDma=()=>call('set-peripheral-config',{instance,patch:{dma:[{request:instance+'_TX',stream,
    direction:'m2p',priority:'low',mode:'normal',memInc:true}]}})
  if(stream)assert.equal(port(await txDma()).dma.length,1)
  const rx=await edit('dataDirection','Receive Only')
  assert.equal(port(rx).dma.length,0)
  assert.ok(!port(rx).irqs.some(r=>r.irq===profile.slots[stream]))
  if(stream)await assert.rejects(txDma(),/方向/)
  assert.deepEqual(pins(rx),['RX'])
  assert.match(await code(),/USART_Mode\s*=\s*USART_Mode_Rx;/)
  await call('assign',{pin:tx,signal:'GPIO_Output'})
  await assert.rejects(edit('dataDirection','Receive and Transmit'),/冲突/)
  assert.deepEqual(pins(await call('refresh-state')),['RX'])
  await call('undo-pin')
  assert.deepEqual(pins(await edit('dataDirection','Transmit Only')),['TX'])
  assert.match(await code(),/USART_Mode\s*=\s*USART_Mode_Tx;/)
  await edit('dataDirection','Receive and Transmit')
  if(port(start).serial.mode.some(f=>f.key==='flowControl')){
    const flow=await edit('flowControl','Enable')
    assert.deepEqual(pins(flow),['CTS','RTS','RX','TX'])
    const text=await code()
    assert.match(text,/USART_HardwareFlowControl_RTS_CTS/)
    for(const pad of flow.pins.filter(p=>[instance+'_RTS',instance+'_CTS'].includes(p.signal)))
      assert.ok(text.includes('GPIO_Pin_'+pad.index),pad.name)
    assert.deepEqual(pins(await edit('flowControl','Disable')),['RX','TX'])
  }
  if(process.argv.includes('--complex-serial')){
    for(const mode of ['LIN','IrDA','Multiprocessor Communication','SmartCard']){
      if(!port(start).modes.includes(mode))continue
      if(mode==='SmartCard'&&!state.pins.some(p=>p.candidates.includes(instance+'_CK')))continue
      const changed=await edit('mode',mode)
      assert.equal(port(changed).mode,mode)
      const src=await code()
      const expected={LIN:'USART_LINCmd',IrDA:'USART_IrDACmd','SmartCard':'USART_SmartCardCmd','Multiprocessor Communication':'USART_SetAddress'}
      assert.ok(src.includes(expected[mode]),instance+' '+mode+' missing '+expected[mode])
      assert.doesNotMatch(src,/\bHAL_/)
      await edit('mode','Asynchronous')
    }
    await edit('baudRate',57600)
    const saved=port(await call('open-recent',{path:state.project.path}))
    assert.equal(saved.params.baudRate,57600)
    assert.equal(saved.mode,'Asynchronous')
  }
  if(port(start).modes.includes('Single Wire (Half-Duplex)')){
    assert.deepEqual(pins(await edit('mode','Single Wire (Half-Duplex)')),['TX'])
    const text=await code()
    assert.match(text,/USART_HalfDuplexCmd/)
    assert.match(text,/GPIO_(Mode_AF|OType)_OD/)
  }
  if(port(start).modes.includes('Synchronous')&&state.pins.some(p=>p.candidates.includes(instance+'_CK'))){
    assert.deepEqual(pins(await edit('mode','Synchronous')),['CK','RX','TX'])
    assert.deepEqual(pins(await edit('mode','Asynchronous')),['RX','TX'])
  }
  await call('set-peripheral',{instance,mode:null})
  if(instance==='USART1' && state.project.family==='STM32F1' && state.pins.some(p=>p.name==='PB6'&&p.candidates.includes(instance+'_TX'))){
    await call('assign',{pin:'PB6',signal:instance+'_TX'})
    const remap=await call('set-peripheral',{instance,mode:'Asynchronous',params:{dataDirection:'tx'}})
    assert.deepEqual(pins(remap),['TX'])
    assert.match(await code(),/GPIO_Remap_USART1/)
    await call('set-peripheral',{instance,mode:null})
  }
}

async function auditI2c(state, full){
 const f0 = state.project.family === 'STM32F0', f1 = state.project.family === 'STM32F1'
 const ports = state.peripherals.filter(p => /^I2C\d+$/.test(p.instance))
 for (const {instance, kind} of ports) {
   assert.equal(kind, 'i2c')
   const port = s => s.peripherals.find(p => p.instance === instance)
   const pins = s => s.pins.filter(p => p.signal?.startsWith(instance+'_')).map(p => p.signal.split('_')[1]).sort()
   const edit = (key,value) => call('i2c-change',{instance,key,value})
   const code = async () => {
     const result = await call('preview-files')
     assert.ok(result.ok, instance+' '+result.error)
     return result.files.find(f => /stl_i2c.*\.c$/i.test(f.path))?.content
   }
   const live = await call('set-peripheral',{instance,mode:'Enabled'})
   assert.deepEqual(pins(live),['SCL','SDA'],instance)
   for (const pin of live.pins.filter(p=>p.signal?.startsWith(instance+'_'))) assert.equal(pin.otype,'opendrain')
   await assert.rejects(call('assign',{pin:live.pins.find(p=>p.signal===instance+'_SCL').name,signal:null}),/冲突/)
   const model = port(live).i2c
   for(const field of Object.values(model).flat()) assert.ok(field.hint && field.label && field.value != null)
   assert.equal(model.advanced.some(x=>x.key==='digitalFilter'),!f1)
   assert.equal(model.mode.some(x=>x.key==='dutyCycle'),!f0)
   const alertPin = state.pins.find(p => p.candidates.includes(instance+'_SMBA'))
   assert.equal(model.mode[0].options.length, f0 ? 1 : alertPin ? 3 : 2)
   const source = await code()
   assert.match(source, /I2C_Mode_I2C/)
   if(f0)assert.ok(source.includes('I2C_Timing = '+model.mode.at(-1).value))
   if (full && instance!=='I2C1') {
     await edit('ownAddress1',69)
     await assert.rejects(edit('ownAddress1',128))
     await edit('addressingMode','10-bit')
     await edit('ownAddress1',771)
     await assert.rejects(edit('addressingMode','7-bit'))
     assert.match(await code(),/I2C_OwnAddress1 = 771U/)
     await edit('ownAddress1',69)
     await edit('addressingMode','7-bit')
     if(!f0){
       await edit('mode','SMBus-two-wire-Interface')
       await edit('packetErrorCheck','Enabled')
       assert.match(await code(),/I2C_CalculatePEC/)
       if(alertPin)assert.deepEqual(pins(await edit('mode','SMBus-Alert-mode')),['SCL','SDA','SMBA'])
     }
     assert.equal(port(await call('open-recent',{path:state.project.path})).params.ownAddress1,69)
   }
   if (full && instance==='I2C1') {
     await edit('ownAddress1',69)
     await assert.rejects(edit('ownAddress1',128))
     await edit('dualAddress','Enabled')
     await edit('ownAddress2',34)
     await edit('generalCall','Enabled')
     if(!f1)await edit('digitalFilter',1)
     if(!f0)await edit('dutyCycle','16 / 9')
     const routes = db.profiles[db.devices[state.project.deviceId.split('/').at(-1)]].routes
     const dma = ['I2C1_RX','I2C1_TX'].map(request => ({
       request,stream:Object.keys(routes[request])[0],direction:request.endsWith('RX')?'p2m':'m2p',
       priority:'low',mode:'normal',memInc:true
     }))
     const config = dma => call('set-peripheral-config',{instance,patch:{dma}})
     await config(dma)
     const bytes = await code()
     assert.match(bytes,/I2C_OwnAddress1 = 138U/)
     assert.match(bytes,/I2C_OwnAddress2Config\(I2C1, 68U/)
     assert.match(bytes,/I2C_GeneralCallCmd\(I2C1, ENABLE\)/)
     assert.ok(!bytes.includes('0x20000000'))
     assert.equal(new Set(bytes.match(/STL_I2C1_DMA_BUFFER(?:_\d+)?/g)).size,2)
     assert.ok(bytes.lastIndexOf('DMA_Cmd(')>0 && bytes.lastIndexOf('DMA_Cmd(')<bytes.indexOf('I2C_DMACmd('))
     if(!f0)assert.match(bytes,/I2C_DutyCycle_16_9/)
     await config([])
     await edit('addressingMode','10-bit')
     await edit('ownAddress1',771)
     await assert.rejects(edit('addressingMode','7-bit'))
     assert.match(await code(),/I2C_OwnAddress1 = 771U/)
     await edit('ownAddress1',69)
     await edit('addressingMode','7-bit')
     await edit('speedMode','Standard Mode')
     await assert.rejects(edit('clockSpeed',100001))
     const reopened = port(await call('open-recent',{path:state.project.path}))
     assert.equal(reopened.params.clockSpeed,100000)
     assert.equal(reopened.params.ownAddress1,69)
     if(!f0 && alertPin){
       await call('assign',{pin:alertPin.name,signal:'GPIO_Output'})
       await assert.rejects(edit('mode','SMBus-Alert-mode'),/冲突/)
       assert.deepEqual(pins(await call('refresh-state')),['SCL','SDA'])
       await call('assign',{pin:alertPin.name,signal:null})
       assert.deepEqual(pins(await edit('mode','SMBus-Alert-mode')),['SCL','SDA','SMBA'])
       assert.match(await code(),/I2C_Mode_SMBusHost/)
       assert.deepEqual(pins(await edit('mode','SMBus-two-wire-Interface')),['SCL','SDA'])
       await edit('packetErrorCheck','Enabled')
       const device = await code()
       assert.match(device,/I2C_Mode_SMBusDevice/)
       assert.match(device,/I2C_CalculatePEC/)
       assert.doesNotMatch(device,/I2C_SMBusAlertConfig|I2C_TransmitPEC/)
     }
   }
   assert.deepEqual(pins(await call('set-peripheral',{instance,mode:null})),[])
   const pin = f1 && instance==='I2C1' ? 'PB9' : instance==='I2C2' ? 'PB3' : instance==='I2C3' ? 'PB4' : ''
   const signal = instance+'_SDA'
   if (pin && state.pins.some(p=>p.name===pin && p.candidates.includes(signal))) {
     await call('assign',{pin,signal})
     const mapped = await call('set-peripheral',{instance,mode:'Enabled'})
     if (f1) {
       assert.ok(mapped.pins.some(p=>p.name==='PB8' && p.signal==='I2C1_SCL'))
       assert.match(await code(),/GPIO_Remap_I2C1/)
     } else if (!f0) assert.ok((await code()).includes('GPIO_AF9_'+instance))
     await call('set-peripheral',{instance,mode:null})
   }
 }
 return ports.length
}
async function auditSpi(state,full){
 const counts={spi:0,i2s:0}
 for(const {instance,kind} of state.peripherals.filter(p=>/^(SPI|I2S)\d+$/.test(p.instance))){
   const audio=instance.startsWith('I2S')
   assert.equal(kind,audio?'i2s':'spi')
   const port=s=>s.peripherals.find(p=>p.instance===instance)
   const edit=(key,value)=>call('spi-change',{instance,key,value})
   const pins=s=>s.pins.map(p=>p.signal).filter(x=>x?.startsWith(instance+'_')).map(x=>x.split('_')[1]).sort()
   const live=await call('set-peripheral',{instance,mode:'Enabled'})
   const clockPinName=live.pins.find(p=>p.signal===instance+(audio?'_CK':'_SCK')).name
   await assert.rejects(call('assign',{pin:clockPinName,signal:null}),/冲突/)
   const model=port(live).spi
   assert.deepEqual(pins(live),audio?['CK','SD','WS']:['MISO','MOSI','SCK'],instance)
   assert.equal(model.mode[0].options.length,audio?4:8)
   for(const f of Object.values(model).flat())assert.ok(f.hint&&f.label&&f.value!=null&&!String(f.value).includes('NaN'))
   if(!audio)assert.equal(model.basic[0].options.length,state.project.family==='STM32F0'?13:2)
   const code=async()=>{
     const result=await call('preview-files')
     assert.ok(result.ok,instance+' '+result.error)
     return result.files.find(f=>/stl_(spi|i2s).*\.c$/i.test(f.path))?.content
   }
   const dma=direction=>{
     const request=instance.replace('I2S','SPI')+'_'+direction
     const routes=db.profiles[db.devices[state.project.deviceId.split('/').at(-1)]].routes
     const stream=Object.keys(routes[request])[0]
     return call('set-peripheral-config',{instance,patch:{dma:[{request,stream,
       direction:direction==='TX'?'m2p':'p2m',priority:'low',mode:'normal',memInc:true}]}})
   }
   const checkOrder=async()=>{
     const source=await code()
     const setup=source.indexOf('DMA_Cmd('),arm=source.indexOf('SPI_I2S_DMACmd(')
     assert.ok(setup>=0&&setup<arm&&arm<source.indexOf(audio?'I2S_Cmd(':'SPI_Cmd('),instance)
     assert.ok(!source.includes('0x20000000'))
     const storage=source.match(/uint8_t (STL_\w+_DMA_BUFFER(?:_\d+)?)\[(\d+)\] __attribute__\(\(weak, aligned\(4\)\)\);/)
     assert.ok(storage,instance+' missing aligned DMA storage')
     const count=Number(source.match(/DMA_BufferSize = (\d+)U;/)?.[1])
     assert.ok(count>0&&Number(storage[2])>=count*(audio?2:1),instance+' DMA storage too small')
     assert.ok(source.includes('__align(4) __weak uint8_t '+storage[1]+'['+storage[2]+'];'))
   }
   if(full&&!audio&&instance!=='SPI1'){
     await edit('baudRatePrescaler','/16')
     assert.deepEqual(pins(await edit('spiMode','Receive Only Slave')),['MOSI','SCK'])
     await assert.rejects(edit('baudRatePrescaler','/8'))
     assert.match(await code(),/SPI_Direction_2Lines_RxOnly/)
     assert.deepEqual(pins(await edit('spiMode','Half-Duplex Master')),['MOSI','SCK'])
     await edit('oneWireRx','Receive')
     assert.match(await code(),/SPI_Direction_1Line_Rx/)
     assert.equal(port(await call('open-recent',{path:state.project.path})).params.oneWireRx,true)
   }else if(full&&instance==='SPI1'){
     await edit('baudRatePrescaler','/16')
     await assert.rejects(edit('baudRatePrescaler','/3'))
     const slave=await edit('spiMode','Receive Only Slave')
     assert.deepEqual(pins(slave),['MOSI','SCK'])
     await assert.rejects(edit('baudRatePrescaler','/8'))
     assert.deepEqual(pins(await edit('nss','Hardware')),['MOSI','NSS','SCK'])
     const clockPin=live.pins.find(p=>p.signal==='SPI1_SCK')
     await call('set-pin-attrs',{pin:clockPin.name,patch:{pull:'down',speed:'low'}})
     const text=await code()
     if(state.project.family==='STM32F1')assert.match(text,/GPIO_Mode_IPD/)
     if(state.project.family==='STM32F4')assert.match(text,/GPIO_PuPd_DOWN/)
     if(state.project.family!=='STM32F0')assert.match(text,/GPIO_Speed_2MHz/)
     for(const word of ['SPI_Mode_Slave','SPI_Direction_2Lines_RxOnly','SPI_NSS_Hard','SPI_BaudRatePrescaler_16'])
       assert.ok(text.includes(word),instance+' '+word)
     await assert.rejects(dma('TX'),/冲突/)
     await dma('RX')
     await checkOrder()
     const miso=live.pins.find(p=>p.signal==='SPI1_MISO').name
     await call('assign',{pin:miso,signal:'GPIO_Output'})
     await assert.rejects(edit('spiMode','Full-Duplex Master'),/冲突/)
     assert.deepEqual(pins(await call('refresh-state')),['MOSI','NSS','SCK'])
     await call('assign',{pin:miso,signal:null})
     assert.deepEqual(pins(await edit('spiMode','Half-Duplex Master')),['MOSI','NSS','SCK'])
     assert.equal(port(await call('refresh-state')).dma.length,0)
     await edit('oneWireRx','Receive')
     await edit('ssOutput','Enabled')
     const half=await code()
     assert.match(half,/SPI_Direction_1Line_Rx/)
     assert.match(half,/SPI_SSOutputCmd/)
   }else if(full&&audio){
     await assert.rejects(call('set-peripheral',{instance:instance.replace('I2S','SPI'),mode:'Enabled'}),/同一硬件/)
     await edit('frequency','Custom Frequency')
     await assert.rejects(edit('audioFreq',7999))
     await edit('audioFreq',44100)
     if(model.advanced.some(f=>f.key==='mclk'))assert.ok(pins(await edit('mclk','Enabled')).includes('MCK'))
     await call('set-peripheral-config',{instance,patch:{constants:[{name:'AUDIO_FRAMES',value:'64'}]}})
     assert.ok((await call('preview-files')).files.some(f=>f.path.endsWith('.h')&&f.content.includes('#define AUDIO_FRAMES 64')))
     const configured=await dma('TX')
     assert.equal(port(configured).dma[0].periphDataWidth,'halfword')
     await checkOrder()
     const slave=await edit('i2sMode','Half-Duplex Receive Only Slave')
     assert.deepEqual(pins(slave),['CK','SD','WS'])
     assert.equal(port(slave).dma.length,0)
     assert.match(await code(),/I2S_Mode_SlaveRx/)
     const reopened=await call('open-recent',{path:state.project.path})
     assert.equal(port(reopened).params.audioFreq,44100)
     assert.equal(port(reopened).params.i2sMode,'half-rx-slave')
   }else{
     assert.match(await code(),audio?/I2S_Mode_MasterTx/:/SPI_Direction_2Lines_FullDuplex/)
   }
   assert.deepEqual(pins(await call('set-peripheral',{instance,mode:null})),[])
   const signal=audio?'I2S3_SD':'SPI3_MOSI'
   if(instance.endsWith('3')&&state.pins.some(p=>p.name==='PD6'&&p.candidates.includes(signal))){
     await call('assign',{pin:'PD6',signal})
     await call('set-peripheral',{instance,mode:'Enabled'})
     assert.match(await code(),/GPIO_PinAFConfig\(GPIOD, GPIO_PinSource6, GPIO_AF5_SPI3\)/)
     await call('set-peripheral',{instance,mode:null})
   }
   counts[kind]++
 }
 return counts
}
// Generate each timer in isolation so every bonded channel gets a real pin.
async function auditTimerOutputs(state,timerModel,counts) {
  const {family}=state.project
  const bump=k=>counts[k]=(counts[k]??0)+1
  for(const port of state.peripherals.filter(p=>p.kind==='tim')){
    const instance=port.instance
    try {
      const model=timerModel(state,port)
      const hasTrgo=model.trigger.some(f=>f.key==='triggerOutput')
      const center=model.base.find(f=>f.key==='counterMode').options.some(o=>o.value==='center3')
      const wide=model.base.find(f=>f.key==='counterPeriod').max>65535
      const mode=Number(instance.slice(3))%3+1
      const params={prescaler:23,counterPeriod:wide?100000:999,autoReloadPreload:true}
      if(center)params.counterMode='center'+mode
      if(hasTrgo)params.triggerOutput='update'
      if(model.kind==='advanced')Object.assign(params,{deadTime:27,repetitionCounter:5})
      for(const {n} of model.channels){
        const ch='ch'+n
        params[ch+'Mode']='pwm'
        params[ch+'Compare']=n%2?'pwm2':'pwm1'
        params[ch+'Pulse']=wide?70000+n:100+n
        params[ch+'Preload']=true
      }
      const live=await call('set-peripheral',{instance,mode:'Enabled',params})
      const slots=db.profiles[db.devices[state.project.deviceId.split('/').at(-1)]].routes[instance+'_CH1/TRIG']
      if(slots&&params.ch1Mode){
        const [stream,channel]=Object.entries(slots)[0]
        const dma=[{request:instance+'_CH1',stream,channel,mode:'circular',direction:'m2p',memInc:true,
          periphDataWidth:'halfword',memDataWidth:'halfword',bufferSize:32}]
        await call('set-peripheral-config',{instance,patch:{dma}})
      }
      const result=await call('preview-files')
      assert.ok(result.ok,result.error)
      const code=result.files.filter(f=>/stl_tim.*\.c$/i.test(f.path)).map(f=>f.content).join('\n')
      const check=t=>assert.ok(code.includes(t),instance+' missing '+t)
      check('TIM_TimeBaseInit('+instance+',')
      if(slots&&params.ch1Mode){
        check('TIM_DMACmd('+instance+', TIM_DMA_CC1, ENABLE)')
        check(instance+'->CCR1')
        bump('sharedDma')
      }
      check('TIM_Prescaler = 23U;')
      check('TIM_Period = '+params.counterPeriod+'U;')
      check('TIM_ARRPreloadConfig('+instance+', ENABLE)')
      if(family==='STM32F0')check('TIM_ClearFlag('+instance+', TIM_FLAG_Update)')
      if(center)check('TIM_CounterMode_CenterAligned'+mode)
      if(hasTrgo)check('TIM_TRGOSource_Update')
      if(model.kind==='advanced')check('TIM_DeadTime = 27')
      if(family==='STM32F4'&&['TIM9','TIM12'].includes(instance))assert.equal(hasTrgo,false)
      for(const {n} of model.channels){
        const pin=live.pins.find(p=>p.signal===instance+'_CH'+n)
        assert.ok(pin,instance+' CH'+n)
        check('TIM_OC'+n+'Init('+instance+',')
        check('TIM_Pulse = '+params['ch'+n+'Pulse']+'U;')
        check('TIM_OC'+n+'PreloadConfig('+instance+', TIM_OCPreload_Enable)')
        if(family==='STM32F1'&&/^TIM(9|1[0-7])$/.test(instance)){
          const remaps={TIM9:['PE5','PE6'],TIM10:['PF6'],TIM11:['PF7'],TIM12:['PB12','PB13'],
            TIM13:['PF8','PB0'],TIM14:['PF9','PB1'],TIM15:['PB14','PB15'],TIM16:['PA6'],TIM17:['PA7']}
          assert.equal(code.includes('GPIO_Remap_'+instance+','),remaps[instance].includes(pin.name),instance+' '+pin.name)
        }
        bump('channels')
      }
      if(slots&&params.ch1Mode){
        const change=value=>call('timer-change',{instance,key:'ch1Mode',value})
        const portOf=s=>s.peripherals.find(p=>p.instance===instance)
        const captured=portOf(await change('Input Capture'))
        assert.equal(captured.dma[0].direction,'p2m')
        const disabled=portOf(await change('Disable'))
        assert.equal(disabled.dma.length,0)
        assert.ok(!disabled.irqs.some(q=>q.irq.startsWith('DMA')))
        const [stream,channel]=Object.entries(slots)[0]
        const dma=[{request:instance+'_TRIG',stream,channel,mode:'normal',direction:'m2p',
          periphDataWidth:'halfword',memDataWidth:'halfword'}]
        await call('set-peripheral-config',{instance,patch:{dma}})
        const trigger=await call('preview-files')
        assert.ok(trigger.ok,trigger.error)
        assert.ok(trigger.files.some(f=>f.content.includes('TIM_DMACmd('+instance+', TIM_DMA_Trigger, ENABLE)')&&
          f.content.includes(instance+'->ARR')))
        bump('captureAndTrigger')
      }
      await call('set-peripheral',{instance,mode:null})
      bump('timers')
    } catch(e){throw Error(instance+' '+e.message)}
  }
}

// Exercise bonded capabilities independently. A missing ETR must not skip
// complementary outputs or encoder tests on a smaller package.
async function auditTimerModes(state,timerModel){
  const stats={encoders:0,external:0,breaks:0,complementary:0}
  const signals=new Set(state.pins.flatMap(p=>p.candidates))
  for(const port of state.peripherals.filter(p=>p.kind==='tim')){
    const {instance}=port
    const model=timerModel(state,port)
    const encoder=model.base.some(f=>f.key==='encoderMode')
    const external=model.base.find(f=>f.key==='clockSource').options.some(o=>o.value==='etr')
    const brake=model.extra.some(f=>f.key==='breakEnable')
    const pairs=model.channels.filter(c=>signals.has(instance+'_CH'+c.n+'N'))
    if(!encoder&&!external&&!brake&&!pairs.length)continue
    const edit=(key,value)=>call('timer-change',{instance,key,value})
    const pins=s=>s.pins.filter(p=>p.signal?.startsWith(instance+'_')).map(p=>p.signal.slice(instance.length+1)).sort()
    const check=async token=>{
      const out=await call('preview-files')
      assert.ok(out.ok,out.error)
      assert.ok(out.files.some(f=>/stl_tim.*\.c$/i.test(f.path)&&f.content.includes(token)),token)
    }
    try{
      await call('set-peripheral',{instance,mode:'Enabled'})
      if(encoder){
        assert.deepEqual(pins(await edit('encoderMode','Encoder TI1 + TI2')),['CH1','CH2'])
        await check('TIM_EncoderInterfaceConfig('+instance+', TIM_EncoderMode_TI12')
        assert.deepEqual(pins(await edit('encoderMode','Disable')),[])
        stats.encoders++
      }
      if(external){
        assert.deepEqual(pins(await edit('clockSource','External Clock (ETR)')),['ETR'])
        await edit('etrFilter',15)
        await assert.rejects(edit('etrFilter',16))
        await check('TIM_ETRClockMode2Config('+instance+',')
        assert.deepEqual(pins(await edit('clockSource','Internal Clock')),[])
        stats.external++
      }
      if(brake){
        assert.deepEqual(pins(await edit('breakEnable','Enabled')),['BKIN'])
        await check('TIM_Break_Enable')
        assert.deepEqual(pins(await edit('breakEnable','Disabled')),[])
        stats.breaks++
      }
      for(const {n} of pairs){
        await edit('ch'+n+'Mode','PWM Generation')
        assert.deepEqual(pins(await edit('ch'+n+'Complementary','Enabled')),['CH'+n,'CH'+n+'N'])
        await check('TIM_OutputNState_Enable')
        assert.deepEqual(pins(await edit('ch'+n+'Mode','Disable')),[])
        stats.complementary++
      }
      assert.deepEqual(pins(await call('set-peripheral',{instance,mode:null})),[])
    }catch(e){e.message=instance+' '+e.message;throw e}
  }
  return stats
}
async function auditTimer(state,timerModel,full){
  const timers=state.peripherals.filter(p=>/^TIM\d+$/.test(p.instance))
  const signals=new Set(state.pins.flatMap(pin=>pin.candidates))
  let channels=0
  for(const port of timers){
    const id=port.instance
    const model=timerModel(state,port)
    const wide=(id==='TIM2'&&state.project.family!=='STM32F1')||(id==='TIM5'&&state.project.family==='STM32F4')
    assert.equal(model.base.find(f=>f.key==='counterPeriod').max,wide?4294967295:65535)
    const expected=[1,2,3,4].filter(i=>signals.has(id+'_CH'+i))
    assert.deepEqual(model.channels.map(c=>c.n),expected,id+' pin channels')
    if(['TIM6','TIM7'].includes(id))assert.equal(model.kind,'basic')
    const pwm=timerModel(state,{...port,params:{ch1Mode:'pwm',ch2Mode:'pwm',ch3Mode:'pwm',ch4Mode:'pwm'}})
    for(const {n,fields} of pwm.channels){
      assert.equal(fields.find(f=>f.key==='ch'+n+'Pulse').max,wide?4294967295:65535)
      assert.equal(fields.some(f=>f.key==='ch'+n+'Complementary'),signals.has(id+'_CH'+n+'N'))
      channels++
    }
    assert.equal(model.extra.some(f=>f.key==='breakEnable'),signals.has(id+'_BKIN'))
  }
  if(full&&timers.some(p=>p.instance==='TIM1')&&['CH1','CH1N','BKIN','CH2','ETR'].every(s=>signals.has('TIM1_'+s))){
    const instance='TIM1',edit=(key,value)=>call('timer-change',{instance,key,value})
    const pins=s=>s.pins.map(p=>p.signal).filter(sig=>sig?.startsWith('TIM1_')).sort()
    const code=async()=>{
      const result=await call('preview-files')
      assert.ok(result.ok,result.error)
      return result.files.find(f=>/stl_tim(?:_TIM1)?\.c$/i.test(f.path)).content
    }
    await call('set-peripheral',{instance,mode:'Enabled'})
    await edit('prescaler',47)
    await edit('counterPeriod',999)
    await assert.rejects(edit('counterPeriod',65536))
    await edit('ch1Mode','PWM Generation')
    await edit('ch1Compare','PWM Mode 2')
    await edit('ch1Pulse',250)
    await edit('ch1Complementary','Enabled')
    await edit('ch1PolarityN','Low')
    await edit('repetitionCounter',3)
    await edit('onePulse','Enabled')
    assert.deepEqual(pins(await edit('breakEnable','Enabled')),['TIM1_BKIN','TIM1_CH1','TIM1_CH1N'])
    if(state.project.family==='STM32F1'){
      const live=await call('refresh-state')
      const pin=s=>live.pins.find(p=>p.signal==='TIM1_'+s)?.name
      const route=[pin('CH1'),pin('CH1N'),pin('BKIN')].join('/')
      const remap={'PA8/PB13/PB12':'','PA8/PA7/PA6':'GPIO_PartialRemap_TIM1','PE9/PE8/PE15':'GPIO_FullRemap_TIM1'}
      assert.ok(Object.hasOwn(remap,route),route)
      assert.equal((await code()).match(/GPIO_(?:Full|Partial)Remap_TIM1/)?.[0]??'',remap[route])
    }
    const text=await code()
    for(const token of ['TIM_OCMode_PWM2','TIM_OutputNState_Enable','TIM_OCNPolarity_Low','TIM_Break_Enable','TIM_RepetitionCounter = 3','TIM_OPMode_Single','TIM_AutomaticOutput_Disable','TIM_OSSRState_Disable','TIM_BreakPolarity_Low'])assert.ok(text.includes(token),token)
    await edit('triggerOutput','Update Event')
    assert.match(await code(),/TIM_TRGOSource_Update/)
    await edit('breakEnable','Disabled')
    assert.deepEqual(pins(await edit('ch1Mode','PWM Input')),['TIM1_CH1'])
    await assert.rejects(edit('clockSource','External Clock (ETR)'))
    await assert.rejects(edit('slaveMode','Gated Mode'))
    assert.match(await code(),/TIM_PWMIConfig\(TIM1,/)
    await edit('ch1Mode','Disable')
    // A package may list PE11 before PA9. Occupy the *selected* encoder route.
    const routed=await edit('encoderMode','Encoder TI1 + TI2')
    const pin=routed.pins.find(p=>p.signal==='TIM1_CH2')
    await edit('encoderMode','Disable')
    await call('assign',{pin:pin.name,signal:'GPIO_Output'})
    await assert.rejects(edit('encoderMode','Encoder TI1 + TI2'),/冲突/)
    assert.deepEqual(pins(await call('refresh-state')),[])
    await call('assign',{pin:pin.name,signal:null})
    assert.deepEqual(pins(await edit('encoderMode','Encoder TI1 + TI2')),['TIM1_CH1','TIM1_CH2'])
    assert.match(await code(),/TIM_EncoderInterfaceConfig\(TIM1,/)
    await edit('encoderMode','Disable')
    assert.deepEqual(pins(await edit('clockSource','External Clock (ETR)')),['TIM1_ETR'])
    await edit('etrFilter',7)
    assert.match(await code(),/TIM_ETRClockMode2Config\(TIM1, TIM_ExtTRGPSC_OFF, TIM_ExtTRGPolarity_NonInverted, 7U\)/)
    const saved=await call('open-recent',{path:state.project.path})
    assert.equal(saved.objectConfigs.TIM1.params.etrFilter,7)
    assert.deepEqual(pins(await call('set-peripheral',{instance,mode:null})),[])
  }
  return [timers.length,channels]
}
async function auditAdc(state,full){
 const ports=state.peripherals.filter(p=>/^ADC\d*$/.test(p.instance))
 assert.ok(ports.length)
 const f0=state.project.family==='STM32F0',f1=state.project.family==='STM32F1'
 for(const {instance} of ports){
   const port=s=>s.peripherals.find(p=>p.instance===instance)
   const edit=(key,value)=>call('adc-change',{instance,key,value})
   const live=await call('set-peripheral',{instance,mode:'Enabled'})
   const m=port(live).adc
   assert.ok(m&&m.ranks.length===1)
   const external=m.ranks[0][0].options.filter(o=>/^\d+$/.test(o.value))
   const valid=new Set(state.pins.flatMap(p=>p.candidates).filter(x=>x.startsWith(instance+'_IN')&&/_IN\d+$/.test(x)))
   assert.equal(external.length,valid.size)
   for(const o of external)assert.ok(valid.has(instance+'_IN'+o.value))
   const signal=instance+'_IN'+external[0].value
   assert.ok(live.pins.some(p=>p.signal===signal),signal)
   assert.equal(m.injected.length===0,f0)
   assert.equal(m.basic.some(f=>f.key==='resolution'),!f1)
   assert.equal(m.ranks[0][1].options.length,8)
   assert.equal(m.ranks[0][0].options.some(o=>o.value==='temp'),['ADC1','ADC'].includes(instance))
   for(const option of m.regular.find(f=>f.key==='extTrigger').options){
     const timer=/^t(\d+)/.exec(option.value)
     if(timer)assert.ok(state.peripherals.some(p=>p.instance==='TIM'+timer[1]))
   }
   if(full){
     const pin=live.pins.find(p=>p.candidates.includes(instance+'_IN'+external[1].value))
     await call('assign',{pin:pin.name,signal:'GPIO_Output'})
     await assert.rejects(edit('channel0',external[1].text),/冲突/)
     const after=await call('refresh-state')
     assert.ok(after.pins.some(p=>p.signal===signal))
     assert.equal(after.pins.find(p=>p.name===pin.name).signal,'GPIO_Output')
     await call('assign',{pin:pin.name,signal:null})
     const original=live.pins.find(p=>p.signal===signal)
     await assert.rejects(call('assign',{pin:original.name,signal:null}),/规则通道/)
     if(f0)await edit('sample0','71.5 Cycles')
     const extra=port(await call('assign',{pin:pin.name,signal:instance+'_IN'+external[1].value}))
     assert.equal(extra.adc.ranks.length,2)
     if(f0){
       assert.equal(extra.adc.ranks[1][1].value,'71.5 Cycles')
       const reverse=port(await edit('scanDirection','Backward'))
       assert.equal(reverse.adc.ranks[0][0].value,external[1].text)
     }else assert.equal(extra.params.scan,true)
     assert.equal(port(await call('undo-pin')).adc.ranks.length,1)
     if(['ADC','ADC1'].includes(instance)){
       const temp=await edit('channel0','Temperature Sensor Channel')
       assert.ok(!temp.pins.some(p=>p.signal===signal))
     }else await edit('channel0',external.at(-1).text)
     await edit('analogWatchdog','Enabled')
     await edit('watchdogLow',47)
     await assert.rejects(edit('watchdogHigh',40))
     await edit('watchdogHigh',3890)
     if(!f0){
       await edit('nbrOfConversion',2)
       await edit('injectedCount',4)
       await assert.rejects(call('assign',{pin:original.name,signal:null}),/注入转换/)
       await assert.rejects(edit('injectedCount',5))
       await edit('injectedChannel4',external.at(-1).text)
       await edit('injectedSample4',f1?'71.5 Cycles':'144 Cycles')
       assert.ok(port(await edit('discontinuous','Enabled')).params.scan)
       await edit('continuous','Enabled')
       if(f1){
         const changed=await edit('clockPrescaler','PCLK2 divided by 8')
         assert.equal(changed.clock.adcDiv,8)
       }
     }else{
       await assert.rejects(edit('injectedCount',1))
       await edit('extTrigger','Timer 1 TRGO event')
       await edit('extTriggerEdge','Both edges')
       const vector=port(live).irqs.find(r=>r.irq.startsWith('ADC'))
       await call('nvic-change',{irq:vector.irq,key:'enabled',value:true})
     }
     if(f1&&instance==='ADC3'&&state.peripherals.some(p=>p.instance==='TIM1')){
       await edit('extTrigger','Timer 1 CC3 event')
       const hw=await call('preview-files')
       assert.ok(hw.ok,hw.error)
       const adc=hw.files.find(f=>/stl_adc.*\.c$/i.test(f.path)).content
       assert.ok(adc.includes('ADC_ExternalTrigConv_T1_CC3'))
       assert.doesNotMatch(adc,/ADC_SoftwareStartConvCmd\(ADC3/)
       await edit('extTrigger',m.regular.find(f=>f.key==='extTrigger').options[0].text)
     }
     const saved=port(await call('open-recent',{path:state.project.path}))
     assert.equal(saved.params.watchdogHigh,3890)
     if(!f0)assert.equal(saved.params.discontinuous,false)
   }
   const result=await call('preview-files')
   assert.ok(result.ok,result.error)
   const code=result.files.find(f=>/stl_adc.*\.c$/i.test(f.path))?.content
   assert.ok(code?.includes('ADC_Init('),instance+' missing ADC init')
   assert.doesNotMatch(code,/ADC_Channel_(temp|vrefint|vbat)|HAL_ADC/)
   if(full){
     assert.match(code,/ADC_AnalogWatchdogThresholdsConfig\(ADC\d, 3890U?, 47U?\)/)
     if(f0){
       assert.match(code,/ADC_ExternalTrigConvEdge_RisingFalling/)
       assert.match(code,/ADC_GetCalibrationFactor[\s\S]+ADC_Cmd[\s\S]+ADC_ITConfig\(ADC1, ADC_IT_EOC, ENABLE\)[\s\S]+ADC_StartOfConversion/)
       const handler=result.files.find(f=>f.path.endsWith('stm32f0xx_it.c')).content
       assert.match(handler,/ADC_ClearITPendingBit\(ADC1, ADC_IT_EOC\)/)
     }
     else{
       assert.equal(code.match(/ADC_InjectedChannelConfig\(/g)?.length,4)
       assert.equal(code.match(/ADC_SoftwareStartConv(?:Cmd)?\(/g)?.length,1)
     }
   }
   const closed=await call('set-peripheral',{instance,mode:null})
   assert.ok(!closed.pins.some(p=>p.signal?.startsWith(instance+'_IN')))
 }
 return ports.length
}
async function auditCan(state,full){
 const ports=state.peripherals.filter(p=>/^CAN\d*$/.test(p.instance))
 if(!ports.length)return 0
 const preview=async()=>{
   const out=await call('preview-files')
   assert.ok(out.ok,out.error)
   const code=out.files.filter(f=>/stl_can.*\.c$/i.test(f.path)).map(f=>f.content).join('\n')
   assert.ok(code.includes('CAN_Init('),'missing CAN init')
   return code
 }
 for(const {instance} of ports){
   const live=await call('set-peripheral',{instance,mode:'Enabled'})
   const get=s=>s.peripherals.find(p=>p.instance===instance)
   const {can,irqs}=get(live)
   assert.ok(can&&irqs.length)
   const table=live.nativeVectors.filter(r=>r.owners.includes(instance))
   assert.ok(table.length,instance+' missing NVIC rows')
   assert.equal(new Set(table.map(r=>r.irq)).size,table.length)
   for(const role of ['RX','TX'])assert.ok(live.pins.some(p=>p.signal===instance+'_'+role),instance+' '+role)
   assert.deepEqual(can.timing.slice(1).map(f=>f.options.length),[16,8,4])
   assert.equal(can.basic.length,6)
   assert.equal(can.advanced.some(f=>f.key==='can2StartBank'),instance==='CAN2')
   assert.equal(can.summary[0][1],Math.round(live.clock.pclk1/48)+' bit/s')
   const rx=live.pins.find(p=>p.signal===instance+'_RX')
   await assert.rejects(call('assign',{pin:rx.name,signal:null}),/冲突/)
   if(!full){
     const changed=await call('can-change',{instance,key:'operatingMode',value:'Silent Loopback'})
     assert.equal(get(changed).params.operatingMode,'silent-loopback')
     assert.match(await preview(),/CAN_Mode_Silent_LoopBack/)
     continue
   }
   const irq=table[0].irq
   const vector=(key,value)=>call('nvic-change',{irq,key,value})
   const read=s=>s.nativeVectors.find(r=>r.irq===irq)
   assert.equal(read(await vector('enabled',true)).enabled,true)
   assert.equal(read(await vector('preempt',1)).preempt,1)
   await assert.rejects(vector('preempt',16))
   if(state.project.family==='STM32F0'){
     await assert.rejects(vector('sub',1))
     await assert.rejects(vector('priorityGroup',3))
   }else{
     await vector('priorityGroup',3)
     assert.equal(read(await vector('sub',1)).sub,1)
     await vector('priorityGroup',4)
   }
   assert.ok((await vector('sequence',true)).nvic.order.includes(irq))
   const manual=await vector('initEnabled',false)
   assert.ok(!manual.nvic.order.includes(irq))
   assert.equal(manual.nvic.initEnabled[irq],false)
   assert.equal((await vector('handlers',false)).nvic.handlers[irq],false)
   await vector('handlers',true)
   await vector('initEnabled',true)
   const nvicCode=await call('preview-files')
   assert.ok(nvicCode.ok,nvicCode.error)
   assert.ok(nvicCode.files.some(f=>f.path.endsWith('.c')&&f.content.includes('NVIC_IRQChannel = '+irq)),irq+' missing init')
   await vector('enabled',false)
   const change=(key,value,index)=>call('can-change',{instance,key,value,index})
   await assert.rejects(change('prescaler',0))
   await assert.rejects(change('sjw','5 Time'))
   const timed=await change('bs1','5 Time')
   assert.equal(get(timed).can.summary[3][1],'85.7%')
   await change('operatingMode','Silent Loopback')
   await change('nart','Enable')
   await change('txfrq','Enable')
   if(instance==='CAN2')await change('can2StartBank',15)
   const enabled=await change('filterEnabled','Enable')
   const bank=instance==='CAN2'?15:0
   assert.equal(get(enabled).can.filters[0].bank,bank)
   const added=await change('add')
   assert.equal(get(added).can.filters[1].bank,bank+1)
   await assert.rejects(change('bank',bank,1))
   await assert.rejects(change('idHigh',65536,0))
   await change('mode','Identifier List Mode',1)
   await assert.rejects(change('maskHigh',33,1))
   await change('delete',null,1)
   await change('scale','16-bit',0)
   await change('fifo','FIFO1',0)
   await change('idHigh',1234,0)
   await change('maskLow',65000,0)
   const saved=get(await call('open-recent',{path:state.project.path}))
   assert.equal(saved.params.filters.length,1)
   assert.equal(saved.params.filters[0].maskLow,65000)
   const code=await preview()
   assert.match(code,/CAN_Mode_Silent_LoopBack/)
   assert.match(code,/CAN_NART = DISABLE/)
   assert.match(code,/CAN_TXFP = ENABLE/)
   assert.match(code,/CAN_FilterIdHigh = .*1234U/)
   assert.match(code,/CAN_FilterMaskIdLow = .*65000U/)
   assert.match(code,/CAN_FilterScale_16bit/)
   assert.match(code,/CAN_FilterFIFOAssignment = CAN_(Filter_)?FIFO1/)
   if(instance==='CAN2'){
     assert.match(code,/CAN_SlaveStartBank\(15U\)/)
     assert.match(code,/CAN_FilterNumber = 15U/)
     assert.doesNotMatch(code.split('void STL_CAN2_Init')[1],/GPIO_AF_CAN1\)/)
   }
   await change('filterEnabled','Disable')
   assert.doesNotMatch(await preview(),/CAN_FilterInit\(/)
   assert.equal(get(await change('filterEnabled','Enable')).params.filters[0].idHigh,1234)
   assert.equal(get(await change('delete',null,0)).can.filters.length,0)
 }
 if(!full)await preview()
 for(const {instance} of ports)await call('set-peripheral',{instance,mode:null})
 return ports.length
}
try {
 const modulePath=join(temp,'serial.cjs')
 await build({entryPoints:['native/serial.mjs'],platform:'node',format:'cjs',bundle:true,outfile:modulePath})
 const {serialModel}=createRequire(import.meta.url)(modulePath)
 const timerPath=join(temp,'timer.cjs')
 await build({entryPoints:['native/timer.mjs'],platform:'node',format:'cjs',bundle:true,outfile:timerPath})
 const {timerModel}=createRequire(import.meta.url)(timerPath)
 const auxCounts={}
 const cameraMemory={},systemCounts={}
 let ethDevices=0,sdioDevices=0,touchDevices=0,crcDevices=0,crcProgrammable=0,rtcDevices=0,watchdogs=0,dacChannels=0,spiPorts=0,i2sPorts=0,i2cPorts=0
 let timerPorts=0,timerChannels=0
 let instances=0,modes=0,canDevices=0,canPorts=0,adcPorts=0
 const {devices}=await call('info')
 assert.equal(devices.length,340)
 const counts={},failures=[]
 const [shard,shards]=(process.argv.find(v=>v.startsWith('--shard='))?.slice(8)??'0/1').split('/').map(Number)
 assert.ok(Number.isInteger(shards)&&Number.isInteger(shard)&&shard>=0&&shard<shards&&shards<=devices.length)
 assert.ok(!process.argv.includes('--quick')||shards===1)
 const buildNetwork=process.argv.includes('--compile-network')
 const buildSpecial=process.argv.includes('--compile-special')
 const buildDeep=process.argv.includes('--compile-deep')
 const deepSet=/STM32F(030F4Px|072CBTx|100ZETx|103C8Tx|103ZETx|107VCTx|401RETx|407ZGTx|429ZITx)$/
 const adcGroups=process.argv.includes('--adc-groups')
 const buildStage=process.argv.includes('--stage-one')&&process.argv.includes('--compile-stage')
 const cmsisOnly=process.argv.includes('--cmsis-only')
 const selected=devices.filter((d,i)=>(!cmsisOnly||d.ramKB>=32)&&(process.argv.includes('--rtos-build')?Math.floor(i*shards/devices.length):i%shards)===shard&&(!buildStage||/STM32F(072CBTx|103C8Tx|407ZGTx|429ZITx)$/.test(d.id))&&(!adcGroups||d.family!=='STM32F0')&&(!buildDeep||deepSet.test(d.id))&&(!buildSpecial||d.id.endsWith('STM32F429ZITx'))&&(!buildNetwork||/STM32F(072CBTx|103C8Tx|107VCTx|407ZGTx|429ZITx)$/.test(d.id)))
 if(buildDeep&&shards===1)assert.equal(selected.length,9)
 if(buildSpecial)assert.equal(selected.length,1)
 if(buildNetwork&&shards===1)assert.equal(selected.length,5)
 if(shards>1)console.log('CHIPS '+JSON.stringify(selected.map(d=>d.id)))
 const onlyDevices=process.argv.find(s=>s.startsWith('--devices='))?.slice(10).split(',')
 for(const d of selected){
  if(onlyDevices&&!onlyDevices.includes(d.id.split('/').at(-1)))continue
  if(process.argv.includes('--quick')&&!/STM32F(072CBTx|103C8Tx|407ZGTx)$/.test(d.id))continue
  try{
   if(process.argv.includes('--sai-blocks')){
     if(d.family!=='STM32F4')continue
     const initial=await call('open-device',{deviceId:d.id,packId:d.packId})
     const instance='SAI1'
     if(!initial.peripherals.some(p=>p.instance===instance))continue
     await call('update-project',{toolchain:'cmake-gcc',structure:'current',sdkMode:'copy',sdkCopyAll:false})
     await call('set-peripheral',{instance,mode:'Enabled'})
     const edit=(key,value)=>call('system-change',{instance,key,value})
     const check=async(blocks)=>{
       const {files}=await call('preview-files')
       const clock=files.find(f=>f.path.endsWith('/stl_system_config.c')).content
       for(const b of 'AB')assert.equal(clock.includes('RCC_SAIBlock'+b+'CLKConfig('),blocks[0]===b)
       const c=files.find(f=>f.path.endsWith('/stl_sai.c')).content
       for(const b of 'AB')assert.equal(c.includes('SAI_Init(SAI1_Block_'+b+','),blocks.includes(b))
       if(d.id.endsWith('STM32F429ZITx'))await compileCurrent()
       return c
     }
     const both=await edit('block','Block A + synchronous B')
     assert.equal(both.peripherals.find(p=>p.instance===instance).route.linked.length,4)
     const routes=db.profiles[db.devices[d.id.split('/').at(-1)]].routes
     const dma=['SAI1_A','SAI1_B'].map((request,i)=>{
       const [stream,channel]=Object.entries(routes[request])[0]
       return {request,stream,channel,direction:i?'p2m':'m2p',mode:'normal',memInc:true,periphDataWidth:'halfword',memDataWidth:'halfword'}
     })
     await call('set-peripheral-config',{instance,patch:{dma}})
     const c=await check('AB')
     assert.equal(c.match(/SAI_DMACmd\(/g)?.length,2)
     assert.ok(c.includes('SAI_Mode_SlaveRx'))
     await edit('directionB','Transmit')
     assert.ok((await check('AB')).includes('SAI_Mode_SlaveTx'))
     if(initial.pins.some(p=>p.candidates.includes('SAI1_FS_B'))){
       const pc9=s=>s.pins.find(p=>p.name==='PC9')?.signal
       const clock=await call('set-clock',{...both.clockOverrides,saiB:'external',externalHz:12000000})
       assert.notEqual(pc9(clock),'I2S_CKIN')
       const b=await edit('block','Block B')
       assert.equal(pc9(b),'I2S_CKIN')
       await check('B')
       assert.notEqual(pc9(await edit('block','Block A')),'I2S_CKIN')
       counts.B=(counts.B??0)+1
     }
     await edit('block','Block A')
     assert.ok(!(await check('A')).includes('SAI1_Block_B'))
     counts.AB=(counts.AB??0)+1
     continue
   }
   if(process.argv.includes('--dual')||process.argv.includes('--edge-build')||process.argv.includes('--limits')){
     await auditDual(call,d)
     counts[d.family]=(counts[d.family]??0)+1
     continue
   }
   if(process.argv.includes('--compile-memory')){
     const state=await call('open-device',{deviceId:d.id,packId:d.packId})
     await withKernel(state)
     await call('update-project',{toolchain:'cmake-gcc',structure:'current',sdkMode:'copy',sdkCopyAll:false})
     for(const {instance} of state.peripherals.filter(p=>/^(FSMC|FMC|DCMI)$/.test(p.instance))){
       const live=await call('set-peripheral',{instance,mode:'Enabled'})
       await compileCurrent()
       console.log('ARM GCC OK',d.id,instance)
       if(instance==='DCMI'){
         const dma=[{request:'DCMI',stream:'DMA2 Stream7',channel:1,direction:'p2m',priority:'high',mode:'circular',doubleBuffer:true,memInc:true,memDataWidth:'word',periphDataWidth:'word'}]
         await call('set-peripheral-config',{instance,patch:{dma}})
         await call('nvic-change',{irq:'DMA2_Stream7_IRQn',key:'enabled',value:true})
         await compileCurrent()
         console.log('ARM GCC OK',d.id,'DCMI DMA double buffer')
       }
       await call('set-peripheral',{instance,mode:null})
       if(instance==='DCMI')continue
       for(const b of live.peripherals.find(p=>p.instance===instance).memory.filter(b=>/SDRAM1|NAND2|_CF/.test(b.id))){
         for(const value of ['Enabled','Disabled']){
           await call('memory-change',{instance,key:b.bank.key,value})
           if(value==='Enabled'){await compileCurrent();console.log('ARM GCC OK',d.id,b.id)}
         }
       }
     }
     counts[d.family]=(counts[d.family]??0)+1
     continue
   }
   if(process.argv.includes('--middleware-matrix')){
     const state=await call('open-device',{deviceId:d.id,packId:d.packId})
     const compile=process.argv.includes('--build-middleware')
     if(compile)await call('update-project',{toolchain:'cmake-gcc',structure:'current',sdkMode:'copy',sdkCopyAll:false})
     const toggle=(id,value)=>call('middleware-toggle',{id,value})
     const edit=(key,value,id='FreeRTOS')=>call('middleware-edit',{id,key,value})
     await toggle('FreeRTOS',true)
     for(const value of [0,1.5,1000001])await assert.rejects(edit('tickRate',value))
     await edit('tickRate',500)
     for(const k of ['tasks','queues','timers','countingSemaphores','binarySemaphores','mutexes','recursiveMutexes','events'])await edit(k+'-add')
     await edit('tasks/1/Task Name','sampleTask')
     await assert.rejects(edit('tasks/1/Task Name','defaultTask'))
     await edit('queues/0/Queue Size','12')
     await assert.rejects(edit('countingSemaphores/0/Initial Count','3'))
     await edit('countingSemaphores/0/Initial Count','2')
     await assert.rejects(edit('countingSemaphores/0/Max Count','1'))
     await toggle('LVGL',true)
     const rows=(await call('middleware-pages',{id:'LVGL'})).flatMap(p=>p.rows)
     assert.ok(rows.length>100)
     const dir=rows.find(r=>r.key?.startsWith('dir/'))
     if(dir){
       await edit(dir.key,dir.value==='Enabled'?'Disabled':'Enabled','LVGL')
       await edit(dir.key,dir.value,'LVGL')
     }
     for(const api of [true,false]){
       await edit('cmsisV2',api?'CMSIS-RTOS v2':'FreeRTOS native')
       const depth=api?'32':'8'
       await edit('LV_COLOR_DEPTH',depth,'LVGL')
       const saved=await call('open-recent',{path:state.project.path})
       assert.equal(saved.project.rtosMode,api?'cmsis-rtos-v2':'freertos')
       const preview=await call('preview-files')
       assert.ok(preview.ok,preview.error)
       const src=name=>preview.files.find(f=>f.path.endsWith('/'+name))?.content??''
       assert.ok(/^#define\s+configTICK_RATE_HZ\s+500U\b/m.test(src('FreeRTOSConfig.h')),'tickRate')
       assert.ok(new RegExp('^\\s*#define\\s+LV_COLOR_DEPTH\\s+'+depth+'\\b','m').test(src('lv_conf.h')),'depth')
       const code=src('freertos.c')
       assert.ok(code.includes('sampleTask')&&code.includes(api?'osThreadNew(':'xTaskCreate('),'task')
       assert.ok(code.includes(api?'osSemaphoreNew(':'xSemaphoreCreateCounting(2U, 2U)'),'semaphore')
       assert.ok(code.includes(api?'osMessageQueueNew(':'xQueueCreate(12U,'),'queue')
       if(compile){await compileCurrent();console.log('ARM GCC OK',d.id,api?'CMSIS':'native','LVGL',depth)}
     }
     await toggle('LVGL',false)
     await toggle('FreeRTOS',false)
     const off=await call('preview-files')
     assert.ok(off.ok&&!off.files.some(f=>/\/(lv_conf.h|freertos.c|FreeRTOSConfig.h)$/.test(f.path)))
     console.log('MIDDLEWARE',JSON.stringify({id:d.id,cmsis:true,rows:rows.length}))
     counts[d.family]=(counts[d.family]??0)+1
     continue
   }
   if(process.argv.includes('--clock-matrix')){
     const state=await call('open-device',{deviceId:d.id,packId:d.packId})
     const diagram=await call('clock-layout')
     assert.ok(diagram.svg.includes('f1arr')&&diagram.labels.length>10)
     const change=async(name,value)=>call('clock-change',{index:(await call('clock-layout')).controls.findIndex(c=>c.name===name),value})
     const tick=diagram.controls.find(c=>c.name==='tickDiv')
     assert.equal((await change('tickDiv',tick.values.at(-1))).clockOverrides.tickDiv,8)
     await call('clock-undo')
     const half=(await change('ahbDiv','/2')).clock
     assert.equal(half.hclk,half.sysclk/2)
     assert.equal((await call('clock-undo')).clock.hclk,state.clock.hclk)
     const hz=state.clock.hclk/2
     const changed=await call('target-hclk',{hz})
     assert.equal(changed.clock.hclk,hz)
     await assert.rejects(call('target-hclk',{hz:999999999}),/HCLK/)
     const saved=await call('open-recent',{path:state.project.path})
     assert.equal(saved.clock.hclk,hz)
     for(const n of [1,2])if(saved.clock['pclk'+n])assert.equal(saved.clock['pclk'+n],hz/saved.clock['apb'+n+'Div'])
     const rtc=await call('set-peripheral',{instance:'RTC',mode:'Enabled',params:{clockSource:'lsi'}})
     assert.equal(rtc.nativeClock.rtcSource,'lsi')
     const preview=await call('preview-files')
     assert.ok(preview.ok,preview.error)
     assert.match(preview.files.find(f=>f.path.endsWith('/stl_system_config.c')).content,/RCC_/)
     assert.match(preview.files.filter(f=>/stl_(rtc|system_config)\.c$/.test(f.path)).map(f=>f.content).join(''),/RTC\w*Source_LSI/)
     if(d.family!=='STM32F0'){
       const source=preview.files.find(f=>f.path.endsWith('/stl_rtc.c'))
       assert.ok(source&&!source.content.includes('_exti.h'),'RTC without EXTI must not depend on the EXTI driver')
     }
     const emitted=preview.files.map(f=>f.content).join('\n').match(/(?:STL_HCLK_HZ\s+|SystemCoreClock\s*=\s*)(\d+)U/)
     assert.equal(Number(emitted?.[1]),hz,d.id+' generated HCLK')
     const hasLse=state.pins.some(pin=>pin.candidates.includes('RCC_OSC32_IN'))
     const selectLse=()=>call('set-peripheral',{instance:'RTC',mode:'Enabled',params:{clockSource:'lse'}})
     if(hasLse){
       assert.equal((await selectLse()).nativeClock.rtcSource,'lse')
       const changedRtc=await call('preview-files')
       assert.ok(changedRtc.ok,changedRtc.error)
       assert.ok(changedRtc.files.some(f=>/RTC\w*Source_LSE/.test(f.content)),'RTC LSE')
     }else{
       await assert.rejects(selectLse(),/不支持 LSE/)
       assert.equal((await call('refresh-state')).nativeClock.rtcSource,'lsi')
     }
     if(process.argv.includes('--build-clock')){
       await call('update-project',{toolchain:'cmake-gcc',structure:'current',sdkMode:'copy',sdkCopyAll:false})
       await compileCurrent()
       console.log('ARM GCC OK',d.id,'HCLK',hz,'RTC',hasLse?'LSE':'LSI')
     }
     console.log('CLOCK',JSON.stringify({id:d.id,hz,hasLse,controls:diagram.controls.length}))
     counts[d.family]=(counts[d.family]??0)+1
     continue
   }
   if(process.argv.includes('--special-matrix')){
     const state=await call('open-device',{deviceId:d.id,packId:d.packId})
     const memory={},special={}
     await auditMemory(call,state,memory)
     if(d.family==='STM32F4')await auditSystem(call,await call('open-device',{deviceId:d.id,packId:d.packId,initializePins:true}),special)
     console.log('SPECIAL',JSON.stringify({id:d.id,memory,special}))
     counts[d.family]=(counts[d.family]??0)+1
     continue
   }
   if(process.argv.includes('--complex-timers')){
     const state=await call('open-device',{deviceId:d.id,packId:d.packId})
     console.log('TIMERS',JSON.stringify({id:d.id,...await auditTimerModes(state,timerModel)}))
     counts[d.family]=(counts[d.family]??0)+1
     continue
   }
   if(process.argv.includes('--complex-aux')){
     const fresh=()=>call('open-device',{deviceId:d.id,packId:d.packId,initializePins:true})
     const state=await fresh()
     await auditRtc(state,true)
     const ports=state.peripherals.map(p=>p.instance)
     if(ports.includes('SAI1')){
       await auditSystem(call,await fresh(),systemCounts)
       await auditStageOne(await fresh(),auxCounts)
     }
     if(ports.includes('TSC'))await auditTouch(await fresh())
     const auxiliary=ports.filter(k=>/^(COMP[12]|IRTIM|HDMI_CEC)$/.test(k))
     if(auxiliary.length)await auditAuxiliary(await call('open-device',{deviceId:d.id,packId:d.packId}),auxCounts)
     console.log('AUX',JSON.stringify({id:d.id,ports:ports.filter(k=>/^(RTC|SAI1|TSC|COMP[12]|IRTIM|HDMI_CEC)$/.test(k))}))
     counts[d.family]=(counts[d.family]??0)+1
     continue
   }
   if(process.argv.includes('--complex-analog')){
     const fresh=()=>call('open-device',{deviceId:d.id,packId:d.packId})
     const state=await fresh()
     const dac=await auditDac(state,true)
     const adc=await auditAdc(state,true)
     const [timers,channels]=await auditTimer(state,timerModel,true)
     await auditTimerOutputs(await fresh(),timerModel,auxCounts)
     const group=d.family==='STM32F0'?1:await auditAdcGroups(await fresh())
     const touch=await auditTouch(await fresh())
     if(d.family==='STM32F0')await auditAuxiliary(await fresh(),auxCounts)
     console.log('ANALOG',JSON.stringify({id:d.id,dac,adc,timers,channels,group,touch}))
     counts[d.family]=(counts[d.family]??0)+1
     continue
   }
   if(process.argv.includes('--core-peripherals')){
     const fresh=()=>call('open-device',{deviceId:d.id,packId:d.packId,initializePins:true})
     crcProgrammable+=await auditCrc(await fresh())
     crcDevices++
     watchdogs+=await auditWatchdogs(await fresh(),true)
     await auditSystem(call,await fresh(),systemCounts)
     await auditStageOne(await fresh(),auxCounts)
     counts[d.family]=(counts[d.family]??0)+1
     continue
   }
   if(process.argv.includes('--stage-one')){
     await auditStageOne(await call('open-device',{deviceId:d.id,packId:d.packId}),auxCounts)
     counts[d.family]=(counts[d.family]??0)+1
     continue
   }
   if(adcGroups){
     const count=await auditAdcGroups(await call('open-device',{deviceId:d.id,packId:d.packId}),
       process.argv.includes('--compile-groups')&&/STM32F(103C8Tx|103ZETx|407ZGTx|429ZITx)$/.test(d.id))
     auxCounts['adc'+count]=(auxCounts['adc'+count]??0)+1
     counts[d.family]=(counts[d.family]??0)+1
     continue
   }
   if(process.argv.includes('--tick-budget')){
     await auditTickBudget(d,await call('open-device',{deviceId:d.id,packId:d.packId}))
     counts[d.family]=(counts[d.family]??0)+1
     continue
   }
   if(process.argv.includes('--rtos-build')){
     await compileRtos(call,d,await call('open-device',{deviceId:d.id,packId:d.packId}))
     counts[d.family]=(counts[d.family]??0)+1
     continue
   }
   if(process.argv.includes('--resource-pairs')){
     await auditResourcePairs(await call('open-device',{deviceId:d.id,packId:d.packId}))
     counts[d.family]=(counts[d.family]??0)+1
     continue
   }
   if(process.argv.includes('--compile-mixed')){
     await compileMixed(await call('open-device',{deviceId:d.id,packId:d.packId}))
     counts[d.family]=(counts[d.family]??0)+1
     continue
   }
   if(buildDeep||process.argv.includes('--compile-matrix')){
     await compileDeep(await call('open-device',{deviceId:d.id,packId:d.packId}))
     counts[d.family]=(counts[d.family]??0)+1
     continue
   }
   if(process.argv.includes('--timer-outputs')){
     await auditTimerOutputs(await call('open-device',{deviceId:d.id,packId:d.packId}),timerModel,auxCounts)
     counts[d.family]=(counts[d.family]??0)+1
     continue
   }
   if(process.argv.includes('--rtc')){
     await auditRtc(await call('open-device',{deviceId:d.id,packId:d.packId}),true)
     rtcDevices++
     counts[d.family]=(counts[d.family]??0)+1
     continue
   }
   if(process.argv.includes('--deep')){
     const state=await call('open-device',{deviceId:d.id,packId:d.packId})
     await auditRtc(state,true)
     rtcDevices++
     watchdogs+=await auditWatchdogs(state,true)
     dacChannels+=await auditDac(state,true)
     adcPorts+=await auditAdc(state,true)
     const [n,c]=await auditTimer(state,timerModel,true)
     timerPorts+=n
     timerChannels+=c
     counts[d.family]=(counts[d.family]??0)+1
     continue
   }
   if(buildSpecial){
     await compileSpecial(await call('open-device',{deviceId:d.id,packId:d.packId}))
     counts[d.family]=(counts[d.family]??0)+1
     continue
   }
   if(process.argv.includes('--editors')){
     await auditEditors(await call('open-device',{deviceId:d.id,packId:d.packId}),auxCounts)
     counts[d.family]=(counts[d.family]??0)+1
     continue
   }
   if(buildNetwork){
     await compileNetwork(await call('open-device',{deviceId:d.id,packId:d.packId}))
     counts[d.family]=(counts[d.family]??0)+1
     continue
   }
   if(process.argv.includes('--complex-network')){
     const fresh=()=>call('open-device',{deviceId:d.id,packId:d.packId})
     const state=await fresh()
     const can=await auditCan(state,true)
     await auditUsb(await fresh(),auxCounts)
     const sdio=await auditSdio(await fresh())
     const eth=await auditEthernet(await fresh())
     const usb=state.peripherals.filter(p=>p.kind==='usb').length
     console.log('NETWORK',JSON.stringify({id:d.id,can,usb,sdio,eth}))
     counts[d.family]=(counts[d.family]??0)+1
     continue
   }
   if(process.argv.includes('--network')){
     const state=await call('open-device',{deviceId:d.id,packId:d.packId})
     const n=await auditCan(state,/STM32F(072CBTx|103C8Tx|107VCTx|407ZGTx)$/.test(d.id))
     if(n)canDevices++
     canPorts+=n
     await auditUsb(state,auxCounts)
     sdioDevices+=await auditSdio(state)
     ethDevices+=await auditEthernet(state)
     counts[d.family]=(counts[d.family]??0)+1
     continue
   }
   if(process.argv.includes('--system-only')){
     await auditSystem(call,await call('open-device',{deviceId:d.id,packId:d.packId,initializePins:true}),systemCounts)
     counts[d.family]=(counts[d.family]??0)+1
     continue
   }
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
   if(process.argv.includes('--compile-buses')){
     await compileBuses(state)
     counts[d.family]=(counts[d.family]??0)+1
     continue
   }
   if(process.argv.includes('--bus-storage')){
     const transfers=await auditBusStorage(state)
     console.log('STORAGE',JSON.stringify({id:d.id,transfers}))
     counts[d.family]=(counts[d.family]??0)+1
     continue
   }
   if(process.argv.includes('--complex-wire')){
     const i2c=await auditI2c(state,true)
     const bus=await auditSpi(state,true)
     console.log('WIRE',JSON.stringify({id:d.id,i2c,...bus}))
     counts[d.family]=(counts[d.family]??0)+1
     continue
   }
   if(process.argv.includes('--complex-serial')){
     for(const {instance} of ports){
       try {await auditSerialPins(state,instance)}
       catch(error){error.message=instance+' '+error.message;throw error}
     }
     console.log('SERIAL',JSON.stringify({id:d.id,ports:ports.length}))
     counts[d.family]=(counts[d.family]??0)+1
     continue
   }
   if(process.argv.includes('--buses')){
     await auditSerialPins(state)
     i2cPorts+=await auditI2c(state,false)
     const bus=await auditSpi(state,false)
     spiPorts+=bus.spi
     i2sPorts+=bus.i2s
     counts[d.family]=(counts[d.family]??0)+1
     continue
   }
   const preview=await call('preview-files')
   assert.ok(preview.ok,preview.error)
   assert.ok(preview.files.some(f=>f.path.endsWith('main.c')&&f.content))
   await auditMemory(call,state,cameraMemory)
   ethDevices+=await auditEthernet(state)
   sdioDevices+=await auditSdio(state)
   touchDevices+=await auditTouch(state)
   await auditAuxiliary(state,auxCounts)
   crcProgrammable+=await auditCrc(state)
   crcDevices++
   await auditRtc(state,/STM32F(030F4Px|030CCTx|070CBTx|072CBTx|091RCTx|100RBTx|103C8Tx|107VCTx|401RETx|407ZGTx|429ZITx)$/.test(d.id))
   rtcDevices++
   watchdogs+=await auditWatchdogs(state,/STM32F(030F4Px|072CBTx|091RCTx|100RBTx|103C8Tx|107VCTx|401RETx|407ZGTx|429ZITx)$/.test(d.id))
   dacChannels+=await auditDac(state,/STM32F(051K8Tx|072CBTx|091RCTx|100RBTx|100ZETx|103ZETx|107VCTx|407ZGTx|429ZITx)$/.test(d.id))
   i2cPorts+=await auditI2c(state,/STM32F(072CBTx|091RCTx|103C8Tx|103ZETx|401RETx|407ZGTx|429ZITx)$/.test(d.id))
   const buses=await auditSpi(state,/STM32F(072CBTx|103C8Tx|103ZETx|107VCTx|407ZGTx|429ZITx)$/.test(d.id))
   spiPorts+=buses.spi
   i2sPorts+=buses.i2s
   const [timers,channels]=await auditTimer(state,timerModel,/STM32F(072CBTx|103C8Tx|407ZGTx)$/.test(d.id))
   timerPorts+=timers
   timerChannels+=channels
   adcPorts+=await auditAdc(state,/STM32F(030C8Tx|072CBTx|103C8Tx|103ZETx|407ZGTx|429ZITx)$/.test(d.id))
   const portsChecked=await auditCan(state,/STM32F(072CBTx|103C8Tx|107VCTx|407ZGTx)$/.test(d.id))
   if(portsChecked){canDevices++;canPorts+=portsChecked}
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
    const dmaRow=dma.nativeVectors.find(r=>r.requests?.some(req=>req.name==='USART1_RX'))
    assert.ok(dmaRow?.owners.includes('USART1'))
    const force=await call('nvic-change',{key:'forceDma',value:true})
    assert.ok(force.nativeVectors.find(r=>r.irq===dmaRow.irq).forced)
    await assert.rejects(call('nvic-change',{irq:dmaRow.irq,key:'enabled',value:false}))
    await call('nvic-change',{key:'forceDma',value:false})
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
   await auditSystem(call,await call('open-device',{deviceId:d.id,packId:d.packId,initializePins:true}),systemCounts)
   counts[d.family]=(counts[d.family]??0)+1
  }catch(e){failures.push([d.name,e.message]);console.error(d.id,e.message, e.stack?.split('\n').find(line=>line.includes('audit.mjs:')))}
 }
 console.log(counts,failures.length,'failures')
 assert.equal(failures.length,0)
 if(process.argv.includes('--sai-blocks')){
   if(!onlyDevices&&shards===1)assert.deepEqual(counts,{B:41,AB:56})
   else assert.ok(counts.AB>0)
 }else assert.equal(Object.values(counts).reduce((a,b)=>a+b,0),onlyDevices?onlyDevices.length:process.argv.includes('--quick')?(cmsisOnly?1:adcGroups?2:3):selected.length)
 console.log({systemCounts,cameraMemory,instances,modes,canDevices,canPorts,adcPorts,timerPorts,timerChannels,spiPorts,i2sPorts,i2cPorts,dacChannels,watchdogs,rtcDevices,crcDevices,crcProgrammable,ethDevices,sdioDevices,touchDevices,auxCounts})
}finally{
 child.stdin.end()
 await exited
 await rm(temp,{recursive:true,force:true})
}
