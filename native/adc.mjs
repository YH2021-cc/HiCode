import {adcGroup} from '../src/core/routes.ts'
import { ADC_MODES_F1, ADC_MODES_F4, CLOCK_PRESCALERS, RESOLUTIONS, ALIGNMENTS, EOC_SELECTIONS,
  EDGES, TRIGGERS, TRIGGERS_F0, SAMPLE_TIMES, SAMPLE_TIMES_F1, DEFAULTS
} from '../app/renderer/src/components/adcOptions'

const opt=(value,label)=>({value,label})
const bool=[opt(false,'Disabled'),opt(true,'Enabled')]
const watchdog=[opt('single','Single regular channel'),opt('singleInjected','Single injected channel'),
  opt('allRegular','All regular channels'),opt('allInjected','All injected channels'),opt('all','All regular + injected')]

function triggers(state,id,injected){
  const f1=state.project.family==='STM32F1',third=id==='ADC3'
  const exists=({value})=>{
    const m=/^t(\d+)/.exec(value)
    return !m||state.peripherals.some(p=>p.instance==='TIM'+m[1])
  }
  if(state.project.family==='STM32F0')return TRIGGERS_F0.filter(exists)
  if(!f1&&!injected)return [...TRIGGERS,opt('t8cc1','Timer 8 CC1 event'),opt('t8trgo','Timer 8 TRGO event')].filter(exists)
  const keys=injected
    ? f1
      ? third?'t1trgo t1cc4 t4cc3 t8cc2 t8cc4 t5trgo t5cc4':'t1trgo t1cc4 t2trgo t2cc1 t3cc4 t4trgo exti15'
      : 't1trgo t1cc4 t2cc1 t2trgo t3cc2 t3cc4 t4cc1 t4cc2 t4cc3 t4trgo t5cc4 t5trgo t8cc2 t8cc3 t8cc4 exti15'
    : third?'t3cc1 t2cc3 t1cc3 t8cc1 t8trgo t5cc1 t5cc3':'t1cc1 t1cc2 t1cc3 t2cc2 t3trgo t4cc4 exti11'
  return [injected?opt('software','Software'):TRIGGERS[0],...keys.split(' ').map(key=>{
    const label=key.startsWith('exti')?'EXTI Line '+key.slice(4):key.replace(/^t(\d+)(.+)$/,(_,t,e)=>'Timer '+t+' '+e.toUpperCase())
    return opt(key,label+(injected?'':' event'))
  })].filter(exists)
}

function settings(state,port){
  const id=port.instance,raw=port.params??{},p={...DEFAULTS,...raw}
  const f0=state.project.family==='STM32F0',f1=state.project.family==='STM32F1'
  const prefix=id+'_IN'
  const numbers=state.pins.flatMap(pin=>pin.candidates.filter(s=>s.startsWith(prefix)).map(s=>s.slice(prefix.length))).filter(s=>/^\d+$/.test(s))
  const inputs=[...new Set(numbers)].sort((a,b)=>a-b).map(ch=>opt(ch,'Channel '+ch))
  if(id==='ADC1'||id==='ADC'){
    inputs.push(opt('temp','Temperature Sensor Channel'),opt('vrefint','Vrefint Channel'))
    if(!f1&&!state.project.deviceId.includes('STM32F030'))inputs.push(opt('vbat','Vbat Channel'))
  }
  if(f0){
    p.scanDirection??='upward'
    p.extTrigger=raw.extTrigger??raw.trigger??raw.externalTrigger??'software'
    p.injectedCount=0
  }else if(f1){
    p.clockPrescaler='div'+state.clock.adcDiv
    if(id!=='ADC3')p.commonMode=state.peripherals.find(v=>v.active&&/^ADC[12]$/.test(v.instance))?.params.commonMode??p.commonMode
  }else{
    const common=state.peripherals.find(v=>v.kind==='adc'&&v.active)?.params
    for(const key of commonKeys)p[key]=common?.[key]??p[key]
    p.dmaAccessMode=adcGroup(p).access
  }
  const saved=raw.channels?.length?raw.channels:state.pins.filter(pin=>pin.signal?.startsWith(prefix))
    .map(pin=>({channel:pin.signal.slice(prefix.length),samplingTime:'3'}))
  p.nbrOfConversion=Math.min(f0?inputs.length:16,Math.max(1,Number(raw.nbrOfConversion??saved.length)||1))
  p.channels=Array.from({length:p.nbrOfConversion},(_,i)=>({
    channel:String(saved[i]?.channel??inputs[i%inputs.length]?.value),
    samplingTime:String(saved[i]?.samplingTime??'3')
  }))
  if(f0){
    const order=new Map(inputs.map((o,i)=>[o.value,i]))
    const shared=p.channels[0].samplingTime
    for(const row of p.channels)row.samplingTime=shared
    p.channels.sort((a,b)=>(order.get(a.channel)-order.get(b.channel))*(p.scanDirection==='backward'?-1:1))
  }else if(p.nbrOfConversion>1||p.injectedCount>1)p.scan=true
  if(p.extTrigger!=='software'&&p.extTriggerEdge==='none')p.extTriggerEdge='rising'
  return {id,p,inputs,f0,f1}
}
const commonKeys=['clockPrescaler','commonMode','dmaAccessMode','twoSamplingDelay']

export function adcModel(state,port){
  const {id,p,inputs,f0,f1}=settings(state,port)
  const samples=f1||f0?SAMPLE_TIMES_F1:SAMPLE_TIMES
  const has=id=>state.peripherals.some(v=>v.instance===id)
  const common=[],basic=[],regular=[],injected=[],watch=[],ranks=[]
  function add(group,key,label,hint,items=[],min,max,raw=p[key]){
    const options=items.map(({value,label})=>({value,text:label}))
    const value=options.find(o=>String(o.value)===String(raw))?.text??raw
    group.push({key,label,hint,value,options,min,max})
  }
  if(!f0){
    const modes=f1?ADC_MODES_F1.filter((_,i)=>i===0||(has('ADC2')&&id!=='ADC3')):
      ADC_MODES_F4.filter(m=>m.value==='independent'||(has('ADC2')&&(!m.value.startsWith('triple')||has('ADC3'))))
    add(common,'commonMode','Mode','选择独立转换或多个 ADC 协同转换模式。',modes)
    add(common,'clockPrescaler','Clock Prescaler','从 APB2 时钟分频，多个 ADC 共用此设置。',CLOCK_PRESCALERS)
    if(!f1){
      add(common,'dmaAccessMode','DMA Access Mode','多重模式下的 DMA 数据访问方式。',[opt('disabled','Disabled'),...(adcGroup(p).regular?[1,2,3]:[]).map(i=>opt('mode'+i,'DMA mode '+i))])
      add(common,'twoSamplingDelay','Two Sampling Delay','交错模式下相邻采样的时间间隔。',Array.from({length:16},(_,i)=>opt(String(i+5),(i+5)+' Cycles')))
    }
  }
  if(!f1)add(basic,'resolution','Resolution','选择模数转换的有效位数。',RESOLUTIONS)
  add(basic,'dataAlign','Data Alignment','转换结果在数据寄存器中的对齐方向。',ALIGNMENTS)
  if(f0)add(basic,'scanDirection','Scan Direction','按照通道编号递增或递减进行扫描。',[opt('upward','Upward'),opt('backward','Backward')])
  else add(basic,'scan','Scan Conversion Mode','多通道序列需要开启扫描转换。',bool)
  add(basic,'continuous','Continuous Conversion Mode','一次触发后重复转换，与间断模式互斥。',bool)
  if(!f0){
    add(basic,'discontinuous','Discontinuous Conversion Mode','每次触发执行序列中的一部分转换。',bool)
    if(p.discontinuous)add(basic,'discontinuousCount','Discontinuous Channel Count','每次触发转换的通道数量。',[],1,Math.min(8,p.nbrOfConversion))
    if(!f1){
      add(basic,'dmaContinuous','DMA Continuous Requests','最后一次传输完成后继续请求 DMA。',bool)
      add(basic,'eocSelection','End Of Conversion Selection','选择每个通道或整个序列结束时置位。',EOC_SELECTIONS)
    }
    add(regular,'nbrOfConversion','Number Of Conversion','规则组的转换序列长度。',[],1,16)
  }
  add(regular,'extTrigger','External Trigger Conversion Source','按芯片上可用定时器选择触发源。',triggers(state,id,false))
  add(regular,'extTriggerEdge','External Trigger Conversion Edge','软件触发时无外部边沿。',p.extTrigger==='software'?EDGES.slice(0,1):EDGES.slice(1,f1?2:4))
  for(const [i,r] of p.channels.entries()){
    const fields=[]
    add(fields,'channel'+i,'Channel','选择外部通道时同步分配对应引脚。',inputs,null,null,r.channel)
    add(fields,'sample'+i,'Sampling Time',f0?'所有通道共用同一采样时间。':'同一通道的各次转换共用采样时间。',samples,null,null,r.samplingTime)
    ranks.push(fields)
  }
  if(!f0){
    add(injected,'injectedCount','Number Of Conversions','注入组最多四次转换，设为零可关闭。',[],0,4)
    if(p.injectedCount)add(injected,'injTrigger','Injected Trigger','选择触发注入组的事件。',triggers(state,id,true))
    for(let i=1;i<=p.injectedCount;i++){
      add(injected,'injectedChannel'+i,'Injected Channel '+i,'注入组通道，同步分配外部引脚。',inputs)
      add(injected,'injectedSample'+i,'Injected Sampling Time '+i,'此通道在规则组和注入组共用采样时间。',samples)
    }
  }
  add(watch,'analogWatchdog','Enable Analog WatchDog Mode','监测转换结果是否超出阈值。',bool)
  if(p.analogWatchdog){
    add(watch,'watchdogMode','Watchdog Mode','选择单个通道或整个转换组。',watchdog.filter(o=>!f0||['single','allRegular'].includes(o.value)))
    if(p.watchdogMode.startsWith('single'))add(watch,'watchdogChannel','Watchdog Channel','选择要监测的通道。',inputs)
    add(watch,'watchdogLow','Watchdog Low Threshold','结果低于此值时触发模拟看门狗。',[],0,p.watchdogHigh)
    add(watch,'watchdogHigh','Watchdog High Threshold','结果高于此值时触发模拟看门狗。',[],p.watchdogLow,4095)
  }
  return {common,basic,regular,ranks,injected,watch}
}

export function adcChange(state,{instance,key,value}){
  const port=state.peripherals.find(p=>p.instance===instance&&p.kind==='adc'&&p.active)
  if(!port)throw Error('请先启用 ADC')
  const {f0,f1,p,inputs}=settings(state,port)
  const item=Object.values(adcModel(state,port)).flat(2).find(r=>r.key===key)
  if(!item)throw Error('当前配置不支持该选项')
  if(item.options.length){
    const picked=item.options.find(o=>o.text===value)
    if(!picked)throw Error('当前型号不支持该选项')
    value=picked.value
  }else if(!Number.isSafeInteger(value)||value<item.min||value>item.max)throw Error(item.label+' 范围 '+item.min+' – '+item.max)
  const params={channels:p.channels,nbrOfConversion:p.nbrOfConversion}
  const rank=/^(channel|sample)(\d+)$/.exec(key)
  if(rank){
    const row=params.channels[Number(rank[2])]
    if(rank[1]==='channel'){
      if(f0&&p.channels.some(o=>o!==row&&o.channel===value))throw Error('该通道已在扫描序列中')
      row.channel=value
    }else row.samplingTime=value
  }else params[key]=value
  if(key==='nbrOfConversion'){
    params.channels=Array.from({length:value},(_,i)=>p.channels[i]??{channel:inputs[i%inputs.length].value,samplingTime:'3'})
    if(p.discontinuous)params.discontinuousCount=Math.min(value,p.discontinuousCount)
  }
  const injected=params.injectedCount??p.injectedCount
  if(!f0&&(params.nbrOfConversion>1||injected>1)){
    if(key==='scan'&&!value)throw Error('多通道转换需要启用扫描模式')
    params.scan=true
  }
  if(key==='continuous'&&value&&!f0)params.discontinuous=false
  if(key==='discontinuous'&&value)params.continuous=false
  if(key==='extTrigger')params.extTriggerEdge=value==='software'?'none':'rising'
  if(key==='clockPrescaler'&&f1&&state.clock.pclk2/Number(value.slice(3))>14000000)
    throw Error('ADC 时钟超出 14 MHz，请使用更大的分频系数')
  const times=new Map()
  if(rank?.[1]==='sample')times.set(f0?'all':params.channels[Number(rank[2])].channel,value)
  if(key.startsWith('injectedSample'))times.set(String(p['injectedChannel'+key.at(-1)]),value)
  for(const row of params.channels){
    const channel=f0?'all':row.channel
    if(!times.has(channel))times.set(channel,row.samplingTime)
    row.samplingTime=times.get(channel)
  }
  for(let i=1;i<=injected;i++){
    const ck='injectedChannel'+i,sk='injectedSample'+i
    const channel=String(params[ck]??p[ck])
    params[ck]=channel
    if(!times.has(channel))times.set(channel,params[sk]??p[sk])
    params[sk]=times.get(channel)
  }
  return {instance,mode:'Enabled',params}
}

export function activateAdc(state,payload){
  const port=state.peripherals.find(p=>p.instance===payload.instance)
  if(!port||port.kind!=='adc')throw Error('当前芯片不支持此 ADC')
  const {p}=settings(state,port)
  const params={channels:p.channels,nbrOfConversion:p.nbrOfConversion,...payload.params}
  if(state.project.family==='STM32F1'&&port.instance!=='ADC3')params.commonMode??=p.commonMode
  if(state.project.family==='STM32F4'){
    for(const key of commonKeys)params[key]??=p[key]
    const group=adcGroup(params)
    params.dmaAccessMode=group.access
    if(group.width){
      const conflict=state.peripherals.find(v=>v.active&&v.instance!=='ADC1'&&group.members.includes(v.instance)&&v.dma?.length)
      if(conflict)throw Error('请先释放 '+conflict.instance+' 的独立 DMA 请求，再启用 ADC1 公共 DMA')
    }
  }
  return {...payload,params,routeAdcChannels:true}
}
