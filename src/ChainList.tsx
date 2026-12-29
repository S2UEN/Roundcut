import {BookmarkPlus,Check} from 'lucide-react'
import type {Chain} from './chains'
import {stamp} from './clips'
import './chains.css'

type Props={
  chains:Chain[]
  chosen:string
  jump:(chain:Chain)=>void
  save:(chain:Chain)=>void
  saved?:(chain:Chain)=>boolean
  disabled:boolean
}

export function ChainList({chains,chosen,jump,save,saved,disabled}:Props) {
  return <div className="list chain-list" aria-label="Multi-kill suggestions">
    {!chains.length&&<p>No multi-kills yet. Analyze your recording or mark consecutive kills within your selected gap.</p>}
    {chains.map(chain=>{
      const at=stamp(chain.time).split('.')[0]
      const label=chain.count+'K at '+at
      const kept=saved?.(chain)
      const active=chosen===chain.id
      return <div className={'chain-item'+(active?' active':'')} key={chain.id}>
        <button className="chain-jump" aria-label={'Preview '+label} aria-current={active}
          title={stamp(chain.time)+' – '+stamp(chain.last)} onClick={()=>jump(chain)}>
          <strong>{chain.count}K</strong>
          <span><b>{chain.round?'R'+chain.round+' · ':''}{at}</b><small>{(chain.last-chain.time).toFixed(1)}s between first and last</small></span>
        </button>
        <button className="chain-save" disabled={disabled||kept} onClick={()=>save(chain)}
          aria-label={kept?'Saved '+label:'Save '+label+' to Highlights'}
          title={kept?'Already saved':disabled?'Open a recording to save highlights':'Save to Highlights'}>
          {kept?<Check/>:<BookmarkPlus/>}
        </button>
      </div>
    })}
  </div>
}
