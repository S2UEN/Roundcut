import { chromium } from 'playwright-core'
import {preview} from 'vite'
import assert from 'node:assert/strict'
const server=await preview({preview:{host:'127.0.0.1',port:4179,strictPort:true}})
let browser
try{
 browser=await chromium.launch({executablePath:process.env.BROWSER_EXE||String.raw`C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe`})
 const desktop={width:1320,height:840}
 const compact={width:960,height:650}
 const p=await browser.newPage({viewport:desktop})
 p.setDefaultTimeout(4000)
 const errors=[]
 p.on('pageerror',error=>errors.push(error.message))
 async function checkFit(controls,size){
  await p.setViewportSize(size)
  const label=size.width+'x'+size.height
  await p.evaluate(()=>document.fonts.ready.then(()=>undefined))
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),label+' horizontal page overflow')
  for(const control of controls){
   await control.waitFor({state:'visible'})
   const geometry=await control.evaluate(el=>new Promise(resolve=>{
    const observer=new IntersectionObserver(([entry])=>{
     observer.disconnect()
     resolve({visible:entry.intersectionRatio,overflow:el.scrollWidth-el.clientWidth,rect:el.getBoundingClientRect().toJSON()})
    })
    observer.observe(el)
   }))
   assert.ok(geometry.visible>=0.995&&geometry.overflow<=1,label+' clipped '+control+' '+JSON.stringify(geometry))
  }
 }
 await p.goto('http://127.0.0.1:4179')
 const practice=p.getByRole('button',{name:/open practice timeline/i})
 await practice.waitFor({state:'visible'})
 await checkFit([practice],compact)
 await checkFit([practice],desktop)
 await p.screenshot({path:'library.png',animations:'disabled'})
 await practice.click()
 await p.waitForSelector('.jump')
 const review=[p.locator('.controls'),p.locator('.tools'),p.locator('footer').filter({hasText:'CSV'}),p.getByRole('button',{name:'CSV'})]
 await checkFit(review,compact)
 await checkFit(review,desktop)
 await p.screenshot({path:'preview.png',animations:'disabled'})
 assert.equal(await p.locator('.jump').count(),10)
 await p.keyboard.press('k')
 assert.equal(await p.locator('.jump').count(),11)
 await p.getByTitle('Delete selected marker').click()
 await p.locator('.rail button[title^="Death 01:05"]').click()
 assert.match(await p.locator('.controls b').innerText(),/^01:02/)
 await p.locator('.rail button[title^="Death 01:05"]').click({modifiers:['Shift']})
 assert.match(await p.locator('.controls b').innerText(),/^01:05/)
 await p.locator('.rail button[title="Round 00:24"]').click()
 assert.match(await p.locator('.controls b').innerText(),/^00:24/)
 await p.getByLabel('Filter markers').selectOption('Stars')
 assert.equal(await p.locator('.jump').count(),4)
 await p.locator('.jump').filter({hasText:'01:59'}).click()
 assert.match(await p.locator('.controls b').innerText(),/^01:56/)
 await p.getByTitle('Toggle favorite').first().click()
 assert.equal(await p.locator('.jump').count(),3)
 const download=p.waitForEvent('download')
 await p.getByText('CSV',{exact:true}).click()
 assert.match((await download).suggestedFilename(),/\.csv$/)
 await p.addInitScript(()=>{
   window.isTauri=true
   // A ten-second silent WAV lets the video element load real metadata offline.
   const wav=new Uint8Array(80044), data=new DataView(wav.buffer)
   for(const [pos,text] of [[0,'RIFF'],[8,'WAVEfmt '],[36,'data']]) wav.set(new TextEncoder().encode(text),pos)
   for(const [pos,value] of [[4,80036],[16,16],[24,8000],[28,8000],[40,80000]]) data.setUint32(pos,value,true)
   for(const [pos,value] of [[20,1],[22,1],[32,1],[34,8]]) data.setUint16(pos,value,true)
   wav.fill(128,44)
   const source=URL.createObjectURL(new Blob([wav],{type:'audio/wav'}))
   const callbacks=new Map()
   let id=0
   window.__TAURI_INTERNALS__={
     convertFileSrc:()=>source,
     transformCallback(fn){callbacks.set(++id,fn);return id},
     unregisterCallback(n){callbacks.delete(n)},
     async invoke(cmd,args){
       if(cmd==='list_vods')return [
         {name:'Beta.mp4',path:'Beta',size:2000,modified:2},
         {name:'Alpha.mp4',path:'Alpha',size:4000,modified:1}
       ]
       if(cmd==='analyze_vod'){
         if(args.path!=='Alpha'||!args.jobId||window.pending)throw Error('Invalid scan request')
         const send=callbacks.get(args.onProgress.id)
         return new Promise((resolve,reject)=>{
           window.pending={id:args.jobId,finish(cancel=false){
             window.pending=null
             send({index:1,end:true})
             if(cancel)reject('Canceled')
             else resolve([{kind:'Kill',time:3},{kind:'Death',time:8}])
           }}
           send({index:0,message:37})
         })
       }
       if(cmd==='cancel_analysis'&&args.jobId===window.pending?.id)return window.pending.finish(true)
       throw Error('Unexpected command '+cmd)
     }
   }
   if(!localStorage.getItem('review:Alpha:1'))localStorage.setItem('review:Alpha:1',
     JSON.stringify([{id:'manual',kind:'Clutch',time:1,note:'Keep',favorite:true}]))
 })
 await p.reload()
 await p.waitForSelector('.rc-recording')
 assert.equal(await p.locator('.rc-recording').count(),2)
 await p.getByLabel('Sort recordings').selectOption('Largest')
 assert.equal(await p.locator('.rc-recording b').first().innerText(),'Alpha.mp4')
 await p.getByTitle('List view').click()
 await p.getByLabel('Search recordings').fill('beta')
 assert.equal(await p.locator('.rc-rows .rc-recording').count(),1)
 await p.getByLabel('Clear search').click()
 await p.getByRole('button',{name:'Favorites'}).click()
 assert.deepEqual(await p.locator('.rc-recording b').allInnerTexts(),['Alpha.mp4'])
 await p.getByText('Shortcuts').click()
 await p.getByRole('dialog').waitFor()
 await p.keyboard.press('Escape')
 await p.getByRole('dialog').waitFor({state:'hidden'})
 const alpha=p.getByTitle('Alpha.mp4')
 await alpha.click()
 const analyze=p.getByRole('button',{name:'Analyze',exact:true})
 const again=p.getByRole('button',{name:'Analyze again'})
 const cancel=p.getByRole('button',{name:'Cancel'})
 const markers=()=>p.evaluate(()=>JSON.parse(localStorage.getItem('review:Alpha:1')))
 const initial=await markers()
 await checkFit([...review,analyze],compact)
 await analyze.click()
 await p.locator('progress[value="37"]').waitFor()
 await cancel.click()
 await analyze.waitFor()
 assert.deepEqual(await markers(),initial)
 await analyze.click()
 await cancel.waitFor()
 await p.evaluate(()=>window.pending.finish())
 await again.waitFor()
 const detected=await markers()
 assert.deepEqual(detected[0],initial[0])
 assert.deepEqual(detected.slice(1).map(m=>[m.kind,m.time,m.id.startsWith('auto-')]),[['Kill',3,true],['Death',8,true]])
 await p.reload()
 await alpha.click()
 await again.waitFor()
 assert.equal(await p.locator('.jump').count(),3)
 await p.locator('.jump').filter({hasText:'Kill'}).click()
 await p.getByLabel('Marker note').fill('Saved')
 await p.locator('.jump').filter({hasText:'Death'}).click()
 await p.getByTitle('Delete selected marker').click()
 await again.click()
 await cancel.waitFor()
 await p.evaluate(()=>window.pending.finish())
 await again.waitFor()
 assert.deepEqual(await markers(),[initial[0],{...detected[1],note:'Saved'}])
 assert.deepEqual(errors,[])
 console.log('Library, practice review, desktop/compact layouts and mocked analysis passed')
}finally{await browser?.close();server.httpServer.close()}
