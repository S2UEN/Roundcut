import {useState} from 'react'
import {invoke,convertFileSrc} from '@tauri-apps/api/core'
import {useQueue} from './Analysis'
import * as store from './store'
import type {Clip} from './clips'
import type {Vod} from './watch'
import {reviewKey} from './watch'

function missingSources(files:Vod[]){
 const online=new Set(files.map(reviewKey))
 const offline=new Map<string,{path:string,modified:number,duration?:number,size?:number}>()
 function add(path:string,modified:number,duration?:number){
  const key='review:'+path+':'+modified
  if(online.has(key)||!path||!Number.isSafeInteger(modified))return
  const meta=JSON.parse(store.get('analysis:'+key)??'{}')
  offline.set(key,{path,modified,duration:meta.duration??duration,size:meta.size})
 }
 for(const key of store.reviewKeys()){
  const split=key.lastIndexOf(':')
  if(online.has(key)||store.get(key)==='[]'&&!JSON.parse(store.get('analysis:'+key)??'{}').complete)continue
  add(key.slice(7,split),Number(key.slice(split+1)))
 }
 for(const c of JSON.parse(store.get('roundcut:clips')??'[]') as Clip[])add(c.path,c.modified,c.duration)
 return [...offline.values()]
}

type Props={files:Vod[],busy:boolean,run:(action:()=>Promise<void>)=>Promise<void>}
export function Relink({files,busy,run}:Props){
 const {jobs}=useQueue()
 const [old,choose]=useState(''),[path,pick]=useState(''),[accepted,accept]=useState(false)
 const [length,measure]=useState(0)
 const sources=missingSources(files)
 if(!sources.length)return null
 const from=sources.find(v=>'review:'+v.path+':'+v.modified===old)
 const to=files.find(v=>v.path===path)
 const mismatch=!!(from?.duration&&length&&Math.abs(from.duration-length)>.5)
 const blocked=busy||jobs.length>0
 async function reconnect(){
  if(!from||!to||blocked||!accepted||mismatch||!length)return
  await store.flush()
  await invoke('relink_vod',{old:from.path,modified:from.modified,path:to.path,expectedModified:to.modified,expectedSize:to.size})
  window.location.reload()
 }
 return <details className="setup-block offline-sources">
  <summary>Reconnect offline recordings ({sources.length})</summary>
  <small>Choose the original MP4 in your current folder. A backup is created before changing links. No video files are moved.</small>
  <select disabled={blocked} aria-label="Offline recording" value={old} onChange={e=>{choose(e.target.value);pick('');measure(0);accept(false)}}>
   <option value="">Select missing recording</option>
   {sources.map(v=><option value={'review:'+v.path+':'+v.modified} key={v.path+':'+v.modified}>{v.path} · {new Date(v.modified).toLocaleString()}</option>)}
  </select>
  {from&&<select disabled={blocked} aria-label="Replacement recording" value={path} onChange={e=>{pick(e.target.value);measure(0);accept(false)}}>
   <option value="">Select matching recording</option>
   {files.filter(v=>!from.size||from.size===v.size).map(v=><option value={v.path} key={v.path}>{v.name}</option>)}
  </select>}
  {to&&from&&<>
   <video key={reviewKey(to)} controls preload="metadata" muted src={convertFileSrc(to.path)}
    onLoadedMetadata={e=>measure(Number.isFinite(e.currentTarget.duration)?e.currentTarget.duration:0)}/>
   {mismatch?<p role="alert">Duration differs from the saved recording.</p>:
    <label><input type="checkbox" disabled={blocked||!length} checked={accepted} onChange={e=>accept(e.target.checked)}/> I verified this is the same recording.</label>}
   <button disabled={blocked||!accepted||mismatch||!length} onClick={()=>run(reconnect)}>Reconnect and reload</button>
  </>}
  {jobs.length>0&&<small>Finish or cancel analysis before reconnecting.</small>}
 </details>
}
