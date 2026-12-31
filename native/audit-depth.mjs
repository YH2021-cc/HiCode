// Streaming validation for --ui-audit --catalog --deep --dpi.
import assert from 'node:assert/strict'
import {createReadStream} from 'node:fs'
import {writeFile} from 'node:fs/promises'
import {createInterface} from 'node:readline'
import {join} from 'node:path'

const [dir, count='340', seconds='0']=process.argv.slice(2)
const live=process.argv.includes('--live')
const rows=[], problems=[], sizes=new Map()
let c,done=false,elapsed=0,active=0,frames=0,maxGap=0
const mid=v=>v>0&&v<1
function check(ok,what){
  if(!ok) problems.push([c?.id,c?.port,what])
}
function close(){
  if(!c)return
  check(c.expected===c.ports.size,'port count')
  check(c.pending.size===0,[...c.pending].join(','))
  check(c.planned===c.fields,'field count')
  check(c.on===c.off,'unpaired enable')
  for(const k of ['hover','press','switch','pin','chip','code','clock','preview','wires','package','FreeRTOS','LVGL']){
    check(c.seen.has(k),k)
  }
  rows.push([c.round,c.id,c.scale,c.width,c.height,c.ports.size,c.on,c.tabs,c.groups,c.fields,
    c.menus,c.buttons,c.transitions,c.anchors,c.elapsed])
}
for await(const line of createInterface({input:createReadStream(join(dir,'frames.jsonl'))})){
  let f
  try{f=JSON.parse(line)}catch(e){if(live)break;throw e}
  if(f.done){done=true;close();break}
  assert.ok(!f.error,JSON.stringify(f))
  frames++
  maxGap=Math.max(maxGap,f.elapsed-elapsed)
  elapsed=f.elapsed
  active=f.active??elapsed
  if(f.step.startsWith('open ')&&f.frame===1){
    close()
    c={id:f.step.slice(5),round:f.round,scale:f.scale,width:f.width,height:f.height,fields:0,planned:0,
      ports:new Set(),seen:new Set(),pending:new Set(),on:0,off:0,tabs:0,groups:0,menus:0,
      buttons:0,anchors:0,transitions:0}
    sizes.set(f.scale,[f.width,f.height])
  }
  if(!c||f.busy||f.step.startsWith('dpi ')||f.step==='catalog')continue
  check(c.id===f.device,'wrong device')
  c.elapsed=f.elapsed
  if(f.step==='hover'&&mid(f.hover))c.seen.add('hover')
  if(f.step==='press'&&mid(f.press))c.seen.add('press')
  if(f.step==='gate'&&mid(f.switch))c.seen.add('switch')
  if(f.step==='electrical'&&mid(f.pinTab))c.seen.add('pin')
  if(['chip','clock','code'].includes(f.step)&&!Number.isInteger(f.nav))c.seen.add(f.step)
  if(f.page==='Clock'&&f.wires)c.seen.add('wires')
  if(f.step.startsWith('open ')&&f.graphic)c.seen.add('package')
  if(f.step==='preview'&&f.files>0&&f.tab===2)c.seen.add('preview')
  if(f.step.startsWith('on '))c.on++
  if(f.step.startsWith('off '))c.off++
  if(f.step.startsWith('edit ')){
    check(f.page==='Params'&&f.field,'missing editor')
    c.fields++
    if(f.field?.[1])c.menus++
    if(f.anchor){
      const [x,y,w,h]=f.anchor
      c.anchors++
      check([x,y,w,h].every(Number.isFinite)&&w>0&&h>0,'empty editor '+f.field?.[0])
      check(x>=-1&&x+w<=f.width+1,'horizontal clipping '+f.field?.[0])
      if(['FreeRTOS','LVGL'].includes(f.id))check(w>=140,'narrow editor '+f.field?.[0])
    }
  }
  if(!f.info)continue
  const [kind,arg]=f.step.split(' ')
  check(f.page==='Params'&&f.info.buttons>0,'empty page')
  if(kind==='port'){
    c.port=f.id
    check(f.id===arg,'wrong port')
    c.expected=f.ports
    c.ports.add(f.id)
    for(let i=1;i<f.info.tabs;i++)c.pending.add(f.id+'/tab '+i)
  }
  if(kind==='FreeRTOS'||kind==='LVGL'){
    check(f.id===kind&&f.info.extra.length>0,'missing middleware')
    c.seen.add(kind)
  }
  if(kind==='tab'||kind==='direct'){
    check(f.tab===Number(arg),'wrong tab')
    c.tabs++
    if(mid(f.animation))c.transitions++
  }
  if(kind==='group'){
    check(f.info.section===Number(arg),'wrong section')
    c.groups++
  }
  c.pending.delete(f.id+'/'+f.step)
  if(['port','tab','FreeRTOS','LVGL'].includes(kind)){
    for(const sub of f.info.extra){
      if(sub!=='direct '+f.tab&&sub!=='group '+f.info.section)c.pending.add(f.id+'/'+sub)
    }
  }
  c.buttons+=f.info.buttons
  c.planned+=f.info.edits
}
const keys=['round','device','scale','width','height','ports','enables','tabs','groups','fields','menus','buttons','tabMotion','anchors','elapsed_ms']
const totals=Object.fromEntries(keys.slice(5,-1).map((k,i)=>[k,rows.reduce((n,row)=>n+row[i+5],0)]))
const devices=new Set(rows.map(r=>r[1])).size
console.log({devices,visits:rows.length,frames,elapsed,active,maxGap,sizes:Object.fromEntries(sizes),totals,
  problems:problems.length,examples:problems.slice(0,6)})
if(!live){
  await writeFile(join(dir,'deep.csv'),[keys,...rows].map(row=>row.join(',')).join('\n')+'\n')
  assert.ok(done,'incomplete')
  assert.equal(devices,Number(count))
  assert.ok(active>=Number(seconds)*1000)
  assert.ok(totals.tabMotion&&totals.menus&&totals.groups)
  assert.equal(problems.length,0)
}
