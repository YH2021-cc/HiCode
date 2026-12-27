import {spiParams,i2sParams,SPI_MODES,SPI_DIVISORS,MODE_LABELS,STANDARD_LABELS,DATA_FORMATS,AUDIO_FREQS,realAudioFreq} from '../src/core/spi.ts'

const toggle=[[false,'Disabled'],[true,'Enabled']]
const polarity=[['low','Low'],['high','High']]
const frequency=hz=>String(hz/1000)+' kHz'

export function spiModel(state,port){
  const {instance}=port
  const family=state.project.family
  const audio=port.kind==='i2s'
  const p=audio?i2sParams(port.params):spiParams(port.params)
  const mode=[],basic=[],advanced=[]
  const select=(group,key,label,hint,choices,current=p[key])=>{
    const options=choices.map(([value,text])=>({value,text}))
    const value=options.find(o=>o.value===current)?.text??String(current)
    group.push({key,label,hint,value,options})
  }
  const number=(group,key,label,hint,min,max)=>group.push({key,label,hint,value:Number(p[key]),min,max,options:[]})
  if(audio){
    select(mode,'i2sMode','Transmission Mode','主机产生时钟，从机使用外部时钟。选择发送或接收方向。',Object.entries(MODE_LABELS))
    select(mode,'standard','Communication Standard','选择声道同步信号与音频数据的对齐方式。',Object.entries(STANDARD_LABELS))
    select(basic,'dataFormat','Data and Frame Format','每个声道的数据位宽与时隙长度。',Object.entries(DATA_FORMATS).map(([v,d])=>[v,d.label]))
    if(!p.slave){
      const custom=p.audioCustom||!AUDIO_FREQS.includes(p.audioFreq)
      select(basic,'frequency','Selected Audio Frequency','可选常用音频采样率或输入自定义频率。',[...AUDIO_FREQS.map(f=>[f,frequency(f)]),['custom','Custom Frequency']],custom?'custom':p.audioFreq)
      if(custom)number(basic,'audioFreq','Custom Frequency (Hz)','输入 8000 至 192000 Hz 的整数采样率。',8000,192000)
      const source=family==='STM32F4'?state.nativeClock?.branches.i2sHz:state.clock[instance.toLowerCase()+'Hz']??state.clock.sysclk
      if(source>0){
        const hz=realAudioFreq(source,p)
        const error=(hz/p.audioFreq-1)*100
        basic.push({label:'Real Audio Frequency',value:hz.toFixed(2)+' Hz',hint:'按标准库分频算法估算，当前音频时钟为 '+source/1e6+' MHz。'},
          {label:'Frequency Error',value:error.toFixed(3)+' %',bad:Math.abs(error)>1,hint:'实际采样率与所选采样率的相对偏差。'})
      }
      if(state.pins.some(pin=>pin.candidates.includes(instance+'_MCK')))
        select(advanced,'mclk','Master Clock Output','输出采样率 256 倍的主时钟并分配 MCK 引脚。',toggle)
    }else basic.push({label:'Audio Frequency',value:'External clock',hint:'由外部主机提供音频时钟。'})
    select(advanced,'cpol','Clock Polarity','串行时钟空闲时的电平。',polarity)
  }else{
    const f0=family==='STM32F0'
    select(mode,'spiMode','Mode','选择主机或从机以及数据传输方向，自动匹配所需引脚。',SPI_MODES.map(o=>[o.value,o.label]))
    if(p.spiMode.startsWith('half-'))select(mode,'oneWireRx','Initial Direction','半双工初始方向，运行中可通过标准库切换。',[[false,'Transmit'],[true,'Receive']])
    select(mode,'nss','NSS','选择软件管理或使用硬件片选引脚。',[['soft','Software'],['hard','Hardware']])
    if(!p.slave&&p.nss==='hard')select(mode,'ssOutput','NSS Output','主机输出片选信号。关闭时片选引脚用作输入。',toggle)
    select(basic,'dataSize','Data Size','每个数据帧的有效位数。',(f0?Array.from({length:13},(_,i)=>i+4):[8,16]).map(n=>[String(n),n+'-bit']))
    select(basic,'cpol','Clock Polarity (CPOL)','串行时钟空闲时的电平。',polarity)
    select(basic,'cpha','Clock Phase (CPHA)','选择在第一个或第二个时钟边沿采样。',[['1edge','1 Edge'],['2edge','2 Edge']])
    const bus=/^SPI[1456]$/.test(instance)?'APB2':'APB1'
    const hz=state.clock[bus==='APB2'?'pclk2':'pclk1']
    if(!p.slave)select(basic,'baudRatePrescaler','Baud Rate Prescaler','设置外设总线时钟的分频系数。',SPI_DIVISORS.map(x=>[x,'/'+x]))
    basic.push({label:'Actual Baud Rate',value:p.slave?'External SCK':Number((hz/Number(p.baudRatePrescaler)/1e6).toFixed(6))+' MBits/s',
      hint:p.slave?'时钟由外部主机提供。':bus+' '+hz/1e6+' MHz ÷ '+p.baudRatePrescaler})
    select(advanced,'firstBit','First Bit','选择高位先传或低位先传。',[['msb','MSB First'],['lsb','LSB First']])
    if(family==='STM32F4')select(advanced,'tiMode','TI Mode','使用 TI 同步串行帧格式。',toggle)
    if(!f0){
      select(advanced,'crc','CRC Calculation','使用硬件计算循环冗余校验码。',toggle)
      if(p.crc)number(advanced,'crcPolynomial','CRC Polynomial','配置 1 至 65535 的校验多项式。',1,65535)
    }
  }
  return {mode,basic,advanced}
}

export function spiChange(state,{instance,key,value}){
  const port=state.peripherals.find(p=>p.instance===instance&&p.active&&['spi','i2s'].includes(p.kind))
  if(!port)throw Error('请先启用 SPI 或 I2S')
  const item=Object.values(spiModel(state,port)).flat().find(f=>f.key&&f.key===key)
  if(!item)throw Error('当前模式不支持该选项')
  if(item.options.length){
    const option=item.options.find(o=>o.text===value)
    if(!option)throw Error('无效的选项')
    value=option.value
  }else if(!Number.isSafeInteger(value)||value<item.min||value>item.max)
    throw Error(item.label+' 范围 '+item.min+' – '+item.max)
  const params=key==='frequency'?(value==='custom'?{audioCustom:true}:{audioCustom:false,audioFreq:value}):{[key]:value}
  if(key==='spiMode'&&value.endsWith('-slave')||key==='nss'&&value==='soft')params.ssOutput=false
  if(key==='i2sMode'&&value.endsWith('-slave'))params.mclk=false
  return {instance,mode:'Enabled',params}
}
