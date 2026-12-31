import {type Job,enqueue,cancel,scanned,useQueue} from './Analysis'
import {sameFile,reviewKey,type Vod} from './watch'
import {get,set} from './store'
import {defaults,type Settings} from './clips'
import type {Mark} from './review'
import {summarize} from './match'
import {smartHighlights} from './smart'
import {memo,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {RecordingCover} from './RecordingCover'
import {Ellipsis,LayoutGrid,List,Pencil,Play,ScanLine,Search,Star,X} from 'lucide-react'
import './library.css'
import './library6.css'

type Props = {prefs?:Settings,canScan:boolean,files:Vod[], open:(v:Vod)=>void, sample:Vod, favorites:boolean}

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

const aliasKey=(v:Vod)=>'roundcut:alias:'+reviewKey(v)
export function displayName(v:Vod){
  return get(aliasKey(v))||v.name
}

function clock(seconds:number){
  const total=Math.floor(seconds)
  const pad=(n:number)=>String(n).padStart(2,'0')
  return (total>=3600?Math.floor(total/3600)+':':'')+pad(Math.floor(total/60)%60)+':'+pad(total%60)
}

function starCount(vod:Vod) {
  try {
    const marks = JSON.parse(get(reviewKey(vod)) || '[]')
    return Array.isArray(marks) ? marks.filter(m=>m?.favorite===true).length : 0
  } catch {return 0}
}

function sizeLabel(bytes:number) {
  if(bytes<1e6) return Math.ceil(bytes/1e3)+' KB'
  return bytes>=1e9 ? (bytes/1e9).toFixed(2)+' GB' : (bytes/1e6).toFixed(1)+' MB'
}

const sorts=['Newest','Oldest','Name','Largest']
export function Library({files,open,sample,favorites,canScan,prefs=defaults}:Props) {
  const {jobs,revision}=useQueue()
  const queued=new Map(jobs.map(j=>[j.vod.path,j]))
  const [query,search]=useState('')
  const [sort,order]=useState(()=>{
    const saved=get('roundcut:sort')||''
    return sorts.includes(saved)?saved:'Newest'
  })
  const [grid,layout]=useState(()=>get('roundcut:view')!=='list')
  const [renamed,refresh]=useState(0)
  function changeLayout(cards:boolean){
    layout(cards)
    set('roundcut:view',cards?'grid':'list')
  }
  const entries=useMemo(()=>files.map(v=>({v,name:displayName(v),stars:starCount(v),done:scanned(v)})).filter(e=>!favorites||e.stars>0),[files,favorites,revision,renamed])
  const visible=useMemo(()=>entries.filter(({v,name})=>[name,v.name].some(label=>label.toLowerCase().includes(query.trim().toLowerCase())))
    .sort((a,b)=>sort==='Name'?a.name.localeCompare(b.name,undefined,{numeric:true}):sort==='Largest'?b.v.size-a.v.size:sort==='Oldest'?a.v.modified-b.v.modified:b.v.modified-a.v.modified),[entries,query,sort])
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
      <select aria-label="Sort recordings" value={sort} onChange={e=>{order(e.target.value);set('roundcut:sort',e.target.value)}}>{sorts.map(s=><option key={s}>{s}</option>)}</select>
      <button aria-pressed={grid} title="Grid view" onClick={()=>changeLayout(true)}><LayoutGrid/></button>
      <button aria-pressed={!grid} title="List view" onClick={()=>changeLayout(false)}><List/></button>
    </div>
    {!visible.length&&<p>No matching recordings. Try a different filename.</p>}
    <div className={grid?'rc-cards':'rc-rows'}>{visible.map(({v,stars,done,name})=>
      <Recording key={reviewKey(v)} v={v} name={name} prefs={prefs} refresh={refresh}
        rawMarks={get(reviewKey(v))} rawAnalysis={get('analysis:'+reviewKey(v))} stars={stars} done={done} canScan={canScan} open={open} job={queued.get(v.path)}/>
    )}</div>
  </div>
}

// A progress tick only updates the active card, even in a large library.
const Recording=memo(function Recording({v,name,stars,done,canScan,open,job,prefs,rawMarks,rawAnalysis,refresh}:{
  v:Vod,name:string,stars:number,done:boolean,canScan:boolean,open:Props['open'],job?:Job,
  prefs:Settings,rawMarks:string|null,rawAnalysis:string|null,refresh:(fn:(n:number)=>number)=>void
}){
  const [seconds,measure]=useState(0)
  const [menu,show]=useState<{x:number,y:number}|'rename'|null>(null)
  const current=job&&sameFile(job.vod,v)
  const label=current?(job.state==='waiting'?'Queued':job.state==='stopping'?'Stopping…':job.progress+'%'):done?'Analyzed':'Analyze'
  const disabled=!!job&&(!current||job.state==='saving'||job.state==='stopping')
  const action=current?'Cancel analysis':done?'Analyze again':'Analyze'
  const metadata=useMemo(()=>{
    try{return JSON.parse(rawAnalysis||'{}')}catch{return {}}
  },[rawAnalysis])
  const duration=seconds||(Number.isFinite(metadata?.duration)&&metadata.duration>0?metadata.duration:0)
  const stats=useMemo(()=>{
    if(!done)return
    try{
      const marks:Mark[]=JSON.parse(rawMarks||'[]')
      const {rounds}=summarize(metadata.match,marks)
      return {
        kills:marks.filter(m=>m.kind==='Kill').length,
        deaths:marks.filter(m=>m.kind==='Death').length,
        best:duration?smartHighlights(marks,rounds,duration,prefs).length:null,
        mode:metadata.modeOverride||metadata.match?.mode||'Analyzed'
      }
    }catch{return}
  },[done,metadata,rawMarks,prefs,duration])
  function analyze(){if(job)void cancel(job);else enqueue([v])}
  function rename(value:string){
    const alias=value.trim()
    set(aliasKey(v),alias===v.name?'':alias)
    refresh(n=>n+1)
    show(null)
  }
  return <div className="recording-slot" onContextMenu={e=>{
    if(menu)return
    e.preventDefault()
    const box=e.currentTarget.getBoundingClientRect()
    show({x:e.clientX||box.left+16,y:e.clientY||box.top+16})
  }}>
    <button className="rc-recording" title={v.name} onClick={()=>open(v)}>
      <RecordingCover key={v.size} path={v.path} modified={v.modified} size={v.size} onDuration={measure}/>
      <div className="rc-meta">
        <b>{name}</b>
        <small>{new Date(v.modified).toLocaleString()} · {sizeLabel(v.size)}</small>
      </div>
      <div className="rc-stars" title={stars+' starred markers'}><Star size={14} fill={stars?'currentColor':'none'}/>{stars}</div>
      {duration>0&&<span className="rc-duration">{clock(duration)}</span>}
      {stats&&<span className="rc-summary">
        <strong>{stats.mode}</strong><span>{stats.kills}K / {stats.deaths}D</span>
        {stats.best!=null&&<span>{stats.best} {stats.best===1?'pick':'picks'}</span>}
      </span>}
    </button>
    {canScan&&<button className={'queue-one'+(current?' scanning':done?' analyzed':'')}
      disabled={disabled}
      aria-label={(current?'Cancel analysis of ':done?'Analyze again ':'Analyze ')+name}
      title={current?'Cancel analysis':done?'Analyze again':'Add to analysis queue'}
      onClick={analyze}>{label}{current?' ×':''}</button>}
    <button className="rc-more" aria-label={'Recording options for '+name} title="Recording options" aria-haspopup="dialog"
      onClick={e=>{const box=e.currentTarget.getBoundingClientRect();show({x:box.left,y:box.bottom+4})}}><Ellipsis/></button>
    {menu&&<RecordingOptions key={menu==='rename'?'rename':'actions'} menu={menu} original={v.name} name={name}
      open={()=>open(v)} action={action} analyze={canScan&&!disabled?analyze:undefined} close={()=>show(null)}
      startRename={()=>show('rename')} rename={rename}/>}
  </div>
})

function RecordingOptions({menu,original,name,open,action,analyze,close,startRename,rename}:{
  menu:{x:number,y:number}|'rename',original:string,name:string,open:()=>void,action:string,analyze?():void,
  close:()=>void,startRename:()=>void,rename:(value:string)=>void
}){
  const dialog=useRef<HTMLDialogElement>(null)
  const input=useRef<HTMLInputElement>(null)
  useLayoutEffect(()=>{
    const el=dialog.current!
    el.showModal()
    if(menu!=='rename'){
      el.style.left=Math.max(8,Math.min(menu.x,innerWidth-el.offsetWidth-8))+'px'
      el.style.top=Math.max(8,Math.min(menu.y,innerHeight-el.offsetHeight-8))+'px'
    }else input.current?.select()
    return ()=>el.close()
  },[menu])
  return <dialog ref={dialog} aria-label={menu==='rename'?'Rename recording':'Recording options'}
    className={menu==='rename'?'rc-rename':'rc-actions'} onCancel={close}
    onClick={e=>{if(e.target===e.currentTarget)close()}}>
    {menu==='rename'?<form onSubmit={e=>{e.preventDefault();rename(input.current!.value)}}>
      <h3>Rename recording</h3>
      <label>Display name<input ref={input} maxLength={100} defaultValue={name} placeholder={original}/></label>
      <p>The original file stays unchanged. Clear the name to use <strong>{original}</strong>.</p>
      <div className="row"><button type="button" onClick={close}>Cancel</button><button className="primary">Save name</button></div>
    </form>:<div>
      <button onClick={()=>{close();open()}}><Play/>Open recording</button>
      <button disabled={!analyze} onClick={()=>{close();analyze?.()}}><ScanLine/>{action}</button>
      <button onClick={startRename}><Pencil/>Rename</button>
    </div>}
  </dialog>
}
