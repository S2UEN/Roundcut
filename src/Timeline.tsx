import {useEffect, useRef, useState, type PointerEvent as ReactPointerEvent} from 'react'
import {convertFileSrc} from '@tauri-apps/api/core'
import {ZoomIn, ZoomOut, Maximize2} from 'lucide-react'
import {markerLabel,type Mark} from './review'
import type {Chain} from './chains'
import './timeline.css'

type Props = {
  marks: Mark[]
  chains: Chain[]
  jumpChain: (chain:Chain)=>void
  duration: number
  time: number
  start: number | null
  end: number | null
  seek: (t:number)=>void
  jump: (m:Mark,exact:boolean)=>void
  trim: (start:number,end:number)=>void
  path: string
  chosen: string
}

const colors: Record<string,string> = {
  Kill:'#78efc8', Death:'#ff8d82', Clutch:'#c1a3ff', Ace:'#ffcf6e',
  Round:'#90bffe', 'Match start':'#70e2dd', 'Match end':'#70e2dd'
}
const clamp=(n:number,min:number,max:number)=>Math.max(min,Math.min(max,n))
function clock(t:number,fraction=false) {
  const whole=Math.floor(t+1e-8)
  return [Math.floor(whole/60),whole%60].map(n=>String(n).padStart(2,'0')).join(':')
    +(fraction?'.'+Math.floor((t-whole)*10+1e-7):'')
}

// Keep one muted decoder and only seek again after the previous frame lands.
function Preview({path,t,x}:{path:string,t:number,x:number}) {
  const ref=useRef<HTMLVideoElement>(null)
  const latest=useRef(t)
  const schedule=useRef<()=>void>(()=>{})
  latest.current=t
  const [ready,setReady]=useState(false)
  useEffect(()=>{
    const video=ref.current
    if(!video)return
    let timer:number|undefined
    let lastSeek=-Infinity
    const update=()=>{
      timer=undefined
      if(!video.seeking && Math.abs(video.currentTime-latest.current)>=1/60) {
        lastSeek=performance.now()
        video.currentTime=latest.current
      }
    }
    schedule.current=()=>{
      if(video.readyState>0 && !video.seeking && timer===undefined){
        timer=window.setTimeout(update,Math.max(0,100-(performance.now()-lastSeek)))
      }
    }
    video.onloadedmetadata=update
    video.onloadeddata=()=>setReady(true)
    video.onseeked=schedule.current
    // Ignore brief pointer crossings when the user is heading for other controls.
    const delay=window.setTimeout(()=>{
      video.src=convertFileSrc(path)
    },140)
    return ()=>{
      window.clearTimeout(delay)
      window.clearTimeout(timer)
      video.onloadedmetadata=video.onloadeddata=video.onseeked=null
      video.removeAttribute('src')
      video.load()
    }
  },[path])
  useEffect(()=>schedule.current(),[t])
  return <div className="tl-preview" style={{left:x}}>
    {path&&<video ref={ref} aria-hidden="true" muted playsInline style={{display:ready?'block':'none'}}/>}
    {clock(t,true)}
  </div>
}

export function Timeline({marks,chains,jumpChain,duration,time,start,end,seek,jump,trim,path,chosen}:Props){
  const rail=useRef<HTMLDivElement>(null)
  const [width,setWidth]=useState(700)
  const [view,setView]=useState({left:0,zoom:1})
  const [hover,setHover]=useState<number|null>(null)
  const [scrub,setScrub]=useState<number|null>(null)
  const pending=useRef<number|null>(null)
  const lastSeek=useRef(-Infinity)
  const lastValue=useRef<number|null>(null)
  const trimOffset=useRef(0)
  const drag=useRef<'start'|'end'|'seek'|null>(null)
  const d=duration>0?duration:1
  const maxZoom=Math.max(1,d/2)
  const zoom=clamp(view.zoom,1,maxZoom)
  const span=d/zoom
  const left=clamp(view.left,0,d-span)
  const right=left+span
  const percent=(t:number)=>((t-left)/span)*100+'%'
  const inView=(t:number)=>t>=left-1e-7&&t<=right+1e-7
  const interval=span*73/width
  const step=[.1,.2,.5,1,2,5,10,15,20,30,60,120,180,300,600,900,1800,3600,7200]
    .find(v=>v>=interval)??Math.ceil(interval/3600)*3600
  const ticks:number[]=[]
  for(let i=Math.ceil(left/step);i*step<=right+1e-7;i++)ticks.push(i*step)

  useEffect(()=>{
    const observer=new ResizeObserver(([entry])=>setWidth(Math.max(1,entry.contentRect.width)))
    observer.observe(rail.current!)
    return ()=>observer.disconnect()
  },[])
  useEffect(()=>{setView({left:0,zoom:1})},[path,duration])
  useEffect(()=>{
    // Follow playback or an external jump, but allow free panning when paused.
    setView(prev=>{
      const size=d/clamp(prev.zoom,1,maxZoom)
      if(time>=prev.left && time<=prev.left+size)return prev
      return {...prev,left:clamp(time-size*.25,0,d-size)}
    })
  },[time,d,maxZoom])
  function magnify(factor:number,anchor:number){
    setView(prev=>{
      const next=clamp(prev.zoom*factor,1,maxZoom)
      return {zoom:next,left:clamp(prev.left+anchor*(d/prev.zoom-d/next),0,d-d/next)}
    })
  }
  useEffect(()=>{
    const el=rail.current!
    function onWheel(e:WheelEvent){
      if(!duration||drag.current)return
      e.preventDefault()
      const bounds=el.getBoundingClientRect()
      if(e.shiftKey || Math.abs(e.deltaX)>Math.abs(e.deltaY)) {
        const px=e.deltaX||e.deltaY
        setView(prev=>({...prev,left:clamp(prev.left+px*span/bounds.width,0,d-span)}))
      }else{
        magnify(Math.pow(2,clamp(-e.deltaY/240,-1,1)),clamp((e.clientX-bounds.left)/bounds.width,0,1))
      }
    }
    el.addEventListener('wheel',onWheel,{passive:false})
    return ()=>el.removeEventListener('wheel',onWheel)
  },[d,duration,maxZoom,span])

  function stopMove(){
    if(pending.current!==null)cancelAnimationFrame(pending.current)
    pending.current=null
  }
  useEffect(()=>stopMove,[])
  function move(clientX:number,final=false){
    const ratio=(clientX-rail.current!.getBoundingClientRect().left)/width
    if(!drag.current){setHover(clamp(ratio,0,1));return}
    const value=clamp(left+span*ratio+trimOffset.current,0,duration)
    if(drag.current==='seek'){
      // The playhead follows each display frame. Limit decoder work on HDD
      // recordings, and always commit the exact position on pointer release.
      setScrub(final?null:value)
      if(lastValue.current!==value && (final || performance.now()-lastSeek.current>=80)){
        lastSeek.current=performance.now()
        lastValue.current=value
        seek(value)
      }
      return
    }
    if(start==null||end==null)return
    if(drag.current==='start')trim(clamp(value,0,end-1/60),end)
    if(drag.current==='end')trim(start,clamp(value,start+1/60,duration))
  }
  function queueMove(e:ReactPointerEvent){
    stopMove()
    const x=e.clientX
    pending.current=requestAnimationFrame(()=>{pending.current=null;move(x)})
  }
  function finish(){
    stopMove()
    drag.current=null
    setScrub(null)
  }
  function begin(e:ReactPointerEvent,action:NonNullable<typeof drag.current>){
    e.stopPropagation()
    if(e.button!==0||!duration)return
    stopMove()
    setHover(null)
    drag.current=action
    rail.current!.setPointerCapture(e.pointerId)
    const bound=action==='start'?start:action==='end'?end:null
    // Preserve the grab point inside the handle, especially on long VODs.
    trimOffset.current=bound===null?0:bound-left-span*(e.clientX-rail.current!.getBoundingClientRect().left)/width
    if(action==='seek'){
      lastSeek.current=-Infinity
      lastValue.current=null
      move(e.clientX)
    }
  }
  const head=scrub??time
  const groups=chains.filter(c=>c.time<=right&&c.last>=left)
  const anchor=inView(time)?clamp((time-left)/span,0,1):.5
  const selection=start!=null&&end!=null&&end>start
  return <div className="tl">
    <div className="tl-bar">
      <span className="tl-title">TIMELINE</span>
      <input type="range" min={0} max={d-span} step="any" value={left}
        aria-label="Pan timeline" title="Pan timeline" disabled={zoom===1}
        onChange={e=>setView({zoom,left:Number(e.target.value)})}/>
      <button disabled={zoom<=1} title="Zoom out" onClick={()=>magnify(.5,anchor)}><ZoomOut/></button>
      <span>{zoom.toFixed(1)}×</span>
      <button disabled={zoom>=maxZoom} title="Zoom in" onClick={()=>magnify(2,anchor)}><ZoomIn/></button>
      <button disabled={zoom<=1} title="Fit timeline" onClick={()=>setView({left:0,zoom:1})}><Maximize2/></button>
    </div>
    <div className="tl-body">
      <div className="tl-names"><span>Kills</span><span>Deaths</span><span>Multi-kills</span><span>Other</span></div>
      <div className="rail tl-rail" ref={rail}
        onPointerDown={e=>begin(e,'seek')} onPointerMove={queueMove}
        onPointerUp={e=>{
          if(drag.current && (drag.current==='seek'||pending.current!==null))move(e.clientX,true)
          finish()
        }}
        onPointerLeave={()=>{stopMove();setHover(null)}} onLostPointerCapture={finish}>
        <div className="tl-ruler" role="slider" aria-label="Seek" tabIndex={0}
          aria-valuemin={0} aria-valuemax={duration} aria-valuenow={head} aria-valuetext={clock(head,true)}
          onKeyDown={e=>{
            if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
              e.preventDefault();e.stopPropagation();seek(clamp(time+(e.key==='ArrowLeft'?-1:1),0,duration))
            }
          }}>
          {ticks.map(t=><span key={t} style={{left:percent(t)}}>{(right-t)/span*width>=43&&clock(t,step<1)}</span>)}
        </div>
        {duration>0&&marks.filter(m=>inView(m.time)).map(m=>
          <button key={m.id} data-kind={m.kind} className={'tl-mark'+(m.headshot?' tl-hs':'')+(m.id===chosen?' tl-chosen':'')+(m.favorite?' tl-fav':'')}
            style={{left:percent(m.time),top:m.kind==='Kill'?21:m.kind==='Death'?40:78,background:colors[m.kind]||'#bdc9dd'}}
            title={markerLabel(m,clock(m.time))+(m.kind==='Kill'||m.kind==='Death'?' · Shift-click for exact time':'')}
            onPointerDown={e=>e.stopPropagation()} onClick={e=>jump(m,e.shiftKey)}/>)}
        {duration>0&&groups.map((c,i)=>{
          // Expand short bursts to a readable badge where adjacent bursts allow.
          // At higher zoom the button covers the whole visible kill sequence.
          const px=(t:number)=>clamp((t-left)/span,0,1)*width
          const first=px(c.time),last=px(c.last)
          const min=i===0?0:(px(groups[i-1].last)+first)/2+1
          const max=i===groups.length-1?width:(last+px(groups[i+1].time))/2-1
          const size=Math.max(4,Math.min(max-min,Math.max(last-first,22)))
          const x=clamp((first+last-size)/2,min,max-size)
          const title=c.count+'K · '+clock(c.time,true)+' – '+clock(c.last,true)
          return <button key={c.id} className={'tl-chain'+(c.id===chosen?' tl-chosen':'')}
            title={title} aria-label={title} style={{left:x,width:size}}
            onPointerDown={e=>e.stopPropagation()} onClick={()=>jumpChain(c)}>
            {size>=(c.count>=10?20:14)&&c.count+'K'}
          </button>
        })}
        {selection&&start<=right&&end>=left&&<>
          <div className="tl-selected" style={{left:percent(Math.max(start,left)),right:(right-Math.min(right,end))/span*100+'%'}}/>
          {(['start','end'] as const).map(side=>{
            const value=side==='start'?start:end
            if(!inView(value))return null
            return <button key={side} className={'tl-handle tl-'+side}
              aria-label={'Clip '+side} title={clock(value,true)} style={{left:percent(value)}}
              onPointerDown={e=>begin(e,side)} onKeyDown={e=>{
                if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return
                e.preventDefault();e.stopPropagation()
                const next=value+(e.key==='ArrowLeft'?-1:1)/60
                if(side==='start')trim(clamp(next,0,end-1/60),end)
                else trim(start,clamp(next,start+1/60,duration))
              }}/>
          })}
        </>}
        {inView(head)&&<div className="tl-head" style={{left:percent(head)}}/>}
        {hover!=null&&duration>0&&<>
          <div className="tl-guide" style={{left:hover*100+'%'}}/>
          <Preview t={Math.min(left+hover*span,Math.max(0,duration-1/60))}
            path={path} x={clamp(hover*width,82,width-82)}/>
        </>}
      </div>
    </div>
  </div>
}
