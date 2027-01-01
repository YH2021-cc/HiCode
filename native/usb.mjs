import {usbSettingsView} from '../app/renderer/src/components/F1UsbSettings'
import {usbHelpView} from '../app/renderer/src/components/UsbHelp'

function text(node){
  if(Array.isArray(node))return node.map(text).join('')
  if(node?.props)return text(node.props.children)
  return node==null||typeof node==='boolean'?'':String(node)
}
export function usbPages(state){
  const result={}
  for(const p of state.peripherals){
    if(!/^USB(_OTG_(FS|HS))?$/.test(p.instance)||!p.active)continue
    const id=p.instance,params=state.objectConfigs[id]?.params??{}
    const f0=state.project.family==='STM32F0',f4=state.project.family==='STM32F4'
    const otg=id!=='USB',role=params.usbRole??'device'
    const pages=[],handlers=new Map()
    let patch
    const props={id,params,f0,f4,pins:state.pins,hz:state.clock.usbHz,busy:false,save:v=>{patch=v}}
    function collect(label,root){
      const rows=[]
      function walk(node){
        if(Array.isArray(node))return node.forEach(walk)
        if(!node?.props)return
        const {type,props:a}=node,c=a.children
        if(a.className==='uart-tabs'||type==='button'||type==='progress')return
        if(a.className==='usb-facts'){
          rows.push({facts:c.map(x=>x.props.children.map(text))})
        }else if(a.className==='usb-line'){
          const [name,field]=c,b=field.props
          const row={label:text(name.props.children[0]),tip:name.props['data-tip'],value:text(field),bad:b.className==='usb-bad'}
          if(b.options){
            row.value=b.options.find(x=>x.value===b.value)?.label??b.value
            if(!b.disabled){
              row.values=b.options.map(x=>x.label)
              row.key=label+'/'+row.label
              handlers.set(row.key,value=>{
                const option=b.options.find(x=>x.label===value)
                if(option)b.onChange(option.value)
              })
            }
          }else if(field.type==='input'){
            row.value=b.type==='number'?Number(b.defaultValue):b.defaultValue
            row.key=label+'/'+row.label
            handlers.set(row.key,value=>{
              if(typeof value==='number'&&(!Number.isInteger(value)||value<b.min||value>b.max))return
              if(typeof value==='string'&&value.length>b.maxLength)return
              b.onBlur({currentTarget:{value:String(value)}})
              if(!patch&&String(value)===b.defaultValue)patch={}
            })
          }
          rows.push(row)
        }else if(type==='tr')rows.push({cells:c.filter(Boolean).map(text)})
        else if(a.code)rows.push({code:a.code})
        else if(['h3','h4','summary'].includes(type))rows.push({title:text(c)})
        else if(['small','strong','b','p','span'].includes(type))rows.push({body:text(c)})
        else walk(c)
      }
      walk(root)
      if(rows.length)pages.push({label,rows})
    }
    const render=(page,label)=>collect(label,usbSettingsView({...props,page},label,()=>{},'Help'))
    render('hardware','Parameter Settings')
    if(!f0){
      handlers.set('stack',value=>{if(['Enabled','Disabled'].includes(value))patch={stackEnabled:value==='Enabled'}})

    }
    if(f0)render('USB_DEVICE','Device Descriptor')
    else if(params.stackEnabled!==false){
      if(role!=='host')for(const tab of ['Class Parameters','Device Descriptor','Configuration Descriptor',otg?'FIFO Settings':'Endpoint Settings']){
        if(tab==='Configuration Descriptor'&&otg&&!f4)continue
        render('USB_DEVICE',tab)
      }
      if(otg&&role!=='device')render('USB_HOST','Host Class')
    }
    for(const host of otg?[false,true]:[false])
      collect(otg?(host?'主机使用帮助':'设备使用帮助'):'使用帮助',usbHelpView({...props,page:'hardware'},host,()=>{},'Sample'))
    result[id]={pages,change(key,value){
      patch=null
      handlers.get(key)?.(value)
      return patch?{...params,...patch}:null
    }}
  }
  return result
}
