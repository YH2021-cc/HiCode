import {RTC_DEFAULTS, rtcCapabilities, rtcClock, rtcInterrupts} from '../src/core/rtc.ts'

const days = p => new Date(Date.UTC(2000+Number(p.dateYear),Number(p.dateMonth),0)).getUTCDate()
const sourceClock = (s,source) => rtcClock(s.project.deviceId,source,s.clock.hseHz,s.clockOverrides?.rtcDiv)
const has = (s,signal) => s.pins.some(pin=>pin.candidates.includes(signal))

export function rtcActivation(state,payload) {
  const old = state.objectConfigs.RTC?.params
  const params = payload.params ??= {}
  const lse = has(state,'RCC_OSC32_IN')
  if (!old?.clockSource && !params.clockSource) params.clockSource = lse?'lse':'lsi'
  const source = params.clockSource
  if (!source) return
  if (source==='lse'&&!lse) throw Error('当前封装不支持 LSE')
  if (source==='hse'&&state.rcc.hse==='off') throw Error('请先在 RCC 中开启 HSE')
  if (source!==old?.clockSource) Object.assign(params,sourceClock(state,source).params)
}

export function rtcModel(state,port) {
  const id = state.project.deviceId
  const {f0,f1,dual,wakeup} = rtcCapabilities(id)
  const clock = sourceClock(state,port.params.clockSource??'lse')
  const p = {...RTC_DEFAULTS,...clock.params,...port.params}
  const cfg = state.objectConfigs.RTC
  for (const e of rtcInterrupts(cfg,id).enabled) {
    p[e.key+'Interrupt']=true
    if(e.group!=='global')p[e.key+'Enable']=true
  }
  const pages = {}
  let group
  const card = (page,title) => {
    group = []
    ;(pages[page]??=[]).push({title,fields:group})
  }
  const number = (key,label,min,max,hint) => group.push({key,label,min,max,hint,value:p[key]??min,options:[]})
  const stat = (label,value,hint,bad=false) => group.push({label,value,hint,bad})
  const select = (key,label,items,hint) => {
    const options = items.map(([value,text])=>({value,text}))
    const value = options.find(o=>o.value===p[key])?.text??options[0].text
    group.push({key,label,options,value,hint})
  }
  const toggle = (key,label,hint) => select(key,label,[[false,'Disabled'],[true,'Enabled']],hint)
  const twelve = String(p.hourFormat)==='12'
  const time = prefix => {
    number(prefix+'Hour','Hours',twelve?1:0,twelve?12:23,'小时数，随时间制式改变。')
    if(twelve) select(prefix+'AmPm','AM / PM',[['am','AM'],['pm','PM']],'选择上午或下午。')
    number(prefix+'Minute','Minutes',0,59,'分钟数。')
    number(prefix+'Second','Seconds',0,59,'秒数。')
  }
  card(0,'Clock Source')
  const sources = [['lsi',dual?'LSI · 32 kHz':'LSI · 40 kHz']]
  if(has(state,'RCC_OSC32_IN'))sources.unshift(['lse','LSE · 32.768 kHz'])
  if(state.rcc.hse!=='off')sources.push(['hse','HSE / '+clock.divider])
  select('clockSource','RTC Clock',sources,'切换时钟源时自动计算接近 1 Hz 的预分频。切换硬件备份域时钟会清空原有时间和备份数据。')
  stat('Input Frequency',clock.hz+' Hz','内部低速时钟为标称频率。')
  if(f1) number('prescaler','Prescaler (20-bit)',0,1048575,'实际分频系数为寄存器值加一。')
  else {
    number('asyncPrescaler','Asynchronous Prescaler',0,127,'第一级分频，实际系数为设定值加一。')
    number('syncPrescaler','Synchronous Prescaler',0,32767,'第二级分频，实际系数为设定值加一。')
  }
  const tick = clock.hz/(f1?p.prescaler+1:(p.asyncPrescaler+1)*(p.syncPrescaler+1))
  stat('Counter Frequency',Number(tick.toPrecision(8))+' Hz','计数频率偏离 1 Hz 时，时钟将无法按秒准确计时。',tick!==1)
  if(f1){
    card(0,'Counter Interrupts')
    toggle('secondInterrupt','Second Interrupt','每次计数器递增时产生中断。')
    toggle('overflowInterrupt','Overflow Interrupt','计数器从最大值回到零时产生中断。')
  } else {
    card(0,'Calendar')
    select('hourFormat','Hour Format',[['24','24-hour'],['12','12-hour']],'同步转换当前时间和两个闹钟的小时值。')
    select('dataFormat','Data Format',[['bcd','BCD'],['bin','Binary']],'以十进制输入，生成时按所选格式编码。')
    time('time')
    card(0,'Date')
    number('dateYear','Year (00–99)',0,99,'年份的最后两位，按 2000 至 2099 年校验日期。')
    number('dateMonth','Month',1,12,'月份，缩短月份时自动修正日期。')
    number('dateDay','Day',1,days(p),'日期上限根据月份与闰年自动计算。')
    select('dateWeekDay','Weekday',['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'].map((t,i)=>[i+1,t]),'星期一至星期日分别对应 1 至 7。')
  }
  for(const letter of dual?['A','B']:['A']){
    const key = 'alarm'+letter
    card(5,f1?'Counter Alarm':'Alarm '+letter)
    toggle(key+'Enable','Enable Alarm','开启闹钟比较功能。')
    if(!p[key+'Enable'])continue
    if(f1) number('alarmValue','Alarm Counter Value',0,4294967295,'与 32 位计数器比较的绝对值。')
    else {
      time(key)
      select(key+'DateWeekDaySel','Match By',[['date','Date'],['weekday','Weekday']],'按每月日期或每周星期匹配。')
      const weekly = p[key+'DateWeekDaySel']==='weekday'
      number(key+'Date',weekly?'Weekday':'Date',1,weekly?7:31,'每月的日期，或从星期一开始的星期序号。')
      number(key+'SubSeconds','Subseconds',0,32767,'与同步预分频器的倒计数值比较。')
      select(key+'SubSecondMask','Subsecond Mask',[['all','Mask all'],...Array.from({length:13},(_,i)=>['ss14_'+(i+1),'Mask SS[14:'+ (i+1)+']']),['ss14','Mask SS[14]'],['none','Compare all']],'被屏蔽的低于秒的计数位不参与闹钟比较。')
      for(const part of ['DateWeekDay','Hours','Minutes','Seconds'])
        toggle(key+'Mask'+part,'Mask '+(part==='DateWeekDay'?'Date / Weekday':part),'启用后忽略这一项的匹配。')
    }
    toggle(key+'Interrupt','Alarm Interrupt','闹钟匹配时产生中断，优先级在 NVIC 中设置。')
  }
  const output = has(state,f1?'RTC_OUT':f0?'RTC_OUT_ALARM':'RTC_AF1')
  if(!f1){
    if(wakeup){
      card(6,'Wakeup Timer')
      toggle('wakeupEnable','Enable Wakeup','使用可编程计数器定期唤醒。')
      if(p.wakeupEnable){
        select('wakeupClock','Wakeup Clock',[... [2,4,8,16].map(n=>['ck_rtc_div'+n,'RTC Clock / '+n]),['ck_spre_16bits','CK_SPRE (16-bit)'],['ck_spre_17bits','CK_SPRE (17-bit)']],'17 位模式额外增加 65536 个计数周期。')
        number('wakeupCounter','Wakeup Counter',p.wakeupClock==='ck_rtc_div2'?1:0,65535,'重载值，RTC 二分频模式下不能为零。')
        toggle('wakeupInterrupt','Wakeup Interrupt','计数结束时触发中断。')
      }
    }
    card(6,'Timestamp')
    if(has(state,f0?'RTC_TS':'RTC_AF1')){
      toggle('timestampEnable','Enable Timestamp','在外部输入沿锁存时间，与时钟输出共用引脚。')
      if(p.timestampEnable){
        select('timestampEdge','Timestamp Edge',[['rising','Rising'],['falling','Falling']],'触发时间戳捕获的边沿。')
        toggle('timestampInterrupt','Timestamp Interrupt','捕获时间戳时触发中断。')
      }
    }else stat('Timestamp Input','Unavailable','此封装没有时间戳输入引脚。')
  }
  card(7,'Output')
  if(output){
    const outputs = [['disable','Disabled'],['alarmA',f1?'Alarm':'Alarm A']]
    if(dual)outputs.push(['alarmB','Alarm B'])
    if(f1)outputs.push(['second','Second'])
    if(wakeup)outputs.push(['wakeup','Wakeup'])
    select('output','RTC Output',outputs,'将选定信号输出到引脚，与校准输出、时间戳输入互斥。')
    if(!f1 && p.output!=='disable') select('outputPolarity','Output Polarity',[['high','High'],['low','Low']],'输出有效电平。')
    toggle('calibrationOutput','Calibration Output','在输出引脚提供校准用的时钟。')
  }else stat('RTC Output','Unavailable','此封装没有 RTC 输出引脚。')
  card(7,'Calibration')
  if(!f1) select('calibrationSign','Calibration Sign',[['positive','Positive'],['negative','Negative']],'选择增加或减少时钟脉冲。')
  number('calibrationValue','Calibration Value',0,f1?127:511,f1?'每 2²⁰ 个时钟周期扣除的脉冲数。':'32 秒校准周期内的净脉冲调整量。')
  return pages
}

export function rtcChange(state,{key,value}) {
  const port = state.peripherals.find(p=>p.instance==='RTC'&&p.active)
  if(!port)throw Error('请先启用 RTC')
  const field = Object.values(rtcModel(state,port)).flat().flatMap(c=>c.fields).find(f=>key&&f.key===key)
  if(!field) throw Error('当前配置不支持该 RTC 选项')
  if(field.options.length){
    const choice = field.options.find(o=>o.text===value)
    if(!choice)throw Error('无效的 RTC 选项')
    value = choice.value
  }else if(!Number.isSafeInteger(value)||value<field.min||value>field.max)throw Error(field.label+' 范围 '+field.min+' – '+field.max)
  const p = {...RTC_DEFAULTS,...port.params}
  const params = {[key]:value}
  if(key==='hourFormat' && value!==p.hourFormat){
    for(const prefix of ['time','alarmA','alarmB']){
      const h = p[prefix+'Hour']
      params[prefix+'Hour'] = value==='12'?h%12||12:h%12+(p[prefix+'AmPm']==='pm'?12:0)
      params[prefix+'AmPm'] = value==='12'&&h>=12?'pm':'am'
    }
  }
  if(['dateYear','dateMonth'].includes(key))params.dateDay = Math.min(p.dateDay,days({...p,...params}))
  if(key.endsWith('DateWeekDaySel')&&value==='weekday')params[key.slice(0,6)+'Date']=Math.min(7,p[key.slice(0,6)+'Date'])
  if(key==='wakeupClock'&&value==='ck_rtc_div2'&&!p.wakeupCounter)params.wakeupCounter=1
  if(key.endsWith('Enable')&&!value)params[key.slice(0,-6)+'Interrupt']=false
  if(key==='timestampEnable'&&value)Object.assign(params,{output:'disable',calibrationOutput:false})
  if((key==='output'&&value!=='disable')||(key==='calibrationOutput'&&value)){
    Object.assign(params,{timestampEnable:false,timestampInterrupt:false})
    if(key==='output')params.calibrationOutput=false
    else params.output='disable'
  }
  return {action:'set-peripheral',payload:{instance:'RTC',mode:'Enabled',params}}
}
