export function saiBlocks(p:Record<string,unknown>={}) {
  const mode=p.block??'A';
  if(mode==='AB')return ['A','B'] as const;
  if(mode==='A'||mode==='B')return [mode] as const;
  throw new Error('SAI1 音频块无效');
}
export function saiSignals(p:Record<string,unknown>={}){
  return saiBlocks(p).flatMap(b=>(b==='B'&&p.block==='AB'?['SD']:['FS','SCK','SD']).map(s=>'SAI1_'+s+'_'+b));
}
export function saiRx(p:Record<string,unknown>,request:string){
  return request==='SAI1_B'&&p.block==='AB'? (p.directionB??'rx')==='rx':p.direction==='rx';
}
