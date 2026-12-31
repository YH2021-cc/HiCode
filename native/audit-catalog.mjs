// Validate actual GPUI render observations without keeping the entire soak log in memory.
import {createReadStream} from 'node:fs'
import {writeFile} from 'node:fs/promises'
import {createInterface} from 'node:readline'
import {join} from 'node:path'
import assert from 'node:assert/strict'

const dir=process.argv[2], expected=Number(process.argv[3]??340)
const rows=[]
let chip, done=false, frames=0, elapsed=0, maxGap=0
const mid=x=>x>0 && x<1
for await(const line of createInterface({input:createReadStream(join(dir,'frames.jsonl'))})){
  const f=JSON.parse(line)
  if(f.done){done=true;break}
  assert.ok(!f.error,JSON.stringify(f))
  frames++
  maxGap=Math.max(maxGap,f.elapsed-elapsed)
  elapsed=f.elapsed
  if(f.step.startsWith('open ') && f.frame===1){
    chip={id:f.step.slice(5),ports:new Set(),motion:new Set(),pages:new Set(),steps:new Set(),frames:0}
    rows.push(chip)
  }
  if(!chip||f.busy)continue
  assert.equal(f.device,chip.id)
  const c=chip
  c.frames++
  c.pages.add(f.page)
  c.steps.add(f.step)
  if(f.step.startsWith('open ')){
    assert.equal(f.files,0,'preview left over from previous device')
    assert.equal(f.pinTab,0,'pin tab left over from previous device')
    c.package=f.package
    c.expected=f.ports
    c.state??=f.ms
    if(f.graphic)c.first??=f.ms
  }
  if(f.step.startsWith('port ')){
    assert.equal(f.id,f.step.slice(5))
    assert.equal(f.page,'Params')
    c.ports.add(f.id)
  }
  if(f.step==='electrical'&&f.pin&&mid(f.pinTab))c.motion.add('pin')
  if(f.step==='gate'&&mid(f.switch))c.motion.add('switch')
  if(f.step==='hover'&&mid(f.hover))c.motion.add('hover')
  if(f.step==='press'&&mid(f.press))c.motion.add('press')
  if(['clock','code','chip'].includes(f.step)&&!Number.isInteger(f.nav))c.motion.add(f.step)
  if(f.page==='Clock'&&f.wires)c.clock=true
  if(f.page==='Code'&&f.step==='preview'&&f.tab===2&&f.files>0)c.preview=true
}
const issues=[]
const csv=['device,package,state_ms,graphic_ms,ports,frames,issues']
for(const c of rows){
  const missing=['pin','switch','press','hover','clock','code','chip'].filter(x=>!c.motion.has(x))
  if(!c.first)missing.push('package')
  if(!c.clock)missing.push('wires')
  if(!c.preview)missing.push('preview')
  if(c.expected!==c.ports.size)missing.push('ports')
  for(const step of ['list','pin','dropdown','highlight','cancel','options','preview'])if(!c.steps.has(step))missing.push(step)
  for(const p of ['Chip','Params','Clock','Code','Home'])if(!c.pages.has(p))missing.push(p)
  if(missing.length)issues.push([c.id,missing])
  csv.push([c.id,c.package,c.state,c.first,c.ports.size,c.frames,missing.join('|')].join(','))
}
await writeFile(join(dir,'catalog.csv'),csv.join('\n')+'\n')
const times=rows.map(c=>c.first).sort((a,b)=>a-b)
console.log({devices:rows.length,frames,elapsed,maxGap,ports:rows.reduce((n,c)=>n+c.ports.size,0),
  median:times[Math.floor(times.length/2)],p95:times[Math.floor(times.length*.95)],max:times.at(-1),
  issues:issues.length,examples:issues.slice(0,5)})
assert.ok(done,'incomplete recording')
assert.equal(rows.length,expected)
assert.equal(new Set(rows.map(c=>c.id)).size,expected)
assert.equal(issues.length,0)
