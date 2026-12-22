import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {SceneContext} from './scene.mjs'
import F0 from '../app/renderer/src/components/F0Clock.tsx'
import F1 from '../app/renderer/src/components/F1Clock.tsx'
import F4 from '../app/renderer/src/components/F4Clock.tsx'

export function layout(state){
  let request
  const data={callbacks:new Map()}
  const props={state,
    onClock:payload=>{request={action:'set-clock',payload}},
    onPeripheral:(instance,mode,params)=>{request={action:'set-peripheral',payload:{instance,mode,params}}},
    onRcc:payload=>{request={action:'set-rcc',payload}}
  }
  const component=({STM32F0:F0,STM32F1:F1,STM32F4:F4})[state.project.family]
  const tree=createElement(SceneContext.Provider,{value:data},createElement(component,props))
  const svg=renderToStaticMarkup(tree).replace('<svg ','<svg xmlns="http://www.w3.org/2000/svg" ')
   .replace(/var\(--wire-(\d)\)/g,(_,i)=>['#cad6e6','#8194ae','#176cdd','#008875'][i])
  const {height,labels,controls,callbacks}=data
  return {model:{height,labels,controls,svg},change(index,value){
    request=null
    callbacks.get(index)?.(value)
    if(!request)throw Error('当前时钟分支不可用，请检查外设或时钟源设置')
    return request
  }}
}
