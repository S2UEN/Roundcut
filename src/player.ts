import {useEffect,useState,type RefObject} from 'react'
import {Channel,invoke,isTauri} from '@tauri-apps/api/core'
import * as store from './store'

export function usePlayer(video:RefObject<HTMLVideoElement|null>,msg:(message:string)=>void){
 const [wide,theater]=useState(false),[full,fullscreen]=useState(false)
 const [volume,adjust]=useState(()=>{
  const saved=Number(store.get('roundcut:volume')??1)
  return Number.isFinite(saved)&&saved>=0&&saved<=1?saved:1
 })
 const [mute,muteSet]=useState(()=>store.get('roundcut:muted')==='yes')
 function setMuted(value:boolean){
  if(value===mute)return
  muteSet(value)
  store.set('roundcut:muted',value?'yes':'no')
 }
 useEffect(()=>{if(video.current)video.current.volume=volume},[volume,video])
 function changeVolume(v:number){
  adjust(v);setMuted(false);store.set('roundcut:volume',String(v))
 }
 function toggleSound(){
  if(!volume)changeVolume(1)
  else setMuted(!mute)
 }
 useEffect(()=>{
  if(isTauri())return
  function sync(){fullscreen(!!document.fullscreenElement)}
  document.addEventListener('fullscreenchange',sync)
  return ()=>document.removeEventListener('fullscreenchange',sync)
 },[])
 async function toggleFull(){
  try{
   if(isTauri())await invoke('player_fullscreen',{enabled:!full})
   else if(document.fullscreenElement)await document.exitFullscreen()
   else await document.documentElement.requestFullscreen()
   fullscreen(!full)
  }catch(e){msg('Fullscreen unavailable. '+String(e))}
 }
 return {wide,full,volume,mute,changeVolume,toggleSound,toggleFull,toggleWide:()=>theater(!wide)}
}

export async function quickExport(path:string,name:string,start:number,end:number,tick:(n:number)=>void){
 const onProgress=new Channel<number>(tick)
 const [file]=await invoke<string[]>('export_clips',{clips:[{path,name,start,end}],precise:true,onProgress})
 return file
}
