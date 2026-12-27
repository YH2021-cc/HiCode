import {IWDG_DIVISORS, WWDG_DIVISORS, watchdogSettings, watchdogTiming} from '../src/core/watchdog.ts'
import {limits} from '../src/core/routes.ts'

export function watchdogModel(state, port) {
  const {instance, params} = port
  const {family, deviceId} = state.project
  const independent = instance === 'IWDG'
  const p = watchdogSettings(instance, params)
  const t = watchdogTiming(instance, family, state.clock.pclk1, params)
  const basic = [], timing = []
  const number = (key, label, value, min, max, hint) =>
    basic.push({key, label, value, min, max, hint, options:[]})
  const stat = (label, value, hint, bad=false) => timing.push({label, value, hint, bad})
  const hex = n => '0x'+n.toString(16).toUpperCase()
  const ms = n => Number(n.toFixed(5))+' ms'
  const options = (independent ? IWDG_DIVISORS : WWDG_DIVISORS).map(n => ({value:n,text:String(n)}))
  basic.push({key:'prescaler',label:'Prescaler',value:String(p.prescaler),options,
    hint: independent ? '对独立低速时钟 LSI 进行分频。' : 'PCLK1 先固定除以 4096，再按此值分频。'})
  const irq = port.irqs.find(q=>q.irq==='WWDG_IRQn')
  if (independent) {
    number('reload','Reload (12-bit)',p.reload,0,4095,'12 位重装载值。超时计数周期数等于该值加一。')
    if (family==='STM32F0')
      number('window','Window (12-bit)',p.window,0,4095,'计数器大于窗口值时提前刷新会导致复位。4095 表示不限制提前刷新。')
    stat('Clock','LSI · '+t.clock/1000+' kHz','使用 LSI 标称频率估算。实际超时受频率偏差影响，请留出余量。')
    stat('Reload Register',hex(p.reload),'重装载寄存器的十六进制值。')
  } else {
    number('counter','Counter (0x40 – 0x7F)',p.counter,64,127,'计数器从此值开始递减，从 0x40 变为 0x3F 时触发复位。')
    number('window','Window (0x40 – 0x7F)',p.window,64,127,'刷新时计数器不能高于窗口值。请为软件执行时间和时钟偏差留出余量。')
    if (irq) {
      const max = limits(deviceId,state.nvic.priorityGroup)
      basic.push({key:'ewi',label:'Early Wakeup Interrupt',hint:'计数器降至 0x40 时触发提前唤醒中断。与 NVIC 页同步，处理函数默认仅清除标志。',
        value:irq.enabled?'Enabled':'Disabled',options:[{text:'Disabled',value:false},{text:'Enabled',value:true}]})
      if (irq.enabled) {
        number('ewiPreempt','Preemption Priority',irq.preempt,0,max.preempt,'抢占优先级由当前 NVIC 分组决定，数值越小优先级越高。')
        if(family!=='STM32F0') number('ewiSub','Sub Priority',irq.sub,0,max.sub,'子优先级由当前 NVIC 分组决定。')
      }
    }
    stat('Clock','PCLK1 · '+Number((t.clock/1e6).toFixed(4))+' MHz','使用当前 APB1 总线时钟，不应用定时器倍频。')
    stat('Counter / Window',hex(p.counter)+' / '+hex(p.window),'十六进制显示的计数器初值和窗口阈值。')
  }
  stat('Counter Tick',ms(t.tick),'计数器减一所需的标称时间。')
  stat('Timeout',ms(t.timeout),independent?'超时约为重装载值加一乘以分频系数，再除以 LSI 频率。':'从初值递减至 0x3F 的标称时间。')
  if (!independent && irq?.enabled) stat('Early Wakeup',ms(t.timeout-t.tick),'计数器到达 0x40 的估算时间。距复位只剩一个计数周期。')
  if (!independent && p.window > p.counter)
    stat('Window Check','No early refresh protection','窗口值高于计数器初值，提前刷新不受限制。',true)
  else if (t.ticks*(1-t.fraction) <= 1.000001)
    stat('Window Check','Only one tick available','只剩一个计数周期可刷新，请调整窗口并留出余量。',true)
  return {basic,timing,open:ms(t.open),timeout:ms(t.timeout),fraction:t.fraction,independent}
}

export function watchdogChange(state, {instance,key,value}) {
  const port = state.peripherals.find(p=>p.instance===instance && p.active && ['IWDG','WWDG'].includes(instance))
  if(!port) throw Error('请先启用看门狗')
  const field = watchdogModel(state,port).basic.find(f=>f.key===key)
  if(!field) throw Error('当前配置不支持该选项')
  if(field.options.length){
    const option = field.options.find(o=>o.text===value)
    if(!option) throw Error('无效的看门狗选项')
    value=option.value
  } else if (!Number.isSafeInteger(value) || value<field.min || value>field.max) {
    throw Error(field.label+' 范围 '+field.min+' – '+field.max)
  }
  if(key.startsWith('ewi')){
    const attr = {ewi:'enabled',ewiPreempt:'preempt',ewiSub:'sub'}[key]
    return {action:'nvic-change',payload:{irq:'WWDG_IRQn',key:attr,value}}
  }
  return {action:'set-peripheral',payload:{instance,mode:'Enabled',params:{[key]:value}}}
}
