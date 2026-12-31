import {invoke, isTauri} from '@tauri-apps/api/core'

// v0.3 kept one JSON document per recording. Preserve that granularity to
// avoid rewriting the whole library on every marker edit or playback tick.
const owns = /^(?:review:|analysis:review:|position:review:|roundcut:).+/
const cache = new Map<string, string>()
const failed = new Map<string, string>()
let initialized = false
let startup: Promise<void> | undefined
let writes = Promise.resolve()

async function start() {
  if (!isTauri()) return
  const fault=(kind:'error'|'rejection')=>void invoke('log_fault',{kind}).catch(()=>{})
  window.addEventListener('error',()=>fault('error'))
  window.addEventListener('unhandledrejection',()=>fault('rejection'))
  const entries: Record<string, string> = {}
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)
    if (!key || !owns.test(key)) continue
    const value = localStorage.getItem(key)
    if (value !== null) entries[key] = value
  }
  // Existing SQLite rows always win. Leave the old WebView data intact as a
  // recovery copy, and never mirror subsequent edits back into that copy.
  const restored=Object.keys(entries).length>0 && (await invoke<number>('migrate_state', {entries}))===-1
  const rows = await invoke<Record<string, string>>('all_state')
  if (!rows || typeof rows !== 'object' || Array.isArray(rows) ||
      (!restored && Object.keys(entries).some(key => typeof rows[key] !== 'string'))) {
    throw new Error('Incomplete library migration. Original browser data was kept.')
  }
  for (const [key, value] of Object.entries(rows)) {
    if (owns.test(key)) cache.set(key, value)
  }
  initialized = true
}

export function initialize(): Promise<void> {
  if (!startup) startup = start().catch(error => {
    startup = undefined
    throw error
  })
  return startup
}

function check(key: string) {
  if (!owns.test(key)) throw new Error('Invalid Roundcut storage key.')
  if (isTauri() && !initialized) throw new Error('Library is not ready.')
}

export function reviewKeys(){
  return [...cache.keys()].filter(key=>key.startsWith('review:'))
}

export function get(key: string): string | null {
  check(key)
  return isTauri() ? cache.get(key) ?? null : localStorage.getItem(key)
}

export function set(key: string, value: string): void {
  check(key)
  if (!isTauri()) {
    localStorage.setItem(key, value)
    return
  }
  cache.set(key, value)
  writes = writes.then(async () => {
    // A newer value can supersede this one while an earlier write is pending.
    if (cache.get(key) !== value) return
    try {
      await invoke('save_state', {key, value})
      failed.delete(key)
    } catch (error) {
      const message = 'Local save failed. Keep Roundcut open and retry. ' + String(error)
      failed.set(key, message)
      window.dispatchEvent(new CustomEvent('roundcut-storage-error', {detail:message}))
    }
  })
}

export function saveReview(key:string,marks:string,analysis:string){
  const meta='analysis:'+key
  check(key)
  check(meta)
  if(!isTauri()){
    set(key,marks)
    set(meta,analysis)
    return
  }
  cache.set(key,marks)
  cache.set(meta,analysis)
  const saved=writes.then(async()=>{
    try{
      await invoke('save_review_state',{key,marks,analysis})
      failed.delete(key)
      failed.delete(meta)
    }catch(error){
      const message='Could not save analysis. Retry the scan before closing. '+String(error)
      failed.set(meta,message)
      window.dispatchEvent(new CustomEvent('roundcut-storage-error',{detail:message}))
      throw new Error(message)
    }
  })
  // One failed scan must not block saves for the rest of the queue.
  writes=saved.catch(()=>{})
  return saved
}

export async function flush(): Promise<void> {
  // Wait for writes added while an earlier batch was in progress as well.
  let batch: Promise<void>
  do {
    batch = writes
    await batch
  } while (writes !== batch)
  if (failed.size) throw new Error([...failed.values()][0])
}
