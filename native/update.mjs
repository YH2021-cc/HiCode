import {join,resolve,dirname} from 'node:path'
import {createWriteStream} from 'node:fs'
import {readFile,mkdir,mkdtemp,rm,unlink} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {pipeline} from 'node:stream/promises'
import {createInterface} from 'node:readline'
import {promisify} from 'node:util'
import semver from 'semver'
import yauzl from 'yauzl'
import {apply,handoff,verifyLayout,units,product,runtime} from './update-helper.mjs'

const repo='YH2021-cc/HiCode'
const maxSize=300*1024*1024
const headers={'User-Agent':'HiCode-GPUI',Accept:'application/vnd.github+json'}

export function choose(releases,current){
  if(!Array.isArray(releases)||!semver.valid(current))throw Error('版本信息无效')
  const candidates=[]
  for(const release of releases){
    const tag=release.tag_name
    if(release.draft||!/^gpui-v[\d.a-zA-Z-]+$/.test(tag))continue
    const version=semver.valid(tag.slice(6))
    if(!version||(!semver.prerelease(current)&&(release.prerelease||semver.prerelease(version))))continue
    const name=product+'.zip'
    const asset=release.assets?.find(a=>a.name===name)
    if(!asset)continue
    const url='https://github.com/'+repo+'/releases/download/'+tag+'/'+name
    if(asset.browser_download_url!==url||!/^sha256:[0-9a-f]{64}$/.test(asset.digest)||
       !Number.isSafeInteger(asset.size)||asset.size<1||asset.size>maxSize)throw Error('GPUI 更新包的来源、大小或 SHA-256 信息无效')
    candidates.push({version,url,hash:asset.digest.slice(7),size:asset.size,notes:String(release.body??'').slice(0,1200)})
  }
  return candidates.sort((a,b)=>semver.rcompare(a.version,b.version))[0]
}

export async function download(asset,file,progress,request=fetch){
  const response=await request(asset.url,{headers:{'User-Agent':'HiCode-GPUI'},signal:AbortSignal.timeout(300000)})
  if(!response.ok||!response.body||!response.url.startsWith('https://'))throw Error('下载失败 HTTP '+response.status)
  const hash=createHash('sha256')
  let bytes=0,last=-1
  await pipeline(response.body,async function*(data){
    for await(const chunk of data){
      bytes+=chunk.length
      if(bytes>asset.size)throw Error('下载文件超过预期大小')
      hash.update(chunk)
      const percent=Math.floor(bytes*90/asset.size)
      if(percent!==last){progress({percent,bytes});last=percent}
      yield chunk
    }
  },createWriteStream(file,{flags:'wx'}))
  if(bytes!==asset.size||hash.digest('hex')!==asset.hash)throw Error('更新包长度或 SHA-256 校验失败，请重新下载')
}

export function safeName(name){
  const parts=name.split('/')
  if(!units.some(k=>name===k||name.startsWith(k+'/'))&&name!=='native')throw Error('更新包包含非程序文件：'+name)
  for(const p of parts)if(!p||/[. ]$|[\\:<>"|?*\x00-\x1f]|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(p))
    throw Error('更新包包含非法路径：'+name)
  return name
}

export async function unpack(zipPath,dir){
  const zip=await promisify(yauzl.open)(zipPath,{lazyEntries:true,strictFileNames:true})
  let total=0
  const seen=new Set()
  await mkdir(dir)
  await new Promise((ok,fail)=>{
    zip.once('error',fail)
    zip.once('end',ok)
    zip.on('entry',async e=>{
      try{
        const name=safeName(e.fileName.replace(/\/$/,''))
        const key=name.toLowerCase()
        const type=(e.externalFileAttributes>>>16)&0xf000
        total+=e.uncompressedSize
        if((type&&type!==0x4000&&type!==0x8000)||e.isEncrypted()||seen.has(key)||seen.size>20000||total>1024**3)
          throw Error('更新包包含异常条目：'+name)
        seen.add(key)
        if(!e.fileName.endsWith('/')){
          const dest=join(dir,name)
          await mkdir(dirname(dest),{recursive:true})
          const source=await promisify(zip.openReadStream.bind(zip))(e)
          await pipeline(source,createWriteStream(dest,{flags:'wx'}))
        }
        zip.readEntry()
      }catch(error){zip.close();fail(error)}
    })
    zip.readEntry()
  })
}

export function session(root,current,portable,request=fetch){
  let asset,stage,etag,cached
  async function latest(){
    const url='https://api.github.com/repos/'+repo+'/releases?per_page=100'
    const signal=AbortSignal.timeout(12000)
    for(let attempt=0;attempt<3;attempt++){
      let r
      try{
        r=await request(url,{headers:etag?{...headers,'If-None-Match':etag}:headers,signal})
      }catch(err){
        if(signal.aborted||attempt===2||!(err instanceof TypeError))throw err
      }
      if(r?.status===304&&etag)return cached
      if(r?.ok){
        const releases=await r.json()
        const next=choose(releases,current)
        etag=r.headers?.get('etag')
        cached=next
        return next
      }
      await r?.body?.cancel?.()
      if(r&&(attempt===2||![502,503,504].includes(r.status)||r.headers?.get('retry-after')))
        throw Error('获取版本信息失败 HTTP '+r.status)
      await new Promise(resolve=>setTimeout(resolve,300*2**attempt))
    }
  }
  async function discard(){
    if(stage)await rm(stage,{recursive:true,force:true})
    stage=undefined
  }
  return async(action,payload,progress)=>{
    if(action==='discard'){await discard();return {}}
    if(action==='check'){
      await discard()
      asset=undefined
      if(portable){
        const path=join(root,'native/update-error.txt')
        const error=await readFile(path,'utf8').catch(()=>null)
        if(error){await unlink(path);return {failure:'上次安装未完成。\n'+error}}
      }
      const next=await latest()
      if(next&&semver.gt(next.version,current))asset=next
      return {version:next?.version,available:!!asset,portable,notes:asset?.notes,size:asset?.size}
    }
    if(action==='download'&&portable&&process.env.HICODE_RUST_HOST==='1'){
      const a=payload?.verified
      if(!a||!semver.valid(a.version)||!semver.gt(a.version,current))throw Error('请先检查可用更新')
      asset=choose([{tag_name:'gpui-v'+a.version,assets:[{name:product+'.zip',size:a.size,
        digest:'sha256:'+a.hash,browser_download_url:a.url}]}],current)
    }
    if(!portable||!asset)throw Error('仅可在 GPUI 便携版安装已检查的新版本')
    if(action==='download'){
      await discard()
      await verifyLayout(root,current)
      stage=await mkdtemp(join(root,'native/.pending-'))
      try{
        const file=join(stage,'download.zip')
        await download(asset,file,progress,request)
        progress({percent:93,bytes:asset.size})
        await unpack(file,join(stage,'next'))
        await verifyLayout(join(stage,'next'),asset.version)
        await unlink(file)
        return {ready:true}
      }catch(error){await discard();throw error}
    }
    if(action==='restart'&&stage){
      await handoff(root,stage,asset.version,payload?.project)
      stage=undefined
      return {quit:true}
    }
    throw Error('更新尚未就绪')
  }
}

async function run(){
  const root=resolve(dirname(process.argv[1]),'../..')
  if(process.argv[2]==='--apply'){
    if(!process.send)throw Error('缺少更新会话')
    return apply(root,process.argv[3],process.argv[4],Number(process.argv[5]),process.argv[6])
  }
  const send=message=>process.stdout.write(JSON.stringify(message)+'\n')
  const handle=session(root,process.env.HICODE_NATIVE_VERSION,process.execPath.toLowerCase()===join(root,runtime).toLowerCase())
  for await(const line of createInterface({input:process.stdin})){
    try{
      const {action,payload}=JSON.parse(line)
      send({result:await handle(action,payload,progress=>send({progress}))})
    }catch(e){send({error:e.message+(e.cause?.message?'\n'+e.cause.message:'')})}
  }
  await handle('discard')
}
if(process.argv[1]?.endsWith('update.cjs'))run().catch(e=>{
  if(process.send&&process.connected)process.send({error:e.message})
  else console.error(e)
  process.exitCode=1
})
