import {useLayoutEffect,useSyncExternalStore} from 'react'
import * as store from './store'
import {recoverQueue,remaining,type Pending} from './resume'
import {reviewKey,sameFile,type Vod} from './watch'
import {Channel, invoke} from '@tauri-apps/api/core'
import {ScanLine} from 'lucide-react'
import type {Mark} from './review'

import {splitReport,type Report,type Hit as Detection,type Match} from './match'
export type {Hit as Detection} from './match'
type Point = Pick<Mark,'kind'|'time'>
export const automatic = (m:Mark) => m.id.startsWith('auto-')

// Match one-to-one so a single correction never suppresses an entire burst.
// Reserve the closest detections first, including those explicitly dismissed.
export function mergeDetections(marks:Mark[], hits:Detection[], dismissed:Point[]):Mark[] {
  if (!Array.isArray(hits) || hits.some(h=>!Number.isFinite(h.time) || h.time<0 || !['Kill','Death','Round','Match start','Match end'].includes(h.kind))) {
    throw new Error('Invalid detector output. Your markers were kept.')
  }
  const keep = marks.filter(m=>!automatic(m) || m.favorite || m.note)
  const protectedPoints = [...dismissed, ...keep]
  const pairs:{i:number, j:number, delta:number}[] = []
  protectedPoints.forEach((m,i)=>hits.forEach((hit,j)=>{
    const delta=Math.abs(m.time-hit.time)
    if (m.kind===hit.kind && delta<=0.6) pairs.push({i,j,delta})
  }))
  const matched=new Set<number>(), used=new Set<number>()
  for(const {i,j} of pairs.sort((a,b)=>a.delta-b.delta)) {
    if(matched.has(i) || used.has(j))continue
    // Preserve the original ID, note and star while upgrading older auto markers.
    const index=i-dismissed.length
    if(index>=0 && automatic(keep[index]) && hits[j].kind==='Kill'){
      const {weapon,headshot}=hits[j]
      keep[index]={...keep[index],weapon,headshot}
    }
    matched.add(i)
    used.add(j)
  }
  hits.forEach(({kind,time,weapon,headshot},j)=>{
    if(!used.has(j))keep.push({id:'auto-'+crypto.randomUUID(),kind,time,weapon,headshot,note:'',favorite:false})
  })
  return keep.sort((a,b)=>a.time-b.time)
}

export type Job={vod:Vod,id:string,progress:number,eta?:string,state:'waiting'|'running'|'stopping'|'saving'}
type Failure={vod:Vod,message:string}
type Snapshot={jobs:Job[],interrupted:Pending[],errors:Failure[],revision:number}
type Applied={key:string,marks:Mark[],match?:Match}
const completed=new Set<(event:Applied)=>void>()
const changes=new Set<()=>void>()
let snapshot:Snapshot={jobs:[],interrupted:[],errors:[],revision:0}
const queueKey='roundcut:queue'
let persisted=''
export function loadQueue(){
  const interrupted=recoverQueue(store.get(queueKey),v=>{
    try{return JSON.parse(store.get('analysis:'+reviewKey(v))??'{}')?.jobId}catch{return undefined}
  })
  publish({interrupted})
}
export function discardQueue(){publish({interrupted:[]})}
export function resumeQueue(files:Vod[]){
  const ready=snapshot.interrupted.filter(({vod})=>files.some(f=>sameFile(f,vod)))
  enqueue(ready.map(r=>r.vod))
}
function publish(patch:Partial<Snapshot>){
  snapshot={...snapshot,...patch}
  // Persist membership only. Progress updates must never generate database writes.
  if(patch.interrupted||patch.jobs){
    const pending=[...snapshot.jobs.filter(j=>j.state!=='stopping'),...snapshot.interrupted]
    const signature=pending.map(j=>j.id).join(',')
    if(signature!==persisted){
      store.set(queueKey,JSON.stringify(pending.map(({id,vod})=>({id,vod}))))
      persisted=signature
    }
  }
  changes.forEach(f=>f())
}
const subscribe=(notify:()=>void)=>{changes.add(notify);return ()=>{changes.delete(notify)}}
export function useQueue(){return useSyncExternalStore(subscribe,()=>snapshot)}
export function scanned(vod:Vod){
  const value=store.get('analysis:'+reviewKey(vod))
  try{return !!value&&JSON.parse(value)?.complete===true}catch{return false}
}

export function enqueue(files:Vod[]){
  const paths=new Set(snapshot.jobs.map(job=>job.vod.path))
  const added:Job[]=[]
  for(const vod of files){
    if(!vod.path||paths.has(vod.path))continue
    paths.add(vod.path)
    added.push({vod,id:crypto.randomUUID(),progress:0,state:'waiting'})
  }
  if(!added.length)return
  publish({jobs:[...snapshot.jobs,...added],interrupted:snapshot.interrupted.filter(j=>!paths.has(j.vod.path)),errors:snapshot.errors.filter(e=>!paths.has(e.vod.path))})
  void drain()
}

function replace(job:Job,patch:Partial<Job>){
  publish({jobs:snapshot.jobs.map(j=>j.id===job.id?{...j,...patch}:j)})
}
export function clearErrors(){publish({errors:[]})}
export async function cancel(request:Job){
  const job=snapshot.jobs.find(j=>j.id===request.id)
  if(!job)return
  if(job.state==='waiting'){
    publish({jobs:snapshot.jobs.filter(j=>j.id!==job.id)})
    return
  }
  if(job.state!=='running')return
  replace(job,{state:'stopping'})
  try{await invoke('cancel_analysis',{jobId:job.id})}
  catch(e){
    // Discard results locally even if native cancellation arrived too late.
    if(snapshot.jobs[0]?.id===job.id)publish({errors:[...snapshot.errors,{vod:job.vod,message:'Waiting for decoder to stop. '+String(e)}]})
  }
}
export function cancelAll(){
  const active=snapshot.jobs[0]
  publish({jobs:active?[active]:[]})
  if(active)void cancel(active)
}

function commit(vod:Vod,jobId:string,report:Report|Detection[]){
  const key=reviewKey(vod)
  // Read at completion so edits made while this file was queued are kept.
  const existing=JSON.parse(store.get(key)??'[]')
  const metadata=JSON.parse(store.get('analysis:'+key)??'{}')
  const {hits,match}=splitReport(report)
  const dismissed=metadata.dismissed??[]
  const marks=mergeDetections(existing,hits,dismissed)
  const duration=Array.isArray(report)?metadata.duration:report.duration
  const saved=store.saveReview(key,JSON.stringify(marks),JSON.stringify({...metadata,modeOverride:match?.rounds.length?metadata.modeOverride:undefined,jobId,duration,size:vod.size,complete:true,match,dismissed}))
  completed.forEach(f=>f({key,marks,match}))
  return saved
}

// One decoder at a time for the entire desktop session, independent of
// navigation. Never start another job until the canceled decoder exits.
let draining=false
async function drain(){
  if(draining)return
  draining=true
  try{
    while(snapshot.jobs.length){
      const job=snapshot.jobs[0],{vod,id}=job
      replace(job,{state:'running'})
      try{
        const started=performance.now()
        const onProgress=new Channel<number>(value=>{
          const active=snapshot.jobs[0]
          if(active?.id===id&&active.state==='running'&&Number.isFinite(value)&&value>active.progress)
            replace(active,{progress:Math.min(100,value),eta:remaining(value,performance.now()-started)})
        })
        const report=await invoke<Report|Detection[]>('analyze_vod',{
          path:vod.path,expectedModified:vod.modified,expectedSize:vod.size,gpu:store.get('roundcut:gpu')!=='off',jobId:id,onProgress
        })
        if(snapshot.jobs[0]?.state!=='stopping'){
          replace(job,{state:'saving',progress:100})
          await commit(vod,id,report)
          publish({revision:snapshot.revision+1})
        }
      }catch(error){
        if(snapshot.jobs[0]?.state!=='stopping')
          publish({errors:[...snapshot.errors,{vod,message:String(error)}]})
      }finally{
        publish({jobs:snapshot.jobs.filter(j=>j.id!==id)})
      }
    }
  }finally{draining=false}
}

type Props={
  vod:Vod
  complete:boolean
  marks:Mark[]
  mode?:string
  apply:(marks:Mark[],match?:Match)=>void
}
export function Analysis({vod,mode,complete,marks,apply}:Props){
  const {jobs,errors}=useQueue()
  const job=jobs.find(j=>sameFile(j.vod,vod))
  const error=errors.find(e=>sameFile(e.vod,vod))
  useLayoutEffect(()=>{
    const receive=(event:Applied)=>{if(event.key===reviewKey(vod))apply(event.marks,event.match)}
    completed.add(receive)
    return ()=>{completed.delete(receive)}
  },[vod,apply])
  const kills=marks.filter(m=>m.kind==='Kill').length
  const deaths=marks.filter(m=>m.kind==='Death').length
  return <div className="analysis">
    {!job?<><div>
      <b>{complete?kills+' kills · '+deaths+' deaths':'Kills & deaths'}</b>
      <small title={error?.message}>{error?'Failed · '+error.message:mode??'1080p · Feed & rounds'}</small>
    </div>
    <button title="Scan locally for rounds, weapons, headshots and highlights. Manual markers, notes and stars are kept." onClick={()=>enqueue([vod])}>
      <ScanLine/>{complete?'Analyze again':'Analyze'}
    </button></>:<>
      <div><b>{job.state==='stopping'?'Stopping…':job.state==='saving'?'Saving…':job.state==='waiting'?'Queued · '+(jobs.indexOf(job)+1):'Analyzing · '+job.progress+'%'}</b>
        {job.state==='running'&&job.eta&&<small>{job.eta}</small>}
        <progress aria-label="Analysis progress" value={job.progress} max={100}/>
      </div>
      <button disabled={job.state==='stopping'||job.state==='saving'} onClick={()=>cancel(job)}>Cancel</button>
    </>}
  </div>
}
