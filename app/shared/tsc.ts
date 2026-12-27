import { tscCounts, tscGroups, tscPad, tscTiming } from '../../src/core/tsc.js'
import type {GuiState,GuiPeripheral} from './types'

type Value=string|number|boolean
type Choice=[Value,string]
interface Field {
  label:string
  hint:string
  value:string|number
  key?:string
  options?:{value:Value;text:string}[]
  min?:number
  max?:number
}

const binary:Choice[]=[[false,'Disabled'],[true,'Enabled']]
const cycles=(first:number,last:number):Choice[]=>Array.from({length:last-first+1},(_,i)=>[first+i,first+i===1?'1 cycle':(first+i)+' cycles'])
const option=(key:string,label:string,choices:Choice[],current:Value,hint:string):Field=>{
  const options=choices.map(([value,text])=>({value,text}))
  return {key,label,hint,options,value:options.find(o=>o.value===current)?.text??'Unassigned'}
}

export function touchModel(state:GuiState,port:GuiPeripheral){
  const p=port.params
  const t=tscTiming(p)
  const pins=state.pins
  const groups=tscGroups(pins.map(pin=>pin.signal??''),p)
  const sync=pins.find(pin=>pin.signal==='TSC_SYNC')
  const timing:Field[]=[
    option('pgpsc','Pulse Generator Prescaler',Array.from({length:8},(_,i)=>[i+1,'HCLK / '+2**i]),t.pgpsc,'脉冲发生器分频。减小分频时会自动保证低电平的最短持续时间。'),
    option('ctph','Charge Transfer High',cycles(1,16),t.ctph,'电极充电时间，以脉冲发生器时钟周期为单位。'),
    option('ctpl','Charge Transfer Low',cycles(t.minLow,16),t.ctpl,'电荷转移时间。分频为 1 时至少 3 个周期，分频为 2 时至少 2 个周期。'),
    option('mcv','Max Count Value',tscCounts.map((n,i)=>[i,String(n)]),t.mcv,'超过此脉冲数会产生最大计数错误。'),
    {label:'Transfer Frequency',value:Number((state.clock.hclk/t.divider/(t.ctph+t.ctpl)/1000).toFixed(3))+' kHz',hint:'未考虑扩频时的电荷转移频率。'}
  ]
  const acquisition:Field[]=[
    option('sync','Acquisition Trigger',[['none','Software'],...pins.filter(pin=>pin.candidates.includes('TSC_SYNC')).map((pin):Choice=>[pin.name,pin.name+' · TSC_SYNC'])],sync?.name??'none','选择外部同步引脚后，启动采集会等待同步信号。'),
    ...(sync?[option('rising','Synchronization Polarity',[[false,'Falling Edge'],[true,'Rising Edge / High Level']],t.rising,'选择外部同步输入的有效电平或边沿。')]:[]),
    option('floating','Default I/O State',[[false,'Output Low'],[true,'Floating Input']],t.floating,'非采集期间的引脚状态。'),
    option('interrupt','End of Acquisition Interrupt',binary,port.irqs.some(r=>r.enabled),'与 NVIC 同步。结束和最大计数错误状态可通过生成的状态读取函数查询。'),
    option('spread','Spread Spectrum',binary,t.spread,'向充电脉冲加入可变延时，以减小干扰。'),
    ...(t.spread?[option('sspsc','Spread Spectrum Prescaler',[[false,'HCLK / 1'],[true,'HCLK / 2']],t.sspsc,'扩频时钟分频。'),
      {key:'ssd',label:'Spread Spectrum Deviation',value:t.ssd,min:0,max:127,options:[],hint:'寄存器值 0 至 127，对应 1 至 128 个扩频时钟周期。'}]:[])
  ]
  const channels=[]
  const available=new Map<string,string>()
  for(const pin of pins)for(const signal of pin.candidates)if(tscPad.test(signal))available.set(signal,pin.name)
  for(const g of tscGroups([...available.keys()])){
    if(g.ios.length<2)continue
    const row=groups.find(item=>item.group===g.group)
    const fields=[option('sample'+g.group,'Sampling Capacitor',[['none','Disabled'],...g.ios.map((s):Choice=>[s,available.get(s)+' · '+s.slice(4)])],
      row?.sample??'none','选择电容脚启用该组并分配首个电极。选中已有电极会交换两脚角色。禁用该组时会释放整组引脚。')]
    if(row)for(const s of g.ios)if(s!==row.sample){
      const index=row.channels.indexOf(s)
      fields.push(option(s,available.get(s)+' · '+s.slice(4)+(index>=0?' · Bank '+index:''),binary,index>=0,
        '同一组的触摸电极分次采集，按 IO 编号从小到大分配 Bank。每组至少保留一个电极。'))
    }
    channels.push({title:'Group '+g.group,fields})
  }
  return {settings:[{title:'TSC Timing',fields:timing},{title:'Acquisition',fields:acquisition}],channels}
}

export function touchChange(state:GuiState,{instance,key,value}:{instance:string;key:string;value:Value}){
  const port=state.peripherals.find(p=>p.kind==='tsc'&&p.instance===instance&&p.active)
  if(!port)throw Error('请先启用 TSC')
  const model=touchModel(state,port)
  const field=[...model.settings,...model.channels].flatMap(g=>g.fields).find(f=>key&&key===f.key)
  if(!field)throw Error('当前封装或模式不支持此设置')
  if(field.options?.length){
    const chosen=field.options.find(item=>item.text===value)
    if(!chosen)throw Error('无效的 TSC 选项')
    value=chosen.value
  }else if(typeof value!=='number'||!Number.isInteger(value)||value<field.min!||value>field.max!)throw Error('扩频偏差超出范围')
  const params:Record<string,unknown>=key==='sync'||key.startsWith('sample')||tscPad.test(key)?{tscRoute:key,tscValue:value}:{[key]:value}
  if(key==='pgpsc')params.ctpl=tscTiming({...port.params,...params}).ctpl
  return {instance,mode:'Enabled',params}
}
