import {timerInfo, DEFAULTS} from '../app/renderer/src/components/timerOptions'

const opts=spec=>Object.entries(spec).map(([value,text])=>({value,text}))
const enabled=[{value:false,text:'Disabled'},{value:true,text:'Enabled'}]
const polarity=opts({high:'High',low:'Low'})
const idle=opts({reset:'Reset',set:'Set'})
const div=opts({div1:'1',div2:'2',div4:'4',div8:'8'})
const output=opts({pwm1:'PWM Mode 1',pwm2:'PWM Mode 2',active:'Active Level',inactive:'Inactive Level',toggle:'Toggle',forcedactive:'Force Active',forcedinactive:'Force Inactive'})
const itr={itr0:'ITR0',itr1:'ITR1',itr2:'ITR2',itr3:'ITR3'}
const inputs={direct:'Direct TI',indirect:'Indirect TI',trc:'TRC'}

export function timerModel(state,port){
  const id=port.instance,family=state.project.family
  const {kind,channels:count}=timerInfo(id)
  const p={...DEFAULTS,...port.params}
  const signals=new Set(state.pins.flatMap(pin=>pin.candidates))
  const has=suffix=>signals.has(id+'_'+suffix)
  const full=/^TIM[123458]$/.test(id)
  const basic=kind==='basic', advanced=kind==='advanced'
  const pair=has('CH1')&&has('CH2')
  const sync=count>=2
  const encoder=full&&p.encoderMode!=='disable'
  const pwmInput=p.ch1Mode==='pwmi'||p.ch2Mode==='pwmi'
  const wide=(family==='STM32F4'&&['TIM2','TIM5'].includes(id))||(family==='STM32F0'&&id==='TIM2')
  const max=wide?4294967295:65535
  const base=[],trigger=[],extra=[],channels=[]
  function add(group,key,label,hint,options=[],limit){
    const value=options.find(o=>String(o.value)===String(p[key]))?.text??p[key]
    group.push({key,label,hint,options,value,min:0,max:limit})
  }
  const clocks={internal:'Internal Clock'}
  if(!encoder&&!pwmInput&&full&&has('ETR'))clocks.etr='External Clock (ETR)'
  if(!encoder&&!pwmInput&&sync)clocks.itr='Internal Trigger (ITRx)'
  add(base,'clockSource','Clock Source','选择内部时钟、外部输入或内部触发线。',opts(clocks))
  if(full&&pair)add(base,'encoderMode','Encoder Mode','编码器模式会占用通道 1 和 2，并接管从模式控制器。',opts({disable:'Disable',ti1:'Encoder TI1',ti2:'Encoder TI2',ti12:'Encoder TI1 + TI2'}))
  add(base,'prescaler','Prescaler (PSC)','计数时钟等于定时器时钟除以 PSC + 1。',[],65535)
  add(base,'counterMode','Counter Mode','选择计数方向或中心对齐模式。',opts(full&&!encoder?{up:'Up',down:'Down',center1:'Center Aligned Mode 1',center2:'Center Aligned Mode 2',center3:'Center Aligned Mode 3'}:{up:'Up'}))
  add(base,'counterPeriod','Counter Period (ARR)',(wide?'32':'16')+' 位自动重装寄存器。',[],max)
  if(!basic)add(base,'clockDivision','Clock Division','配置数字滤波器和死区采样时钟的分频。',opts({1:'1',2:'2',4:'4'}))
  add(base,'autoReloadPreload','Auto-reload Preload','开启后在更新事件时装载新的周期。',enabled)
  if(!basic)add(base,'onePulse','One Pulse Mode','发生下一次更新事件后停止计数。',enabled)

  if((sync||basic)&&!(family==='STM32F4'&&['TIM9','TIM12'].includes(id))){
    const trgo={disable:'Disable',reset:'Reset',enable:'Enable',update:'Update Event'}
    if(!basic){
      trgo.oc1='Compare Pulse OC1'
      for(let n=1;n<=count;n++)trgo['oc'+n+'ref']='OC'+n+'REF'
    }
    add(trigger,'triggerOutput','Trigger Output (TRGO)','选择发送到其他外设的触发事件。',opts(trgo))
  }
  if(sync&&!encoder&&!pwmInput){
    add(trigger,'masterSlaveMode','Master/Slave Mode','同步定时器之间的触发。',opts({disable:'Disable',enable:'Enable'}))
    if(p.clockSource!=='itr')add(trigger,'slaveMode','Slave Mode','选择触发信号如何控制计数器。',opts({disable:'Disable',reset:'Reset Mode',trigger:'Trigger Mode',gated:'Gated Mode',external1:'External Clock Mode 1'}))
    const src={...itr}
    if(p.clockSource!=='itr'){
      if(has('CH1'))Object.assign(src,{ti1f_ed:'TI1F_ED',ti1fp1:'TI1FP1'})
      if(has('CH2'))src.ti2fp2='TI2FP2'
      if(full&&has('ETR'))src.etrf='ETRF'
    }
    const sources=p.clockSource==='itr'||p.slaveMode!=='disable'?src:{disable:'Disable',...src}
    add(trigger,'triggerSource','Trigger Source','选择内部触发线或外部输入信号。',opts(sources))
    if(p.clockSource==='etr'||p.triggerSource==='etrf'){
      add(trigger,'etrPolarity','ETR Polarity','选择外部触发输入极性。',opts({noninverted:'Non Inverted',inverted:'Inverted'}))
      add(trigger,'etrPrescaler','ETR Prescaler','外部触发输入的预分频系数。',div)
      add(trigger,'etrFilter','ETR Filter','外部信号数字滤波，0 表示不滤波。',[],15)
    }
  }
  if(advanced){
    add(extra,'repetitionCounter','Repetition Counter (RCR)','每 RCR + 1 次计数周期产生一次更新事件。',[],255)
    add(extra,'ossr','OSSR State','运行模式下的关闭状态选择。',enabled)
    add(extra,'ossi','OSSI State','空闲模式下的关闭状态选择。',enabled)
    if(has('BKIN')){
      add(extra,'breakEnable','Break Enable','启用刹车输入并自动分配 BKIN 引脚。',enabled)
      if(p.breakEnable)add(extra,'breakPolarity','Break Polarity','设置刹车信号有效电平。',polarity)
    }
    add(extra,'deadTime','Dead Time','死区发生器编码值，范围为 0 到 255。',[],255)
    add(extra,'automaticOutput','Automatic Output','允许更新事件自动恢复主输出。',enabled)
  }
  for(let n=1;n<=count;n++){
    if(!has('CH'+n))continue
    const prefix='ch'+n, fields=[], mode=p[prefix+'Mode']
    const locked=encoder&&n<=2, paired=n<=2&&p['ch'+(3-n)+'Mode']==='pwmi'
    const field=(k,...args)=>add(fields,prefix+k,...args)
    if(locked||paired)fields.push({helpId:prefix,label:'Mode',value:paired?'PWM Input · Indirect TI':'Encoder Input',hint:paired?'此通道由配对的 PWM 输入控制。':'请先在时基中关闭编码器模式。'})
    else field('Mode','Mode','设置通道用途，自动分配对应引脚。',opts({disable:'Disable',output:'Output Compare',pwm:'PWM Generation',input:'Input Capture',...(pair&&n<=2?{pwmi:'PWM Input'}:{})}))
    if(!paired&&(locked||mode==='input'||mode==='pwmi')){
      if(!locked){
        field('InputPrescaler','Input Capture Prescaler','设置每几次有效边沿捕获一次。',div)
        if(mode==='input')field('InputSelection','Input Capture Selection','直接使用本通道，间接使用配对通道，或从内部触发信号捕获。',opts(has('CH'+(n%2?n+1:n-1))?inputs:{direct:'Direct TI',trc:'TRC'}))
      }
      field('InputFilter','Input Filter','设置捕获输入数字滤波等级。',[],15)
      field('Polarity','Polarity','选择捕获边沿。',opts({high:'Rising Edge',low:'Falling Edge'}))
    }else if(['pwm','output'].includes(mode)){
      field('Compare','Output Compare Mode','选择比较匹配时的输出动作。',output)
      field('Pulse','Pulse','比较寄存器的值，单位为计数时钟周期。',[],max)
      field('Preload','Preload','在更新事件发生时装载新的比较值。',enabled)
      field('FastMode','Fast Mode','缩短触发输入到输出响应的时间。',enabled)
      field('Polarity','Polarity','设置输出有效电平。',polarity)
      if(advanced)field('IdleState','Idle State','设置主输出空闲电平。',idle)
      if(advanced&&has('CH'+n+'N')){
        field('Complementary','Complementary Output','启用互补输出并分配对应引脚。',enabled)
        if(p[prefix+'Complementary']){
          field('PolarityN','Complementary Polarity','设置互补输出的有效电平。',polarity)
          field('IdleStateN','Complementary Idle State','设置互补输出的空闲电平。',idle)
        }
      }
    }
    channels.push({n,fields})
  }
  return {kind,base,trigger,extra,channels}
}

// Coupled inputs are a single transaction so pin conflicts roll back the entire edit.
export function timerChange(state,{instance,key,value}){
  const port=state.peripherals.find(p=>p.instance===instance&&p.active&&/^TIM\d+$/.test(instance))
  if(!port)throw Error('请先启用定时器')
  const m=timerModel(state,port)
  const item=[...m.base,...m.trigger,...m.extra,...m.channels.flatMap(c=>c.fields)].find(f=>f.key&&f.key===key)
  if(!item)throw Error('当前模式不支持该选项')
  if(item.options.length){
    const picked=item.options.find(o=>o.text===value)
    if(!picked)throw Error('当前定时器不支持该选项')
    value=picked.value
  }else if(!Number.isSafeInteger(value)||value<0||value>item.max)throw Error(item.label+' 范围 0 – '+item.max)
  const p={...DEFAULTS,...port.params},params={[key]:value}
  if(key==='encoderMode'){
    if(value==='disable')Object.assign(params,{ch1Mode:'disable',ch2Mode:'disable'})
    else Object.assign(params,{ch1Mode:'input',ch2Mode:'input',ch1InputSelection:'direct',ch2InputSelection:'direct',
      ch1Complementary:false,ch2Complementary:false,slaveMode:'disable',triggerSource:'disable',clockSource:'internal',counterMode:'up'})
  }
  if(key==='clockSource'&&value==='itr')Object.assign(params,{slaveMode:'disable',triggerSource:'itr0'})
  if(key==='clockSource'&&p.clockSource==='itr'&&value!=='itr')params.triggerSource='disable'
  if(key==='slaveMode'&&value!=='disable'&&p.triggerSource==='disable')params.triggerSource='itr0'
  const ch=/^ch([1-4])Mode$/.exec(key)
  if(ch){
    const n=Number(ch[1]),prefix='ch'+n
    if(!['output','pwm'].includes(value))params[prefix+'Complementary']=false
    if(['input','pwmi'].includes(value))params[prefix+'InputSelection']='direct'
    if(value==='pwmi'){
      const other='ch'+(3-n)
      params[other+'Mode']='input'
      params[other+'InputSelection']='indirect'
      params[other+'Complementary']=false
      Object.assign(params,{clockSource:'internal',triggerSource:n===1?'ti1fp1':'ti2fp2',slaveMode:'reset'})
    }else if(p[key]==='pwmi'){
      params['ch'+(3-n)+'Mode']='disable'
      Object.assign(params,{slaveMode:'disable',triggerSource:'disable'})
    }
    if(['output','pwm'].includes(value)){
      params[prefix+'Preload']=p[prefix+'Preload']
      params[prefix+'Compare']=p[prefix+'Compare']
    }
  }
  return {instance,mode:'Enabled',params}
}
