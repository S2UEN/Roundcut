export type Vod={path:string,name:string,modified:number,size:number}
export const reviewKey=(v:Vod)=>'review:'+v.path+':'+v.modified
export const sameFile=(a:Vod|undefined,b:Vod)=>a?.path===b.path&&a.size===b.size&&a.modified===b.modified

// Hold new or changing OBS files until their size and timestamp agree on
// consecutive scans. A deleted file disappears on the next successful scan.
export function settled(current:Vod[],previous:Vod[],next:Vod[]){
 const visible=new Map(current.map(v=>[v.path,v]))
 const seen=new Map(previous.map(v=>[v.path,v]))
 const result:Vod[]=[]
 for(const v of next){
  const old=visible.get(v.path)
  if(sameFile(old,v))result.push(old!)
  else if(v.size>0&&sameFile(seen.get(v.path),v))result.push(v)
 }
 return result.length===current.length&&result.every((v,i)=>v===current[i])?current:result
}
