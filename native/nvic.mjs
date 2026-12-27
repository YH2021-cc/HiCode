import {nvicRows} from '../app/shared/nvicRows'
import {routing,limits} from '../src/core/routes'

const sharedSource=irq=>/^(ADC1_COMP|CEC_CAN)_IRQn$/.test(irq)
export function vectors(state){
  const slots=routing(state.project.deviceId)?.slots??{}
  const requests=new Map()
  for(const port of state.peripherals){
    if(!port.active)continue
    for(const d of port.dma??[]){
      const name=slots[d.stream]
      if(!name)continue
      if(!requests.has(name))requests.set(name,[])
      requests.get(name).push({owner:port.instance,name:d.request})
    }
  }
  return nvicRows(state).map(row=>({
    ...row,requests:requests.get(row.irq),
    activeSources:sharedSource(row.irq)?state.peripherals.filter(p=>p.active&&
      p.irqs.some(r=>r.irq===row.irq&&r.enabled)).map(p=>p.instance):undefined,
    forced:!!(state.nvic.forceDma&&row.owners.length&&/^DMA[12]_/.test(row.irq))
  }))
}

export function vectorChange(state,{irq,key,value,source}){
  const n=state.nvic
  const rtos=state.project.middlewareConfig.freertos.enabled
  const f0=state.project.family==='STM32F0'
  const nvic=payload=>[{action:'set-nvic',payload}]
  if(key==='priorityGroup'){
    if(f0||rtos||!Number.isInteger(value)||value<0||value>4)throw Error('当前配置不允许更改优先级分组')
    const max=limits(state.project.deviceId,value)
    return nvic({priorityGroup:value,core:n.core.map(e=>({...e,preempt:Math.min(e.preempt,max.preempt),sub:Math.min(e.sub,max.sub)}))})
  }
  if(key==='forceDma'&&typeof value==='boolean')return nvic({forceDma:value})
  const row=vectors(state).find(r=>r.irq===irq)
  if(!row||(!row.core&&!row.owners.length))throw Error('当前配置未分配该中断')
  const {core,owners,forced,fixed}=row
  const enabled=core||row.enabled||forced
  const init=!core&&owners.some(x=>!x.startsWith('__'))&&irq!=='SysTick_IRQn'
  const order=n.order??[]
  const other=order.filter(id=>id!==irq)
  const max=limits(state.project.deviceId,n.priorityGroup)
  const uses=rtos&&!f0&&max.preempt>=5&&n.usesRtos?.[irq]
  if(!enabled&&key!=='enabled')throw Error('请先启用中断')
  if(key==='move'&&order.includes(irq)&&[1,-1].includes(value)){
    const target=order.indexOf(irq)+value
    if(target<0||target>=order.length)throw Error('超出中断顺序范围')
    other.splice(target,0,irq)
    return nvic({order:other})
  }
  if(typeof value==='boolean'){
    if(key==='initEnabled'&&init)return nvic({initEnabled:{...n.initEnabled,[irq]:value},order:other})
    if(key==='handlers'&&!core&&irq!=='SysTick_IRQn')return nvic({handlers:{...n.handlers,[irq]:value}})
    if(key==='sequence'&&init&&n.initEnabled?.[irq]!==false)return nvic({order:value?[...other,irq]:other})
    if(key==='usesRtos'&&init&&rtos&&!f0&&max.preempt>=5){
      const updates=value&&row.preempt<5?vectorChange(state,{irq,key:'preempt',value:5}):[]
      return [...updates,...nvic({usesRtos:{...n.usesRtos,[irq]:value}})]
    }
  }
  if(fixed)throw Error('此中断的优先级固定')
  if(key==='enabled'){
    if(typeof value!=='boolean'||forced||core)throw Error('此中断由系统管理')
  }else if(!['preempt','sub'].includes(key)||!Number.isInteger(value)||value<0||
    value>max[key]||(key==='preempt'&&uses&&value<5))throw Error('优先级超出当前分组的范围')
  if(core)return nvic({core:n.core.map(r=>r.irq===irq?{...r,[key]:value}:r)})
  const edits=[]
  // Prioritize an already enabled source when editing a shared IRQ priority.
  if(source&&(!row.activeSources||key!=='enabled'||!owners.includes(source)))throw Error('无效的中断来源')
  const orderOwners=source?[source]:row.activeSources
    ? [...new Set([...row.activeSources,...owners])] : owners
  for(const owner of orderOwners){
    if(owner==='__systick'){
      edits.push({action:'set-sys',payload:{systick:{...state.sys.systick,[key==='enabled'?'interrupt':key]:value}}})
    }else if(owner.startsWith('__exti:')){
      const field={enabled:'extiMode',preempt:'extiPreempt',sub:'extiSub'}[key]
      edits.push({action:'set-pin-attrs',payload:{pin:owner.slice(7),patch:{[field]:key==='enabled'?(value?'interrupt':'event'):value}}})
    }else{
      const port=state.peripherals.find(p=>p.instance===owner&&p.active)
      if(!port)continue
      if(owner==='RTC'&&key==='enabled'&&value){
        if(irq==='TAMPER_IRQn')throw Error('F1 防侵入中断需要单独配置 BKP，当前 RTC 页面未提供该功能')
        if(irq==='TAMP_STAMP_IRQn'&&!port.params.timestampEnable){
          if(port.params.calibrationOutput||(port.params.output&&port.params.output!=='disable'))
            throw Error('时间戳与 RTC 输出共用引脚，请先关闭输出')
          // Route the timestamp input through the same conflict check as the RTC editor.
          return [{action:'set-peripheral',payload:{instance:'RTC',mode:'Enabled',
            params:{timestampEnable:true,timestampInterrupt:true}}}]
        }
      }
      const priority=source&&enabled?{preempt:row.preempt,sub:row.sub}:{}
      const irqs=port.irqs.map(r=>r.irq===irq?{...r,...priority,[key]:value}:r)
      edits.push({action:'set-peripheral-config',payload:{instance:owner,sourceOnly:!!source,patch:{irqs}}})
      break // The project handler synchronizes all peripherals sharing this vector.
    }
  }
  if(!edits.length)throw Error('中断所属外设已关闭')
  return edits
}
