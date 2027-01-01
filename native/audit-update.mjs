import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import {mkdtemp,readFile,writeFile,mkdir,rm,readdir,rename} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {execFileSync,spawn} from 'node:child_process'
import {once} from 'node:events'
import {setTimeout as delay} from 'node:timers/promises'
import {session,choose,safeName} from './update.mjs'
import {verifyLayout,replace,product,runtime} from './update-helper.mjs'
import {buildPortable} from './portable.mjs'

const temp=await mkdtemp(join(tmpdir(),'HiCode 更新验证-'))
try{
  const {dir,file,version}=await buildPortable(temp,false)
  const bytes=await readFile(file)
  const digest='sha256:'+createHash('sha256').update(bytes).digest('hex')
  const name=product+'.zip',tag='gpui-v'+version
  const asset={name,digest,size:bytes.length,browser_download_url:'https://github.com/YH2021-cc/HiCode/releases/download/'+tag+'/'+name}
  const release={tag_name:tag,assets:[asset],body:'GPUI 更新测试'}
  const old='0.0.0-alpha.0'
  const changed=changes=>[{...release,assets:[{...asset,...changes}]}]
  assert.equal(choose([release],old).version,version)
  assert.equal(choose([{...release,tag_name:'v9.0.0'}],old),undefined)
  assert.equal(choose([{...release,draft:true}],old),undefined)
  assert.equal(choose([{...release,prerelease:true}],'1.0.0'),undefined)
  assert.equal(choose(changed({name:'HiCode.zip'}),old),undefined)
  assert.throws(()=>choose(changed({browser_download_url:'https://invalid.invalid/'}),old))
  assert.throws(()=>choose(changed({digest:undefined}),old))
  for(const path of ['../x','packs/../x','native/target/.. /x','workspace/x','packages/x','packs/sub\\x','schemas/x:y','packs/CON','native/node.exe']){
    assert.throws(()=>safeName(path),path)
  }
  const marker=join(dir,'gpui.json')
  const previous=JSON.stringify({product,version:old,layout:1})
  await writeFile(marker,previous)
  await mkdir(join(dir,'workspace'))
  await mkdir(join(dir,'packages'))
  const personal=['workspace/工程.mgproj','packages/my-library.bin','.mgcode-sdk-F0']
  for(const p of personal)await writeFile(join(dir,p),'preserve')
  let releases=[release]
  const request=async url=>url.startsWith('https://api.github.com/')?
    {ok:true,json:async()=>releases}:{ok:true,url,body:[bytes.subarray(0,23),bytes.subarray(23)]}
  let attempts=0
  const cached=session(dir,old,false,async(_,options)=>{
    if(++attempts===1)return {status:503}
    if(attempts===2)return {ok:true,json:async()=>[release],headers:new Headers({etag:'"v2"'})}
    assert.equal(options.headers['If-None-Match'],'"v2"')
    return {status:304}
  })
  assert.equal((await cached('check')).available,true)
  assert.equal((await cached('check')).version,version)
  assert.equal(attempts,3)
  const dev=session(dir,old,false,request)
  assert.equal((await dev('check')).portable,false)
  await assert.rejects(dev('download'),/便携版/)
  const current=session(dir,version,true,request)
  assert.equal((await current('check')).available,false)
  const call=session(dir,old,true,request)
  await assert.rejects(call('restart'))
  releases=changed({digest:'sha256:'+'0'.repeat(64)})
  assert.ok((await call('check')).available)
  const pending=async()=>(await readdir(join(dir,'native'))).filter(p=>p.startsWith('.pending-'))
  await assert.rejects(call('download',null,()=>{}),/SHA-256/)
  assert.deepEqual(await pending(),[])
  releases=[release]
  // The GPUI worker passes the selected asset directly to the download helper.
  const previousHost=process.env.HICODE_RUST_HOST
  try{
    process.env.HICODE_RUST_HOST='1'
    const worker=session(dir,old,true,request)
    const verified=choose([release],old)
    await assert.rejects(worker('download',{verified:{...verified,url:'https://example.invalid/app.zip'}},()=>{}))
    assert.ok((await worker('download',{verified},()=>{})).ready)
    await worker('discard')
  }finally{
    if(previousHost===undefined)delete process.env.HICODE_RUST_HOST
    else process.env.HICODE_RUST_HOST=previousHost
  }
  const prepare=async()=>{
    const steps=[]
    await call('check')
    assert.ok((await call('download',null,x=>steps.push(x.percent))).ready)
    assert.ok(steps.includes(90)&&steps.at(-1)===93)
    const dirs=await pending()
    assert.equal(dirs.length,1)
    return join(dir,'native',dirs[0])
  }
  let stage=await prepare()
  let count=0
  await assert.rejects(replace(dir,stage,()=>assert.fail(),(a,b)=>{
    if(++count===6)throw Error('simulated file lock')
    return rename(a,b)
  }),/simulated file lock/)
  assert.equal(await readFile(marker,'utf8'),previous)
  await verifyLayout(dir,old)
  stage=await prepare()
  await assert.rejects(replace(dir,stage,()=>{throw Error('runtime failed')}),/runtime failed/)
  await verifyLayout(dir,old)
  stage=await prepare()
  // Use a real process boundary. Run the restarted executable in self-test mode
  // so this check never opens a window or contacts the release service.
  const host=spawn(process.execPath,['-e','process.stdin.resume()'],{cwd:dir,windowsHide:true})
  const helper=spawn(join(dir,runtime),['native/target/update.cjs','--apply',stage,version,String(host.pid),'--check-runtime'],
    {cwd:dir,windowsHide:true,stdio:['ignore','ignore','inherit','ipc']})
  const exited=once(helper,'exit')
  try{
    const [ack]=await once(helper,'message',{signal:AbortSignal.timeout(15000)})
    assert.equal(ack.ready,true,ack.error)
    await delay(220)
    assert.equal(await readFile(marker,'utf8'),previous)
  }finally{host.stdin.end()}
  assert.equal((await exited)[0],0)
  await verifyLayout(dir,version)
  assert.ok(!(await readdir(join(dir,'native'))).includes('update-error.txt'))
  for(const p of personal)assert.equal(await readFile(join(dir,p),'utf8'),'preserve')
  assert.deepEqual(await pending(),[])
  const ids=['st.stm32f0/STM32F072CBTx','st.stm32f1/STM32F103C8Tx','st.stm32f4/STM32F407ZGTx']
  const input=ids.map(deviceId=>JSON.stringify({action:'open-device',payload:{deviceId,packId:deviceId.split('/')[0]}})).join('\n')+'\n'
  const result=execFileSync(join(dir,runtime),['native/target/engine.cjs'],{input,cwd:dir,windowsHide:true,
    encoding:'utf8',timeout:30000,maxBuffer:16*1024*1024,env:{...process.env,NODE_PATH:'',MGCODE_WORKSPACE:join(dir,'workspace')}})
  const rows=result.trim().split('\n').map(x=>JSON.parse(x))
  assert.equal(rows.length,3)
  for(const [i,row] of rows.entries())assert.equal(row.result?.project.deviceId,ids[i],row.error)
  console.log('OK: dedicated release, version, integrity, paths, progress, locked-file rollback, startup rollback, upgrade, user data, portable F0/F1/F4')
}finally{await rm(temp,{recursive:true,force:true,maxRetries:3})}
