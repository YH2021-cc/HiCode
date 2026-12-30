import assert from 'node:assert/strict'

// Drive the same RPCs used by GPUI. Each branch must leave its pins free for the next test.
export async function auditMemory(call,state,counts) {
  const chip=state.project.deviceId
  const preview=async name=>{
    const gen=await call('preview-files')
    assert.ok(gen.ok,gen.error)
    const src=gen.files.find(f=>f.path.endsWith('/stl_'+name+'.c'))?.content
    assert.ok(src&&!src.includes('HAL_'),chip+' '+name)
    return src
  }
  const checkFields=model=>{
    const fields=model.groups.flatMap(g=>g.fields)
    assert.equal(new Set(fields.map(f=>f.helpId)).size,fields.length)
    for(const f of fields)assert.ok(f.label&&f.hint&&f.value!=null&&(!f.options.length||f.options.some(x=>x.text===f.value)),f.label)
  }
  for(const p of state.peripherals.filter(p=>/^(DCMI|FMC|FSMC)$/.test(p.instance))){
    const instance=p.instance
    const port=s=>s.peripherals.find(x=>x.instance===instance)
    const toggle=mode=>call('set-peripheral',{instance,mode})
    const edit=(key,value)=>call('memory-change',{instance,key,value})
    const increment=k=>counts[k]=(counts[k]??0)+1
    assert.equal(p.active,false)
    let a=await toggle('Enabled')
    let v=port(a)
    assert.ok(v.active&&v.pins.length>0)
    await assert.rejects(call('assign',{pin:v.pins[0],signal:null}),/冲突/)
    if(instance==='DCMI'){
      const change=(key,value)=>edit('DCMI/'+key,value)
      a=await change('Frame Start Code','0xAB')
      assert.equal(a.objectConfigs.DCMI.params.frameStartCode,171)
      const embedded=await preview('dcmi')
      assert.doesNotMatch(embedded,/stm32f4xx_dma\.h|DMA_InitTypeDef/)
      assert.match(embedded,/FrameStartCode = 171U/)
      assert.doesNotMatch(embedded,/void DCMI_IRQHandler/)
      const modes=v.camera.groups[0].fields[0].options
      for(const opt of modes){
        a=await change('Mode',opt.text)
        v=port(a)
        checkFields(v.camera)
        assert.deepEqual(a.pins.map(p=>p.signal).filter(x=>x?.startsWith('DCMI_')).sort(),[...v.camera.signals].sort())
        assert.equal(v.camera.metrics.length,4)
        assert.equal(v.camera.signals.length,Number(opt.text.split(' ')[1])+(opt.text.includes('External')?3:1))
        increment('modes')
      }
      if(modes.length>1)await change('JPEG Mode','Enabled')
      for(const slot of [1,7]){
        const dma=[{request:'DCMI',stream:'DMA2 Stream'+slot,channel:1,direction:'p2m',priority:'high',memDataWidth:'word',periphDataWidth:'word',memInc:true}]
        await call('set-peripheral-config',{instance,patch:{dma}})
        for(const irq of ['DCMI_IRQn','DMA2_Stream'+slot+'_IRQn'])await call('nvic-change',{irq,key:'enabled',value:true})
        const src=await preview('dcmi')
        assert.match(src,/void DCMI_IRQHandler/)
        assert.ok(src.includes('void DMA2_Stream'+slot+'_IRQHandler'))
        assert.ok(src.indexOf('DMA_Cmd(')>0&&src.indexOf('DMA_Cmd(')<src.indexOf('DCMI_CaptureCmd('))
        if(modes.length>1)assert.match(src,/DCMI_JPEGCmd/)
        increment('dma')
      }
      a=await change('Mode',modes[0].text)
      assert.equal(a.objectConfigs.DCMI.params.jpeg,false)
      assert.equal(port(a).pins.length,9)
      const reopen=await call('open-recent',{path:a.project.path})
      assert.equal(reopen.objectConfigs.DCMI.params.frameStartCode,171)
    } else {
      const nor=v.memory[0]
      assert.ok(nor.enabled)
      assert.equal(nor.groups[0].fields.find(f=>f.label==='Write operation').value,'Enabled')
      const first=await preview('fsmc')
      assert.ok(first.includes(instance+'_WriteOperation_Enable'))
      if(v.memory.some(b=>b.id==='FSMC_NAND2')){
        await assert.rejects(edit('FSMC_NAND2/NAND2 Bank','Enabled'),/冲突/)
      }
      a=await edit(nor.id+'/Extended mode','Enabled')
      assert.equal(port(a).memory[0].groups.length,3)
      checkFields(port(a).memory[0])
      for(const type of ['SRAM','PSRAM','NOR Flash','LCD Interface']){
        a=await edit(nor.id+'/Memory type',type)
        checkFields(port(a).memory[0])
      }
      await toggle(null)
      for(const b of v.memory){
        a=await edit(b.bank.key,'Enabled')
        const current=port(a).memory.find(x=>x.id===b.id)
        assert.equal(current.enabled,true)
        assert.ok(port(a).pins.length>0)
        checkFields(current)
        const src=await preview('fsmc')
        assert.ok(src.includes('STL_'+b.id+'_Init(void)'),chip+' '+b.id)
        if(b.id.includes('SDRAM'))assert.match(src,/FMC_SDRAMInit\(&init\)/)
        if(b.id.includes('NAND'))assert.ok(src.includes(instance+'_Bank'+b.id.at(-1)+'_NAND'))
        const off=port(await edit(b.bank.key,'Disabled'))
        assert.ok(!off.active&&!off.pins.length)
        increment(b.id)
      }
      if(v.memory.some(b=>b.id==='FSMC_NOR2')){
        await edit(nor.bank.key,'Enabled')
        await edit('FSMC_NOR2/NOR2 Bank','Enabled')
        a=await edit(nor.bank.key,'Disabled')
        assert.ok(port(a).active&&a.pins.some(p=>p.signal===instance+'_D0'))
        assert.equal(port(await call('open-recent',{path:a.project.path})).memory[1].enabled,true)
      }
    }
    v=port(await toggle(null))
    assert.ok(!v.active&&!v.pins.length)
    increment(instance)
  }
}
