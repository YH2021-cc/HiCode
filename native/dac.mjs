import {DAC_LEVELS, dacTimers} from '../src/core/dac.ts'

const toggles = [[false,'Disabled'],[true,'Enabled']]
const pins = (s, id) => s.pins.filter(p => p.candidates.includes(id+'_EXTI9')).map(p => p.name).sort()
const output = (p, n) => n === 1 ? p.out1 !== false : !!p.out2
const external = p => [1,2].some(n => output(p,n) && (p['out'+n+'Trigger'] ?? p.trigger) === 'exti9')

export function dacModel(state, port) {
  const {instance:id, params:p} = port
  const {deviceId, flashKB} = state.project
  const choices = pins(state,id)
  const timers = dacTimers(deviceId,state.peripherals.map(r=>r.instance))
  const triggers = [['none','None'], ...timers.map(n=>['t'+n+'trgo','Timer '+n+' TRGO']),
    ...(choices.length ? [['exti9','EXTI Line 9']] : []), ['software','Software Trigger']]
  const model = {out1:[], out2:[], common:[]}
  function field(rows,key,label,hint,options=toggles,fallback=false) {
    const value = p[key] ?? fallback
    rows.push({key,label,hint,value:options.find(([v])=>String(v)===String(value))?.[1] ?? String(value),
      options:options.map(([value,text])=>({value,text}))})
  }
  for (const n of [1,2]) {
    const pin = state.pins.find(r=>r.candidates.includes(id+'_OUT'+n))
    if (!pin) continue
    const k = 'out'+n, rows = model[k]
    field(rows,k,'OUT'+n+' Configuration','启用后占用 '+pin.name+' 并设为模拟输出。',toggles,n===1)
    if (!output(p,n)) continue
    field(rows,k+'Buffer','Output Buffer','输出缓冲可降低输出阻抗。',toggles,true)
    field(rows,k+'Trigger','Trigger','选择转换触发源。定时器触发需要在相应定时器中另行配置 TRGO。',triggers,p.trigger ?? 'none')
    const wave = p[k+'Wave'] ?? 'none'
    field(rows,k+'Wave','Wave Generation','噪声与三角波由触发事件推进。请选择定时器、外部或软件触发源。',
      [['none','Disabled'],['noise','Noise Wave'],['triangle','Triangle Wave']],'none')
    if (wave !== 'none') field(rows,k+'Amplitude',wave==='noise'?'LFSR Unmask':'Amplitude',
      wave==='noise'?'设置伪随机噪声发生器的有效低位掩码。':'三角波计数器的最大幅度。',
      DAC_LEVELS.map(x=>[String(x),String(x)]),'4095')
    if (port.irqs.some(q=>q.irq==='TIM6_DAC_IRQn')) field(rows,k+'Underrun','DMA Underrun Interrupt',
      '发生 DMA 数据欠载时请求中断。开启后会同时启用 TIM6 与 DAC 共用的中断向量。')
  }
  if (deviceId.includes('STM32F100') && flashKB >= 256)
    field(model.common,'tim67DacDmaRemap','TIM6 / TIM7 / DAC DMA Remap','同时切换 TIM6、TIM7 与 DAC 的 DMA 映射。',
      [[false,'DMA2 Channel 3 / 4'],[true,'DMA1 Channel 3 / 4']])
  if (choices.length) {
    field(model.common,'externalTrigger','External Trigger','预留 EXTI 线 9。通道选择 EXTI Line 9 后自动启用。',toggles,external(p))
    if (p.externalTrigger || external(p)) {
      field(model.common,'extiPin','EXTI9 Pin','两个输出通道共用同一条外部触发线。',choices.map(x=>[x,x]),choices[0])
      field(model.common,'extiEdge','Trigger Edge','通过外部事件触发转换，不需要 CPU 中断。',
        [['rising','Rising Edge'],['falling','Falling Edge'],['both','Rising / Falling Edge']],'rising')
    }
  }
  return model
}

export function dacChange(state,{instance,key,value}) {
  const port=state.peripherals.find(r=>r.instance===instance && r.kind==='dac' && r.active)
  if (!port) throw Error('请先启用 DAC')
  const item=Object.values(dacModel(state,port)).flat().find(f=>f.key===key)
  const choice=item?.options.find(o=>o.text===value)
  if (!choice) throw Error('当前芯片或通道不支持此 DAC 选项')
  const params = {[key]:choice.value}
  const p = {...port.params,...params}
  if (key==='tim67DacDmaRemap' && state.peripherals.some(r=>[instance,'TIM6','TIM7'].includes(r.instance) && r.dma.length))
    throw Error('切换重映射前请先移除 DAC、TIM6 和 TIM7 的 DMA 请求。')
  if (/^out[12]$/.test(key) && !choice.value) {
    if (port.dma.some(r=>r.request.endsWith(key.at(-1)))) throw Error('请先移除此通道的 DMA 请求。')
    params[key+'Underrun']=false
  }
  if (key==='externalTrigger' && !choice.value && external(p)) throw Error('请先更改已使用 EXTI Line 9 的通道触发源。')
  if (external(p)) params.externalTrigger=true
  else if (external(port.params)) params.externalTrigger=false
  if (params.externalTrigger ?? p.externalTrigger) {
    const candidates=pins(state,instance)
    params.extiPin=candidates.includes(p.extiPin) ? p.extiPin : candidates[0]
  }
  return {instance, mode:'Enabled', params}
}
