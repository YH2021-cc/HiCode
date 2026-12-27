import {auxiliary,comparator,compInput,hasIrMux,cecDivider} from '../src/core/f0aux.ts'

export function auxiliaryModel(state,port) {
  const {instance:id,params:p}=port
  const chip=state.project.deviceId
  const f1=chip.includes('STM32F100')
  const groups=[]
  const pins=state.pins
  const has=name=>state.peripherals.some(o=>o.instance===name)
  const assigned=signal=>pins.find(pin=>pin.signal===signal)?.name
  let fields
  const card=title=>{fields=[];groups.push({title,fields})}
  const stat=(label,value,hint,bad=false)=>fields.push({label,value,hint,bad})
  const select=(key,label,items,value,hint)=>{
    const options=items.map(([value,text])=>({value,text}))
    fields.push({key,label,hint,options,value:options.find(o=>o.value===value)?.text??options[0].text})
  }
  const toggle=(key,label,hint,value=p[key])=>select(key,label,[[false,'Disabled'],[true,'Enabled']],!!value,hint)
  const number=(key,label,value,max,hint)=>fields.push({key,label,value,min:0,max,options:[],hint})
  const pinSelect=(signal,label,optional=false)=>{
    const options=pins.filter(pin=>pin.candidates.includes(signal)).map(pin=>[pin.name,pin.name])
    if(optional)options.unshift(['none','Disabled'])
    if(options.length)select('routePin',label,options,assigned(signal)??'none','选择封装上的引脚。若目标已被占用，将保留原配置。')
  }
  const irq=port.irqs.find(r=>r.enabled)
  const interrupt=!!(p.interrupt??irq?.enabled)
  if (comparator.test(id)){
    card('Comparator Inputs')
    stat('Non-Inverting Input',assigned(id+'_INP')??'Unassigned','比较器同相模拟输入引脚。',!assigned(id+'_INP'))
    const invert=[['io','I/O · '+compInput(id)],['1_4vref','1/4 VREFINT'],['1_2vref','1/2 VREFINT'],
      ['3_4vref','3/4 VREFINT'],['vref','VREFINT']]
    for(const ch of [1,2])if(pins.some(pin=>pin.candidates.includes('DAC_OUT'+ch)))
      invert.push(['dac'+ch,'DAC_OUT'+ch])
    select('inverting','Inverting Input',invert,p.inverting??(assigned(id+'_INM')?'io':'1_4vref'),'外部输入使用专用反相输入脚。选择 DAC 时需另行配置对应通道。')
    select('speed','Speed / Power Mode',[['high','High speed'],['medium','Medium speed'],['low','Low power'],['ultra','Ultra-low power']],p.speed??'medium','在响应速度和静态功耗之间选择。')
    select('hysteresis','Hysteresis',[['none','None'],['low','Low'],['medium','Medium'],['high','High']],p.hysteresis??'none','增加迟滞可以抑制阈值附近的抖动。')
    card('Output & Interrupt')
    const outputs=[['none','None'],['tim1bkin','TIM1 Break Input'],['tim1ic1','TIM1 Input Capture 1'],['tim1ocrefclr','TIM1 OCREF Clear'],
      ['tim2ic4','TIM2 Input Capture 4'],['tim2ocrefclr','TIM2 OCREF Clear'],['tim3ic1','TIM3 Input Capture 1'],['tim3ocrefclr','TIM3 OCREF Clear']]
    select('output','Internal Output',outputs.filter(([k])=>k==='none'||has(k.slice(0,4).toUpperCase())),p.output??'none','将比较结果送入定时器内部，不会自动启动定时器。')
    select('polarity','Output Polarity',[['notinverted','Not Inverted'],['inverted','Inverted']],p.polarity??'notinverted','选择比较结果是否取反。')
    pinSelect(id+'_OUT','Output Pin',true)
    toggle('interrupt','EXTI Interrupt','与 ADC 共用中断向量，优先级由 NVIC 设置。',interrupt)
    if(interrupt) select('edge','Trigger Edge',[['rising','Rising'],['falling','Falling'],['both','Rising / Falling']],p.edge??'rising','选择触发中断的比较器输出边沿。')
  }else if(id==='IRTIM'){
    card('Infrared Modulation')
    stat('Carrier','TIM17 · CH1','载波来自 TIM17 通道 1，需另行配置 PWM 和频率。')
    const choices=['TIM16','USART1','USART4'].filter(has).map(name=>[name,name])
    if(hasIrMux(chip))select('envelope','Envelope Source',choices,p.envelope??'TIM16','调制包络来自 TIM16 通道 1 或串口发送信号。')
    else stat('Envelope Source','TIM16 · CH1','此型号的包络固定为 TIM16 通道 1。')
    pinSelect('IR_OUT','IR Output Pin')
    card('Signal Routing')
    const envelope=hasIrMux(chip)?p.envelope??'TIM16':'TIM16'
    for(const name of ['TIM17',envelope]){
      const active=state.peripherals.find(o=>o.instance===name)?.active
      stat(name,active?'Enabled':'Not enabled','需单独配置并启动相应的定时器输出通道或串口发送功能。',!active)
    }
    if(assigned('IR_OUT')==='PA13')stat('Debug Interface','PA13 · SWDIO','PA13 与调试接口共用，复用为红外输出后可能影响调试连接。',true)
  }else if(f1){
    const divider=p.prescaler??cecDivider(state.clock.pclk1)
    card('CEC Settings')
    pinSelect('CEC','CEC Pin')
    number('address','Own Address',p.address??0,15,'四位设备逻辑地址。')
    select('timing','Bit Timing Error Mode',[['std','Standard'],['free','Error Free']],p.timing??'std','选择位时序错误处理模式。')
    select('period','Bit Period Error Mode',[['std','Standard'],['flex','Flexible']],p.period??'std','选择位周期是否允许更宽的误差范围。')
    toggle('interrupt','CEC Interrupt','启用收发完成和错误中断。',interrupt)
    card('Clock & Timing')
    stat('Peripheral Clock','APB1 · '+state.clock.pclk1/1e6+' MHz','来自 APB1 总线的时钟。')
    number('prescaler','Prescaler',divider,16383,'默认按每个时钟周期 50 微秒计算，实际分频系数为设置值加一。')
    const us=1e6*(divider+1)/state.clock.pclk1
    stat('Clock Period',Number(us.toFixed(4))+' µs','正常工作应为 50 微秒。',Math.abs(us-50)>0.001)
  }else{
    card('CEC Settings')
    pinSelect('CEC','CEC Pin')
    number('ownAddress','Own Address',p.ownAddress??0,14,'逻辑地址为 0 到 14，15 为广播地址。')
    select('signalFreeTime','Signal Free Time',[['standard','Standard'],...Array.from({length:7},(_,i)=>[i+1+'T',i+1+'T'])],p.signalFreeTime??'standard','开始发送前等待总线空闲的时间。')
    select('tolerance','RX Tolerance',[['standard','Standard'],['extended','Extended']],p.tolerance??'standard','设置接收时序允许的误差范围。')
    toggle('listen','Listen Mode','监听所有消息，不主动产生错误位。')
    toggle('interrupt','RX / TX Interrupt','接收或发送结束时产生中断。',interrupt)
    card('Timing & Error Handling')
    stat('Clock Source',state.clockOverrides?.cecSource==='lse'?'LSE · 32.768 kHz':'HSI / 244','时钟源在时钟配置页面切换。')
    toggle('sftOption','Start SFT on End of Message','在检测到消息结束时开始空闲计时。')
    if(!p.listen){
      toggle('stopReception','Stop Reception on Bit Rising Error','检测到上升沿错误时停止接收。')
      toggle('bitRisingError','Generate Bit Rising Error','检测到上升沿错误时发送错误位。')
      toggle('longBitPeriodError','Generate Long Bit Period Error','检测到超长位周期时发送错误位。')
    }
    toggle('brdNoGen','Suppress Broadcast Errors','抑制广播消息的错误位生成。')
  }
  return groups
}

export function auxiliaryChange(state,{instance,key,value}){
  const port=state.peripherals.find(p=>p.instance===instance&&p.active&&auxiliary.test(instance))
  if(!port)throw Error('请先启用外设')
  const f=auxiliaryModel(state,port).flatMap(g=>g.fields).find(f=>key&&f.key===key)
  if(!f)throw Error('当前型号或模式不支持此设置')
  if(f.options.length){
    const choice=f.options.find(o=>o.text===value)
    if(!choice)throw Error('无效的选项')
    value=choice.value
  }else if(!Number.isSafeInteger(value)||value<f.min||value>f.max)throw Error(f.label+' 范围 '+f.min+' – '+f.max)
  const params={[key]:value}
  if(key==='listen'&&value)Object.assign(params,{stopReception:false,bitRisingError:false,longBitPeriodError:false})
  return {instance,mode:'Enabled',params}
}
