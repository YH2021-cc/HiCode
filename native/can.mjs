import {canParams,canFilterRows,canWords} from '../src/core/can'

const binary = [[false,'Disable'],[true,'Enable']]
const quanta = max => Array.from({length:max},(_,i)=>[i+1,(i+1)+' Time'])
function field(key,label,hint,value,choices=[],min,max){
  const options=choices.map(([value,text])=>({value,text}))
  return {key,label,hint,value:options.find(o=>o.value===value)?.text??value,options,min,max}
}

function range(state,port,params){
  const f4=state.project.family==='STM32F4'
  if(port.instance==='CAN2')return [Number(params.can2StartBank),27]
  const second=state.peripherals.find(p=>p.instance==='CAN2'&&p.active)
  return [0,Math.min(f4?27:13,second?Number(second.params?.can2StartBank??14)-1:27)]
}

function filterModel(f,index,min,max){
  const words=canWords(f)
  const fields=[
    field('bank','Filter Bank','选择未被占用的滤波器组编号。',f.bank??index,[],min,max),
    field('mode','Filter Mode','按掩码匹配或按标识符列表匹配。',f.mode??'mask',[['mask','Mask Mode'],['list','Identifier List Mode']]),
    field('scale','Filter Scale','修改位宽后按标识符重新计算寄存器值。',f.scale??'32',[['16','16-bit'],['32','32-bit']]),
    field('extended','Identifier Type','标准帧使用 11 位标识符，扩展帧使用 29 位标识符。',!!f.extended,[[false,'Standard'],[true,'Extended']]),
    field('fifo','FIFO Assignment','匹配的报文进入所选接收队列。',f.fifo??'fifo0',[['fifo0','FIFO0'],['fifo1','FIFO1']]),
  ]
  const pair=(prefix,name,hint)=>['High','Low'].map((part,i)=>
    field(prefix+part,name+' '+part,hint+(i?'低':'高')+' 16 位。',words[prefix+part],[],0,65535))
  return {bank:f.bank??index,mode:f.mode==='list'?'List':'Mask',scale:f.scale??'32',
    fifo:f.fifo==='fifo1'?'FIFO1':'FIFO0',fields,
    identifier:pair('id','Filter ID','标识符寄存器'),
    mask:f.mode==='list'?[]:pair('mask','Filter Mask ID','掩码寄存器')}
}

export function canModel(state,port){
  const p=canParams(port.params??{})
  const hz=state.clock.pclk1
  const [min,max]=range(state,port,p)
  const total=1+Number(p.bs1)+Number(p.bs2)
  const ns=p.prescaler*1e9/hz
  const rows=canFilterRows(p,port.instance)
  const next=Array.from({length:max-min+1},(_,i)=>i+min).find(b=>!rows.some(f=>Number(f.bank)===b))
  const toggle=(key,label,hint)=>field(key,label,hint,!!p[key],key==='nart'?[[true,'Disable'],[false,'Enable']]:binary)
  const advanced=[field('operatingMode','Operating Mode','选择正常、回环、静默或静默回环模式。',p.operatingMode,
    [['normal','Normal'],['loopback','Loopback'],['silent','Silent'],['silent-loopback','Silent Loopback']])]
  if(port.instance==='CAN2')advanced.push(field('can2StartBank','CAN2 Filter Start Bank','此编号及之后的滤波器组分配给 CAN2。',p.can2StartBank,[],state.project.family==='STM32F1'?14:0,27))
  return {
    mhz:hz/1e6,bs1:Number(p.bs1),bs2:Number(p.bs2),
    summary:[['Baud rate',Math.round(hz/p.prescaler/total)+' bit/s'],['Time quantum',ns.toFixed(4)+' ns'],
      ['Bit time',(ns*total).toFixed(3)+' ns'],['Sample point',((1+Number(p.bs1))*100/total).toFixed(1)+'%']],
    timing:[
      field('prescaler','Prescaler (Time Quantum)','设置时间量子预分频系数，范围 1 至 1024。',p.prescaler,[],1,1024),
      field('bs1','Time Quanta in Bit Segment 1','设置采样点前的时间段长度。',Number(p.bs1),quanta(16)),
      field('bs2','Time Quanta in Bit Segment 2','设置采样点后的时间段长度。',Number(p.bs2),quanta(8)),
      field('sjw','ReSynchronization Jump Width','重新同步时允许调整的最大时间量子数。',Number(p.sjw),quanta(4))],
    basic:[
      toggle('ttcm','Time Triggered Communication Mode','启用时间触发通信模式。'),
      toggle('abom','Automatic Bus-Off Management','总线关闭后自动恢复通信。'),
      toggle('awum','Automatic Wake-Up Mode','检测到总线活动时自动唤醒。'),
      toggle('nart','Automatic Retransmission','启用自动重传时，标准库 CAN_NART 设为 DISABLE。'),
      toggle('rflm','Receive Fifo Locked Mode','接收队列满时锁定已有数据。'),
      toggle('txfrq','Transmit Fifo Priority','启用后按发送请求顺序决定发送优先级。')],
    advanced,filter:[toggle('filterEnabled','Enable Filter','启用验收滤波器。关闭时保留设置，停止生成滤波器初始化代码。')],
    filters:p.filterEnabled?rows.map((f,i)=>filterModel(f,i,min,max)):[],next
  }
}

export function canChange(state,{instance,key,value,index}){
  const port=state.peripherals.find(p=>p.instance===instance&&p.kind==='can'&&p.active)
  if(!port)throw Error('请先启用 CAN')
  const m=canModel(state,port)
  const p=canParams(port.params)
  const rows=structuredClone(canFilterRows(p,instance))
  const params={}
  if(key==='add'){
    if(!p.filterEnabled||m.next===undefined)throw Error('没有可用的滤波器组')
    rows.push({bank:m.next,mode:'mask',scale:'32',id:0,mask:0,fifo:'fifo0',extended:false})
    params.filters=rows
  }else if(key==='delete'&&m.filters[index]){
    rows.splice(index,1)
    params.filters=rows
    if(!rows.length)params.filterEnabled=false
  }else{
    const f=m.filters[index]
    const fields=index==null?[...m.timing,...m.basic,...m.advanced,...m.filter]:f?[...f.fields,...f.identifier,...f.mask]:[]
    const item=fields.find(x=>x.key===key)
    if(!item)throw Error('该参数在当前模式下不可用')
    if(item.options.length){
      const option=item.options.find(o=>o.text===value)
      if(!option)throw Error('无效选项')
      value=option.value
    }else if(!Number.isSafeInteger(value)||value<item.min||value>item.max)throw Error(item.label+' 范围 '+item.min+' – '+item.max)
    if(f){
      const row=rows[index]
      if(key==='bank'&&rows.some((r,i)=>i!==index&&Number(r.bank)===value))throw Error('此滤波器组已被占用')
      if(key==='scale'&&value!==row.scale){
        delete row.idHigh;delete row.idLow;delete row.maskHigh;delete row.maskLow
      }
      if(key==='extended'&&value!==!!row.extended){delete row.idLow;delete row.maskLow}
      row[key]=value
      params.filters=rows
    }else{
      if(key==='can2StartBank'){
        const first=state.peripherals.find(v=>v.instance==='CAN1'&&v.active)
        if(first&&canModel(state,first).filters.some(r=>r.bank>=value))throw Error('起始组与 CAN1 的滤波器冲突')
        if(m.filters.some(r=>r.bank<value))throw Error('请先将 CAN2 滤波器移动到新的起始组或之后')
      }
      if(key==='filterEnabled'&&value){
        const [min,max]=range(state,port,p)
        if(rows.some(r=>r.bank<min||r.bank>max))throw Error('滤波器组超出分配范围，请检查 CAN2 起始组')
        params.filters=rows
      }
      params[key]=value
    }
  }
  return {action:'set-peripheral',payload:{instance,mode:'Enabled',params}}
}
