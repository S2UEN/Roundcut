import {smartHighlights,type SmartHighlight} from './smart'
import {BestMoments,KillDetails} from './BestMoments'
import {RoundBar,Rounds} from './Rounds'
import {summarize,type Round,type Match} from './match'
import {Setup,type ToolsStatus} from './Setup'
import {Settings as Gear} from 'lucide-react'
import {useMemo} from 'react'
import {chains,type Chain} from './chains'
import {ChainList} from './ChainList'
import {Shortcuts,actionFor,keyLabel} from './Shortcuts'
import {usePlayer,quickExport} from './player'
import {Maximize,Minimize,RectangleHorizontal} from 'lucide-react'
import * as store from './store'
import {Timeline} from './Timeline'
import {Details,Options,Highlights} from './Highlights'
import {stamp,valid,suggest,defaults,type Clip,type Settings} from './clips'
import {Scissors,Settings2,StepBack,StepForward,Repeat} from 'lucide-react'
import {useState,useRef,useEffect} from 'react'
import {createRoot} from 'react-dom/client'
import {convertFileSrc,invoke,isTauri} from '@tauri-apps/api/core'
import {Star,Play,Pause,RotateCcw,RotateCw,Trash2,Clapperboard,Keyboard,ArrowLeft,HardDrive,X,CirclePlay,RefreshCw,Download,Crosshair,Volume2,VolumeX,ChevronDown,Timer} from 'lucide-react'
import {csv,xml,markerLabel,ranges,reviewTime,type Mark} from './review'
import {Analysis,automatic,cancelAll,loadQueue} from './Analysis'
import './style.css'
import {Library,displayName} from './Library'
import {RecoveryStartup} from './Recovery'
import './clipping.css'
import './player.css'
import './cinematic.css'
import {settled,type Vod} from './watch'
import {QueuePanel} from './QueuePanel'

const sample:Vod={name:'Practice timeline',path:'',modified:0,size:0}
const colors:Record<string,string>={'Kill':'#78efc8','Death':'#ff8d82','Clutch':'#c1a3ff','Ace':'#ffcf6e','Round':'#90bffe','Match start':'#70e2dd','Match end':'#70e2dd'}
const examples=['Match start','Round','Kill','Death','Round','Kill','Kill','Clutch','Ace','Match end'].map((kind,i)=>({id:String(i),kind,time:[4,24,47,65,102,119,124,132,211,235][i],favorite:[5,6,7,8].includes(i),note:['','','Sheriff one tap','','','Entry','','1v3 • post-plant','Clean sweep',''][i]}))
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
 const [folder,rootFolder]=useState(''),[setup,configureApp]=useState(false)
 const [tools,setTools]=useState<ToolsStatus|null>(null),[toolError,toolsWarn]=useState('')
 const [watchError,watchWarn]=useState('')
 const generation=useRef(0)
 const needsTools=isTauri()&&!tools?.directory
 function openSetup(){configureApp(true)}
 async function refresh(){
  generation.current++
  setBusy(true);watchWarn('')
  try{
   if(!isTauri())return
   const status=invoke<ToolsStatus>('tools_status').then(value=>{
    setTools(value);toolsWarn('')
   }).catch(e=>{setTools(null);toolsWarn(String(e))})
   try{
    const path=await invoke<string>('library_path')
    if(folder&&path!==folder)cancelAll()
    rootFolder(path)
    setFiles(path?await invoke<Vod[]>('list_vods'):[])
    warn('')
   }catch(e){setFiles([]);warn(String(e))}
   await status
  }finally{setBusy(false)}
 }
 useEffect(()=>{void refresh()},[])
 useEffect(()=>{
  if(!isTauri()||!folder||busy||setup)return
  let active=true,previous=files,timer:number
  const token=generation.current
  async function check(){
   try{
    const next=await invoke<Vod[]>('list_vods',{knownPaths:previous.map(v=>v.path)})
    if(!active||generation.current!==token)return
    setFiles(settled(files,previous,next))
    previous=next
    watchWarn('');warn('')
   }catch{
    if(active&&generation.current===token)watchWarn('Folder unavailable. Showing the last library until it reconnects.')
   }finally{if(active)timer=window.setTimeout(check,12000)}
  }
  timer=window.setTimeout(check,12000)
  return ()=>{active=false;clearTimeout(timer)}
 },[folder,busy,setup,files])
 useEffect(()=>{
  function dismiss(e:KeyboardEvent){if(e.key==='Escape'){show(false);settings(false)}}
  window.addEventListener('keydown',dismiss)
  return ()=>window.removeEventListener('keydown',dismiss)
 },[])
 const brand=<b className="brand"><i/>Roundcut</b>
 const shortcuts=<><button className="shortcut" title="Clip settings" onClick={()=>settings(true)}><Settings2 size={17}/>Clip settings</button><button className="shortcut" onClick={()=>show(true)}><Keyboard size={17}/>Shortcuts</button></>
 const heading=high?'Highlights':stars?'Favorites':'Recordings'
 return <>{vod?<main className="studio">
 <header>{brand}<button disabled={locked} onClick={()=>{start(null);select(null)}}><ArrowLeft size={16}/>{heading}</button>
 <label><select disabled={locked} aria-label="Recording" value={vod.path} onChange={e=>{start(null);select(files.find(f=>f.path===e.target.value)??sample)}}>
 {files.map(f=><option key={f.path} value={f.path}>{displayName(f)}</option>)}<option value="">Practice timeline</option></select><ChevronDown size={17}/></label>
 <div className="grow"/>{shortcuts}</header>
 <Review needsTools={needsTools} openSetup={openSetup} key={vod.path+vod.modified} vod={vod} initial={initial} clips={clips} lock={lock} prefs={prefs} collections={[...new Set(clips.map(c=>c.collection).filter(Boolean))]} saveClip={clip=>update([clip,...clips.filter(c=>c.id!==clip.id)])}/></main>:
 <div className="shell"><nav>{brand}
 <small>WORKSPACE</small>
 <button disabled={locked} aria-current={!high&&!stars} onClick={()=>{page(false);filter(false)}}><Clapperboard/>{'Recordings'}<span>{files.length}</span></button>
 <button disabled={locked} aria-current={!high&&stars} onClick={()=>{page(false);filter(true)}}><Star/>Favorites</button>
 <button disabled={locked} aria-current={high} onClick={()=>page(true)}><Scissors/>Highlights<span>{clips.length}</span></button>
 <small>TOOLS</small>
 <button disabled={locked} onClick={()=>select(sample)}><CirclePlay/>Practice</button>
 {shortcuts}
 <div className="grow"/>
 {isTauri()&&<button disabled={locked||busy} aria-label="Setup" onClick={openSetup}><Gear/>Setup{needsTools&&!busy&&<span>!</span>}</button>}
 <div className="disk"><HardDrive size={17}/>Local storage</div>
 <span className="path" title={folder}>{folder||'No folder selected'}</span>
 <span className="size">{(files.reduce((n,f)=>n+f.size,0)/1e9).toFixed(2)} GB of recordings</span>
 </nav>
 <main className="libraryMain"><div className="libheading"><h1>{heading}</h1><div className="grow"/>
 <button disabled={busy||locked} onClick={refresh} title="Refresh recordings"><RefreshCw size={15}/>{busy?'Scanning…':'Refresh'}</button></div>
 {watchError&&<p role="status">{watchError}</p>}
 <QueuePanel files={files} disabled={busy||needsTools}/>
 {isTauri()&&!busy&&(error||!folder||needsTools||(!files.length&&!high&&!stars))&&<div className="setup-hint">
 <p>{error||!folder?'Choose your OBS recording folder to load local MP4s.':!files.length?'No MP4s found. Choose a folder or refresh after recording.':'Set up FFmpeg for automatic detection and MP4 export.'}</p>
 <button className="primary" disabled={locked} onClick={openSetup}>{error||!folder||!files.length?'Set up recordings':'Set up FFmpeg'}</button></div>}
 {high?<Highlights key={folder} folder={folder} needsTools={needsTools} openSetup={openSetup} clips={clips} update={update} lock={lock} available={c=>!!source(c)} open={c=>{start(c);select(source(c)!)}}/>:<Library key={folder} prefs={prefs} canScan={isTauri()&&!needsTools&&!busy} files={files} sample={sample} open={select} favorites={stars}/>}</main></div>}
 {setup&&<Setup files={files} folder={folder} count={files.length} error={error} tools={tools} toolError={toolError} refresh={refresh} setTools={v=>{setTools(v);toolsWarn('')}} close={()=>configureApp(false)} reviewing={!!vod}/>}
 {failure&&<div role="alert" className="failure">{failure}</div>}
 {options&&<Options prefs={prefs} close={()=>settings(false)} save={v=>{configure(v);store.set('roundcut:settings',JSON.stringify(v))}}/>}
 {help&&<Shortcuts close={()=>show(false)}/>}</>
}
function Review({needsTools,openSetup,vod,initial,prefs,saveClip,collections,clips,lock}:{needsTools:boolean,openSetup:()=>void,vod:Vod,clips:Clip[],lock:(active:boolean)=>void,initial:Clip|null,prefs:Settings,saveClip:(c:Clip)=>void,collections:string[]}){
 const demo=!vod.path, video=useRef<HTMLVideoElement>(null),key='review:'+vod.path+':'+vod.modified
 const [marks,set]=useState<Mark[]>(()=>{
  if(demo)return examples
  const stored:Mark[]=JSON.parse(store.get(key)??'[]')
  return stored.filter(m=>m&&typeof m.id==='string'&&Number.isFinite(m.time)).sort((a,b)=>a.time-b.time)
 })
 const [analysis,saveAnalysis]=useState<{complete:boolean,match?:Match,removed?:Mark,modeOverride?:string,dismissed:Pick<Mark,'kind'|'time'>[]}>(()=>{
  if(!demo){
   const saved=store.get('analysis:'+key)
   if(saved)return JSON.parse(saved)
  }
  return {complete:marks.some(automatic),dismissed:[]}
 })
 const [t,time]=useState(demo?132:0),[d,duration]=useState(demo?240:0),[playing,play]=useState(false)
 const [filter,by]=useState('All'),[status,msg]=useState(''),[speed,rate]=useState(1),[chosen,choose]=useState(demo?'7':'')
 const [range,rangeSet]=useState<{start:number,end:number}|null>(initial),[loop,repeat]=useState(!!initial)
 const [editing,edit]=useState(initial),[draft,details]=useState<Clip|null>(null)
 const {wide,full,volume,mute,changeVolume,toggleSound,toggleFull,toggleWide}=usePlayer(video,msg)
 const [progress,tick]=useState<number|null>(null)
 const [tab,show]=useState<'markers'|'multi'|'rounds'|'best'>(analysis.match?.rounds.length?'rounds':'markers')
 const summary=useMemo(()=>summarize(analysis.match,marks),[analysis.match,marks])
 const {rounds}=summary
 const best=useMemo(()=>smartHighlights(marks,rounds,d,prefs),[marks,rounds,d,prefs])
 const pick=best.find(h=>h.id===chosen)
 const mode=analysis.modeOverride??analysis.match?.mode??'Standard'
 function changeMode(value:string){
  update(marks,{...analysis,modeOverride:value||undefined},value?'Mode set to '+value+'. Round results stay unchanged.':'Using the detected game mode.')
 }
 const groups=useMemo(()=>rounds.length?summary.groups:chains(marks,prefs.gap),[summary,rounds,marks,prefs.gap])
 function jumpRound(r:Round){
  if(!d)return
  show('rounds');choose('round-'+r.number);edit(null);repeat(false)
  rangeSet({start:r.live,end:Math.min(d,r.end+3)})
  seek(r.live)
  msg('Round '+r.number+' · '+(r.won?'Won':'Lost')+' · Live play selected. Ace and clutch suggestions need review.')
 }
 const pickedRound=rounds.find(r=>chosen==='round-'+r.number)
 const roundName=pickedRound?mode+' R'+pickedRound.number+' · '+(pickedRound.won?'Won':'Lost'):undefined
 const roundProps={rounds,mode,marks,time:t,jump:jumpRound}
 const group=groups.find(c=>c.id===chosen)
 const lastGroup=useRef(group)
 useEffect(()=>{
  const previous=lastGroup.current
  lastGroup.current=group
  if(previous&&chosen===previous.id&&(group?.last!==previous.last||group.count!==previous.count)){
   choose('');clearRange();msg('Multi-kills changed. Select a new range.')
  }
 },[chosen,group])
 const cuts=ranges(marks,d), current=marks.find(m=>m.id===chosen)
 const visible=marks.filter(m=>filter==='All'||(filter==='Stars'?m.favorite:filter==='Auto'?automatic(m):filter==='Headshots'?m.headshot:m.kind===filter))
 function update(next:Mark[],metadata=analysis,notice=''){
  set([...next].sort((a,b)=>a.time-b.time));msg(notice)
  saveAnalysis(metadata)
  if(!demo)try{
   if(metadata!==analysis){
    void store.saveReview(key,JSON.stringify(next),JSON.stringify(metadata))?.catch(e=>msg(String(e)))
   }else store.set(key,JSON.stringify(next))
  }catch{msg('Local save failed. Export a CSV before leaving.')}
 }
 function applyHits(merged:Mark[],match?:Match){
  if(!merged.some(m=>m.id===chosen)){if(group||pick||pickedRound)clearRange();choose('')}
  by('All');show(match?.rounds.length?'rounds':'markers')
  set(merged);saveAnalysis(JSON.parse(store.get('analysis:'+key)!))
  msg(match?.rounds.length?match.mode+' · '+match.rounds.length+' rounds · Click a round to select live play. Ace and clutch labels are estimates.':merged.length?'Analysis complete. Check Auto markers before exporting.':'No kills or deaths detected. Check the HUD and recording resolution.')
 }
 function correct(m:Mark,patch?:Partial<Mark>){
  const metadata=automatic(m)?{...analysis,dismissed:[...analysis.dismissed,{kind:m.kind,time:m.time}]}:analysis
  const kept=marks.filter(item=>item!==m)
  if(patch){
   // Timing or type changes turn a suggestion into a protected manual marker.
   const revised={...m,...patch,id:crypto.randomUUID()}
   if(revised.kind!=='Kill'){delete revised.weapon;delete revised.headshot}
   kept.push(revised)
   choose(revised.id);by('All');rangeSet(suggest(revised.time,d,prefs));repeat(false)
  }else {
   choose('');clearRange()
   update(kept,{...metadata,removed:m},'Removed '+m.kind+' at '+clock(m.time)+'.')
   return
  }
  update(kept,metadata)
 }
 function undoDelete(){
  const removed=analysis.removed
  if(!removed)return
  const dismissed=analysis.dismissed.slice()
  if(automatic(removed)){
   const index=dismissed.findIndex(p=>p.time===removed.time&&p.kind===removed.kind)
   if(index>=0)dismissed.splice(index,1)
  }
  const next=marks.filter(m=>m.id!==removed.id&&!(automatic(m)&&!m.favorite&&!m.note&&m.time===removed.time&&m.kind===removed.kind))
  update([...next,removed],{...analysis,dismissed,removed:undefined},'Marker restored.')
  by('All');show('markers');choose(removed.id)
 }
 function labelKill(m:Mark,patch:Pick<Mark,'weapon'|'headshot'>){
  // A corrected kill is matched once on rescan, without also dismissing its neighbour.
  const revised={...m,...patch,id:automatic(m)?crypto.randomUUID():m.id}
  choose(revised.id)
  update(marks.map(item=>item===m?revised:item))
 }
 function change(m:Mark,patch:Partial<Mark>){update(marks.map(item=>item.id===m.id?{...item,...patch}:item))}
 function seek(value:number){
  const pos=Math.min(d,Math.max(0,value));time(pos)
  if(range&&(pos<range.start||pos>=range.end))repeat(false)
  if(video.current&&d)video.current.currentTime=pos
 }
 function bounds(c:Chain){
  const r=rounds.find(r=>r.number===c.round)
  return {start:Math.max(r?.start??0,c.time-prefs.before),end:Math.min(d,c.last+prefs.after,r?Math.max(r.end+3,c.last):d)}
 }
 function saved(c:Chain){
  return savedRange(bounds(c))
 }
 function savedRange(cut:{start:number,end:number}){
  return clips.find(x=>x.path===vod.path&&x.modified===vod.modified&&x.start===cut.start&&x.end===cut.end)
 }
 function jumpChain(c:Chain){
  if(!d)return
  choose(c.id);show('multi');edit(saved(c)??null);repeat(false);msg('')
  rangeSet(bounds(c));seek(c.time-prefs.preRoll)
 }
 function chainClip(c:Chain):Clip{
  const kind=c.count+'K'
  return {id:'',name:(c.round?'R'+c.round+' ':'')+kind+' '+stamp(c.time),kind,weapon:'',tags:'multi-kill',collection:'',notes:'',rating:0,published:false,exported:'',path:vod.path,modified:vod.modified,duration:d,...bounds(c)}
 }
 function bestClip(h:SmartHighlight):Clip{
  const kind=h.clutch?'Clutch':h.ace?'Ace':h.kills>1?h.kills+'K':'Kill'
  const tags=['Best moments',h.headshots?'headshot':'',h.streak>=2?'streak':'',h.kills>=2?'multi-kill':''].filter(Boolean).join(', ')
  return {id:'',name:h.name,kind,weapon:h.weapon,tags,collection:'',notes:'',rating:0,published:false,exported:'',
   path:vod.path,modified:vod.modified,duration:d,start:h.start,end:h.end}
 }
 function jumpBest(h:SmartHighlight){
  if(!d)return
  choose(h.id);edit(savedRange(h)??null);repeat(false)
  rangeSet({start:h.start,end:h.end});seek(h.start)
  msg('Preview from '+stamp(h.start)+' · Drag to trim or choose Save clip.')
 }
 function keep(c:Chain){
  if(!d||demo||saved(c))return
  bookmark(c.id,chainClip(c))
 }
 function bookmark(id:string,clip:Clip){
  if(demo||!valid(clip.start,clip.end,d)||savedRange(clip))return
  const item={...clip,id:crypto.randomUUID()}
  saveClip(item)
  if(id===chosen&&range?.start===item.start&&range.end===item.end)edit(item)
  store.flush().then(()=>msg('Saved “'+item.name+'” to Highlights.')).catch(e=>msg(String(e)))
 }
 async function exportRange(){
  if(needsTools){openSetup();return}
  if(!range||demo||progress!==null||!valid(range.start,range.end,d))return
  const name=editing?.name??pick?.name??roundName??(group?chainClip(group).name:(current?.kind??'Highlight')+' '+stamp(range.start))
  tick(0);lock(true);msg('')
  try{
   const file=await quickExport(vod.path,name,range.start,range.end,tick)
   if(editing&&editing.start===range.start&&editing.end===range.end) {
    const updated={...editing,exported:file}
    saveClip(updated)
    edit(old=>old?.id===updated.id?updated:old)
   }
   msg('Saved '+file)
  }catch(e){msg(String(e))}finally{tick(null);lock(false)}
 }
 function clearRange(){rangeSet(null);edit(null);repeat(false)}
 function jump(m:Mark,exact:boolean){
  if(!d)return
  show('markers');choose(m.id);edit(null);repeat(false);msg('')
  rangeSet(suggest(m.time,d,prefs))
  seek(exact?m.time:reviewTime(m,prefs.preRoll))
 }
 function trim(start:number,end:number){
  if(!valid(start,end,d)){msg('Set the end at least one frame after the start.');return}
  rangeSet({start,end});repeat(false);msg('')
 }
 function edge(inPoint:boolean){
  const now=Math.min(d,Math.round((video.current?.currentTime??t)*60)/60)
  if(inPoint)trim(now,range?.end??d)
  else trim(range?.start??0,now)
 }
 function pause(){video.current?.pause();play(false)}
 function frame(dir:number){
  const now=video.current?.currentTime??t
  pause()
  seek(Math.min((Math.ceil(d*60-1e-6)-1)/60,(Math.round(now*60)+dir)/60))
 }
 function preview(){
  if(!range||!d)return
  if(loop){repeat(false);return}
  seek(range.start);repeat(true)
  if(!playing)toggle()
 }
 useEffect(()=>{
  if(demo||!playing)return
  let handle=0
  let last=0
  const check=(ms:number)=>{
   const el=video.current
   if(el&&!el.seeking){
    if(loop&&range&&el.currentTime>=range.end)el.currentTime=range.start
    if(ms-last>=50){time(el.currentTime);last=ms}
   }
   handle=requestAnimationFrame(check)
  }
  check(0)
  return ()=>cancelAnimationFrame(handle)
 },[loop,range,playing,demo])
 function prepare(){
  if(!range||demo||!valid(range.start,range.end,d))return
  pause()
  const base=editing??(pick?bestClip(pick):undefined)??(group?chainClip(group):undefined)??{id:'',name:roundName??(current?.kind??'Highlight')+' '+stamp(current?.time??range.start),weapon:current?.weapon??'',kind:pickedRound?'Round':current?.kind??'',tags:current?.headshot?'headshot':'',notes:current?.note??'',collection:'',rating:0,published:false,exported:''}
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
   title:markerLabel(m,clock(m.time))+hint,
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
  update([...marks,mark]);show('markers');choose(mark.id);edit(null);repeat(false);rangeSet(suggest(mark.time,d,prefs));by('All')
 }
 useEffect(()=>{
  function onKey(e:KeyboardEvent){
   if(e.key==='Escape'){
    if(draft)details(null)
    else if(!document.querySelector('[role=dialog]')){
     if(full)void toggleFull()
     else if(wide)toggleWide()
    }
    return
   }
   const action=actionFor(e)
   if(!action)return
   e.preventDefault()
   if(action==='fullscreen')return void toggleFull()
   if(action==='theater'){if(!full)toggleWide();return}
   if(action==='mute')return toggleSound()
   if(!d)return
   switch(action){
    case 'in':case 'out':edge(action==='in');break
    case 'loop':preview();break
    case 'next':case 'previous':frame(action==='next'?1:-1);break
    case 'play':toggle();break
    case 'back':case 'forward':seek((video.current?.currentTime??t)+(action==='back'?-5:5));break
    case 'kill':case 'death':case 'clutch':case 'ace':add(action[0].toUpperCase()+action.slice(1));break
   }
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
 return <div className={'grid'+(wide?' theater':'')+(full?' fullscreen':'')}><section>
 <div className="viewer">{!!rounds.length&&<RoundBar {...roundProps}/>}{demo?<div className="demo">
 <div className="rings"><div style={{transform:"rotate("+t*6+"deg)"}}/></div><div className="tag">PRACTICE  /  SAMPLE DATA</div>
 <Crosshair size={44} strokeWidth={1.2}/><strong>{[...marks].reverse().find(m=>m.time<=t)?.kind??'Ready'}</strong>
 <span>Try a marker or press {keyLabel('kill')} to add a kill</span></div>:
 <video ref={video} src={convertFileSrc(vod.path)} onLoadedMetadata={e=>{
 const el=e.currentTarget, resume=Number(store.get('position:'+key))
 duration(Number.isFinite(el.duration)?el.duration:0)
 if(initial){el.currentTime=initial.start;void el.play().catch(()=>msg('Press Space to preview this clip.'))}
 else if(resume>0&&resume<el.duration-2)el.currentTime=resume
}} onTimeUpdate={e=>{
 const now=e.currentTarget.currentTime
 time(now)
 if(store.get('position:'+key)!==String(Math.floor(now)))store.set('position:'+key,String(Math.floor(now)))
}} onEnded={e=>{if(loop&&range){e.currentTarget.currentTime=range.start;void e.currentTarget.play().catch(()=>repeat(false))}}} onPlay={()=>play(true)} onPause={()=>play(false)} muted={mute} onClick={toggle} onError={()=>msg('Could not play this file. Finish recording and use H.264 MP4.')}/>}</div>
 <div className="controls"><button className="primary" disabled={!d} title={'Play / pause ('+keyLabel('play')+')'} onClick={toggle}>{playing?<Pause/>:<Play/>}</button>
 <button title="Back 5 seconds" onClick={()=>seek(t-5)}><RotateCcw/></button><button title="Forward 5 seconds" onClick={()=>seek(t+5)}><RotateCw/></button>
 <button disabled={!d} title={'Previous frame at 60 fps ('+keyLabel('previous')+')'} onClick={()=>frame(-1)}><StepBack/></button><button disabled={!d} title={'Next frame at 60 fps ('+keyLabel('next')+')'} onClick={()=>frame(1)}><StepForward/></button>
 <b>{clock(t)}<small>.{stamp(t).slice(-2)}</small> <span>/ {clock(d)}</span></b><div className="grow"/>
 {!demo&&<><button title="Toggle sound" onClick={toggleSound}>{mute||!volume?<VolumeX/>:<Volume2/>}</button>
 <input type="range" className="volume" aria-label="Volume" title={Math.round(volume*100)+'%'} min={0} max={100} value={mute?0:Math.round(volume*100)} onChange={e=>changeVolume(+e.target.value/100)}/></>}
 <select aria-label="Speed" value={speed} onChange={e=>{rate(+e.target.value);if(video.current)video.current.playbackRate=+e.target.value}}>{[0.5,1,1.5,2].map(n=><option key={n} value={n}>{n}×</option>)}</select>
 {!full&&<button aria-pressed={wide} title="Theater mode" onClick={toggleWide}><RectangleHorizontal/></button>}
 <button title={full?'Exit fullscreen':'Fullscreen'} onClick={toggleFull}>{full?<Minimize/>:<Maximize/>}</button></div>
 {full&&<input className="full-seek" aria-label="Fullscreen seek" type="range" value={t} min={0} max={d} step="any" onChange={e=>seek(+e.target.value)}/>}
 <Timeline chains={groups} jumpChain={jumpChain} marks={visible} duration={d} time={t} path={vod.path} chosen={chosen} seek={seek} jump={jump} trim={trim} start={range?.start??null} end={range?.end??null}/>
 <div className="trimbar">
 <button title={'Set start ('+keyLabel('in')+')'} disabled={!d} onClick={()=>edge(true)}>IN <b>{range?stamp(range.start):'–'}</b></button>
 <button title={'Set end ('+keyLabel('out')+')'} disabled={!d} onClick={()=>edge(false)}>OUT <b>{range?stamp(range.end):'–'}</b></button>
 <span>{range? (range.end-range.start).toFixed(2)+'s':''}</span><div className="grow"/>
 <button title={'Loop range ('+keyLabel('loop')+')'} disabled={!d||!range} aria-pressed={loop} onClick={preview}><Repeat/>Loop</button>
 <button disabled={!range} title="Clear range" onClick={clearRange}><X/></button>
 {!demo&&<button title={needsTools?"Set up FFmpeg for MP4 export":"Quick export to precise MP4"} disabled={!d||!range||progress!==null} onClick={exportRange}><Download/>{progress!==null?progress+'%':'MP4'}</button>}
 <button className="primary" disabled={demo||!d||!range||progress!==null} onClick={prepare}><Scissors/>{editing?'Edit clip':'Save clip'}</button>
 </div>
 {draft&&<Details clip={draft} save={commit} collections={collections} close={()=>details(null)}/>}
 <div className="tools">{Object.keys(colors).slice(0,4).map(k=><button disabled={!d} key={k} onClick={()=>add(k)}><i style={{background:colors[k]}}/>{k}<kbd>{keyLabel(k.toLowerCase())}</kbd></button>)}
 <select disabled={!d} value="" aria-label="More markers" onChange={e=>add(e.target.value)}><option disabled value="">+ More</option>{Object.keys(colors).slice(4).map(k=><option key={k}>{k}</option>)}</select></div>
 </section>
 <aside>
 {!demo&&needsTools&&<div className="analysis"><div><b>Automatic detection</b><small>FFmpeg required</small></div><button onClick={openSetup}>Set up FFmpeg</button></div>}
 {!demo&&!needsTools&&<Analysis mode={analysis.modeOverride??analysis.match?.mode} vod={vod} marks={marks} complete={analysis.complete} apply={applyHits}/>}
 <div className="panel-title">{tab==="best"?"Best Moments":tab==="rounds"?"Rounds":tab==="multi"?"Multi-kills":"Event markers"}</div>
 <div className="review-tabs">
 <button aria-pressed={tab==='markers'} onClick={()=>show('markers')}>Markers <b>{visible.length}</b></button>
 <button aria-pressed={tab==='multi'} onClick={()=>show('multi')}>Multi-kills <b>{groups.length}</b></button>
 {!!rounds.length&&<button aria-pressed={tab==='rounds'} onClick={()=>show('rounds')}>Rounds <b>{rounds.length}</b></button>}
 <button aria-pressed={tab==='best'} title="Best moments ranked by highlight score" aria-label="Best moments" onClick={()=>show('best')}>Best <b>{best.length}</b></button></div>
 {tab==='rounds'||tab==='best'?null:tab==='multi'?<div className="chain-gap">{rounds.length?'All kills in the same round':'Up to '+prefs.gap+'s between kills'}</div>:<div className="marker-filter"><select aria-label="Filter markers" value={filter} onChange={e=>by(e.target.value)}>{['All','Stars',...(demo?[]:['Auto','Headshots']),...Object.keys(colors)].map(k=><option key={k}>{k}</option>)}</select></div>}
 {tab==='best'?<BestMoments items={best} chosen={chosen} jump={jumpBest} saved={h=>!!savedRange(h)} save={h=>bookmark(h.id,bestClip(h))} demo={demo}/>:tab==='rounds'?<Rounds {...roundProps} changeMode={changeMode} detected={analysis.match?.mode} override={analysis.modeOverride}/>:tab==='multi'?<ChainList chains={groups} chosen={chosen} jump={jumpChain} save={keep} saved={c=>!!saved(c)} disabled={!d||demo}/>:<div className="list">{visible.map(m=><div className={'row '+(chosen===m.id?'active':'')} key={m.id}>
 <button className="jump" {...markerProps(m)}><i style={{background:colors[m.kind]}}/><b>{clock(m.time)}</b><span>{m.kind}{(m.weapon||m.headshot)&&<em>{[m.weapon,m.headshot?'HS':''].filter(Boolean).join(' · ')}</em>}</span>{automatic(m)&&<small>Auto</small>}</button>
 <button className={m.favorite?'star':''} title="Toggle favorite" onClick={()=>change(m,{favorite:!m.favorite})}><Star fill={m.favorite?'currentColor':'none'}/></button></div>)}
 {!visible.length&&<p>No markers here yet.</p>}</div>}
 {tab==='markers'&&current&&<div className="row edit">
 {!demo&&<div className="correction">
 <select aria-label="Selected marker type" value={current.kind} onChange={e=>correct(current,{kind:e.target.value})}>{Object.keys(colors).map(k=><option key={k}>{k}</option>)}</select>
 <button disabled={!d} title="Move marker to current playback position" onClick={()=>correct(current,{time:video.current?.currentTime??t})}><Timer/>Set time</button>
 </div>}
 {!demo&&current.kind==='Kill'&&<KillDetails mark={current} update={patch=>labelKill(current,patch)}/>}
 <input aria-label="Marker note" placeholder={'Note for '+clock(current.time)} value={current.note} onChange={e=>change(current,{note:e.target.value})}/><button title="Delete selected marker" onClick={()=>correct(current)}><Trash2/></button></div>}
 <footer><strong>{cuts.length} favorite clips · {clock(cuts.reduce((a,c)=>a+c.end-c.start,0))}</strong>
 <p>Stars merge overlapping 8s before / 4s after cuts.</p>
 <div className="row"><button className="primary" disabled={!cuts.length||demo} title={demo?'Requires a recording':'FCPXML • 1080p60 stereo'} onClick={()=>save('fcpxml')}><Download/>Resolve XML</button><button disabled={!marks.length} onClick={()=>save('csv')}>CSV</button></div></footer></aside>
 <div className="info" role="status">{analysis.removed&&<button className="undo-marker" title={'Restore '+analysis.removed.kind+' at '+clock(analysis.removed.time)} onClick={undoDelete}>Undo delete</button>}{status||(demo?'Practice changes reset when you leave. Open a recording to save markers and export XML.':'Select a marker or multi-kill to suggest a clip • Drag the handles to trim • MP4 exports alongside your recordings')}</div></div>
}
const root=createRoot(document.getElementById('root')!)
store.initialize().then(()=>{loadQueue();root.render(<App/>)}).catch(e=>root.render(<RecoveryStartup error={String(e)}/>))
