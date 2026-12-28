// Use the same pure views as the renderer. Only serializable fields cross the GPUI bridge.
// Resolve the handler again on edits so a stale control cannot mutate a different bank.
import {fsmcView} from '../app/renderer/src/components/FsmcSection.tsx'
import SdramSection from '../app/renderer/src/components/SdramSection.tsx'
import {dcmiView} from '../app/renderer/src/components/DcmiPanel.tsx'
import {memoryEntries} from '../src/core/memory.ts'
import {cameraSignals} from '../src/core/camera.ts'

function nodes(root) {
  return Array.isArray(root) ? root.flatMap(nodes) : root?.props ? [root,...nodes(root.props.children)] : []
}
function text(root) {
  return Array.isArray(root) ? root.map(text).join('') : root?.props ? text(root.props.children)
    : typeof root==='string'||typeof root==='number' ? String(root) : ''
}

function fields(view,id,edit) {
  const groups=[],metrics=[],messages=[]
  let bank
  for (const node of nodes(view)){
    const {className,children}=node.props
    if(className==='dcmi-metrics'){
      for(const item of children)metrics.push(item.props.children.map(text))
    }
    if(className==='dcmi-info')messages.push(text(children.slice(1)))
    if(className==='dcmi-titlebar')messages.unshift(text(nodes(children).find(x=>x.type==='p')))
    if(className==='adc-group-title'||node.type==='header'){
      groups.push({title:text(node.type==='header'?children[0]:children),detail:node.type==='header'?text(children[1]):'',fields:[]})
    }
    if(!['watchdog-row','bank-state','dcmi-field'].includes(className))continue
    const control=nodes(children).find(x=>x.props.options||['input','select'].includes(x.type))
    if(!control)throw Error('Missing control: '+text(node))
    const c=control.props
    const label=text(children[0])
    const options=c.options??nodes(c.children).filter(x=>x.type==='option').map(x=>({value:x.props.value,label:text(x)}))
    const key=id+'/'+label
    const hint=id==='DCMI'?(c.className==='dcmi-code'?'同步码范围为 0x00 到 0xFF，支持十进制与十六进制。':
      label==='Mode'?'按芯片封装选择同步方式和数据总线位宽，切换时自动更新引脚。':
      label==='Frequency of Frame Capture'?'选择采集每一帧、每两帧或每四帧中的一帧。':
      label==='JPEG Mode'?'外部同步模式下启用 JPEG 数据流。':'选择摄像头输入信号的有效边沿或电平。'):
      className==='bank-state'?'启用或关闭当前存储区，保留其他存储区共用的引脚。':
      groups.at(-1)?.title.includes('timing')?'按外部存储器数据手册设置访问时序。':'按芯片封装和外部存储器接线设置控制参数。'
    const field={label,hint,key:c.disabled?'':key,helpId:key,textInput:c.className==='dcmi-code',
      value:options.find(o=>o.value===c.value)?.label??(options.length?options[0].label:c.value),
      options:options.map(o=>({text:o.label}))}
    if(className==='bank-state')bank=field
    else groups.at(-1).fields.push(field)
    if(edit?.key===key){
      if(c.disabled)throw Error('设置不可用')
      const value=options.length?options.find(o=>o.label===edit.value)?.value:String(edit.value)
      if(value===undefined||(!options.length&&(!value.trim()||!Number.isInteger(Number(value)))))throw Error('无效的参数值')
      c.onChange(c.options?value:{target:{value}})
    }
  }
  return {groups,bank,metrics,messages}
}

function panel(state,p,entry,edit){
  let patch
  const id=entry?.id??'DCMI'
  const props={id,peripheral:p,pins:state.pins,config:state.objectConfigs[id],family:state.project.family,
    onPeripheral(instance,mode,params){patch={instance,mode,params}}}
  const view=!entry?dcmiView(props,'params'):id.startsWith('FSMC_SDRAM')?SdramSection(props):fsmcView(props,'params')
  const model=fields(view,id,edit)
  if(edit){
    if(!patch)throw Error('配置项已改变，请重新选择')
    return patch
  }
  if(entry)return {...entry,...model,enabled:props.config?.mode==='Enabled'}
  return {...model,signals:cameraSignals(p.params)}
}

export function attachMemory(state,p) {
  if(p.instance==='DCMI'&&p.active)p.camera=panel(state,p)
  if(/^F(S)?MC$/.test(p.instance)){
    p.memory=memoryEntries(state.pins,state.project.family).map(e=>panel(state,p,e))
    p.active=p.memory.some(e=>e.enabled)
    p.configurable=p.memory.length>0
  }
}
export function memoryChange(state,edit) {
  const p=state.peripherals.find(p=>p.instance===edit.instance)
  if(p?.instance==='DCMI'&&p.active)return panel(state,p,null,edit)
  const entry=memoryEntries(state.pins,state.project.family).find(e=>edit.key.startsWith(e.id+'/'))
  if(!entry||!/^F(S)?MC$/.test(p?.instance))throw Error('当前芯片不支持该存储区')
  return panel(state,p,entry,edit)
}
