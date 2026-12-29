import type {Mark} from './review'

export type Chain = {id:string, time:number, last:number, count:number, round?:number}

// Group by the gap to the previous kill, not by total elapsed time.
// Leave every marker intact so changing the gap never requires reanalysis.
export function chains(marks:Mark[], gap=6):Chain[] {
  if (!Number.isFinite(gap) || gap<=0) return []
  const ordered=marks.filter(m=>Number.isFinite(m.time) && m.time>=0)
    .sort((a,b)=>a.time-b.time)
  const result:Chain[]=[]
  let current:Chain|undefined
  for (const mark of ordered) {
    if (['Death','Round','Match start','Match end'].includes(mark.kind)) {
      current=undefined
      continue
    }
    if (mark.kind!=='Kill') continue
    if (!current || mark.time>current.last+gap+1e-8) {
      current={id:'chain-'+mark.id,time:mark.time,last:mark.time,count:1}
    } else {
      current.last=mark.time
      current.count++
      // Emit a single suggestion when a second kill qualifies the group.
      if (current.count===2) result.push(current)
    }
  }
  return result
}
