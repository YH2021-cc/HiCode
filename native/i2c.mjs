import {I2C_MODES, i2cParams, i2cTiming, f0I2cClock, legacyI2cClock} from '../src/core/i2c.ts'

const toggle = [[false, 'Disabled'], [true, 'Enabled']]

export function i2cModel(state, port) {
  const {family} = state.project
  const f0 = family === 'STM32F0'
  const p = i2cParams(port.params)
  const alert = state.pins.some(pin => pin.candidates.includes(port.instance + '_SMBA'))
  const mode = [], basic = [], advanced = []
  const model = {mode, basic, advanced}
  function select(group, key, label, hint, choices = toggle) {
    const options = choices.map(([value, text]) => ({value, text}))
    const value = options.find(o => o.value === p[key])?.text ?? String(p[key])
    group.push({key, label, hint, value, options})
  }
  function number(group, key, label, hint, max, min = 0) {
    group.push({key, label, hint, min, max, value: Number(p[key]), options: []})
  }
  const modes = I2C_MODES.filter(o => o.value === 'i2c' || (!f0 && (o.value !== 'smbus-alert' || alert)))
  select(mode, 'mode', 'Mode', '选择 I²C 或 SMBus。报警模式额外占用 SMBA 引脚。', modes.map(o => [o.value, o.label]))
  const primary = () => number(basic, 'ownAddress1', 'Primary Slave Address',
    '输入未左移的十进制从机地址。生成时自动处理 7 位地址的读写位。', p.addressingMode === '10' && p.mode === 'i2c' ? 1023 : 127)
  if (p.mode.startsWith('smbus')) {
    mode.push({label: 'Role', value: p.mode === 'smbus-alert' ? 'SMBus Host' : 'SMBus Device', hint: '由当前 SMBus 模式决定。'})
    basic.push({label: 'Address Length', value: '7-bit', hint: 'SMBus 使用 7 位地址。'})
    primary()
    advanced.push({label: 'Clock Speed', value: '100 kHz', hint: 'SMBus 按标准速率初始化。'})
    select(advanced, 'packetErrorCheck', 'Packet Error Checking (PEC)', '硬件计算校验码，发送时由应用程序在最后一个字节请求发送校验码。')
    return model
  }
  const standard = p.speedMode === 'standard'
  select(mode, 'speedMode', 'I2C Speed Mode', '标准模式最高 100 kHz，快速模式最高 400 kHz。', [['standard','Standard Mode'], ['fast','Fast Mode']])
  number(mode, 'clockSpeed', 'I2C Clock Speed (Hz)', '目标串行时钟频率，单位为 Hz。', standard ? 100000 : 400000, 10000)
  if (f0) {
    number(mode,'riseNs','Rise Time (ns)','总线上升时间，用于计算 TIMINGR。',1000)
    number(mode,'fallNs','Fall Time (ns)','总线下降时间，用于计算 TIMINGR。',300)
    const hz = f0I2cClock(port.instance, state.clockOverrides?.i2c1Source, state.clock.sysclk, state.clock.pclk1)
    try {
      mode.push({label:'Timing Register', value:i2cTiming(hz, p.clockSpeed, p), hint:'按当前时钟、升降时间和滤波器计算。输入时钟为 '+hz/1e6+' MHz。'})
    } catch (error) {
      mode.push({label:'Timing Register', value:'Invalid timing', bad:true, hint:error.message})
    }
  } else {
    if (!standard && p.clockSpeed > 100000)
      select(mode,'dutyCycle','Fast Mode Duty Cycle','快速模式下时钟低电平与高电平的时间比。',[['2','2'],['16','16 / 9']])
    const {actual} = legacyI2cClock(state.clock.pclk1, p.clockSpeed, p.dutyCycle)
    mode.push({label:'Calculated Clock Speed', value:Number((actual / 1e3).toFixed(3))+' kHz',
      hint:'APB1 为 '+state.clock.pclk1/1e6+' MHz。按标准库整数分频取不超过目标值的最高可用速率。'})
  }
  select(basic,'addressingMode','Primary Address Length','主地址支持 7 位或 10 位。',[['7','7-bit'],['10','10-bit']])
  primary()
  select(basic,'dualAddress','Dual Address Acknowledged','允许设备响应第二个 7 位从机地址。')
  if (p.dualAddress) number(basic,'ownAddress2','Secondary Slave Address','输入未左移的 7 位地址。',127)
  select(basic,'generalCall','General Call Address Detection','允许响应通用调用地址 0x00。')
  select(basic,'noStretch','Clock No Stretch Mode','开启后，从机不再拉低 SCL 等待数据。')
  select(advanced,'ack','Acknowledge Enable','允许接收数据时自动应答。')
  if (family !== 'STM32F1') {
    select(advanced,'analogFilter','Analog Filter','启用模拟滤波器来抑制短脉冲干扰。')
    number(advanced,'digitalFilter','Digital Filter','数字滤波器长度，0 表示关闭，最大 15 个时钟周期。',15)
  }
  return model
}

export function i2cChange(state, {instance, key, value}) {
  const port = state.peripherals.find(p => p.instance === instance && p.active && p.kind === 'i2c')
  if (!port) throw Error('请先启用 I2C')
  const field = Object.values(i2cModel(state, port)).flat().find(f => f.key && f.key === key)
  if (!field) throw Error('当前模式不支持该选项')
  if (field.options.length) {
    const option = field.options.find(o => o.text === value)
    if (!option) throw Error('当前型号不支持该选项')
    value = option.value
  } else if (!Number.isSafeInteger(value) || value < field.min || value > field.max) {
    throw Error(field.label+' 范围 '+field.min+' – '+field.max)
  }
  const p = i2cParams(port.params)
  const params = {[key]:value}
  if (key === 'speedMode' && value === 'standard' && p.clockSpeed > 100000) params.clockSpeed = 100000
  if ((key === 'addressingMode' && value === '7' || key === 'mode' && value !== 'i2c') && p.ownAddress1 > 127)
    throw Error('当前主地址超过 7 位范围，请先将地址改为 0 至 127。')
  return {instance, mode:'Enabled', params}
}
