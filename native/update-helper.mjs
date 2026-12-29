import {join,basename,dirname,resolve} from 'node:path'
import {lstat,readFile,writeFile,mkdir,rename,rm} from 'node:fs/promises'
import {spawn,execFileSync} from 'node:child_process'
import {setTimeout as delay} from 'node:timers/promises'
import {once} from 'node:events'

export const units=['packs','packs-registry','schemas','native/target','gpui.json','HiCode.exe']
export const product='HiCode-GPUI-win-x64'
export const runtime=join('native','node.exe')

export async function verifyLayout(dir,version){
  const marker=JSON.parse(await readFile(join(dir,'gpui.json'),'utf8'))
  if(marker.product!==product||marker.version!==version||marker.layout!==1)throw Error('GPUI 更新包版本或目录格式不匹配')
  for(const item of [...units,'native','native/target/engine.cjs','native/target/update.cjs',
    'native/target/mini.svg','schemas/project.schema.json','packs-registry/firmware-catalog.json',
    ...['f0','f1','f4'].map(f=>'packs/st.stm32'+f+'/devices')]){
    const stat=await lstat(join(dir,item))
    const folder=['native','native/target','packs','packs-registry','schemas'].includes(item)||item.endsWith('/devices')
    if(stat.isSymbolicLink()||!(folder?stat.isDirectory():stat.isFile()&&stat.size>0))
      throw Error('程序目录异常：'+item)
  }
}

// Only replace application-owned units. Neither the archive nor release notes supply deletion paths.
export async function replace(root,stage,launch,move=rename){
  if(dirname(stage)!==join(root,'native')||!/^\.pending-[a-zA-Z0-9]+$/.test(basename(stage)))
    throw Error('无效的暂存目录')
  const backup=join(stage,'previous')
  await mkdir(backup)
  await mkdir(join(backup,'native'))
  const undo=[]
  try{
    for(const name of units){
      const installed=join(root,name),old=join(backup,name),next=join(stage,'next',name)
      await move(installed,old)
      undo.push([old,installed])
      await move(next,installed)
      undo.push([installed,next])
    }
    await launch()
  }catch(error){
    for(const [from,to] of undo.reverse())await rename(from,to)
    throw error
  }
  await rm(stage,{recursive:true,force:true}).catch(()=>{})
}

async function start(root,project){
  const child=spawn(join(root,'HiCode.exe'),project?[project]:[],{
    cwd:root,windowsHide:true,detached:true,stdio:'ignore'})
  await once(child,'spawn')
  child.unref()
}

export async function apply(root,stage,version,host,project){
  const installed=JSON.parse(await readFile(join(root,'gpui.json'),'utf8'))
  await verifyLayout(root,installed.version)
  await verifyLayout(join(stage,'next'),version)
  if(!Number.isSafeInteger(host)||host<=0)throw Error('无法确认主进程')
  process.send({ready:true})
  process.disconnect()
  try{
    for(let n=0;;n++){
      try{process.kill(host,0)}catch(e){if(e.code==='ESRCH')break;throw e}
      if(n>=300)throw Error('等待程序退出超时')
      await delay(100)
    }
    await replace(root,stage,async()=>{
      execFileSync(join(root,'HiCode.exe'),['--check-runtime'],{cwd:root,windowsHide:true,timeout:30000,stdio:'ignore'})
      await start(root,project)
    })
  }catch(error){
    await writeFile(join(root,'native/update-error.txt'),String(error.message)+'\n'+stage).catch(()=>{})
    // Keep a failed transaction for recovery if rollback itself could not finish.
    try{process.kill(host,0)}catch(e){if(e.code==='ESRCH')await start(root,project)}
  }
}

export async function handoff(root,stage,version,project){
  const host=process.ppid
  const args=[join(root,'native/target/update.cjs'),'--apply',stage,version,String(host)]
  if(project&&project.toLowerCase().endsWith('.mgproj')&&resolve(project)===project)args.push(project)
  const child=spawn(join(root,runtime),args,{cwd:root,windowsHide:true,detached:true,stdio:['ignore','ignore','ignore','ipc']})
  await new Promise((ok,fail)=>{
    const timer=setTimeout(()=>{child.kill(); fail(Error('更新助手启动超时'))},15000)
    child.once('message',m=>{clearTimeout(timer);m.ready?ok():fail(Error(m.error))})
    child.once('error',e=>{clearTimeout(timer);fail(e)})
    child.once('exit',()=>{clearTimeout(timer);fail(Error('更新助手提前退出'))})
  })
  child.unref()
}
