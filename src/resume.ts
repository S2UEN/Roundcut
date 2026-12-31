import type {Vod} from './watch'

export type Pending={vod:Vod,id:string}
export function recoverQueue(json:string|null,completed:(v:Vod)=>string|undefined):Pending[]{
 let rows:unknown
 try{rows=JSON.parse(json??'[]')}catch{return []}
 if(!Array.isArray(rows))return []
 const paths=new Set<string>()
 const result:Pending[]=[]
 for(const item of rows){
  const v=item?.vod
  if(!v||typeof item.id!=='string'||!item.id||typeof v.path!=='string'||!v.path||
    typeof v.name!=='string'||!Number.isSafeInteger(v.modified)||!Number.isSafeInteger(v.size)||
    paths.has(v.path)||completed(v)===item.id)continue
  paths.add(v.path)
  result.push({vod:v,id:item.id})
 }
 return result
}

export function remaining(progress:number,elapsedMs:number){
 if(progress<3||progress>=100||elapsedMs<2000)return ''
 const seconds=Math.ceil(elapsedMs*(100-progress)/progress/1000)
 if(seconds<60)return '~'+seconds+'s left'
 return '~'+Math.ceil(seconds/60)+' min left'
}
