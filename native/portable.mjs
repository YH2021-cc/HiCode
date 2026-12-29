import {execFileSync} from 'node:child_process'
import {cp,copyFile,readFile,writeFile,mkdir,mkdtemp} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {product,runtime,units,verifyLayout} from './update-helper.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
export async function buildPortable(output,withPackages=true){
  if(process.platform!=='win32'||process.arch!=='x64')throw Error('需要 Windows x64')
  const dir=join(output,'HiCode')
  const version=(await readFile(join(root,'native/Cargo.toml'),'utf8')).match(/^version = "(.+)"$/m)[1]
  await mkdir(dir)
  await mkdir(join(dir,'native/target'),{recursive:true})
  await copyFile(process.execPath,join(dir,runtime))
  await copyFile(join(root,'native/target/debug/hicode-gpui.exe'),join(dir,'HiCode.exe'))
  await copyFile(join(root,'LICENSE'),join(dir,'LICENSE'))
  for(const f of ['engine.cjs','mini.svg','update.cjs']){
    await copyFile(join(root,'native/target',f),join(dir,'native/target',f))
  }
  for(const folder of ['packs','packs-registry','schemas']){
    await cp(join(root,folder),join(dir,folder),{recursive:true})
  }
  await writeFile(join(dir,'gpui.json'),JSON.stringify({product,layout:1,version}))
  await verifyLayout(dir,version)
  execFileSync(join(dir,'HiCode.exe'),['--check-runtime'],{cwd:dir,windowsHide:true,timeout:30000})
  const file=join(output,product+'.zip')
  execFileSync('tar.exe',['-a','-cf',file,...units],{cwd:dir,windowsHide:true})
  if(withPackages){
    await cp(join(root,'packages'),join(dir,'packages'),{recursive:true,
      filter:src=>!/[\\/]packages[\\/]middleware[\\/]lvgl-/.test(src)})
    await mkdir(join(dir,'workspace'))
  }
  return {dir,file,version}
}

if(resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const out=await mkdtemp(join(root,'native/target/portable-'))
  console.log(await buildPortable(out))
}
