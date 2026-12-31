import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {PackageDrawing} from '../app/renderer/src/components/PackageDrawing.tsx'

// Share the v1 SVG artwork. GPUI owns the hit targets, focus and zoom.
export function drawing(state) {
  const mini=!state
  const {deviceName:device,packageName:pkg,family}=state?.project??{deviceName:'STM32F072CBTx',packageName:'LQFP48',family:'STM32F0'}
  const core=({STM32F0:'Cortex-M0',STM32F1:'Cortex-M3',STM32F4:'Cortex-M4'})[family]
  const map=new Map(state?.pins.map(pin=>[pin.name,pin]))
  const pins=mini?Array.from({length:48},()=>({name:''})):state.packagePins.map(p=>({...p,pin:map.get(p.name)}))
  const svg=renderToStaticMarkup(createElement(PackageDrawing,{mini,nativeShadow:!mini,pins,core,device,pkg}))
  const [,,width,height]=svg.match(/viewBox="([^"]+)"/)[1].split(' ').map(Number)
  const body=svg.slice(svg.indexOf('>')+1,-6)
  return '<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'" viewBox="'+[-width/2,-height/2,width,height].join(' ')+'" font-family="Consolas"><g transform="rotate('+(mini?-16:0)+')">'+body+'</g></svg>'
}
