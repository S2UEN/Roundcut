import {BookmarkPlus,Check,Sparkles} from 'lucide-react'
import type {SmartHighlight} from './smart'
import type {Mark} from './review'
import {stamp} from './clips'
import './best.css'

type Props={
 items:SmartHighlight[]
 chosen:string
 jump:(h:SmartHighlight)=>void
 saved:(h:SmartHighlight)=>boolean
 save:(h:SmartHighlight)=>void
 demo:boolean
}

export function BestMoments({items,chosen,jump,saved,save,demo}:Props){
 return <>
  <div className="best-heading"><Sparkles size={14}/>Ranked by score <span>Score out of 100</span></div>
  <div className="list best-list" aria-label="Ranked highlights">
   {!items.length&&<p>Analyze a recording or add a kill, ace or clutch to see suggestions.</p>}
   {items.map(h=>{
    const kept=saved(h),active=h.id===chosen
    const features=[h.weapon,h.headshots&&h.headshots+' HS',h.streak>=2&&'Rapid '+h.streak+'K'].filter(Boolean)
    return <div key={h.id} className={'best-item'+(active?' active':'')}>
     <button className="best-jump" aria-current={active} onClick={()=>jump(h)}
       title={h.name+'\n'+h.reasons.join(' · ')}>
      <strong>{h.score}</strong>
      <span>
       <b>{h.name}</b>
       {features.length>0&&<em>{features.join(' · ')}</em>}
       <small>{stamp(h.start).split('.')[0]} – {stamp(h.end).split('.')[0]} · {(h.end-h.start).toFixed(1)}s</small>
      </span>
     </button>
     <button className="best-save" disabled={demo||kept} aria-label={(kept?'Saved ':'Save ')+h.name}
      title={demo?'Open a recording to save highlights':kept?'Already saved':'Save to Highlights'} onClick={()=>save(h)}>
      {kept?<Check/>:<BookmarkPlus/>}
     </button>
     {active&&<div className="best-reasons">{h.reasons.join(' · ')}</div>}
    </div>
   })}
  </div>
 </>
}

const weapons=['Bandit','Bucky','Bulldog','Classic','Frenzy','Ghost','Guardian','Headhunter','Judge','Marshal','Melee','Odin','Operator','Outlaw','Phantom','Sheriff','Shorty','Spectre','Stinger','Tour de Force','Vandal','Ares','Ability'].sort()
export function KillDetails({mark,update}:{mark:Mark,update:(patch:Pick<Mark,'weapon'|'headshot'>)=>void}){
 return <div className="correction kill-details">
  <select aria-label="Kill weapon" value={mark.weapon??''} onChange={e=>update({weapon:e.target.value||undefined})}>
   <option value="">Weapon unknown</option>
   {mark.weapon&&!weapons.includes(mark.weapon)&&<option>{mark.weapon}</option>}
   {weapons.map(w=><option key={w}>{w}</option>)}
  </select>
  <select aria-label="Headshot" value={mark.headshot==null?'':String(mark.headshot)}
   onChange={e=>update({headshot:e.target.value===''?undefined:e.target.value==='true'})}>
   <option value="">HS unknown</option><option value="true">Headshot</option><option value="false">No headshot</option>
  </select>
 </div>
}
