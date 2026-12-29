import type {Mark} from './review'
import type {Chain} from './chains'

export type Round={number:number,start:number,live:number,end:number,won:boolean,ace?:boolean,clutch?:boolean}
export type Match={rounds:Round[],mode:string,solo:number[],start?:number|null,end?:number|null}
export type Hit={time:number,kind:'Kill'|'Death'|'Round'|'Match start'|'Match end'}
export type Report=Match & {events:Hit[]}

// Structural markers share correction and dismissal rules with feed hits.
export function splitReport(report:Report|Hit[]):{hits:Hit[],match?:Match}{
 if(Array.isArray(report))return {hits:report}
 const {events,...match}=report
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
  const until=all[i+1]?.start??r.end+3
  const events=marks.filter(m=>m.time>=r.start&&m.time<until)
  const kills=events.filter(m=>m.kind==='Kill').sort((a,b)=>a.time-b.time)
  if(kills.length>=2)groups.push({id:'chain-r'+r.number,time:kills[0].time,last:kills[kills.length-1].time,count:kills.length,round:r.number})
  const clutch=r.won&&match.solo.some(t=>t>=r.live&&t<r.end&&
    !events.some(m=>m.kind==='Death'&&m.time<=t+.6))
  return {...r,ace:kills.length>=5,clutch}
 })??[]
 return {groups,rounds}
}
