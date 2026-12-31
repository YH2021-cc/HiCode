// Validate measurements from a GPUI audit build. This does not launch the app.
import {readFile} from 'node:fs/promises'
import assert from 'node:assert/strict'
const frames=(await readFile(process.argv[2],'utf8')).trim().split(/\r?\n/).map(line=>JSON.parse(line))
assert.equal(frames.pop()?.done,true,'UI run incomplete')
assert.ok(frames.every(f=>!f.error),'unexpected UI error')
const visits=frames.filter(f=>f.frame===1)
for(const page of ['Home','Devices','Chip','Params','Clock','Code']){
  assert.ok(visits.some(f=>f.page===page),page)
}
for(const step of ['hover','press','updates','filter','packages','middleware','list','pin','electrical','FreeRTOS','LVGL','dropdown','highlight','options','preview']){
  assert.ok(visits.some(f=>f.step===step),step)
}
for(const step of ['open STM32F072CBTx','open STM32F103ZETx','open STM32F429ZITx']){
  const start=frames.findIndex(f=>f.step===step)
  assert.ok(start>=0,step)
  const next=frames.findIndex((f,i)=>i>start && f.step.startsWith('open ') && f.step!==step)
  const device=frames.slice(start,next<0?frames.length:next)
  assert.ok(device.some(f=>f.step===step && f.page==='Chip' && !f.busy && f.graphic),step)
  assert.ok(device.some(f=>f.page==='Clock' && f.wires),step+' clock')
}
const nav=frames.filter(f=>f.nav>0&&f.nav<2&&f.nav!==1)
assert.ok(nav.length>0,'missing navigation motion')
for(const key of ['press','hover','switch']){
  assert.ok(frames.some(f=>f[key]!=null&&f[key]>0&&f[key]<1),key+' has no intermediate frames')
}
assert.ok(frames.some(f=>f.page==='Chip'&&f.graphic),'chip drawing unavailable')
assert.ok(frames.some(f=>f.page==='Clock'&&f.wires),'clock drawing unavailable')
const count=prefix=>visits.filter(f=>f.step.startsWith(prefix)).length
if(process.argv.includes('--deep')){
  assert.ok(count('on ')>0&&count('on ')===count('off '))
  assert.ok(count('tab ')>0&&count('section ')>0)
}
console.log({frames:frames.length,steps:visits.length,views:count('port '),tabs:count('tab '),
  sections:count('section '),toggles:count('on '),navigationFrames:nav.length})
