import {ListVideo,X} from 'lucide-react'
import {cancel,cancelAll,clearErrors,useQueue} from './Analysis'
import './queue.css'

export function QueuePanel(){
 const {jobs,errors}=useQueue()
 const current=jobs[0]
 if(!current&&!errors.length)return null
 return <div className="queue-panel">
  {current&&<>
   <div className="queue-header">
    <ListVideo size={18}/>
    <strong>{current.state==='stopping'?'Stopping':current.state==='saving'?'Saving':'Analyzing'} · {current.progress}%</strong>
    <span>{current.vod.name}</span>
    <progress aria-label="Queue progress" max="100" value={current.progress}/>
    <button disabled={current.state==='saving'||current.state==='stopping'} onClick={()=>cancel(current)}>Cancel</button>
   </div>
   <div className="queue-caption">
    <small>{jobs.length-1} waiting · Keep Roundcut open. You can review other recordings.</small>
    {jobs.length>1&&<button onClick={cancelAll}>Cancel all</button>}
   </div>
   {jobs.length>1&&<details><summary>Waiting list</summary>
    {jobs.slice(1).map(j=><div key={j.id} className="queue-header">
     <span>{j.vod.name}</span><button onClick={()=>cancel(j)}>Remove</button>
    </div>)}
   </details>}
  </>}
  {!!errors.length&&<div role="alert" className="queue-errors">
   <button aria-label="Dismiss analysis errors" onClick={clearErrors}><X/></button>
   {errors.map(e=><p key={e.vod.path}><b>{e.vod.name}</b> · {e.message}</p>)}
  </div>}
 </div>
}
