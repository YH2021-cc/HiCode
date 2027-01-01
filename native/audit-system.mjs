import assert from 'node:assert/strict'

// Run in a disposable project, independently of the UI's current page.
export async function auditSystem(call,state,counts){
  const id=state.project.deviceId
  const get=(s,name)=>s.peripherals.find(p=>p.instance===name)
  const edit=(instance,key,value)=>call('system-change',{instance,key,value})
  const count=key=>counts[key]=(counts[key]??0)+1
  for(const pin of state.pins){
    const match=/^P([A-Z])(1[0-5]|[0-9])/.exec(pin.name)
    if(match){assert.equal(pin.port,match[1],pin.name);assert.equal(pin.index,+match[2],pin.name)}
  }
  const pages=get(state,'RCC').system
  assert.equal(pages.length,state.project.family==='STM32F1'?3:1)
  const source=pages[0][0].fields
  assert.ok(source.some(f=>f.label.includes('(HSE)')))
  const css=source.find(f=>f.key.includes('(CSS)'))
  if(css){
    const r=await edit('RCC',css.key,'Enabled')
    assert.equal(r.rcc.css,true)
    await edit('RCC',css.key,css.value)
  }
  if(pages.length===3){
    const voltage='0/VDD voltage (V)'
    const original=pages[0].flatMap(g=>g.fields).find(f=>f.key===voltage).value
    const changed=await edit('RCC',voltage,'2.002')
    assert.equal(changed.rcc.vdd,2.002)
    await assert.rejects(edit('RCC',voltage,'2.0021'))
    await assert.rejects(edit('RCC',voltage,'3.601'))
    await edit('RCC',voltage,original)
    const pins=pages[2][1].fields.filter(f=>f.pin)
    assert.equal(pages[2][1].title,'GPIO Settings · '+pins.length)
    for(const f of pins){
      assert.match(f.signal,/^RCC_/)
      assert.ok(f.status)
      assert.equal(f.conflict,f.status.startsWith('In use'))
    }
    const s=await edit('RCC','0/HSI Calibration Value',17)
    assert.equal(s.rcc.hsiTrim,17)
    await edit('RCC','0/HSI Calibration Value',16)
  }
  count('RCC')
  const debug=mode=>edit('Debug','debug',mode)
  for(const {text} of get(state,'Debug').system[0].options){
    const s=await debug(text)
    const n={'Serial Wire':2,'No Debug':0,'JTAG (4 pins)':4,'JTAG (5 pins)':5,'Trace Asynchronous Sw':3}[text]
    assert.equal(s.pins.filter(p=>/^SYS_(JT|SW|NJ)/.test(p.signal)).length,n,text)
  }
  await debug('No Debug')
  const assign=(pin,signal)=>call('assign',{pin,signal})
  if(state.pins.some(p=>p.name==='PA13'&&p.candidates.includes('GPIO_Output'))){
    await assign('PA13','GPIO_Output')
    await assert.rejects(debug('Serial Wire'),/PA13/)
    const r=await call('set-pin-attrs',{pin:'PA13',patch:{init:'low',otype:'opendrain'}})
    const p=r.pins.find(p=>p.name==='PA13')
    assert.equal(p.signal,'GPIO_Output')
    assert.equal(p.init,'low')
    await assign('PA13',null)
    count('GPIO')
  }
  await debug('Serial Wire')
  count('Debug')
  const tick=(key,value)=>edit('SysTick',key,value)
  await tick('enabled',true)
  await tick('Interrupt','Enabled')
  await tick('Generate Delay Files','Enabled')
  const updated=await tick('Tick frequency','100 Hz (10 ms)')
  assert.equal(updated.sys.systick.freq,100)
  const exti=get(updated,'EXTI').system
  assert.equal(exti.length,16)
  for(const [line,row] of exti.entries()){
    assert.equal(row.length,3)
    for(const option of row[0].options.slice(1)){
      assert.equal(updated.pins.find(p=>p.name===option.text.split(' ')[0])?.index,line)
    }
  }
  const pin=exti[0][0].options.find(o=>o.text.includes('空闲')).text
  await edit('EXTI','0/pin',pin)
  await edit('EXTI','0/edge','Both edges')
  await edit('EXTI','0/mode','Event')
  const alt=exti[0][0].options.find(o=>o.text!==pin&&o.text.includes('空闲'))
  if(alt)await assert.rejects(call('set-exti-line',{line:0,mode:'interrupt',pin:alt.text.split(' ')[0],edge:'rising',fromPin:true}),/EXTI0/)
  const reopened=await call('open-recent',{path:state.project.path})
  const p=reopened.pins.find(p=>p.name===pin.split(' ')[0])
  assert.equal(p.extiLine,0)
  assert.equal(p.extiMode,'event')
  assert.equal(p.extiEdge,'both')
  assert.ok(reopened.sys.systick.interrupt&&reopened.sys.systick.delay)
  const off=await edit('EXTI','0/mode','Disable')
  assert.ok(!off.pins.some(p=>p.extiMode))
  const manual=pin.split(' ')[0]
  await assign(manual,'GPIO_Input')
  const fromPin={pin:manual,line:0,edge:'falling',fromPin:true}
  const interrupt=await call('set-exti-line',{...fromPin,mode:'interrupt'})
  assert.ok(interrupt.nativeVectors.some(r=>r.owners.includes('__exti:'+manual)&&r.enabled))
  const kept=await call('set-exti-line',{...fromPin,mode:'disable'})
  const input=kept.pins.find(p=>p.name===manual)
  assert.ok(input.signal==='GPIO_Input'&&!input.extiMode)
  await assign(manual,null)
  count('EXTI')
  await tick('Tick frequency','1000 Hz (1 ms)')
  await tick('Generate Delay Files','Disabled')
  await tick('Interrupt','Disabled')
  await tick('enabled',false)
  count('SysTick')
  await debug('No Debug')
  const changes={CRYP:['algorithm','Triple DES'],HASH:['hashMode','HMAC'],LTDC:['layer2Enable','Enabled'],
    SAI1:['audioFreq',44100],DMA2D:['mode','Memory to Memory + Blend']}
  for(const {instance} of state.peripherals.filter(p=>/^(CRYP|HASH|LTDC|DMA2D|RNG|SAI1)$/.test(p.instance))){
    const toggle=mode=>call('set-peripheral',{instance,mode})
    const port=get(await toggle('Enabled'),instance)
    assert.ok(port.active)
    assert.equal(port.special.length,({CRYP:5,HASH:3,LTDC:27,DMA2D:19,RNG:0,SAI1:21})[instance])
    for(const f of port.special){
      assert.ok(f.key&&f.label&&f.value!=null,instance+' '+f.label)
      if(f.options.length)assert.ok(f.options.some(o=>o.text===f.value),instance+' '+f.key+' '+f.value)
    }
    if(instance==='HASH')assert.equal(port.special[0].options.length,/STM32F41[57]/.test(id)?2:4)
    if(instance==='CRYP')await edit(instance,'mode','CTR')
    if(changes[instance]){
      const [key,value]=changes[instance]
      await edit(instance,key,value)
      const saved=get(await call('open-recent',{path:state.project.path}),instance)
      assert.equal(saved.special.find(f=>f.key===key).value,value)
      if(instance==='CRYP')assert.equal(saved.params.mode,'cbc')
    }
    if(instance==='DMA2D'){
      for(const [key,value] of Object.entries({outputOffset:16384,clutSize:0,bgClutSize:257,pixels:16384,lines:65536}))
        await assert.rejects(edit(instance,key,value))
      for(const [key,value] of Object.entries({outputOffset:16383,clutEnable:'Enabled',bgClutEnable:'Enabled',
        clutSize:256,bgClutSize:1,fgAlpha:128,bgAlpha:64,pixels:320,lines:480}))await edit(instance,key,value)
      const saved=get(await call('open-recent',{path:state.project.path}),instance)
      assert.equal(saved.params.clutSize,256)
      const preview=await call('preview-files')
      assert.ok(preview.ok,preview.error)
      const code=preview.files.find(f=>f.path.endsWith('/stl_dma2d.c')).content
      for(const token of ['DMA2D_M2M_BLEND','OutputOffset = 16383U','FG_CLUT_SIZE = 255U','BG_CLUT_SIZE = 0U',
        'FGPFC_ALPHA_VALUE = 128U','BGPFC_ALPHA_VALUE = 64U','PixelPerLine = 320U','NumberOfLine = 480U',
        'FGPFC_ALPHA_MODE = COMBINE_ALPHA_VALUE','BGPFC_ALPHA_MODE = COMBINE_ALPHA_VALUE'])assert.ok(code.includes(token),token)
    }
    if(instance==='LTDC'||instance==='SAI1'){
      const pin=port.route.linked[0]
      assert.ok(pin,instance+' GPIO')
      await call('set-pin-attrs',{pin,patch:{speed:'low',pull:'down'}})
      const preview=await call('preview-files')
      const code=preview.files.find(f=>f.content.includes('void STL_'+instance+'_Init(void)')&&f.path.endsWith('.c'))?.content
      assert.ok(code?.includes('GPIO_Speed_2MHz;')&&code.includes('GPIO_PuPd_DOWN;'),instance+' GPIO settings')
    }
    if(instance==='LTDC'){
      await edit(instance,'pixelClockHz',25000000)
      await edit(instance,'layer1Address',0xc0000000)
      await edit(instance,'layer1Alpha',187)
      await edit(instance,'layer1Format','ARGB8888')
      const restored=await call('open-recent',{path:state.project.path})
      const b=restored.nativeClock.branches
      assert.equal(b.lcdHz,25000000)
      assert.equal(get(restored,instance).params.layer1Address,0xc0000000)
      const gen=await call('preview-files')
      assert.ok(gen.ok,gen.error)
      const clock=gen.files.find(f=>f.path.endsWith('/stl_system_config.c')).content
      assert.ok(clock.includes(`RCC_PLLSAIConfig(${b.saiN}U, ${b.saiQ}U, ${b.saiR}U)`))
      assert.ok(clock.includes('RCC_PLLSAIDivR_Div'+b.lcdDiv))
      const layer=gen.files.find(f=>f.path.endsWith('/stl_ltdc.c')).content.split('LTDC_LayerInit(LTDC_Layer1')[0]
      for(const text of ['LTDC_Pixelformat_ARGB8888','LTDC_CFBStartAdress = 3221225472U;',
        'LTDC_ConstantAlpha = 187U;','LTDC_CFBPitch = 3200U;'])assert.ok(layer.includes(text),text)
      await edit(instance,'layer1Format','RGB565')
      for(const [format,bytes] of [['RGB565',2],['RGB888',3],['ARGB8888',4]]){
        await edit(instance,'layer2Format',format)
        const preview=await call('preview-files')
        const code=preview.files.find(f=>f.content.includes('LTDC_CFBPitch = '))?.content
        assert.ok(code?.includes('LTDC_CFBLineLength = '+(800*bytes+3)+'U;'),format)
        assert.ok(code.includes('LTDC_CFBPitch = '+800*bytes+'U;'),format)
      }
    }
    const result=await call('preview-files')
    assert.ok(result.ok,result.error)
    assert.ok(result.files.some(f=>f.content.includes(instance==='SAI1'?'SAI_':instance+'_')),instance+' SPL')
    await toggle(null)
    count(instance)
  }
}
