import {join,isAbsolute,resolve} from 'node:path'
import {existsSync} from 'node:fs'
import {mkdir,mkdtemp,readFile,writeFile,rename,rm} from 'node:fs/promises'
import {downloadMiddleware,SPL_LAYOUT} from '../app/electron/main.ts'
import {installFirmwareArchive} from '../src/codegen/firmware-install.ts'
import {MIDDLEWARE_CATALOG,availableMiddleware} from '../app/shared/middleware.ts'

const root=process.env.MGCODE_ROOT
const directory=join(root,'packages')
async function catalog(handlers){
  const {brands}=await handlers.get('mg:get-firmware-catalog')({})
  const installed=await handlers.get('mg:get-installed-middleware')({})
  const firmware=brands.flatMap(b=>b.firmwares.map(f=>({...f,caption:b.name,replace:existsSync(f.path),
    name:f.name.replace(/\s*\([\d.]+\)$/,''),
    version:'v'+f.version,disabled:!!f.unsupported||!SPL_LAYOUT[f.family]})))
  const middleware=MIDDLEWARE_CATALOG.map(m=>({...m,caption:m.category,
    replace:existsSync(join(directory,'middleware',m.id)),installed:!!installed[m.id],disabled:!availableMiddleware(m.id),path:join(directory,'middleware',m.id)}))
  return {directory,firmware,middleware}
}
export async function packageRequest(handlers,request,progress){
  const data=await catalog(handlers)
  if(!request)return data
  const {id,operation,zip}=request
  const item=[...data.firmware,...data.middleware].find(x=>x.id===id)
  if(!item||item.disabled||!/^[a-z0-9][a-z0-9._-]*$/i.test(id))throw Error('此软件包暂未开放')
  const mw=data.middleware.includes(item)
  const base=mw?join(directory,'middleware'):directory
  const target=join(base,id)
  if(operation!=='remove'&&operation!==(mw?'download':'import'))throw Error('不支持此操作')
  if(operation==='import'&&(!zip||!isAbsolute(zip)||!/\.zip$/i.test(zip)))throw Error('请选择标准库 ZIP 文件')
  if((operation==='remove'||existsSync(target))&&request.confirm!==true)throw Error('请确认删除或替换现有文件')
  if(operation==='remove'&&!item.installed)throw Error('软件包未安装')
  await mkdir(base,{recursive:true})
  const stage=await mkdtemp(join(base,'.install-'))
  const previous=join(stage,'previous')
  const pointer=join(root,'.mgcode-sdk-'+item.family)
  let keep=false
  try{
    if(operation!=='remove'){
      const result=mw?await downloadMiddleware(id,stage,progress):
        await installFirmwareArchive({root:stage,packageDir:stage,firmware:item,zipPath:zip,layout:SPL_LAYOUT[item.family],notify:progress})
      if(!result.ok)throw Error(result.message)
      if(mw&&(!existsSync(join(stage,id,mwFile(item)))||(item.cmsis&&!existsSync(join(stage,id,'tasks.c')))))throw Error('中间件文件不完整，原版本已保留')
    }
    // Publish only a complete directory. Keep the previous tree until the SDK reference succeeds.
    if(existsSync(target))await rename(target,previous)
    let published=false
    try{
      if(operation!=='remove'){
        await rename(join(stage,id),target)
        published=true
        if(!mw)await writeFile(pointer,target,'utf8')
      }else if(!mw&&existsSync(pointer)&&resolve((await readFile(pointer,'utf8')).trim())===target){
        await rm(pointer)
      }
    }catch(e){
      try{
        if(published)await rename(target,join(stage,id))
        if(existsSync(previous))await rename(previous,target)
      }catch{
        keep=true
        throw Error('恢复失败，已保留备份目录 '+stage)
      }
      throw e
    }
  }finally{
    if(!keep)await rm(stage,{force:true,recursive:true})
  }
  return {...await catalog(handlers),message:(operation==='remove'?'已删除 ':'已安装 ')+item.name}
}
function mwFile(item){
  return item.category==='LVGL'?'lvgl.h':item.cmsis?'CMSIS_RTOS_V2/cmsis_os2.c':'tasks.c'
}
