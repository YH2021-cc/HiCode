import {specialFields,specialPort} from '../app/shared/specialFields.ts'
import {oscillatorRoute,debugRoute} from '../app/shared/systemPins.ts'
import {limits} from '../src/core/routes.ts'
import F0Rcc from '../app/renderer/src/components/F0Rcc.tsx'
import {f1RccView} from '../app/renderer/src/components/F1Rcc.tsx'
import F4Rcc from '../app/renderer/src/components/F4Rcc.tsx'
import SysTickConfig from '../app/renderer/src/components/SysTickConfig.tsx'

export function initialPins(state){
  const entries=[...oscillatorRoute(state,state.rcc),...debugRoute(state,state.sys.debug??'swd')??[]]
  return entries.filter(e=>e.signal&&!state.pins.find(p=>p.name===e.pin)?.signal)
}

const nodes=root=>Array.isArray(root)?root.flatMap(nodes):root?.props?[root,...nodes(root.props.children)]:[]
function text(root){
  if(Array.isArray(root))return root.map(text).join('')
  if(root?.props)return root.type==='small'?'':text(root.props.children)
  return ['number','string'].includes(typeof root)?String(root):''
}
const options=map=>Object.entries(map).map(([value,label])=>({value,label}))
const binary=[{value:false,label:'Disabled'},{value:true,label:'Enabled'}]
function field(key,label,value,list=[],attrs={}){
  return {key,label,value:list.find(o=>String(o.value)===String(value))?.label??value,
    options:list.map(o=>({text:o.label})),hint:'根据实际硬件配置 '+label+'。',...attrs}
}
function read(f,edit,list=[]){
  if(!f.key||f.key!==edit.key)throw Error('当前配置项不可用')
  if(list.length){
    const o=list.find(o=>o.label===edit.value)
    if(!o)throw Error('不支持的选项')
    return o.value
  }
  const num=Number(edit.value)
  if(!String(edit.value).trim()||!Number.isFinite(num)||num<f.min||num>f.max||
     !(f.textInput?Number(num.toFixed(3))===num:Number.isInteger(num)))
    throw Error(f.label+' 范围 '+f.min+' – '+f.max)
  return num
}

// Resolve the current form again for each change. Hidden choices and stale fields are never accepted.
function special(state,p,edit){
  const instance=p.instance
  const params=state.objectConfigs[instance]?.params??{}
  const fields=[]
  for(const spec of specialFields(instance,state,params)){
    const list=spec.type==='bool'?binary:spec.values??[]
    const f=field(spec.key,spec.label,params[spec.key]??spec.default,list,{
      min:spec.min,max:spec.max,hint:spec.type==='number'?'取值范围 '+spec.min+' – '+spec.max:'设置 '+instance+' 的 '+spec.label+'。'})
    fields.push(f)
    if(edit?.key===f.key){
      if(!p.active)throw Error('请先启用 '+instance)
      const value=read(f,edit,list)
      const patch={[spec.key]:value}
      if(instance==='CRYP'&&spec.key==='algorithm'&&value!=='aes'&&params.mode==='ctr')patch.mode='cbc'
      return ['set-peripheral',{instance,mode:'Enabled',params:patch}]
    }
  }
  if(edit)throw Error('当前芯片不支持该参数')
  return p.active?fields:fields.map(f=>({...f,key:''}))
}

function rcc(state,edit){
  let patch
  const props={state,onRcc:v=>{patch=v}}
  const family=state.project.family
  const views=family==='STM32F1'?[0,1,2].map(i=>f1RccView(props,i)): [family==='STM32F0'?F0Rcc(props):F4Rcc(props)]
  const pages=views.map((view,index)=>{
    const groups=[{title:'Clock Sources & Outputs',fields:[]}]
    for(const node of nodes(view)){
      const {className,children}=node.props
      if(node.type==='summary'||className==='rcc-strip'){
        groups.push({title:text(node),fields:[],foldable:node.type==='summary'})
      }else if(className==='rcc-pin'){
        const [pin,signal,status]=children.map(text)
        groups.at(-1).fields.push({pin,signal,status,conflict:children[2].props.className==='rcc-conflict'})
      }else if(node.type==='p'){
        groups.at(-1).fields.push({label:'',key:'',value:text(node)})
      }else if(className==='rcc-field'){
        const items=nodes(children)
        const control=items.find(x=>['input','select','output'].includes(x.type))
        const c=control.props
        const label=children.slice(0,-1).map(text).join('').trim()
        const hint=text(items.find(x=>x.type==='small')?.props.children)
        const list=items.filter(x=>x.type==='option'&&!x.props.disabled).map(x=>({value:x.props.value,label:text(x).trim()}))
        const key=groups.length===1?'source/'+label:index+'/'+label
        const f=field(c.disabled||control.type==='output'?'':key,label,c.value??c.defaultValue??text(c.children),list,
          {helpId:key,hint:hint||c.title||'配置复位与时钟控制器的 '+label+'。',min:c.min,max:c.max,textInput:c.step===0.001})
        groups.at(-1).fields.push(f)
        if(edit?.key===key&&!patch){
          const value=read(f,edit,list)
          if(c.onChange)c.onChange({target:{value}})
          else c.onBlur({currentTarget:{checkValidity:()=>true,valueAsNumber:value}})
        }
      }
    }
    return groups
  })
  if(!edit)return pages
  if(!patch)throw Error('当前时钟配置不可用')
  return ['set-rcc',patch]
}

const debugModes={none:'No Debug',swd:'Serial Wire',jtag4:'JTAG (4 pins)',jtag5:'JTAG (5 pins)',trace:'Trace Asynchronous Sw'}
function debug(state,edit){
  const list=options(debugModes).filter(o=>debugRoute(state,o.value))
  const f=field('debug','Debug',state.sys.debug??'swd',list,{hint:'选择调试接口会释放旧引脚并占用新接口需要的引脚。'})
  if(!edit)return [f]
  return ['set-sys',{debug:read(f,edit,list)}]
}

function tick(state,edit){
  const cur=state.sys.systick??{}
  const rt=state.project.middlewareConfig.freertos
  const max=limits(state.project.deviceId,state.nvic.priorityGroup)
  let patch
  if(edit?.key==='enabled'&&typeof edit.value==='boolean')patch={systick:{...cur,enabled:edit.value}}
  const fields=[]
  const view=SysTickConfig({state,busy:false,onSys:v=>{patch=v}})
  for(const node of nodes(view).filter(n=>n.props.className==='watchdog-row')){
    const [title,control]=node.props.children
    const label=text(title)
    const c=control.props
    const toggle=c.role==='switch'
    const list=c.options??(toggle?binary:[])
    const bound=label==='Preemption priority'?max.preempt:label==='Sub priority'?max.sub:c.max
    const f=field(c.disabled||bound===0?'':label,label,c.value??c['aria-checked'],list,
      {toggle,min:c.min,max:bound,hint:toggle?c['aria-label']:label==='Tick frequency'?'系统节拍频率。':'可选范围 0 – '+bound})
    fields.push(f)
    if(edit?.key===label){
      const value=read(f,edit,list)
      if(toggle){if(value!==c['aria-checked'])c.onClick()}
      else if(c.options)c.onChange(value)
      else c.onChange({target:{value}})
    }
  }
  if(!edit)return fields
  if(!patch)throw Error('当前 SysTick 选项不可用')
  if(patch.systick.enabled&&rt.enabled&&rt.tickSource==='systick')throw Error('FreeRTOS 正在使用 SysTick，请先切换系统时基。')
  return ['set-sys',patch]
}

function exti(state,edit){
  const rows=[]
  for(let line=0;line<16;line++){
    const active=state.pins.find(p=>p.index===line&&p.extiMode)
    const pins=state.pins.filter(p=>p.index===line&&p.candidates.includes('GPIO_Input')&&(!p.signal||p.signal==='GPIO_Input'||p===active))
    const current={pin:active?.name??'',mode:active?.extiMode??'disable',edge:active?.extiEdge??'rising'}
    const row=[]
    for(const [key,label,list] of [
      ['pin','GPIO Pin',[{value:'',label:pins.length?'未选择':'无可用引脚'},...pins.map(p=>({value:p.name,label:p.name+' · '+(p.signal||'空闲')}))]],
      ['mode','Mode',options({disable:'Disable',interrupt:'Interrupt',event:'Event'})],
      ['edge','Trigger',options({rising:'Rising edge',falling:'Falling edge',both:'Both edges'})]
    ]){
      const id=line+'/'+key
      const f=field((key==='pin'?pins.length:active)?id:'',label,current[key],list,{compact:true})
      row.push(f)
      if(edit?.key===id){
        const value=read(f,edit,list)
        const next={line,...current,[key]:value}
        if(key==='pin')next.mode=!value?'disable':active?.extiMode??'interrupt'
        return ['set-exti-line',next]
      }
    }
    rows.push(row)
  }
  if(edit)throw Error('无效的 EXTI 选择')
  return rows
}

const handlers={RCC:rcc,Debug:debug,SysTick:tick,EXTI:exti}
export function systemChange(state,edit){
  if(Object.hasOwn(handlers,edit.instance))return handlers[edit.instance](state,edit)
  const p=state.peripherals.find(x=>x.instance===edit.instance)
  if(!p||!specialPort.test(p.instance))throw Error('当前芯片不支持该外设')
  return special(state,p,edit)
}
export function systemPages(state){
  const peripherals=state.peripherals.filter(p=>!['SYS','Debug','SysTick','EXTI'].includes(p.instance))
  for(const [instance,active] of [['Debug',state.sys.debug!=='none'],['SysTick',!!state.sys.systick?.enabled],['EXTI',state.pins.some(p=>p.extiMode)]]){
    peripherals.push({instance,active,kind:'system',modes:[],params:{},dma:[],irqs:[],pins:[]})
  }
  for(const p of peripherals){
    if(specialPort.test(p.instance))p.special=special(state,p)
    if(Object.hasOwn(handlers,p.instance))p.system=handlers[p.instance](state)
  }
  return peripherals
}
