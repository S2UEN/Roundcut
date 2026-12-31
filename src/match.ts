import type {Mark} from './review'
import type {Chain} from './chains'

export type Round={number:number,start:number,live:number,end:number,won:boolean,ace?:boolean,clutch?:boolean,clutchStart?:number,opponents?:number}
export type Match={rounds:Round[],mode:string,solo:number[],opponents?:(number|null)[],start?:number|null,end?:number|null}
export type Hit={time:number,kind:'Kill'|'Death'|'Round'|'Match start'|'Match end',weapon?:string,headshot?:boolean}
export type Report=Match & {events:Hit[],duration?:number}

// Structural markers share correction and dismissal rules with feed hits.
export function splitReport(report:Report|Hit[]):{hits:Hit[],match?:Match}{
 if(Array.isArray(report))return {hits:report}
 const {events,duration,...match}=report
 const hits=events.slice()
 if(match.start!=null)hits.push({time:match.start,kind:'Match start'})
 for(const r of match.rounds)hits.push({time:r.live,kind:'Round'})
 if(match.end!=null)hits.push({time:match.end,kind:'Match end'})
 return {hits:hits.sort((a,b)=>a.time-b.time),match}
}

// Do not credit a spectated teammate. Revives may inflate the kill total.
export function summarize(match:Match|undefined,marks:Mark[]){
 const groups:Chain[]=[]
 const rounds=match?.rounds.map((r,i,all)=>{
  const until=Math.min(all[i+1]?.start??Infinity,r.end+3)
  const events=marks.filter(m=>m.time>=r.start&&m.time<until)
  const kills=events.filter(m=>m.kind==='Kill').sort((a,b)=>a.time-b.time)
  if(kills.length>=2)groups.push({id:'chain-r'+r.number,time:kills[0].time,last:kills[kills.length-1].time,count:kills.length,round:r.number})
  // Four 5 Hz HUD samples must finish before the round ends and while
  // alive. Compare milliseconds so 63.8 + 0.6 includes a death at 64.4.
  const solo=r.won?match.solo.findIndex(t=>{
    const confirmed=Math.round(t*1000)+600
    return t>=r.live && confirmed<Math.round(r.end*1000) &&
      !events.some(m=>m.kind==='Death'&&Math.round(m.time*1000)<=confirmed)
  }):-1
  const count=solo>=0?match.opponents?.[solo]:null
  return {...r,ace:kills.length>=5,clutch:solo>=0,clutchStart:solo>=0?match.solo[solo]:undefined,
   opponents:count && Number.isInteger(count) && count>=1 && count<=5 ? count : undefined}
 })??[]
 return {groups,rounds}
}
