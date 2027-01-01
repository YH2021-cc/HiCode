// GPUI consumes the original diagram's geometry, not a browser screenshot.
import {clockCanvas, mhz, row} from '../app/renderer/src/components/ClockDiagram.tsx'
export {mhz,row}
export const Frequency='Frequency'
export function useClockDiagram({state,onClock},patch,cl,height=1086){
  const drawing=clockCanvas(state,patch,cl,height)
  return {...drawing,lock:0,setTarget:()=>{},commit:onClock,setMsg(message){if(message)throw Error(message)},
    render:()=>({canvas:drawing.canvas,height})}
}
function text(node){
  if(node==null||typeof node==='boolean')return ''
  if(Array.isArray(node))return node.map(text).join('')
  if(node.type==='br')return '\n'
  if(typeof node==='object')return text(node.props.children)
  return String(node)
}
export default function Scene({canvas,height},scene){
  const [svg,labels,controls]=canvas(1).props.children
  scene.height=height
  scene.labels=labels.flatMap(({props:p})=>text(p.children).split('\n').map((line,i)=>({
    ...p.style,top:p.style.top+16*i,text:line,off:p.className==='off',mux:p.className==='f4-mux-title'
  })))
  scene.controls=controls.map(({type,props:p},i)=>{
    const item={...p.style,disabled:!!p.disabled,kind:type,off:p.className==='off',bad:p.className==='conflict'}
    if(type==='output')item.text=text(p.children)
    else if(type==='select'){
      item.name=p['aria-label']
      const options=[p.children].flat(Infinity).filter(Boolean)
      item.values=options.map(o=>text(o.props.children))
      item.text=item.values.find((_,j)=>String(options[j].props.value)===String(p.value))??String(p.value)
      if(!p.disabled)scene.callbacks.set(i,v=>{
        const option=options.find(o=>text(o.props.children)===v)
        if(option)p.onChange({target:{value:String(option.props.value)}})
      })
    }else if(type==='input'){
      item.name=p['aria-label']
      item.checked=p.checked
      item.main=p.className==='primary-dot'
      if(!p.disabled)scene.callbacks.set(i,()=>p.onChange())
    }else if(type==='div'){
      const input=p.children.props
      item.name=input.label
      item.text=String(input.value)
      if(input.label==='I2S_CKIN')scene.callbacks.set(i,hz=>input.save(Number(hz)/1e6))
    }else throw Error('Unexpected clock element '+type)
    return item
  })
  return svg
}
