import {MIDDLEWARE_CATALOG} from '../app/shared/middleware'
import {lvglDefaultValue,lvglValueEquals,isStrippedLvglMacro,renderLvglConf} from '../app/shared/lvgl'
import {LVGL_PAGES,LVGL_PROPS,LVGL_TEMPLATES,LVGL_VERSIONS} from '../app/renderer/src/lvgl/catalog'
import {dependencyReason,hardwareReason,unitOf} from '../app/renderer/src/lvgl/meta'
import {TIPS,INCLUDE_DEFAULTS,INCLUDE_TIPS,TABLE_DEFS,cmsisPriorityTips,heapUsage,defaultRow} from '../app/renderer/src/components/freeRtosModel'
import {options} from './rtos-options.mjs'

function versions(id,installed){
 return id==='LVGL'?LVGL_VERSIONS.filter(v=>installed['lvgl-'+v.slice(1)]):
 MIDDLEWARE_CATALOG.filter(e=>e.category==='FreeRTOS'&&installed[e.id]).map(e=>e.version)
}
function versionChange(config,id,version){
 if(id==='LVGL'&&config.version!==version){
   const valid=new Set(LVGL_PROPS[version].map(p=>p.n))
   config.options=Object.fromEntries(Object.entries(config.options??{}).filter(([k])=>valid.has(k)))
   config.dirs=[]
 }
 config.version=version
}
export function toggle(state,id,enabled,installed){
 const name=id.toLowerCase()
 const config=structuredClone(state.project.middlewareConfig[name])
 if(enabled){
   const list=versions(id,installed)
   if(!list.length)throw Error('请先在包管理器安装 '+id)
   if(!list.includes(config.version))versionChange(config,id,list.at(-1))
   if(id==='FreeRTOS'){
     if(state.project.family==='STM32F0')config.cmsisV2=false
     if(!config.tasks.some(t=>String(t['Task Name']).toLowerCase()==='defaulttask'))
       config.tasks.unshift({...defaultRow(config,'tasks',0),'Task Name':'defaultTask','Entry Function':'StartDefaultTask'})
   }
 }
 config.enabled=enabled
 return {[name]:config}
}
export function editor(state,id,installed,dirs=[]){
 const name=id.toLowerCase(),config=state.project.middlewareConfig[name]
 const pages=[],setters=new Map()
 let rows
 function page(label){rows=[];pages.push({label,rows})}
 function field(key,label,value,values,tip,apply){
   const flag=typeof value==='boolean'
   if(flag){values=['Disabled','Enabled'];value=values[Number(value)]}
   rows.push({key,label,value,values,tip})
   setters.set(key,(c,next)=>{
     if(values?.length&&!values.includes(next))throw Error('选项不可用')
     if(typeof next!==typeof value||String(next).match(/[\r\n]/))throw Error('无效的参数值')
     apply(c,flag?next==='Enabled':next)
   })
 }
 function button(key,label,apply){
   rows.push({key,button:label})
   setters.set(key,apply)
 }
 page(id==='LVGL'?'LVGL':'Config parameters')
 const list=versions(id,installed)
 if(list.length)field('version','Version',config.version,list,'已安装版本',(c,v)=>versionChange(c,id,v))
 else rows.push({body:'未安装对应的软件包，请在包管理器安装。'})
 if(id==='LVGL'){
   const props=LVGL_PROPS[config.version]??[]
   const defaults=Object.fromEntries(props.map(p=>[p.n,lvglDefaultValue(p)]))
   const current={...defaults,...config.options}
   rows.push({label:'Modified',value:Object.keys(config.options).length})
   for(const group of LVGL_PAGES){
     const items=props.filter(p=>p.p===group.id&&!isStrippedLvglMacro(p.n))
     if(!items.length)continue
     if(group.id==='basic')pages[0].label=group.name
     else page(group.name)
     let section
     for(const p of items){
       if(section!==p.c){section=p.c;rows.push({title:section})}
       const reason=hardwareReason(p,state.project.family)||dependencyReason(p,current)
       const tip=[p.tip,unitOf(p.n),reason].filter(Boolean).join(' · ')
       if(reason)rows.push({label:p.n,value:current[p.n],tip})
       else field(p.n,p.n,current[p.n],p.o,tip,(c,v)=>{
         if(p.n==='LV_MEM_SIZE'&&(!Number.isSafeInteger(v)||v<=0||v>0xffffffff))throw Error('LVGL 内存池大小必须是正整数字节数')
         if(lvglValueEquals(v,defaults[p.n]))delete c.options[p.n]
         else c.options[p.n]=v
       })
     }
   }
   if(dirs.length){
     page('Source Directories')
     const selected=new Set(config.dirs)
     const size=dirs.reduce((sum,d)=>sum+(d.required||selected.has(d.path)?d.sizeBytes:0),0)
     rows.push({title:'Selected · '+(size/1048576).toFixed(2)+' MiB'})
     for(const d of dirs){
       if(d.required)rows.push({label:d.path,value:'Required',tip:d.desc})
       else field('dir/'+d.path,d.path,selected.has(d.path),null,d.desc,(c,v)=>{
         const next=new Set(c.dirs)
         if(v)next.add(d.path)
         else next.delete(d.path)
         c.dirs=[...next]
       })
     }
   }
   const template=LVGL_TEMPLATES[config.version]
   if(template){page('lv_conf.h');rows.push({code:renderLvglConf(template,config.options),caption:'lv_conf.h'})}
 }else{
   field('tickSource','Tick Source',config.tickSource??'systick',['systick',...state.peripherals.map(p=>p.instance).filter(x=>/^TIM\d+$/.test(x))],TIPS['Tick Source'],(c,v)=>c.tickSource=v)
   if(state.project.family==='STM32F0')rows.push({label:'FreeRTOS API',value:'FreeRTOS native'})
   else field('cmsisV2','FreeRTOS API',config.cmsisV2?'CMSIS-RTOS v2':'FreeRTOS native',
     ['CMSIS-RTOS v2','FreeRTOS native'],'选择 CMSIS 封装或直接使用内核 API。切换时保留任务和同步对象。',(c,v)=>c.cmsisV2=v==='CMSIS-RTOS v2')
   rows.push({title:'Kernel Settings'})
   const ranges={heapSize:[64,4194304],tickRate:[1,1000000],maxPriorities:[1,56],maxTaskNameLen:[1,255],minimalStackSize:[16,65535],queueRegistrySize:[0,255]}
   const labels={heapSize:'TOTAL_HEAP_SIZE',tickRate:'TICK_RATE_HZ'}
   for(const k of [...Object.keys(ranges),...Object.keys(config).filter(k=>typeof config[k]==='boolean'&&!['enabled','cmsisV2','checkStackOverflow'].includes(k))]){
     const label=labels[k]??k.replace(/[A-Z]/g,m=>'_'+m).toUpperCase()
     field(k,label,config[k],null,TIPS[label],(c,v)=>{
       if(ranges[k]&&(!Number.isInteger(v)||v<ranges[k][0]||v>ranges[k][1]))throw Error(label+' 范围 '+ranges[k].join(' – '))
       c[k]=v
     })
   }
   page('Advanced settings')
   for(const [label,k,d,values] of options(config)){
     const value=String(config.options[k]??d)
     field(k,label,value,[...new Set([...values,value])],TIPS[label],(c,v)=>c.options[k]=v)
   }
   page('Include parameters')
   for(const [k,d] of Object.entries(INCLUDE_DEFAULTS))
     field(k,k,config.includeParams[k]??d,null,INCLUDE_TIPS[k],(c,v)=>c.includeParams[k]=v)
   page('Heap Usage')
   const h=heapUsage(config)
   rows.push({facts:[['Available',h.heapAvailable+' B'],['Estimated usage',h.heapUsed+' B'],['Total',config.heapSize+' B']]})
   for(const k of ['task','queue','timer','mutex','event'])rows.push({label:k.toUpperCase(),value:h[k+'HeapTotal']+' B'})
   rows.push({title:'FreeRTOS tasks'},...h.taskHeapRows.map(t=>({label:t.name,value:t.bytes+' B'})),{body:'堆使用为静态估算，实际占用以运行时统计为准。'})
   const choices={'Item Size':['uint8_t','uint16_t','uint32_t'],Allocation:['Static','Dynamic'],Priority:Object.keys(cmsisPriorityTips).slice(1),Type:['osTimerPeriodic','osTimerOnce'],'Initial State':['Available','Depleted'],State:['Released','Acquired']}
   for(const [k,def] of Object.entries({...TABLE_DEFS,userConstants:{title:'User Constants',columns:['name','value']}})){
     page(def.title)
     button(k+'-add','+ Add',(c)=>{
       let i=c[k].length,row
       do{row=k==='userConstants'?{name:'CONST_'+i,value:'0'}:defaultRow(c,k,i);i++}
       while(c[k].some(x=>x[def.columns[0]]===row[def.columns[0]]))
       c[k].push(row)
     })
     config[k].forEach((entry,i)=>{
       const fixed=k==='tasks'&&entry['Task Name']==='defaultTask'
       rows.push({title:entry[def.columns[0]]||def.title})
       for(const col of def.columns){
         if(fixed&&col==='Task Name')continue
         if(entry.Allocation!=='Static'&&['Buffer Name','Control Block Name'].includes(col))continue
         field(k+'/'+i+'/'+col,col,String(entry[col]??''),choices[col],null,(c,v)=>{
           if(col===def.columns[0]&&(!/^[A-Za-z_]\w*$/.test(v)||c[k].some((t,j)=>i!==j&&t[col]===v)))throw Error('请使用不重复的 C 标识符')
           if(['Stack Size (Words)','Queue Size','Period','Max Count','Initial Count'].includes(col)&&(!/^\d+$/.test(v)||Number(v)<(col==='Initial Count'?0:1)))throw Error('请输入有效的计数值')
           if(k==='countingSemaphores'){
             const next={...c[k][i],[col]:v}
             if(Number(next['Initial Count'])>Number(next['Max Count']))throw Error('初始计数不能超过最大计数')
           }
           c[k][i][col]=v
         })
       }
       if(!fixed)button(k+'-remove-'+i,'Remove '+entry[def.columns[0]],c=>c[k].splice(i,1))
     })
   }
 }
 return {pages,change(key,value){
   const apply=setters.get(key)
   if(!apply)throw Error('当前参数不可编辑')
   const next=structuredClone(config)
   apply(next,value)
   return {[name]:next}
 }}
}
