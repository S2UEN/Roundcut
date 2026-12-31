import {invoke} from '@tauri-apps/api/core'
import {DatabaseBackup,RotateCcw,Save} from 'lucide-react'
import {useEffect,useState} from 'react'
import {useQueue} from './Analysis'
import {flush} from './store'
import './recovery.css'

type Backup={id:string,kind:'auto'|'manual'|'safety'|'relink',created:number}
type Catalog={items:Backup[],warning:boolean}
type Props={busy:boolean,run:(fn:()=>Promise<void>)=>Promise<void>,reviewing:boolean,startup?:boolean}
const labels={auto:'Automatic',manual:'Manual',safety:'Before restore',relink:'Before relink'}
function label(b:Backup){
 return labels[b.kind]+' · '+new Date(b.created).toLocaleString()
}

export function Recovery({busy,run,reviewing,startup=false}:Props){
 const {jobs}=useQueue()
 const [open,expand]=useState(startup)
 const [catalog,show]=useState<Catalog>()
 const [selected,choose]=useState(''),[confirm,ask]=useState(false)
 const [message,report]=useState(''),[error,warn]=useState('')
 const blocked=reviewing||jobs.length>0
 const current=catalog?.items.find(b=>b.id===selected)
 useEffect(()=>{
  if(!open)return
  let active=true
  warn('');report('');ask(false)
  invoke<Catalog>('list_backups').then(value=>{
   if(!active)return
   show(value);choose(value.items[0]?.id??'')
  }).catch(e=>{if(active)warn(String(e))})
  return ()=>{active=false}
 },[open])
 function perform(action:()=>Promise<void>){
  warn('');report('');ask(false)
  void run(async()=>{
   try{
    if(!startup)await flush()
    await action()
   }catch(e){warn(String(e))}
  })
 }
 function create(){
  perform(async()=>{
   await invoke('create_backup')
   const next=await invoke<Catalog>('list_backups')
   show(next);choose(next.items[0]?.id??'')
   report('Manual backup saved on this PC.')
  })
 }
 function restore(){
  if(blocked||!current||!confirm)return
  perform(async()=>{
   await invoke('restore_backup',{id:current.id,startup})
   window.location.reload()
  })
 }
 return <div className="setup-block rc-recovery">
  <button className="rc-backup-toggle" aria-expanded={open} disabled={busy} onClick={()=>expand(!open)}>
   <DatabaseBackup/>Backups and recovery<span>{open?'Hide':'Show'}</span>
  </button>
  {open&&<>
   <small>Daily backups keep the last seven copies. Manual backups stay until you remove them. Recordings and exported videos stay in place.</small>
   <code>%LOCALAPPDATA%\local.roundcut.desktop\backups</code>
   {catalog?.warning&&<p role="alert">Automatic backup failed. Check free space and folder permissions.</p>}
   {error&&<p role="alert">{error}</p>}
   {message&&<p role="status">{message}</p>}
   {catalog?.items.length?<select disabled={busy||confirm} value={selected} aria-label="Saved backups"
     onChange={e=>{choose(e.target.value);report('');warn('')}}>
     {catalog.items.map(b=><option key={b.id} value={b.id}>{label(b)}</option>)}
   </select>:catalog&&<p>No backups available yet.</p>}
   {blocked&&<small>Return to the library and finish or cancel scans to restore.</small>}
   {confirm&&current?<div className="rc-confirm">
    <b>Restore {label(current)}?</b>
    <p>This replaces markers, analyses, highlights and app preferences, clears the queue and reloads Roundcut. A safety copy is saved first.</p>
    <small>{startup?'If the database is unreadable, the original is set aside. You may need to choose your recording and FFmpeg folders again.':'Your current recording and FFmpeg folders are kept.'}</small>
    <div className="setup-actions">
     <button disabled={busy} onClick={()=>ask(false)}>Cancel</button>
     <button disabled={busy||blocked} onClick={restore}>Restore and reload</button>
    </div>
   </div>:<div className="setup-actions">
    {!startup&&<button disabled={busy} onClick={create}><Save/>Back up now</button>}
    <button disabled={busy||blocked||!current} onClick={()=>ask(true)}><RotateCcw/>Restore backup</button>
   </div>}
   <small>Local diagnostics in crash.log contain only the time, version and error category. Nothing is uploaded.</small>
  </>}
 </div>
}

export function RecoveryStartup({error}:{error:string}){
 const [busy,working]=useState(false)
 async function run(action:()=>Promise<void>){
  if(busy)return
  working(true)
  try{await action()}finally{working(false)}
 }
 return <main className="setup-dialog rc-recovery-start">
  <h2>Cannot open your library</h2>
  <p role="alert">{error}</p>
  <button disabled={busy} onClick={()=>window.location.reload()}>Retry</button>
  <Recovery run={run} busy={busy} reviewing={false} startup/>
 </main>
}
