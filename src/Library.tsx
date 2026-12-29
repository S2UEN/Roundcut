import {type Job,enqueue,cancel,scanned,useQueue} from './Analysis'
import {sameFile,type Vod} from './watch'
import {get} from './store'
import {memo,useMemo, useState} from 'react'
import {RecordingCover} from './RecordingCover'
import {LayoutGrid, List, Play, Search, Star, X} from 'lucide-react'
import './library.css'

type Props = {canScan:boolean,files:Vod[], open:(v:Vod)=>void, sample:Vod, favorites:boolean}

function Peaks() {
  return <svg className="rc-peaks" viewBox="0 0 800 248" fill="none" aria-hidden="true">
    <defs>
      <radialGradient id="rc-sky">
        <stop stopColor="#3a89be" stopOpacity=".54"/><stop offset="1" stopColor="#175078" stopOpacity="0"/>
      </radialGradient>
      <linearGradient id="rc-ridge" x2="0" y2="1">
        <stop stopColor="#89d6ff"/><stop offset=".42" stopColor="#31668b"/><stop offset="1" stopColor="#142331" stopOpacity="0"/>
      </linearGradient>
      <linearGradient id="rc-fade" x2="0" y2="1">
        <stop offset=".7" stopColor="white"/><stop offset="1" stopColor="black"/>
      </linearGradient>
      <mask id="rc-mask"><rect width="800" height="248" fill="url(#rc-fade)"/></mask>
      <g id="rc-wing">
        <path d="M45 204 166 158 198 165 257 128 314 149 339 142 400 177V240H45Z" fill="#214866" opacity=".56"/>
        <path d="M38 212 148 190 218 144 246 151 318 71 387 165 447 215 370 240H130Z" fill="url(#rc-ridge)"/>
        <path d="M318 71 302 123 269 134 229 185 246 151Z" fill="#77cdf8" opacity=".62"/>
        <path d="M318 71 323 110 309 127 324 144 284 207 387 165Z" fill="#122c44"/>
        <path d="M318 71 348 130 378 159 325 126 330 113Z" fill="#477fa2"/>
        <path d="M218 144 194 181 165 192 133 213 251 197 246 151Z" fill="#1a354d"/>
        <path d="M79 218 193 153 218 144 246 151 318 71 387 165" stroke="#8ed4ff" opacity=".5"/>
        <path d="M246 151 318 71 291 108 271 125 260 142Z" fill="#bfe9ff"/>
        <path d="M41 218 139 199 186 186 215 192 263 168 284 180 322 154 398 203 440 248H41Z" fill="#102335"/>
        {Array.from({length:12},(_,i)=><path key={i} transform={'translate('+(-i*3)+' '+(i*5)+')'} d="M75 218 186 186 215 192 263 168 284 180 322 154 398 203" stroke="#67b3dc" strokeWidth=".75" opacity={.42-i*.03}/>)}
      </g>
    </defs>
    <g mask="url(#rc-mask)">
      <ellipse cx="400" cy="142" rx="377" ry="176" fill="url(#rc-sky)"/>
      {Array.from({length:64},(_,i)=><circle key={i} cx={130+(i*137)%546} cy={30+(i*71)%160} r={i%5===0?1.2:.65} fill="#aadfff" opacity={.15+i%4*.14}/>)}
      <g stroke="#8dd9ff" opacity=".36" strokeWidth=".8">
        <circle cx="400" cy="124" r="103" strokeDasharray="1 5"/>
        <circle cx="400" cy="124" r="84"/>
        <path d="M400 8V44M170 124H630M400 204V241" strokeDasharray="3 5"/>
        <path d="M185 94h10m-5-5v10m407-27h10m-5-5v10M490 28h8m-4-4v8"/>
      </g>
      <use href="#rc-wing"/>
      <use href="#rc-wing" transform="translate(800 39) scale(-1 .84)"/>
      <path d="M130 221 266 202 321 184 384 204 435 166 493 188 523 175 612 204 692 219V248H130Z" fill="#0e1c29"/>
      <path d="M130 221 266 202 321 184 384 204 435 166 493 188 523 175 612 204 692 219" stroke="#336484"/>
      <circle cx="400" cy="124" r="61" fill="#0e2338" stroke="#478bb3"/>
      <circle cx="400" cy="124" r="51" fill="#122f49" stroke="#91daff" strokeWidth="1.6"/>
      <path d="M388 102 423 124 388 146Z" stroke="#9bdeff" fill="#9bdeff" strokeWidth="5" strokeLinejoin="round"/>
      <path d="M400 55V70M400 178V193M331 124H346M454 124H469" stroke="#b9ecff" strokeWidth="2"/>
    </g>
  </svg>
}

function starCount(vod:Vod) {
  try {
    const marks = JSON.parse(get('review:'+vod.path+':'+vod.modified) || '[]')
    return Array.isArray(marks) ? marks.filter(m=>m?.favorite===true).length : 0
  } catch {return 0}
}

function sizeLabel(bytes:number) {
  if(bytes<1e6) return Math.ceil(bytes/1e3)+' KB'
  return bytes>=1e9 ? (bytes/1e9).toFixed(2)+' GB' : (bytes/1e6).toFixed(1)+' MB'
}

export function Library({files,open,sample,favorites,canScan}:Props) {
  const {jobs,revision}=useQueue()
  const queued=new Map(jobs.map(j=>[j.vod.path,j]))
  const [query,search]=useState('')
  const [sort,order]=useState('Newest')
  const [grid,layout]=useState(true)
  const entries=useMemo(()=>files.map(v=>({v,stars:starCount(v),done:scanned(v)})).filter(e=>!favorites||e.stars>0),[files,favorites,revision])
  const visible=useMemo(()=>entries.filter(({v})=>v.name.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a,b)=>sort==='Name'?a.v.name.localeCompare(b.v.name,undefined,{numeric:true}):sort==='Largest'?b.v.size-a.v.size:sort==='Oldest'?a.v.modified-b.v.modified:b.v.modified-a.v.modified),[entries,query,sort])
  const pending=visible.filter(({v,done})=>!done&&!queued.has(v.path)).map(e=>e.v)
  if (!entries.length) return <div className="rc-library rc-empty">
    <Peaks/>
    <h2>{favorites?'No starred recordings yet':'No recordings yet'}</h2>
    <p>{favorites?'Star a marker while reviewing a recording to find that match here.':'Finished MP4 recordings appear automatically while Roundcut is open.'}</p>
    <button className="rc-start" onClick={()=>open(sample)}><Play size={16} fill="currentColor"/>Open practice timeline</button>
    <small>Try marking highlights with sample data</small>
  </div>
  return <div className="rc-library">
    <div className="rc-views">
      <div className="rc-search"><Search size={16}/><input type="search" placeholder="Search recordings" aria-label="Search recordings" value={query} onChange={e=>search(e.target.value)}/>
      {query&&<button aria-label="Clear search" onClick={()=>search('')}><X size={16}/></button>}</div>
      {canScan&&<button className="queue-batch" disabled={!pending.length} title="Queue unscanned recordings matching this view" onClick={()=>enqueue(pending)}>Analyze new ({pending.length})</button>}
      <select aria-label="Sort recordings" value={sort} onChange={e=>order(e.target.value)}>{['Newest','Oldest','Name','Largest'].map(s=><option key={s}>{s}</option>)}</select>
      <button aria-pressed={grid} title="Grid view" onClick={()=>layout(true)}><LayoutGrid/></button>
      <button aria-pressed={!grid} title="List view" onClick={()=>layout(false)}><List/></button>
    </div>
    {!visible.length&&<p>No matching recordings. Try a different filename.</p>}
    <div className={grid?'rc-cards':'rc-rows'}>{visible.map(({v,stars,done})=>
      <Recording key={v.path} v={v} stars={stars} done={done} canScan={canScan} open={open} job={queued.get(v.path)}/>
    )}</div>
  </div>
}

// A progress tick only updates the active card, even in a large library.
const Recording=memo(function Recording({v,stars,done,canScan,open,job}:{
  v:Vod,stars:number,done:boolean,canScan:boolean,open:Props['open'],job?:Job
}){
  const current=job&&sameFile(job.vod,v)
  const label=current?(job.state==='waiting'?'Queued':job.state==='stopping'?'Stopping…':job.progress+'%'):done?'Analyzed':'Analyze'
  return <div className="recording-slot">
  <button className="rc-recording" title={v.name} onClick={()=>open(v)}>
    <RecordingCover key={v.modified+"-"+v.size} path={v.path} modified={v.modified} size={v.size}/>
    <div className="rc-meta"><b>{v.name}</b><small>{new Date(v.modified).toLocaleString()} · {sizeLabel(v.size)}</small></div>
    <div className="rc-stars" title={stars+' starred markers'}><Star size={14} fill={stars?'currentColor':'none'}/>{stars}</div>
  </button>
  {canScan&&<button className={'queue-one'+(current?' scanning':done?' analyzed':'')}
    disabled={!!job&&(!current||job.state==='saving'||job.state==='stopping')}
    aria-label={(current?'Cancel analysis of ':done?'Analyze again ':'Analyze ')+v.name}
    title={current?'Cancel analysis':done?'Analyze again':'Add to analysis queue'}
    onClick={()=>job?cancel(job):enqueue([v])}>{label}{current?' ×':''}</button>}
  </div>
})
