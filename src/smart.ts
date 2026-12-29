import type {Settings} from './clips'
import type {Mark} from './review'
import type {Round} from './match'

export type SmartHighlight={
  id:string,name:string,start:number,end:number,time:number,score:number,
  kills:number,headshots:number,weapon:string,round?:number,reasons:string[],
  streak:number,clutch:boolean,ace:boolean,opponents?:number
}

// Keep the strongest consecutive streak within a longer edit. Deaths and
// boundaries have already split the edit before this step.
function longest(kills:Mark[],gap:number){
  let best=0,run=0
  for(const [i,k] of kills.entries()){
    run=i&&k.time<=kills[i-1].time+gap+1e-8?run+1:1
    best=Math.max(best,run)
  }
  return best
}

function clock(time:number){
  return [Math.floor(time/60),Math.floor(time%60)].map(x=>String(x).padStart(2,'0')).join(':')
}

// Every pick is a single editable source range. Quiet gaps create separate
// picks, so exporting or saving one never silently joins disjoint footage.
export function smartHighlights(marks:readonly Mark[],rounds:readonly Round[],duration:number,prefs:Settings):SmartHighlight[]{
  const {before,after,gap}=prefs
  if(![duration,before,after,gap].every(n=>Number.isFinite(n)&&n>0))return []
  const ordered=marks.filter(m=>m.time>=0&&m.time<=duration).sort((a,b)=>a.time-b.time)
  const picks:SmartHighlight[]=[]

  function review(events:Mark[],from:number,to:number,r?:Round){
    const parts:Mark[][]=[]
    let part:Mark[]=[]
    // A round can contain several fights. Keep overlapping clip windows
    // together. In respawn modes follow the configured streak gap instead.
    const limit=r?Math.max(before+after,gap):gap
    for(const m of events){
      if(['Death','Round','Match start','Match end'].includes(m.kind))part=[]
      if(!['Kill','Clutch','Ace'].includes(m.kind))continue
      if(!part.length||m.time>part[part.length-1].time+limit+1e-8){
        part=[]
        parts.push(part)
      }
      part.push(m)
    }
    const roundKills=events.filter(m=>m.kind==='Kill')
    const aceKill=r?.ace&&roundKills.length>=5&&!events.some(m=>m.kind==='Ace')?roundKills.at(-1):undefined
    let finish=parts.slice().reverse().find(p=>p.some(m=>m.kind==='Clutch'))
    if(r?.won&&r.clutch&&!finish){
      // A planted spike can win after a death, or with no kills at all.
      // Keep the end even when the last firefight was much earlier.
      const last=parts.at(-1)
      if(last&&r.end-last[last.length-1].time<=limit)finish=last
      else{
        finish=[{id:'finish-'+r.number,time:r.end,kind:'Result',note:'',favorite:false}]
        parts.push(finish)
      }
    }

    for(const [i,p] of parts.entries()){
      const first=p[0],last=p[p.length-1]
      const frag=p.filter(m=>m.kind==='Kill')
      const kills=frag.length
      const headshots=frag.filter(m=>m.headshot).length
      const weapon=[...new Set(frag.map(m=>m.weapon).filter(Boolean))].join(', ')
      const streak=longest(frag,gap)
      const markedAce=p.some(m=>m.kind==='Ace')
      const markedClutch=p.some(m=>m.kind==='Clutch')
      const ace=markedAce||!!(aceKill&&p.includes(aceKill))
      const clutch=markedClutch||p===finish
      const opponents=clutch?r?.opponents:undefined
      const duel=opponents?'1v'+opponents+' ':''
      const clutchLabel=duel+(markedClutch?'Clutch':'Clutch?')
      const aceLabel=markedAce?'Ace':'Ace?'
      const time=first.time
      let start=Math.max(from,time-before),end=Math.min(to,last.time+after)
      if(r?.won&&p===finish){
        if(r.clutchStart!=null&&time-r.clutchStart<=limit)
          start=Math.max(from,Math.min(start,r.clutchStart))
        if(r.end-last.time<=limit)end=Math.min(to,Math.max(end,r.end+3))
      }
      // Separate lives can be closer than the requested padding. Divide
      // the interval between them so neither edit repeats the other's kill.
      const previous=parts[i-1]?.at(-1),next=parts[i+1]?.[0]
      if(previous&&previous.time+after>start)start=Math.max(start,Math.min(previous.time+after,(previous.time+time)/2))
      if(next&&next.time-before<end)end=Math.min(end,Math.max(next.time-before,(last.time+next.time)/2))
      if(end-start<1/60-1e-8)continue

      const reasons:string[]=[]
      let points=0
      function add(label:string,value:number){
        if(value){points+=value;reasons.push(label+' +'+value)}
      }
      if(kills)add(kills+'K',18+15*Math.min(kills-1,4))
      if(r&&kills&&roundKills.length>kills)add(roundKills.length+'K round',6)
      if(streak>=2)add('Rapid '+streak+'K',Math.min(16,(streak-1)*8))
      add(headshots+' HS',Math.min(15,headshots*5))
      if(ace)add(aceLabel,30)
      if(clutch)add(clutchLabel,35+5*(opponents??0))
      if(p.some(m=>m.favorite))add('Starred',10)
      if(points>100)reasons.push('Capped at 100')
      const prefix=r?'R'+r.number+(parts.length>1?' · Part '+(i+1):''):clock(time)
      const name=[prefix,ace&&aceLabel,clutch&&clutchLabel,kills&&kills+'K'].filter(Boolean).join(' · ')
      picks.push({id:'smart-'+first.id,name,start,end,time,score:Math.min(100,points),
        kills,headshots,weapon,round:r?.number,reasons,streak,clutch,ace,opponents})
    }
  }

  // Preserve manual moments in unrecognized sections of partial recordings.
  let pos=0,cursor=0
  function until(bound:number){
    const start=pos
    while(pos<ordered.length&&ordered[pos].time<bound)pos++
    return ordered.slice(start,pos)
  }
  for(const [i,r] of rounds.entries()){
    const outside=until(r.start)
    if(outside.length)review(outside,cursor,r.start)
    const next=Math.min(rounds[i+1]?.start??Infinity,r.end+3)
    cursor=Math.min(next,duration)
    review(until(next),r.start,cursor,r)
  }
  if(pos<ordered.length)review(ordered.slice(pos),cursor,duration)
  return picks.sort((a,b)=>b.score-a.score||a.time-b.time)
}
