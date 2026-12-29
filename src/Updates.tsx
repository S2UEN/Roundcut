import {useState} from 'react'
import {invoke} from '@tauri-apps/api/core'
import {ExternalLink,RefreshCw} from 'lucide-react'
import {version} from '../src-tauri/tauri.conf.json'
import './updates.css'

type Update={current:string,latest:string,available:boolean,prerelease:boolean}

export function Updates({disabled}:{disabled:boolean}){
 const [checking,setChecking]=useState(false)
 const [result,setResult]=useState<Update|null>(null)
 const [error,setError]=useState('')
 async function check(){
  if(checking||disabled)return
  setChecking(true);setResult(null);setError('')
  try{setResult(await invoke<Update>('check_updates'))}
  catch(e){setError(String(e))}
  finally{setChecking(false)}
 }
 async function releases(){
  setError('')
  try{await invoke<void>('open_releases')}
  catch(e){setError(String(e))}
 }
 return <div className="setup-block updates">
  <div className="row">
   <strong>Roundcut <span>v{version}</span></strong>
   <div className="grow"/>
   <button disabled={checking||disabled} onClick={check}><RefreshCw/>{checking?'Checking…':'Check for updates'}</button>
   <button disabled={checking||disabled} title="Open Roundcut releases on GitHub" onClick={releases}>Releases<ExternalLink/></button>
  </div>
  <small role="status" className={result?.available?'update-available':''}>
   {error?<span role="alert">{error}</span>:checking?'Checking GitHub releases…':result?
    (result.available?'New '+(result.prerelease?'preview':'version')+' v'+result.latest+' available. Open Releases to download.':'No newer release found. Latest on GitHub is v'+result.latest+'.'):
    'Checks GitHub for stable and preview releases only when you ask.'}
  </small>
 </div>
}
