import * as store from './store'
import {useEffect,useRef,useState} from 'react'
import {Channel,invoke} from '@tauri-apps/api/core'
import {CheckCircle2,Download,ExternalLink,FolderOpen,ScanLine,X} from 'lucide-react'
import {Relink} from './Relink'
import type {Vod} from './watch'
import {Recovery} from './Recovery'
import {Updates} from './Updates'
import './setup.css'

export type ToolsStatus={directory:string|null,source:'bundled'|'managed'|'selected'|'missing',detected:string[],selected:string|null}
export const exportPath=(folder:string)=>folder.replace(/[\\/]+$/,'')+'\\Roundcut Exports'

type Props={
  files:Vod[], folder:string, count:number, error:string, tools:ToolsStatus|null, toolError:string,
  refresh:()=>Promise<void>, setTools:(tools:ToolsStatus)=>void, close:()=>void,
  reviewing:boolean
}

export function Setup({files,folder,count,error,tools,toolError,refresh,setTools,close,reviewing}:Props){
 const [gpu,enableGPU]=useState(()=>store.get('roundcut:gpu')!=='off')
 const ref=useRef<HTMLDialogElement>(null)
 const [busy,working]=useState(false),[message,report]=useState('')
 const [progress,showProgress]=useState('')
 const [picked,pick]=useState('')
 useEffect(()=>{
  const dialog=ref.current!
  dialog.showModal()
  return ()=>dialog.close()
 },[])
 async function run(action:()=>Promise<void>){
  if(busy)return
  working(true);report('')
  try{await action()}catch(e){report(String(e))}finally{working(false)}
 }
 async function change(){
  if(await invoke<string|null>('choose_library'))await refresh()
 }
 async function install(){
  showProgress('Checking for installed tools…')
  let active=true
  try{
   const onProgress=new Channel<string>(message=>{if(active)showProgress(message)})
   const result=await invoke<ToolsStatus>('install_ffmpeg',{onProgress})
   setTools(result);pick('')
  }finally{active=false;showProgress('')}
 }
 async function browse(){
  pick('')
  const candidate=await invoke<string|null>('choose_tools')
  pick(candidate??'')
 }
 async function use(path:string|null){
  const state=await invoke<ToolsStatus>('use_tools',{path})
  setTools(state);pick('')
 }
 const candidates=picked?[picked]:tools?.detected.filter(p=>p!==tools.directory)??[]
 return <dialog ref={ref} role="dialog" aria-label="Roundcut setup" className="setup-dialog"
  onCancel={e=>{e.preventDefault();if(!busy)close()}}>
  <div className="row"><h2>Roundcut setup</h2><div className="grow"/><button aria-label="Close" disabled={busy} onClick={close}><X/></button></div>
  <div className="setup-block">
   <div className="row"><FolderOpen/><strong>Recordings</strong><div className="grow"/>
   {!reviewing&&<button className="primary" disabled={busy} onClick={()=>run(change)}>Choose folder</button>}</div>
   <code>{folder||'Choose your OBS recording folder'}</code>
   {error?<p role="alert">{error}</p>:folder&&<p>{count} MP4 {count===1?'recording':'recordings'} · Exports go to <b>{exportPath(folder)}</b></p>}
   <small>{reviewing?'Return to Recordings to change folders.':'Only MP4 files directly in this folder appear. Switching folders keeps your saved highlights and leaves the files in place.'}</small>
  </div>
  <div className="setup-block">
   <div className="row"><ScanLine/><strong>FFmpeg</strong><div className="grow"/>
    {tools?.directory?<span className="ready"><CheckCircle2/> {tools.source==='bundled'?'Included tools':tools.source==='managed'?'Installed by Roundcut':'Selected tools'}</span>:<span>Setup needed</span>}
   </div>
   {tools?.directory&&<code>{tools.directory}</code>}
   {toolError&&<p role="alert">{toolError}</p>}
   {!tools?.directory&&tools?.selected&&<p>Previously selected folder unavailable · {tools.selected}</p>}
   <p>Automatic detection and MP4 export use FFmpeg. Playback, manual marking and Resolve XML work without it.</p>
   {candidates.length>0&&<div className="setup-candidates">
     <small>{picked?'Selected folder':'Found on this PC'} · Only use tools you trust.</small>
     {candidates.map(path=><div className="row" key={path}><code>{path}</code><button className="primary" disabled={busy} onClick={()=>run(()=>use(path))}>Use this folder</button></div>)}
   </div>}
   {tools&&!tools.directory&&!candidates.length&&<div className="setup-install">
    <button className="primary" disabled={busy} onClick={()=>run(install)}><Download/>Download and install FFmpeg</button>
    {progress?<div role="status"><progress aria-label="FFmpeg setup progress"/>{progress}</div>:
    <small>Gyan Essentials 9.1 for Windows x64 · 119 MB from GitHub. Installs both tools in this user’s local Roundcut folder. No admin access or PATH changes.</small>}
   </div>}
   <div className="setup-actions">
     <button disabled={busy} onClick={()=>run(browse)}><FolderOpen/>Browse for FFmpeg</button>
     {tools?.selected&&<button disabled={busy} onClick={()=>run(()=>use(null))}>Reset tools</button>}
     <button disabled={busy} onClick={()=>run(()=>invoke<void>('open_ffmpeg_download'))}>Manual download<ExternalLink/></button>
   </div>
   <small>For manual setup, extract the Essentials ZIP and choose its bin folder containing ffmpeg.exe and ffprobe.exe. Manual download opens gyan.dev in your browser.</small>
  </div>
  <div className="setup-block">
   <label className="gpu-pref"><input type="checkbox" checked={gpu} onChange={e=>{
    enableGPU(e.target.checked);store.set('roundcut:gpu',e.target.checked?'auto':'off')
   }}/>Use hardware decoding when available</label>
   <small>Applies to the next scan. Turn off to use the CPU while the GPU is busy.</small>
  </div>
  {!reviewing&&<Relink files={files} busy={busy} run={run}/>}
  <Recovery busy={busy} run={run} reviewing={reviewing}/>
  {message&&<p role="alert">{message}</p>}
  <Updates disabled={busy}/>
  <div className="row"><small>{busy?'Working…':'Changes are saved on this PC.'}</small><div className="grow"/><button className="primary" disabled={busy} onClick={close}>Done</button></div>
 </dialog>
}
