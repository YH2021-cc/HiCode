import {createInterface} from 'node:readline'
export function requests(bindHost){
  const lines=createInterface({input:process.stdin,crlfDelay:Infinity})[Symbol.asyncIterator]()
  if(process.env.HICODE_RUST_HOST==='1')bindHost(async(native,args)=>{
    process.stdout.write(JSON.stringify({native,args})+'\n')
    const {done,value}=await lines.next()
    if(done)throw Error('Rust 工程服务已断开')
    const reply=JSON.parse(value)
    if(reply.nativeError)throw Error(reply.nativeError)
    if(!Object.hasOwn(reply,'nativeResult'))throw Error('Rust 工程服务响应无效')
    return reply.nativeResult
  })
  return lines
}
