import * as store from './store'
import {Timeline} from './Timeline'
import {Details,Options,Highlights} from './Highlights'
import {stamp,valid,suggest,defaults,type Clip,type Settings} from './clips'
import {Scissors,Settings2,StepBack,StepForward,Repeat} from 'lucide-react'
import {useState,useRef,useEffect} from 'react'
import {createRoot} from 'react-dom/client'
import {convertFileSrc,invoke,isTauri} from '@tauri-apps/api/core'
import {Star,Play,Pause,RotateCcw,RotateCw,Trash2,Clapperboard,Keyboard,ArrowLeft,HardDrive,X,CirclePlay,RefreshCw,Download,Crosshair,Volume2,VolumeX,ChevronDown,Timer} from 'lucide-react'
import {csv,xml,ranges,reviewTime,type Mark} from './review'
import {Analysis,automatic,mergeDetections,type Detection} from './Analysis'
import './style.css'
import {Library} from './Library'
import './clipping.css'

type Vod={name:string,path:string,modified:number,size:number}
const sample:Vod={name:'Practice timeline',path:'',modified:0,size:0}
const colors:Record<string,string>={'Kill':'#83d8ff','Death':'#ff8179','Clutch':'#c1a3ff','Ace':'#ffcf6e','Round':'#90bffe','Match start':'#70e2dd','Match end':'#70e2dd'}
const examples=['Match start','Round','Kill','Death','Round','Kill','Kill','Clutch','Ace','Match end'].map((kind,i)=>({id:String(i),kind,time:[4,24,47,65,102,119,126,132,211,235][i],favorite:[5,6,7,8].includes(i),note:['','','Sheriff one tap','','','Entry','','1v3 • post-plant','Clean sweep',''][i]}))
function clock(t:number){return [Math.floor(t/60),Math.floor(t%60)].map(n=>String(n).padStart(2,'0')).join(':')}
function App(){
 const [files,setFiles]=useState<Vod[]>([]),[vod,select]=useState<Vod|null>(null),[error,warn]=useState(''),[busy,setBusy]=useState(false)
 const [stars,filter]=useState(false),[help,show]=useState(false)
 const [high,page]=useState(false),[options,settings]=useState(false),[locked,lock]=useState(false)
 const [initial,start]=useState<Clip|null>(null),[failure,fail]=useState('')
 const [clips,list]=useState<Clip[]>(()=>JSON.parse(store.get('roundcut:clips')??'[]'))
 const [prefs,configure]=useState<Settings>(()=>({...defaults,...JSON.parse(store.get('roundcut:settings')??'{}')}))
 function update(next:Clip[]){store.set('roundcut:clips',JSON.stringify(next));list(next)}
 function source(c:Clip){return files.find(f=>f.path===c.path&&f.modified===c.modified)}
 useEffect(()=>{
  function failed(e:Event){fail((e as CustomEvent<string>).detail)}
  window.addEventListener('roundcut-storage-error',failed)
  return ()=>window.removeEventListener('roundcut-storage-error',failed)
 },[])
 async function refresh(){
  setBusy(true)
  try{setFiles(isTauri()?await invoke<Vod[]>('list_vods'):[]);warn('')}
  catch(e){warn(String(e))}finally{setBusy(false)}
 }
 useEffect(()=>{void refresh()},[])
 useEffect(()=>{
  function dismiss(e:KeyboardEvent){if(e.key==='Escape'){show(false);settings(false)}}
  window.addEventListener('keydown',dismiss)
  return ()=>window.removeEventListener('keydown',dismiss)
 },[])
 const brand=<b className="brand"><i/>Roundcut</b>
 const shortcuts=<><button className="shortcut" title="Clip settings" onClick={()=>settings(true)}><Settings2 size={17}/>Clip settings</button><button className="shortcut" onClick={()=>show(true)}><Keyboard size={17}/>Shortcuts</button></>
 const heading=high?'Highlights':stars?'Favorites':'Recordings'
 return <>{vod?<main className="studio">
 <header>{brand}<button onClick={()=>{start(null);select(null)}}><ArrowLeft size={16}/>{heading}</button>
 <label><select aria-label="Recording" value={vod.path} onChange={e=>{start(null);select(files.find(f=>f.path===e.target.value)??sample)}}>
 {files.map(f=><option key={f.path} value={f.path}>{f.name}</option>)}<option value="">Practice timeline</option></select><ChevronDown size={17}/></label>
 <div className="grow"/>{shortcuts}</header>
 <Review key={vod.path+vod.modified} vod={vod} initial={initial} prefs={prefs} collections={[...new Set(clips.map(c=>c.collection).filter(Boolean))]} saveClip={clip=>update([clip,...clips.filter(c=>c.id!==clip.id)])}/></main>:
 <div className="shell"><nav>{brand}
 <small>WORKSPACE</small>
 <button disabled={locked} aria-current={!high&&!stars} onClick={()=>{page(false);filter(false)}}><Clapperboard/>{'Recordings'}<span>{files.length}</span></button>
 <button disabled={locked} aria-current={!high&&stars} onClick={()=>{page(false);filter(true)}}><Star/>Favorites</button>
 <button disabled={locked} aria-current={high} onClick={()=>page(true)}><Scissors/>Highlights<span>{clips.length}</span></button>
 <small>LEARN</small>
 <button disabled={locked} onClick={()=>select(sample)}><CirclePlay/>Practice</button>
 {shortcuts}
 <div className="grow"/>
 <div className="disk"><HardDrive size={17}/>Local storage</div>
 <span className="path">M:\VOD</span>
 <span className="size">{(files.reduce((n,f)=>n+f.size,0)/1e9).toFixed(2)} GB of recordings</span>
 </nav>
 <main className="libraryMain"><div className="libheading"><h1>{heading}</h1><div className="grow"/>
 <button disabled={busy||locked} onClick={refresh} title="Refresh recordings"><RefreshCw size={15}/>{busy?'Scanning…':'Refresh'}</button></div>
 {error&&<p role="alert">{error}</p>}
 {high?<Highlights clips={clips} update={update} lock={lock} available={c=>!!source(c)} open={c=>{start(c);select(source(c)!)}}/>:<Library files={files} sample={sample} open={select} favorites={stars}/>}</main></div>}
 {failure&&<div role="alert" className="failure">{failure}</div>}
 {options&&<Options prefs={prefs} close={()=>settings(false)} save={v=>{configure(v);store.set('roundcut:settings',JSON.stringify(v))}}/>}
 {help&&<div className="shade" onClick={()=>show(false)}><div role="dialog" aria-modal="true" aria-label="Review shortcuts" onClick={e=>e.stopPropagation()}>
 <div className="row"><strong>Review shortcuts</strong><div className="grow"/><button autoFocus aria-label="Close" onClick={()=>show(false)}><X/></button></div>
 {Object.entries({'Space':'Play or pause','←  /  →':'Skip 5 seconds',K:'Mark kill',D:'Mark death',C:'Mark clutch',A:'Mark ace','I / O':'Set clip start / end',', / .':'Step one frame (60 fps)',L:'Loop clip','Shift + click':'Jump to exact marker'}).map(([k,v])=><p key={k}>{v}<kbd>{k}</kbd></p>)}</div></div>}</>
}
function Review({vod,initial,prefs,saveClip,collections}:{vod:Vod,initial:Clip|null,prefs:Settings,saveClip:(c:Clip)=>void,collections:string[]}){
 const demo=!vod.path, video=useRef<HTMLVideoElement>(null),key='review:'+vod.path+':'+vod.modified
 const [marks,set]=useState<Mark[]>(()=>{
  if(demo)return examples
  const stored:Mark[]=JSON.parse(store.get(key)??'[]')
  return stored.filter(m=>m&&typeof m.id==='string'&&Number.isFinite(m.time)).sort((a,b)=>a.time-b.time)
 })
 const [analysis,saveAnalysis]=useState<{complete:boolean,dismissed:Pick<Mark,'kind'|'time'>[]}>(()=>{
  if(!demo){
   const saved=store.get('analysis:'+key)
   if(saved)return JSON.parse(saved)
  }
  return {complete:marks.some(automatic),dismissed:[]}
 })
 const [t,time]=useState(demo?132:0),[d,duration]=useState(demo?240:0),[playing,play]=useState(false),[mute,muteSet]=useState(false)
 const [filter,by]=useState('All'),[status,msg]=useState(''),[speed,rate]=useState(1),[chosen,choose]=useState(demo?'7':'')
 const [range,rangeSet]=useState<{start:number,end:number}|null>(initial),[loop,repeat]=useState(!!initial)
 const [editing,edit]=useState(initial),[draft,details]=useState<Clip|null>(null)
 const cuts=ranges(marks,d), current=marks.find(m=>m.id===chosen)
 const visible=marks.filter(m=>filter==='All'||(filter==='Stars'?m.favorite:filter==='Auto'?automatic(m):m.kind===filter))
 function update(next:Mark[],metadata=analysis,notice=''){
  set([...next].sort((a,b)=>a.time-b.time));msg(notice)
  saveAnalysis(metadata)
  if(!demo)try{
   store.set(key,JSON.stringify(next))
   if(metadata!==analysis)store.set('analysis:'+key,JSON.stringify(metadata))
  }catch{msg('Local save failed. Export a CSV before leaving.')}
 }
 function applyHits(hits:Detection[]){
  const merged=mergeDetections(marks,hits,analysis.dismissed)
  if(!merged.some(m=>m.id===chosen))choose('')
  by('All')
  update(merged,{...analysis,complete:true},hits.length?'Analysis complete. Check Auto markers before exporting.':'No kills or deaths detected. Check the HUD and recording resolution.')
 }
 function correct(m:Mark,patch?:Partial<Mark>){
  const metadata=automatic(m)?{...analysis,dismissed:[...analysis.dismissed,{kind:m.kind,time:m.time}]}:analysis
  const kept=marks.filter(item=>item!==m)
  if(patch){
   // Timing or type changes turn a suggestion into a protected manual marker.
   const revised={...m,...patch,id:crypto.randomUUID()}
   kept.push(revised)
   choose(revised.id);by('All');rangeSet(suggest(revised.time,d,prefs));repeat(false)
  }else {choose('');clearRange()}
  update(kept,metadata)
 }
 function change(m:Mark,patch:Partial<Mark>){update(marks.map(item=>item.id===m.id?{...item,...patch}:item))}
 function seek(value:number){
  const pos=Math.min(d,Math.max(0,value));time(pos)
  if(range&&(pos<range.start||pos>=range.end))repeat(false)
  if(video.current&&d)video.current.currentTime=pos
 }
 function clearRange(){rangeSet(null);edit(null);repeat(false)}
 function jump(m:Mark,exact:boolean){
  if(!d)return
  choose(m.id);edit(null);repeat(false);msg('')
  rangeSet(suggest(m.time,d,prefs))
  seek(exact?m.time:reviewTime(m,prefs.preRoll))
 }
 function trim(start:number,end:number){
  if(!valid(start,end,d)){msg('Set the end at least one frame after the start.');return}
  rangeSet({start,end});repeat(false);msg('')
 }
 function edge(inPoint:boolean){
  const now=video.current?.currentTime??t
  if(inPoint)trim(now,range?.end??d)
  else trim(range?.start??0,now)
 }
 function pause(){video.current?.pause();play(false)}
 function frame(dir:number){pause();seek((video.current?.currentTime??t)+dir/60)}
 function preview(){
  if(!range||!d)return
  if(loop){repeat(false);return}
  seek(range.start);repeat(true)
  if(!playing)toggle()
 }
 useEffect(()=>{
  if(!range||!loop||!playing)return
  let handle=0
  const check=()=>{
   const el=video.current
   if(el&&el.currentTime>=range.end)el.currentTime=range.start
   handle=requestAnimationFrame(check)
  }
  if(!demo)check()
  return ()=>cancelAnimationFrame(handle)
 },[loop,range,playing,demo])
 function prepare(){
  if(!range||demo||!valid(range.start,range.end,d))return
  pause()
  const base=editing??{id:'',name:(current?.kind??'Highlight')+' '+stamp(current?.time??range.start),weapon:'',kind:current?.kind??'',tags:'',notes:current?.note??'',collection:'',rating:0,published:false,exported:''}
  const changed=editing&&(editing.start!==range.start||editing.end!==range.end)
  details({...base,path:vod.path,modified:vod.modified,duration:d,start:range.start,end:range.end,...(changed?{exported:'',published:false}:{})})
 }
 function commit(c:Clip){
  const item={...c,id:c.id||crypto.randomUUID()}
  saveClip(item);edit(item);details(null)
  store.flush().then(()=>msg('Saved “'+item.name+'” to Highlights.')).catch(e=>msg(String(e)))
 }
 function markerProps(m:Mark){
  const preview=reviewTime(m,prefs.preRoll)
  const hint=preview<m.time?' · Preview from '+clock(preview)+' · Shift-click for exact time':''
  return {
   title:m.kind+' '+clock(m.time)+hint,
   onClick:(e:React.MouseEvent<HTMLButtonElement>)=>{
    jump(m,e.shiftKey)
   }
  }
 }
 function toggle(){
  if(!d)return
  if(video.current){if(playing)video.current.pause();else void video.current.play().catch(()=>msg('Playback unavailable. Check your MP4.'))}
  else{if(t>=d)time(0);play(!playing)}
 }
 useEffect(()=>{
  if(!playing||!demo)return
  const tick=setInterval(()=>time(old=>Math.min(d,old+0.1*speed)),100)
  return ()=>clearInterval(tick)
 },[demo,playing,d,speed])
 useEffect(()=>{if(demo&&loop&&range&&t>=range.end)time(range.start);else if(t>=d&&demo)play(false)},[t,d,demo,range,loop])
 function add(kind:string){
  if(!d)return
  const mark={id:crypto.randomUUID(),kind,time:video.current?.currentTime??t,note:'',favorite:false}
  update([...marks,mark]);choose(mark.id);edit(null);repeat(false);rangeSet(suggest(mark.time,d,prefs));by('All')
 }
 useEffect(()=>{
  function onKey(e:KeyboardEvent){
   if(e.key==='Escape')details(null)
   if(document.querySelector('[role=dialog]')||e.ctrlKey||e.altKey||e.metaKey||(e.target as HTMLElement).matches('input,select,textarea'))return
   if(d&&!e.repeat&&['i','o','l'].includes(e.key))e.key==='l'?preview():edge(e.key==='i')
   if(d&&(e.key===','||e.key==='.'))frame(e.key==='.'?1:-1)
   if(e.code==='Space'){e.preventDefault();toggle()}
   if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();seek(t+(e.key==='ArrowLeft'?-5:5))}
   if(!e.repeat&&['k','d','c','a'].includes(e.key))add(({k:'Kill',d:'Death',c:'Clutch',a:'Ace'} as Record<string,string>)[e.key])
  }
  window.addEventListener('keydown',onKey);return ()=>window.removeEventListener('keydown',onKey)
 })
 async function save(ext:string){
  try{const content=ext==='csv'?csv(marks):xml(marks,d,vod.path)
   const name=(demo?'Sample':'Roundcut')+'-'+Date.now()+'.'+ext
   if(isTauri())msg('Saved '+await invoke<string>('save_export',{name,content}))
   else {const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([content]));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)}
  }catch(e){msg(String(e))}
 }
 return <div className="grid"><section>
 <div className="viewer">{demo?<div className="demo">
 <div className="rings"><div style={{transform:"rotate("+t*6+"deg)"}}/></div><div className="tag">PRACTICE  /  SAMPLE DATA</div>
 <Crosshair size={44} strokeWidth={1.2}/><strong>{[...marks].reverse().find(m=>m.time<=t)?.kind??'Ready'}</strong>
 <span>Try a marker or press K to add a kill</span></div>:
 <video ref={video} src={convertFileSrc(vod.path)} onLoadedMetadata={e=>{
 const el=e.currentTarget, resume=Number(store.get('position:'+key))
 duration(Number.isFinite(el.duration)?el.duration:0)
 if(initial){el.currentTime=initial.start;void el.play().catch(()=>msg('Press Space to preview this clip.'))}
 else if(resume>0&&resume<el.duration-2)el.currentTime=resume
}} onTimeUpdate={e=>{
 const now=e.currentTarget.currentTime
 time(now)
 if(Math.floor(now)!==Math.floor(t))store.set('position:'+key,String(Math.floor(now)))
}} onEnded={e=>{if(loop&&range){e.currentTarget.currentTime=range.start;void e.currentTarget.play().catch(()=>repeat(false))}}} onPlay={()=>play(true)} onPause={()=>play(false)} muted={mute} onClick={toggle} onError={()=>msg('Could not play this file. Finish recording and use H.264 MP4.')}/>}</div>
 <div className="controls"><button className="primary" disabled={!d} title="Play / pause (Space)" onClick={toggle}>{playing?<Pause/>:<Play/>}</button>
 <button title="Back 5 seconds" onClick={()=>seek(t-5)}><RotateCcw/></button><button title="Forward 5 seconds" onClick={()=>seek(t+5)}><RotateCw/></button>
 <button disabled={!d} title="Previous frame at 60 fps (,)" onClick={()=>frame(-1)}><StepBack/></button><button disabled={!d} title="Next frame at 60 fps (.)" onClick={()=>frame(1)}><StepForward/></button>
 <b>{clock(t)} <span>/ {clock(d)}</span></b><div className="grow"/>
 {!demo&&<button title="Toggle sound" onClick={()=>muteSet(!mute)}>{mute?<VolumeX/>:<Volume2/>}</button>}
 <select aria-label="Speed" value={speed} onChange={e=>{rate(+e.target.value);if(video.current)video.current.playbackRate=+e.target.value}}>{[0.5,1,1.5,2].map(n=><option key={n} value={n}>{n}×</option>)}</select></div>
 <Timeline marks={visible} duration={d} time={t} path={vod.path} chosen={chosen} seek={seek} jump={jump} trim={trim} start={range?.start??null} end={range?.end??null}/>
 <div className="trimbar">
 <button title="Set start (I)" disabled={!d} onClick={()=>edge(true)}>IN <b>{range?stamp(range.start):'–'}</b></button>
 <button title="Set end (O)" disabled={!d} onClick={()=>edge(false)}>OUT <b>{range?stamp(range.end):'–'}</b></button>
 <span>{range? (range.end-range.start).toFixed(2)+'s':''}</span><div className="grow"/>
 <button title="Loop range (L)" disabled={!d||!range} aria-pressed={loop} onClick={preview}><Repeat/>Loop</button>
 <button disabled={!range} title="Clear range" onClick={clearRange}><X/></button>
 <button className="primary" disabled={demo||!d||!range} onClick={prepare}><Scissors/>{editing?'Edit clip':'Save clip'}</button>
 </div>
 {draft&&<Details clip={draft} save={commit} collections={collections} close={()=>details(null)}/>}
 <div className="tools">{Object.keys(colors).slice(0,4).map(k=><button disabled={!d} key={k} onClick={()=>add(k)}><i style={{background:colors[k]}}/>{k}<kbd>{k[0]}</kbd></button>)}
 <select disabled={!d} value="" aria-label="More markers" onChange={e=>add(e.target.value)}><option disabled value="">+ More</option>{Object.keys(colors).slice(4).map(k=><option key={k}>{k}</option>)}</select></div>
 </section>
 <aside>
 {!demo&&<Analysis path={vod.path} marks={marks} complete={analysis.complete} apply={applyHits} message={msg}/>}
 <div className="row top"><strong>Markers <span>{visible.length}</span></strong><div className="grow"/><select aria-label="Filter markers" value={filter} onChange={e=>by(e.target.value)}>{['All','Stars',...(demo?[]:['Auto']),...Object.keys(colors)].map(k=><option key={k}>{k}</option>)}</select></div>
 <div className="list">{visible.map(m=><div className={'row '+(chosen===m.id?'active':'')} key={m.id}>
 <button className="jump" {...markerProps(m)}><i style={{background:colors[m.kind]}}/><b>{clock(m.time)}</b>{m.kind}{automatic(m)&&<small>Auto</small>}</button>
 <button className={m.favorite?'star':''} title="Toggle favorite" onClick={()=>change(m,{favorite:!m.favorite})}><Star fill={m.favorite?'currentColor':'none'}/></button></div>)}
 {!visible.length&&<p>No markers here yet.</p>}</div>
 {current&&<div className="row edit">
 {!demo&&<div className="correction">
 <select aria-label="Selected marker type" value={current.kind} onChange={e=>correct(current,{kind:e.target.value})}>{Object.keys(colors).map(k=><option key={k}>{k}</option>)}</select>
 <button disabled={!d} title="Move marker to current playback position" onClick={()=>correct(current,{time:video.current?.currentTime??t})}><Timer/>Set time</button>
 </div>}
 <input aria-label="Marker note" placeholder={'Note for '+clock(current.time)} value={current.note} onChange={e=>change(current,{note:e.target.value})}/><button title="Delete selected marker" onClick={()=>correct(current)}><Trash2/></button></div>}
 <footer><strong>{cuts.length} favorite clips · {clock(cuts.reduce((a,c)=>a+c.end-c.start,0))}</strong>
 <p>Stars merge overlapping 8s before / 4s after cuts.</p>
 <div className="row"><button className="primary" disabled={!cuts.length||demo} title={demo?'Requires a recording':'Experimental • 1080p60 stereo'} onClick={()=>save('xml')}><Download/>Resolve XML</button><button disabled={!marks.length} onClick={()=>save('csv')}>CSV</button></div></footer></aside>
 <div className="info" role="status">{status||(demo?'Practice changes reset when you leave. Open a recording to save markers and export XML.':'Select a marker to suggest a clip • I / O to trim • L to loop • Save clip to add it to Highlights')}</div></div>
}
const root=createRoot(document.getElementById('root')!)
store.initialize().then(()=>root.render(<App/>)).catch(e=>root.render(<p role="alert">Cannot open your library. {String(e)}</p>))
