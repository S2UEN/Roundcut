import {useLayoutEffect, useRef, useState} from 'react'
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

type Props = {
  path:string
  complete:boolean
  marks:Mark[]
  mode?:string
  apply:(hits:Detection[],match?:Match)=>void
  message:(text:string)=>void
}

export function Analysis({path,mode,complete,marks,apply,message}:Props){
  const [progress,setProgress]=useState<number|null>(null)
  const [stopping,setStopping]=useState(false)
  const job=useRef<{jobId:string,canceled:boolean}|null>(null)
  // Notes, stars and manual corrections can change during the native scan.
  const latest=useRef(apply)
  useLayoutEffect(()=>{latest.current=apply})
  useLayoutEffect(()=>()=> {
    const active=job.current
    job.current=null
    if(active&&!active.canceled)void invoke('cancel_analysis',{jobId:active.jobId}).catch(()=>{})
  },[])

  async function start(){
    if(job.current)return
    const active={jobId:crypto.randomUUID(),canceled:false}
    job.current=active
    setProgress(0)
    message('')
    try {
      const onProgress=new Channel<number>(n=>{
        if(job.current===active&&!active.canceled&&Number.isFinite(n))
          setProgress(Math.max(0,Math.min(100,Math.floor(n))))
      })
      const result=await invoke<Report|Detection[]>('analyze_vod',{path,jobId:active.jobId,onProgress})
      const {hits,match}=splitReport(result)
      if(job.current===active&&!active.canceled)latest.current(hits,match)
    }catch(error){
      if(job.current===active&&!active.canceled)message('Analysis failed. '+String(error))
    }finally{
      if(job.current===active){
        if(active.canceled)message('Analysis canceled. Existing markers kept.')
        job.current=null
        setProgress(null)
        setStopping(false)
      }
    }
  }
  async function cancel(){
    const active=job.current
    if(!active||active.canceled)return
    active.canceled=true
    setStopping(true)
    try {await invoke('cancel_analysis',{jobId:active.jobId})}
    catch(error){
      if(job.current===active){
        active.canceled=false
        setStopping(false)
        message('Could not stop analysis. '+String(error))
      }
    }
  }
  const kills=marks.filter(m=>m.kind==='Kill').length
  const deaths=marks.filter(m=>m.kind==='Death').length
  return <div className="analysis">
    {progress===null?<><div>
      <b>{complete?kills+' kills · '+deaths+' deaths':'Kills & deaths'}</b>
      <small>{mode??'1080p · Feed & rounds'}</small>
    </div>
    <button title="Scan locally for rounds, weapons, headshots and highlights. Manual markers, notes and stars are kept." onClick={start}>
      <ScanLine/>{complete?'Analyze again':'Analyze'}
    </button></>:<>
      <div><b>{stopping?'Stopping…':'Analyzing · '+progress+'%'}</b>
        <progress aria-label="Analysis progress" value={progress} max={100}/>
      </div>
      <button disabled={stopping} onClick={cancel}>Cancel</button>
    </>}
  </div>
}
