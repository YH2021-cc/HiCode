// Differential fixture generator for Rust integration tests. No live project writes.
import {referencePeripheralEdit} from '../app/electron/main.ts'
import {checkBusEdit} from '../app/shared/activation.ts'
import {checkEthEdit} from '../src/core/eth.ts'
import {checkSdioEdit} from '../src/core/sdio.ts'
import {validateAuxPins} from '../src/core/f0aux.ts'
import {checkTscPinEdit} from '../src/core/tsc.ts'
import {tickVector} from '../src/core/rtosTick.ts'
function removal(file){
  if(!file)return
  const pin=Object.keys(file.pins)[0]
  if(!pin)return
  const next={...file,pins:{...file.pins}}
  delete next.pins[pin]
  try{
    for(const check of [checkBusEdit,checkEthEdit,checkSdioEdit,checkTscPinEdit,validateAuxPins])check(next,file.pins)
    return {pin,blocked:false}
  }catch(error){
    if(error instanceof TypeError)throw error
    return {pin,blocked:true}
  }
}
export function fixtures(state){
  const {deviceId:id,packageName:pkg,family}=state.project
  const base={device:{id,package:pkg},pins:{},peripherals:{},rcc:state.rcc}
  const cases=[]
  function add(instance,change={},override={}){
    const file={...base,...override}
    const edit={instance,mode:'Enabled',...change}
    const view={...state,objectConfigs:file.peripherals}
    let expected,error
    try{expected=referencePeripheralEdit(file,view,edit)}catch(e){error=e.message}
    cases.push({change:edit,expected,error,project:file,removal:removal(expected),shared:state.peripherals.find(p=>p.instance===instance)?.irqs})
  }
  for(const {instance:k,kind} of state.peripherals){
    add(k)
    const params=(p,extra)=>add(k,{params:p,...extra})
    if(kind==='serial'){
      params({dataDirection:'rx'})
      params({flowControl:'rtscts'},{mode:'Synchronous'})
      params({},{mode:'Single Wire (Half-Duplex)'})
      add(k,{mode:'Asynchronous'},{pins:{PA9:{signal:'GPIO_Output'}}})
    }
    if(kind==='spi')for(const spiMode of ['half-master','rx-master','tx-slave','full-slave'])params({spiMode,nss:'hardware'})
    if(kind==='i2s')params({mclk:true,i2sMode:'half-tx-master'})
    if(kind==='i2c')params({mode:'smbus-alert'})
    if(kind==='adc')params({channels:[{channel:'0'},{channel:'1'}],injectedCount:1,injectedChannel1:'3'},{routeAdcChannels:true})
    if(kind==='dac')params({out1:false,out2:true,externalTrigger:true},{routeDacChannels:true})
    if(kind==='tim')for(const p of [{ch1Mode:'pwm'},{encoderMode:'ti12'},{ch1Mode:'pwm',ch1Complementary:true,breakEnable:true},{ch1Mode:'input',ch1InputSelection:'indirect',triggerSource:'ti1fp1'}])params(p,{routeTimerChannels:true})
    if(k==='RTC'){params({output:'alarm'});params({timestampEnable:true,clockSource:'lsi'})}
    if(k==='USB')add(k,{},{pins:{PA9:{signal:'GPIO_Output'}},peripherals:{CAN:{mode:'Enabled'}}})
    if(k.startsWith('USB_OTG'))params({phy:'ulpi',usbRole:'otg',vbusSensing:true,sofOutput:true})
    if(k==='ETH'){params({interface:'mii'});params({remap:true,phyReset:true,phyResetPin:'PA0'})}
    if(k==='SDIO')for(const mode of ['SD 1 bit','MMC 8 bits Wide bus'])add(k,{mode})
    if(k==='DCMI')for(const dcmiMode of ['external8','external10','external12','external14'])params({dcmiMode})
    if(k==='SAI1'){params({block:'AB'});params({block:'B'})}
    if(k==='FSMC'||k==='FMC'){
      for(const bank of ['FSMC_NOR1','FSMC_NAND2','FSMC_CF','FSMC_SDRAM1'])add(bank)
      add(k,{mode:null},{peripherals:{FSMC_NOR1:{mode:'Enabled',params:{}}},pins:{PD7:{signal:k+'_NE1'}}})
    }
    if(k==='TSC'||k==='TOUCHSENSING')params({tscRoute:'sample2',tscValue:'TSC_G2_IO1'})
    if(['serial','spi','tim','adc'].includes(kind)||k==='SAI1'){
      const stream=family==='STM32F4'?'DMA2 Stream0':'DMA1 Channel1'
      const saved={mode:'Enabled',params:{dataSize:'8'},dma:['RX','TX'].map((x,i)=>({
        request:k+'_'+(kind==='tim'?'CH'+(i+1):k==='SAI1'?(i?'A':'B'):x),
        stream,memDataWidth:'byte',periphDataWidth:'byte',direction:i?'m2p':'p2m'}))}
      const prev={peripherals:{[k]:saved}}
      if(kind==='serial'){add(k,{params:{dataDirection:'rx'}},prev);add(k,{resetSerial:true},prev)}
      if(kind==='spi')add(k,{params:{spiMode:'rx-master',dataSize:'16'}},prev)
      if(kind==='tim')add(k,{params:{ch1Mode:'input',ch2Mode:'disable'}},prev)
      if(k==='SAI1')add(k,{params:{block:'B',direction:'rx'}},prev)
      if(k==='ADC1')add(k,{routeAdcChannels:true,params:{commonMode:family==='STM32F4'?'dual_regsim':'regsim',dmaAccessMode:'mode2',clockPrescaler:'div6'}},prev)
    }
    const first=cases.find(c=>c.change.instance===k)?.expected
    if(first&&Object.keys(first.pins).length){
      const pin=Object.keys(first.pins)[0]
      add(k,{},{pins:{[pin]:{signal:'GPIO_Output'}}})
      add(k,{mode:null},{pins:first.pins,peripherals:{...first.peripherals,[k]:{mode:'Enabled'}}})
    }
  }
  const ticks={}
  for(const {instance} of state.peripherals.filter(p=>p.kind==='tim')){
    try{ticks[instance]=tickVector(id,instance)}catch{ticks[instance]=null}
  }
  return {ticks,family,device:id,package:pkg,rcc:base.rcc,pads:state.pins.map(({name,candidates})=>({name,candidates})),cases}
}
