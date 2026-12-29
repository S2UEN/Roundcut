import {exportPath} from './Setup'
import {useState} from 'react'
import {Channel,invoke} from '@tauri-apps/api/core'
import {Clapperboard,Download,Play,Scissors,Star,Trash2,X} from 'lucide-react'
import {clipXml} from './review'
import {stamp,type Clip,type Settings} from './clips'
import {flush} from './store'

export function Options({prefs,save,close}:{prefs:Settings,save:(v:Settings)=>void,close:()=>void}){
 const [v,edit]=useState(prefs)
 return <div className="shade"><form className="sheet" role="dialog" aria-label="Clip settings" onSubmit={e=>{e.preventDefault();save(v);close()}}>
 <div className="row"><strong>Clip settings</strong><div className="grow"/><button type="button" aria-label="Close" onClick={close}><X/></button></div>
 <p>Preview timing affects playback only. Clip timing applies to new selections. The gap controls rapid streaks and Team Deathmatch groups. Round multi-kills count all kills in a round.</p>
 {([['preRoll','Preview lead-in'],['before','Clip before event'],['after','Clip after event'],['gap','Max gap between kills']] as const).map(([key,label])=><label key={key}>{label} (seconds)<input required type="number" step=".5" min={key==='preRoll'?0:.5} max={60} value={v[key]} onChange={e=>edit({...v,[key]:Number(e.target.value)})}/></label>)}
 <button className="primary">Save settings</button></form></div>
}

export function Details({clip,save,close,collections}:{clip:Clip,save:(c:Clip)=>void,close:()=>void,collections:string[]}){
 const [c,edit]=useState(clip)
 function field(key:'name'|'weapon'|'kind'|'tags'|'collection'|'notes',label:string,placeholder:string){
  return <label>{label}<input autoFocus={key==='name'} required={key==='name'} maxLength={key==='notes'?500:90} list={key==='collection'?'collections':undefined} value={c[key]} placeholder={placeholder} onChange={e=>edit({...c,[key]:e.target.value})}/></label>
 }
 return <div className="shade"><form role="dialog" className="sheet" aria-label="Highlight details" onSubmit={e=>{e.preventDefault();if(c.name.trim()) save({...c,name:c.name.trim(),collection:c.collection.trim()})}}>
 <div className="row"><strong>{c.id?'Edit highlight':'New highlight'}</strong><div className="grow"/><button type="button" aria-label="Close" onClick={close}><X/></button></div>
 <div className="cutcode">{stamp(c.start)} — {stamp(c.end)} · {(c.end-c.start).toFixed(2)}s</div>
 {field('name','Name','Highlight title')}
 <div className="pair">{field('weapon','Weapon','Sheriff')}{field('kind','Type','One tap')}</div>
 {field('collection','Collection','Create or choose a collection')}
 <datalist id="collections">{collections.map(n=><option key={n}>{n}</option>)}</datalist>
 {field('tags','Tags','flick, headshot')}{field('notes','Notes','What stood out?')}
 <div className="row rating">{[1,2,3,4,5].map(n=><button type="button" key={n} aria-label={'Rate '+n} onClick={()=>edit({...c,rating:n===c.rating?0:n})}><Star color={n<=c.rating?'#ffd174':'#788899'} fill={n<=c.rating?'#ffd174':'none'}/></button>)}
 <div className="grow"/><button className="primary" disabled={!c.name.trim()}>{c.id?'Update highlight':'Save highlight'}</button></div>
 </form></div>
}

type Props={folder:string,needsTools:boolean,openSetup:()=>void,clips:Clip[],update:(clips:Clip[])=>void,open:(clip:Clip)=>void,available:(c:Clip)=>boolean,lock:(v:boolean)=>void}
export function Highlights({folder,needsTools,openSetup,clips,update,open,available,lock}:Props){
 const [ids,pick]=useState<string[]>([]), [query,search]=useState(''),[group,filter]=useState(''),[rating,minimum]=useState(0)
 const [mode,choose]=useState('precise'),[status,report]=useState(''),[progress,tick]=useState<number|null>(null)
 const [remove,confirm]=useState(''),[weapon,arm]=useState(''),[kind,type]=useState('')
 const busy=progress!==null
 const visible=clips.filter(c=>(!group||group===c.collection)&&(!weapon||weapon===c.weapon)&&(!kind||kind===c.kind)&&c.rating>=rating&&[c.name,c.tags,c.notes,c.collection,c.weapon,c.kind,c.path].join(' ').toLowerCase().includes(query.toLowerCase()))
 const selected=ids.map(id=>clips.find(c=>c.id===id)).filter((c):c is Clip=>!!c)
 const options=(k:'weapon'|'kind'|'collection')=>[...new Set(clips.map(c=>c[k]).filter(Boolean))].sort().map(v=><option key={v}>{v}</option>)
 async function run(){
  if(mode!=='xml'&&needsTools){openSetup();return}
  lock(true);tick(0);report('')
  try{
   if(selected.some(c=>!available(c)))throw Error('A recording has changed or is offline. Refresh your library.')
   let saved:string[]
   if(mode==='xml'){
     const path=await invoke<string>('save_export',{name:'Highlights-'+Date.now()+'.fcpxml',content:clipXml(selected)})
     saved=selected.map(()=>path)
   }else{
     const onProgress=new Channel<number>(n=>tick(n))
     saved=await invoke<string[]>('export_clips',{clips:selected.map(({path,name,start,end})=>({path,name,start,end})),precise:mode==='precise',onProgress})
   }
   update(clips.map(c=>ids.includes(c.id)?{...c,exported:saved[ids.indexOf(c.id)]}:c))
   await flush()
   report('Saved '+saved[0]+(mode!=='xml'&&saved.length>1?' and '+(saved.length-1)+' more':''))
  }catch(e){report(String(e))}finally{lock(false);tick(null)}
 }
 if(!clips.length)return <div className="rc-empty rc-library"><Clapperboard size={52} color="var(--ice)"/><h2>No saved highlights</h2><p>Open a recording, select a kill and adjust the suggested clip. Use Save clip to keep it here.</p></div>
 return <div className="highlights">
 <div className="filters"><input type="search" aria-label="Search highlights" placeholder="Search names, tags or notes" value={query} onChange={e=>search(e.target.value)}/>
 <select aria-label="Collection" value={group} onChange={e=>filter(e.target.value)}><option value="">All collections</option>{options('collection')}</select>
 <select aria-label="Weapon" value={weapon} onChange={e=>arm(e.target.value)}><option value="">All weapons</option>{options('weapon')}</select>
 <select aria-label="Type" value={kind} onChange={e=>type(e.target.value)}><option value="">All types</option>{options('kind')}</select>
 <select aria-label="Minimum rating" value={rating} onChange={e=>minimum(+e.target.value)}><option value={0}>Any rating</option>{[1,2,3,4,5].map(n=><option key={n} value={n}>{n}★ or more</option>)}</select></div>
 <div className="batch"><div className="row">
 <button disabled={busy} onClick={()=>pick(ids.length?[]:visible.filter(available).map(c=>c.id))}>{ids.length?'Clear':'Select all'}</button>
 <b>{ids.length} selected · {selected.reduce((s,c)=>s+c.end-c.start,0).toFixed(1)}s</b><div className="grow"/>
 <select aria-label="Export mode" disabled={busy} value={mode} onChange={e=>choose(e.target.value)}><option value="precise">Precise MP4</option><option value="fast">Fast MP4</option><option value="xml">Resolve XML</option></select>
 <button className="primary" onClick={run} disabled={busy||!ids.length}><Download/>{busy?progress+'%':needsTools&&mode!=='xml'?'Set up FFmpeg':'Export selected'}</button></div>
 <p>{mode==='xml'?'One 1080p60 stereo timeline (.fcpxml) in selection order. Keep your originals in place.':mode==='fast'?'Copies streams without re-encoding. Start times depend on keyframes.':'Re-encodes each selection with H.264 for precise cuts.'} · {folder?exportPath(folder):"Choose a recording folder"}</p>
 {status&&<div className="notice" role="status">{status}</div>}</div>
 {!visible.length&&<p>No clips match these filters.</p>}
 {visible.map(c=><div className="cliprow" key={c.id}>
 <input type="checkbox" disabled={busy||!available(c)} aria-label={'Select '+c.name} checked={ids.includes(c.id)} onChange={e=>pick(e.target.checked?[...ids,c.id]:ids.filter(x=>x!==c.id))}/>
 <button title="Open and preview" disabled={busy||!available(c)} onClick={()=>open(c)}><Play/></button>
 <div className="cliptitle"><b>{c.name}</b><span>{[c.collection,c.weapon,c.kind,c.tags].filter(Boolean).join(' / ')}</span>
 <small>{available(c)?c.path.split(/[\\/]/).pop():'Source changed or offline'} · {stamp(c.start)} – {stamp(c.end)}</small>
 {c.notes&&<span>{c.notes}</span>}</div>
 <div className="clipbits"><b>{(c.end-c.start).toFixed(1)}s</b><span>{'★'.repeat(c.rating)}</span><small title={c.exported}>{c.exported?'Exported':'Draft'}</small></div>
 <label><input type="checkbox" disabled={busy} checked={c.published} onChange={()=>update(clips.map(x=>x===c?{...c,published:!c.published}:x))}/>Published</label>
 <button disabled={busy||!available(c)} title="Edit clip" onClick={()=>open(c)}><Scissors/></button>
 {remove===c.id?<><button disabled={busy} onClick={()=>{update(clips.filter(x=>x!==c));pick(ids.filter(x=>x!==c.id));confirm('')}}>Remove clip</button><button onClick={()=>confirm('')}>Cancel</button></>:<button title="Remove reference only" disabled={busy} onClick={()=>confirm(c.id)}><Trash2/></button>}
 </div>)}</div>
}
