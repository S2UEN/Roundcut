import {useEffect,useMemo,useRef} from 'react'
import {stamp} from './clips'
import type {Mark} from './review'
import './rounds.css'

import type {Round} from './match'

type Props={
  rounds:Round[]
  marks:Mark[]
  time:number
  jump:(r:Round)=>void
  mode:string
}

function useRows(rounds:Round[],marks:Mark[]){
  return useMemo(()=>{
    let wins=0,losses=0
    return rounds.map((round,i)=>{
      if(round.won)wins++
      else losses++
      // Include feed events in the result animation, up to three seconds or the next buy phase.
      const until=Math.min(rounds[i+1]?.start??Infinity,round.end+3)
      let kills=0,deaths=0
      for(const mark of marks){
        if(mark.time<round.start||mark.time>=until)continue
        if(mark.kind==='Kill')kills++
        if(mark.kind==='Death')deaths++
      }
      const score=wins+'–'+losses
      const result=round.won?'Won':'Lost'
      const at=stamp(round.live).split('.')[0]
      const odds=round.opponents?'1v'+round.opponents+' ':''
      const tags=[round.ace&&'Ace?',round.clutch&&odds+'Clutch?'].filter(Boolean).join(' · ')
      const label=['Round '+round.number,result+' '+score,at,kills+'K / '+deaths+'D',
        round.ace&&'Ace candidate',round.clutch&&'Clutch candidate'+(odds?' '+odds.trim():'')].filter(Boolean).join(' · ')
      return {round,until,kills,deaths,score,result,at,tags,label}
    })
  },[rounds,marks])
}

export function Rounds({rounds,marks,time,jump,mode,changeMode,detected,override}:Props & {changeMode:(value:string)=>void,detected?:string,override?:string}){
  const rows=useRows(rounds,marks)
  const current=rows.find(row=>time>=row.round.start&&time<row.until)
  const final=rows.at(-1)
  const list=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    const box=list.current
    const active=box?.querySelector<HTMLButtonElement>('[aria-current=true]')
    if(!box||!active||box.contains(document.activeElement))return
    const bounds=box.getBoundingClientRect(), item=active.getBoundingClientRect()
    if(item.top<bounds.top||item.bottom>bounds.bottom)box.scrollTop+=item.top-bounds.top-6
  },[current?.round.number])
  return <>
    {final&&<div className="round-summary">
      <select aria-label="Match mode" title={'Detected mode · '+(detected??mode)} value={override??''} onChange={e=>changeMode(e.target.value)}>
       <option value="">{detected??mode} (auto)</option>
       {['Swiftplay','Competitive','Unrated','Standard'].map(v=><option key={v}>{v}</option>)}
      </select><b>{final.score}</b><small>· {rounds.length} rounds</small>
    </div>}
    <div ref={list} className="list round-list" aria-label="Round results">
      {!final&&<p>No rounds detected. Analyze a recording with the full scoreboard visible at the top of the screen.</p>}
      {rows.map(({round,kills,deaths,result,score,at,tags,label})=>
        <button key={round.number} className="round-jump" data-result={result}
          aria-current={round===current?.round} title={label} aria-label={label} onClick={()=>jump(round)}>
          <strong>R{round.number}</strong>
          <span className="round-details"><b>{result} <em>{score}</em></b><small>{at}</small></span>
          <span className="round-stats">{kills}K / {deaths}D{tags&&<small>{tags}</small>}</span>
        </button>)}
    </div>
  </>
}

export function RoundBar({rounds,marks,time,jump,mode}:Props){
  const rows=useRows(rounds,marks)
  if(!rows.length)return null
  return <div className="round-bar" role="group" aria-label={mode+' round navigation'}>
    {rows.map(({round,result,until,label})=>
      <button key={round.number} className="round-chip" data-result={result}
        aria-label={label} aria-current={time>=round.start&&time<until} onClick={e=>{
          jump(round)
          if(e.detail>0)e.currentTarget.blur()
        }}>
        {round.number}
        <span aria-hidden="true">{label}</span>
      </button>)}
  </div>
}
