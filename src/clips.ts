import type {Cut} from './review'
export type Clip = Cut & {id:string,modified:number,name:string,weapon:string,kind:string,rating:number,tags:string,notes:string,collection:string,published:boolean,exported:string}
export type Settings={preRoll:number,before:number,after:number,gap:number}
export const defaults:Settings={preRoll:3,before:8,after:4,gap:6}
export function suggest(at:number,duration:number,prefs:Settings){
  const start=Math.max(0,at-prefs.before)
  const end=Math.min(duration,at+prefs.after)
  return {start,end}
}
export function stamp(t:number){
  const n=Math.round(t*100)
  return [Math.floor(n/6000),Math.floor(n/100)%60].map(x=>String(x).padStart(2,'0')).join(':')+'.'+String(n%100).padStart(2,'0')
}
export function valid(start:number,end:number,duration:number){
 return start>=0 && end<=duration && end-start>=1/60-1e-8
}
