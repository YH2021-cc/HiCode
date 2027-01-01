// Static scene nodes shared by the SVG writer and the native property readers.
export const Fragment=Symbol('group')
export const jsx=(type,props,key)=>({type,props,key})
export const jsxs=jsx
const escape=value=>String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#x27;')
const kebab=name=>name.replace(/[A-Z]/g,c=>'-'+c.toLowerCase())
const attribute=name=>name==='className'?'class':/^(stroke|fill|font|text|letter|stop|dominant|marker(Start|End|Mid)|clipPath$|pointerEvents)/.test(name)?kebab(name):name
export function svgText(node){
  if(node==null||typeof node==='boolean')return ''
  if(Array.isArray(node))return node.map(svgText).join('')
  if(typeof node!=='object')return escape(node)
  const {type,props}=node
  if(type===Fragment)return svgText(props.children)
  if(typeof type==='function')return svgText(type(props))
  if(!/^[a-zA-Z][a-zA-Z0-9]*$/.test(type))throw Error('Invalid SVG element')
  let out='<'+type
  for(const [name,value] of Object.entries(props)){
    if(name==='children'||name==='ref'||name.startsWith('on')||value==null||(typeof value==='boolean'&&!name.startsWith('data-')))continue
    const text=name==='style'?Object.entries(value).filter(([,v])=>v!=null).map(([k,v])=>kebab(k)+':'+v).join(';'):value
    out+=' '+attribute(name)+'="'+escape(text)+'"'
  }
  return out+'>'+svgText(props.children)+'</'+type+'>'
}
