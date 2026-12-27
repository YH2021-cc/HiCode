import {crcDefaults,crcSettings} from '../src/core/crc.ts'

export function crcModel(state,port) {
  const {deviceId,family} = state.project
  const p = crcSettings(deviceId,port.params)
  const settings=[], summary=[]
  const hex=n=>'0x'+n.toString(16).toUpperCase().padStart(Math.ceil(p.width/4),'0')
  const select=(key,label,items,hint)=>{
    const options=items.map(([value,text])=>({value,text}))
    settings.push({key,label,value:options.find(o=>o.value===String(p[key])).text,options,hint})
  }
  const number=(key,label,min,hint)=>settings.push({key,label,value:p[key],min,max:p.max,options:[],hint})
  if(p.programmable){
    select('width','Polynomial Size',[32,16,8,7].map(n=>[String(n),n+'-bit']),'切换位宽时将多项式和初值重设为对应位宽的预设值。')
    number('polynomial','Generating Polynomial',1,'以十进制输入，省略最高次项。多项式常数项必须为 1。')
  }else{
    settings.push({label:'Polynomial Size',value:'32-bit',hint:'此型号仅支持固定的 32 位生成多项式。'})
    settings.push({label:'Generating Polynomial',value:hex(p.polynomial),hint:'由硬件固定，无法写入其他多项式。'})
  }
  if(p.f0){
    number('initial','Initial Value',0,'复位数据寄存器时装载的起始值，以十进制输入。')
    select('reverseIn','Input Data Inversion',[['No','None'],['8bits','Byte'],['16bits','Half Word'],['32bits','Word']],'按字节、半字或字反转输入数据的位顺序。')
    select('reverseOut','Output Data Inversion',[['off','Disabled'],['on','Enabled']],'读取结果时反转位顺序。')
  }else settings.push({label:'Initial Value',value:hex(p.initial),hint:'复位后硬件数据寄存器的固定初值。'})
  summary.push({label:'Peripheral Clock',value:(family==='STM32F4'?'AHB1':'AHB')+' · '+Number((state.clock.hclk/1e6).toFixed(4))+' MHz',hint:'外设使用的总线和当前时钟频率。'})
  if(p.programmable)summary.push({label:'Polynomial (Hex)',value:hex(p.polynomial),hint:'将写入 CRC 多项式寄存器的数值。'})
  if(p.f0)summary.push({label:'Initial Value (Hex)',value:hex(p.initial),hint:'将写入 CRC 初值寄存器的数值。'})
  summary.push({label:'Data Register Reset',value:'CRC_ResetDR()',hint:'生成代码在配置完成后复位数据寄存器，应用程序需自行写入待校验的数据。'})
  return [{title:'Basic Parameters',fields:settings},{title:'Initialization',fields:summary}]
}

export function crcChange(state,{key,value}) {
  const port=state.peripherals.find(p=>p.instance==='CRC'&&p.active)
  if(!port)throw Error('请先开启 CRC')
  const field=crcModel(state,port)[0].fields.find(f=>key&&f.key===key)
  if(!field)throw Error('当前型号不支持这个 CRC 选项')
  if(field.options.length){
    const option=field.options.find(o=>o.text===value)
    if(!option)throw Error('无效的 CRC 选项')
    value=option.value
  }else if(!Number.isSafeInteger(value)||value<field.min||value>field.max)throw Error(field.label+' 范围 '+field.min+' – '+field.max)
  if(key==='polynomial'&&value%2===0)throw Error('生成多项式的常数项必须为 1，请输入奇数')
  const params={[key]:value}
  if(key==='width'&&value!==String(port.params.width??32)){
    params.polynomial=crcDefaults[value]
    params.initial=2**Number(value)-1
  }
  return {instance:'CRC',mode:'Enabled',params}
}
