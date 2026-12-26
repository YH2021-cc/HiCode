import {WORD_LENGTH,PARITY,STOP_BITS,DIRECTION,OVERSAMPLING,MODE_LABELS,MODE_VALUE_LABELS,MODE_PARAM_KEYS} from '../app/renderer/src/components/uartOptions'
import {f0Profile} from '../src/solver/f0Profile'

function serialClock({project,clock,clockOverrides},id){
  if(project.family!=='STM32F0')return ['USART1','USART6'].includes(id)?clock.pclk2:clock.pclk1
  const mux=Number(id.slice(5))<=f0Profile(project.deviceId).usarts
  const source=mux?clockOverrides[id.toLowerCase()+'Source']:'pclk'
  return {sysclk:clock.sysclk,hsi:8000000,lse:32768}[source]??clock.pclk1
}

export function serialModel(state,p){
  const {instance:id,mode,params,paramSpecs:specs}=p
  const uart=/^UART[4578]$/.test(id)
  const groups={mode:[],basic:[],advanced:[],specific:[]}
  function field(group,key,label,labels,initial,limits){
    const spec=specs[key]??{}
    const keys=labels?Object.keys(labels):[]
    const raw=spec.values?.length?spec.values:keys
    const current=params[key]??spec.default??initial??raw[0]
    const options=raw.map(v=>({value:typeof current==='boolean'?String(v)==='true':v,text:labels?.[v]??String(v)}))
    group.push({key,label,value:labels?.[current]??current,options,
      min:spec.min??limits?.[0],max:spec.max??limits?.[1]})
  }
  const modes=(p.modes.length?p.modes:['Asynchronous']).filter(m=>!uart||!['Synchronous','SmartCard'].includes(m))
  groups.mode.push({key:'mode',label:'Mode',value:mode,options:modes.map(value=>({value,text:value}))})
  if(!uart&&['RTS','CTS'].every(role=>state.pins.some(pin=>pin.candidates.includes(id+'_'+role)))){
    groups.mode.push({key:'flowControl',label:'Hardware Flow Control (RS232)',value:params.flowControl==='rtscts'?'Enable':'Disable',
      options:[{value:'none',text:'Disable'},{value:'rtscts',text:'Enable'}]})
  }
  field(groups.basic,'baudRate','Baud Rate',null,115200,[1200,10500000])
  const hz=serialClock(state,id)
  const target=Number(groups.basic[0].value)
  const divider=Math.round(hz/target)
  const error=divider?Math.abs(hz/divider-target)/target*100:Infinity
  groups.basic.push({label:'Baud Error',value:Number.isFinite(error)?error.toFixed(2)+'%':'—',bad:error>3})
  field(groups.basic,'wordLength','Word Length',WORD_LENGTH,'8b')
  field(groups.basic,'parity','Parity',PARITY,'none')
  field(groups.basic,'stopBits','Stop Bits',STOP_BITS,'1')
  field(groups.advanced,'dataDirection','Data Direction',DIRECTION,'rx_tx')
  if(state.project.family!=='STM32F1'){
    field(groups.advanced,'overSampling','Over Sampling',OVERSAMPLING,'16')
    field(groups.advanced,'oneBitMethod','One Bit Sampling',{false:'Disabled',true:'Enabled'},false)
  }
  for(const key of MODE_PARAM_KEYS[mode]??[]){
    const limits={receiverTimeout:[0,16777215],address:[0,15],guardTime:[0,255],prescaler:[1,255]}
    field(groups.specific,key,MODE_LABELS[key],MODE_VALUE_LABELS[key],limits[key]?.[0],limits[key])
  }
  return groups
}

export function serialChange(state,{instance,key,value}){
  const p=state.peripherals.find(x=>x.instance===instance&&x.kind==='serial'&&x.active)
  if(!p)throw Error('请先启用串口')
  const model=serialModel(state,p)
  const fields=Object.values(model).flat()
  const payload={instance,mode:p.mode,params:{}}
  if(key==='reset'){
    payload.resetSerial=true
    for(const [k,spec] of Object.entries(p.paramSpecs))if(spec.default!==undefined)payload.params[k]=spec.default
    payload.params.flowControl='none'
    if(state.project.family!=='STM32F1')payload.params.oneBitMethod=false
  }else{
    const field=fields.find(f=>f.key&&f.key===key)
    if(!field)throw Error('当前模式不支持此参数')
    if(field.options.length){
      const option=field.options.find(o=>o.text===value)
      if(!option)throw Error('不支持此选项')
      value=option.value
    }else if(!Number.isSafeInteger(value)||value<field.min||value>field.max)throw Error(field.label+' 范围 '+field.min+' – '+field.max)
    if(key==='mode'){payload.mode=value;payload.params=p.params}
    else payload.params[key]=value
  }
  return {action:'set-peripheral',payload}
}
