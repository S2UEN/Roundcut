import {useEffect, useRef, useState, type KeyboardEvent as ReactKey} from 'react'
import {X} from 'lucide-react'
import * as store from './store'
import './shortcuts.css'

const defaults = {
  play:' ', back:'ArrowLeft', forward:'ArrowRight', previous:',', next:'.',
  mute:'m', fullscreen:'f', theater:'t', kill:'k', death:'d', clutch:'c',
  ace:'a', in:'i', out:'o', loop:'l'
}
type Action = keyof typeof defaults
const titles:Record<Action,string> = {
  play:'Play or pause', back:'Back 5 seconds', forward:'Forward 5 seconds',
  previous:'Previous frame', next:'Next frame', mute:'Mute or unmute',
  fullscreen:'Fullscreen', theater:'Theater mode', kill:'Mark kill',
  death:'Mark death', clutch:'Mark clutch', ace:'Mark ace',
  in:'Set clip start', out:'Set clip end', loop:'Loop clip'
}
const actions = Object.keys(defaults) as Action[]
const storageKey = 'roundcut:shortcuts'
const names:Record<string,string> = {' ':'Space',ArrowLeft:'←',ArrowRight:'→',ArrowUp:'↑',ArrowDown:'↓'}
function label(key:string){return names[key] ?? key.toUpperCase()}
function allowed(key:unknown):key is string {
  return typeof key==='string' && (Object.hasOwn(names,key) || (key.length===1 && key===key.toLowerCase()))
}

// The desktop store is initialized after modules load. Read lazily, then
// reuse the same bindings for key repeats and the player button hints.
let active:typeof defaults|undefined
function bindings(){
  if(active)return active
  const raw=store.get(storageKey)
  if(raw){
    try{
      const parsed=JSON.parse(raw)
      const keys=actions.map(a=>parsed[a])
      if(keys.every(allowed)&&new Set(keys).size===actions.length)return active=parsed as typeof defaults
    }catch{ /* Fall back to usable defaults if the stored document is invalid. */ }
  }
  return active=defaults
}

export function keyLabel(action:string){
  return Object.hasOwn(defaults,action)?label(bindings()[action as Action]):''
}

export function actionFor(e:KeyboardEvent):Action|undefined {
  if(e.defaultPrevented||e.isComposing||e.ctrlKey||e.altKey||e.metaKey||e.shiftKey)return
  if(e.target instanceof HTMLInputElement&&e.target.type==='range'){
    if(e.key.startsWith('Arrow'))return
  }else if(e.target instanceof Element&&e.target.closest('input,textarea,select,[contenteditable=true]'))return
  if(document.querySelector('[role=dialog]'))return
  const key=e.key.length===1?e.key.toLowerCase():e.key
  const map=bindings()
  const action=actions.find(a=>map[a]===key)
  if(action&&e.repeat&&!['back','forward','previous','next'].includes(action))return
  return action
}

export function Shortcuts({close}:{close:()=>void}){
  const ref=useRef<HTMLDialogElement>(null)
  const [draft,edit]=useState(bindings)
  const [listening,listen]=useState<Action|null>(null)
  const [conflict,conflictWith]=useState<Action|null>(null)
  const [error,warn]=useState('')
  useEffect(()=>{
    const dialog=ref.current!
    dialog.showModal()
    return ()=>dialog.close()
  },[])
  function begin(action:Action|null){
    listen(action)
    conflictWith(null)
    warn('')
  }
  function capture(e:ReactKey){
    if(e.key==='Escape'){
      e.stopPropagation()
      e.preventDefault()
      if(listening)begin(null)
      else close()
      return
    }
    if(!listening||e.key==='Tab')return
    if(conflict&&(e.key==='Enter'||e.key===' '))return
    e.preventDefault()
    e.stopPropagation()
    if(e.repeat||e.nativeEvent.isComposing)return
    conflictWith(null)
    const key=e.key.length===1?e.key.toLowerCase():e.key
    if(!allowed(key)||e.ctrlKey||e.altKey||e.metaKey||e.shiftKey){
      warn('Choose a single character, Space or an arrow key without modifiers.')
      return
    }
    const duplicate=actions.find(a=>a!==listening&&draft[a]===key)
    if(duplicate){
      warn('')
      conflictWith(duplicate)
      return
    }
    edit({...draft,[listening]:key})
    begin(null)
  }
  function save(){
    try{
      store.set(storageKey,JSON.stringify(draft))
      active=draft
      close()
    }catch{warn('Could not save shortcuts. Please try again.')}
  }
  return <dialog className="rc-keys" role="dialog" aria-label="Review shortcuts" ref={ref}
    onKeyDown={capture} onCancel={e=>{e.preventDefault();close()}}
    onClick={e=>{if(e.target===e.currentTarget)close()}}>
    <div>
      <div className="row"><strong>Review shortcuts</strong><div className="grow"/>
        <button aria-label="Close" onClick={close}><X/></button></div>
      <p>Select an action and press a key to reassign it. Shift-click a marker to seek to its exact time.</p>
      <div className="rc-keys-grid">
        {actions.map(a=><button key={a} aria-label={titles[a]} aria-pressed={listening===a}
          onClick={()=>begin(listening===a?null:a)}>
          {titles[a]}<kbd>{listening===a?'Press key':label(draft[a])}</kbd>
        </button>)}
      </div>
      <div className="rc-keys-status" role="status">
        {error||(listening&&conflict?<>{label(draft[conflict])} is assigned to {titles[conflict]}.
          <button onClick={()=>{
            edit({...draft,[listening]:draft[conflict],[conflict]:draft[listening]})
            begin(null)
          }}>Swap keys</button></>:listening?'Press Esc to cancel this change.':'Changes apply after saving.')}
      </div>
      <div className="rc-keys-footer">
        <button onClick={()=>{edit(defaults);begin(null)}}>Reset defaults</button>
        <div className="grow"/>
        <button onClick={close}>Cancel</button>
        <button className="primary" disabled={!!listening} onClick={save}>Save shortcuts</button>
      </div>
    </div>
  </dialog>
}
