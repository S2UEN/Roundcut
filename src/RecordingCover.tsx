import {useEffect,useRef,useState} from 'react'
import {convertFileSrc} from '@tauri-apps/api/core'
import {Film} from 'lucide-react'

// Keep stills in memory only. Never retain the source videos or create sidecar files.
const cache=new Map<string,{image:string,duration:number}>()
const limit=96
let tail=Promise.resolve()

function snapshot(path:string,signal:AbortSignal,onDuration:(seconds:number)=>void):Promise<string|undefined>{
  return new Promise(resolve=>{
    const video=document.createElement('video')
    const timer=window.setTimeout(()=>finish(),9000)
    let done=false
    function cancel(){finish()}
    function finish(frame?:string){
      if(done)return
      done=true
      clearTimeout(timer)
      signal.removeEventListener('abort',cancel)
      video.onerror=video.onloadedmetadata=video.onseeked=null
      video.removeAttribute('src')
      video.load()
      resolve(frame)
    }
    signal.addEventListener('abort',cancel,{once:true})
    video.muted=true
    video.preload='metadata'
    video.crossOrigin='anonymous'
    video.onerror=cancel
    let attempt=0
    video.onloadedmetadata=()=>{
      if(!Number.isFinite(video.duration)||video.duration<=0)return finish()
      onDuration(video.duration)
      if(!video.videoWidth)return finish()
      video.currentTime=video.duration*.35
    }
    video.onseeked=()=>{
      try{
        const canvas=document.createElement('canvas')
        canvas.width=480
        canvas.height=270
        const ctx=canvas.getContext('2d',{willReadFrequently:true})
        if(!ctx)return finish()
        const scale=Math.max(480/video.videoWidth,270/video.videoHeight)
        const w=video.videoWidth*scale,h=video.videoHeight*scale
        ctx.drawImage(video,(480-w)/2,(270-h)/2,w,h)
        // A fade or loading screen gets one retry later in the same recording.
        if(!attempt++){
          const pixels=ctx.getImageData(0,0,480,270).data
          let light=0
          for(let i=0;i<pixels.length;i+=4*113)light+=pixels[i]+pixels[i+1]+pixels[i+2]
          if(light<12*3*480*270/113){video.currentTime=video.duration*.68;return}
        }
        finish(canvas.toDataURL('image/jpeg',.82))
      }catch{finish()}
    }
    try{video.src=convertFileSrc(path)}catch{finish()}
  })
}

export function RecordingCover({path,modified,size,onDuration}:{path:string,modified:number,size:number,onDuration:(seconds:number)=>void}){
  const id=JSON.stringify([path,modified,size])
  const host=useRef<HTMLDivElement>(null)
  const [frame,setFrame]=useState<string>()
  useEffect(()=>{
    let job:AbortController|undefined
    function stop(){
      job?.abort()
      job=undefined
    }
    function start(){
      if(job||document.hidden)return
      const controller=job=new AbortController()
      const {signal}=controller
      // Serial work prevents a grid of simultaneous decoders on first open.
      tail=tail.then(async()=>{
        if(signal.aborted)return
        const cached=cache.get(id)
        let duration=cached?.duration??0
        if(cached)onDuration(duration)
        const image=cached?.image??await snapshot(path,signal,seconds=>{
          duration=seconds
          if(!signal.aborted)onDuration(seconds)
        })
        if(signal.aborted||!image)return
        cache.delete(id)
        cache.set(id,{image,duration})
        if(cache.size>limit)cache.delete(cache.keys().next().value!)
        setFrame(image)
      }).catch(()=>{})
    }
    let visible=false
    function sync(){
      if(visible&&!document.hidden)start()
      else{stop();setFrame(undefined)}
    }
    const observer=new IntersectionObserver(entries=>{
      visible=entries[entries.length-1].isIntersecting
      sync()
    })
    observer.observe(host.current!)
    document.addEventListener('visibilitychange',sync)
    return ()=>{
      observer.disconnect()
      document.removeEventListener('visibilitychange',sync)
      stop()
    }
  },[id,path,onDuration])
  return <div ref={host} className="rc-film" aria-hidden="true">
    {frame?<img src={frame} alt="" draggable={false}/>:<Film size={22}/>}
  </div>
}
