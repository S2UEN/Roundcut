import { chromium } from 'playwright-core'
import {preview} from 'vite'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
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
 const review=[p.locator('.controls'),p.locator('.tools'),p.locator('.tl'),p.getByRole('button',{name:'CSV'})]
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
 await p.getByTitle('Zoom in').click()
 const pan=p.getByLabel('Pan timeline')
 assert.ok(await pan.isEnabled())
 await pan.press('End')
 assert.ok(Number(await pan.inputValue())>0)
 await p.getByTitle('Fit timeline').click()
 assert.ok(await pan.isDisabled())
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
   // Session storage survives reload, independently of legacy WebView state.
   const rows=JSON.parse(sessionStorage.getItem('mock-db')||'{}')
   function commit(){sessionStorage.setItem('mock-db',JSON.stringify(rows))}
   let id=0
   window.__TAURI_INTERNALS__={
     convertFileSrc:()=>source,
     transformCallback(fn){callbacks.set(++id,fn);return id},
     unregisterCallback(n){callbacks.delete(n)},
     async invoke(cmd,args){
       if(cmd==='migrate_state'){
         for(const [key,value] of Object.entries(args.entries))rows[key]??=value
         return commit()
       }
       if(cmd==='all_state')return {...rows}
       if(cmd==='save_state'){
         rows[args.key]=args.value
         return commit()
       }
       if(cmd==='player_fullscreen'){window.full=args.enabled;return}
       if(cmd==='export_clips'){window.quick=args;return ['Test.mp4']}
       if(cmd==='list_vods')return [
         {name:'Beta.mp4',path:'Beta',size:2000,modified:2},
         {name:'Alpha.mp4',path:'Alpha',size:4000,modified:1}
       ]
       if(cmd==='analyze_vod'){
         if(!args.jobId||window.pending)throw Error('Invalid scan request')
         const send=callbacks.get(args.onProgress.id)
         if(args.path==='Beta'&&window.detections){
           send({index:0,end:true})
           return window.detections
         }
         if(args.path!=='Alpha')throw Error('Unexpected recording')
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
 const markers=()=>p.evaluate(()=>JSON.parse(JSON.parse(sessionStorage.getItem('mock-db'))['review:Alpha:1']))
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
 assert.deepEqual(await p.evaluate(()=>JSON.parse(localStorage.getItem('review:Alpha:1'))),initial)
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
 async function saveHighlight(name,range){
   await p.getByRole('button',{name:'Save clip',exact:true}).click()
   const dialog=p.getByRole('dialog',{name:'Highlight details'})
   assert.match(await dialog.locator('.cutcode').innerText(),range)
   await dialog.getByLabel('Name',{exact:true}).fill(name)
   await dialog.getByLabel('Collection').fill('TDM')
   await dialog.getByLabel('Weapon').fill('Vandal')
   await dialog.getByLabel('Rate 4').click()
   await dialog.getByRole('button',{name:'Save highlight'}).click()
   await dialog.waitFor({state:'hidden'})
   await p.locator('header').getByRole('button',{name:'Recordings'}).click()
   await p.getByRole('button',{name:/^Highlights/}).click()
   const row=p.locator('.cliprow').filter({hasText:name})
   await row.waitFor()
   assert.match(await row.innerText(),/TDM.*Vandal/)
   assert.match(await row.innerText(),/★★★★/)
 }
 await p.locator('.jump').filter({hasText:'Kill'}).click()
 await p.getByLabel('Clip end',{exact:true}).press('ArrowLeft')
 await saveHighlight('First cut',/00:00\.00.*00:06\.98/)
 await p.reload()
 await p.getByRole('button',{name:/^Highlights/}).click()
 await p.getByLabel('Select First cut').check()
 assert.ok(await p.getByRole('button',{name:'Export selected'}).isEnabled())
 if(process.env.ROUNDCUT_VOD){
   // Local recording and precomputed detector output stay on this computer.
   const events=JSON.parse(await readFile(process.env.ROUNDCUT_MARKERS||'node_modules/.vodtest/actual.json','utf8'))
   const hit=events.find(e=>e.kind==='Kill'&&e.time===209)??events.find(e=>e.kind==='Kill'&&e.time>=8)
   assert.ok(hit,'Expected a kill with room for the full lead-in')
   p.setDefaultTimeout(15000)
   await p.getByRole('button',{name:/^Recordings/}).click()
   await p.evaluate(()=>{
     const picker=document.createElement('input')
     picker.type='file'
     picker.hidden=true
     document.body.append(picker)
   })
   const picker=p.locator('input[type=file][hidden]')
   await picker.setInputFiles(process.env.ROUNDCUT_VOD)
   await picker.evaluate((el,events)=>{
     const source=URL.createObjectURL(el.files[0])
     window.__TAURI_INTERNALS__.convertFileSrc=()=>source
     window.detections=events
     el.remove()
   },events)
   await p.getByTitle('Beta.mp4').click()
   await p.waitForFunction(()=>document.querySelector('video:not([aria-hidden])')?.videoWidth>0)
   await analyze.click()
   await again.waitFor()
   assert.equal(await p.locator('.jump').count(),events.length)
   const player=p.locator('video:not([aria-hidden])')
   const duration=await player.evaluate(v=>v.duration)
   assert.ok(duration>Math.max(...events.map(e=>e.time)))
   if(hit.time===209){
     await checkFit([...review,p.locator('.trimbar')],compact)
     await p.locator('.tl-chain[title^="5K"]').click()
     assert.equal(await p.locator('.chain-item').count(),8)
     assert.equal(await p.locator('.trimbar span').innerText(),'26.20s')
     await p.getByTitle('Quick export to precise MP4').click()
     const args=await p.evaluate(()=>window.quick)
     assert.equal(args.precise,true)
     assert.deepEqual(args.clips.map(x=>[x.start,x.end]),[[201,227.2]])
     await p.getByRole('button',{name:'Save 5K at 03:29 to Highlights'}).click()
     assert.ok(await p.getByRole('button',{name:'Saved 5K at 03:29'}).isDisabled())
     await p.getByTitle('Theater mode').click()
     await checkFit([p.locator('.controls'),p.locator('.trimbar')],compact)
     await p.keyboard.press('f')
     await p.getByTitle('Exit fullscreen').waitFor()
     assert.equal(await p.evaluate(()=>window.full),true)
     await p.keyboard.press('Escape')
     await p.getByTitle('Fullscreen',{exact:true}).waitFor()
     await p.keyboard.press('t')
     await p.getByLabel('Volume',{exact:true}).fill('36')
     assert.equal(await player.evaluate(v=>v.volume),.36)
     await p.getByTitle('Toggle sound').click()
     assert.ok(await player.evaluate(v=>v.muted))
     await p.keyboard.press('m')
     assert.equal(await player.evaluate(v=>v.muted),false)
     await p.getByText('Shortcuts',{exact:true}).click()
     await p.getByRole('button',{name:'Theater mode',exact:true}).last().click()
     await p.keyboard.press('z')
     await p.getByText('Save shortcuts').click()
     await p.keyboard.press('z')
     await p.locator('.grid.theater').waitFor()
     await p.keyboard.press('z')
     await p.getByRole('button',{name:/^Markers/}).click()
     await checkFit(review,desktop)
   }
   await p.locator('.jump').filter({hasText:'Kill'}).nth(events.filter(e=>e.kind==='Kill'&&e.time<hit.time).length).click()
   await p.waitForFunction(time=>{
     const video=document.querySelector('video:not([aria-hidden])')
     return !video.seeking&&video.videoWidth>0&&Math.abs(video.currentTime-time)<.1
   },hit.time-3)
   await p.locator('.tl-ruler').hover()
   await p.locator('.tl-preview video').waitFor({state:'visible'})
   await saveHighlight('TDM cut',/12\.00s/)
   await p.locator('.cliprow').filter({hasText:'TDM cut'}).getByTitle('Open and preview').click()
   await p.waitForFunction(t=>{
     const el=document.querySelector('.viewer video')
     return el&&!el.paused&&!el.seeking&&el.currentTime>=t&&el.currentTime<t+3
   },hit.time-8)
   const looping=p.getByTitle('Loop range (L)')
   assert.equal(await looping.getAttribute('aria-pressed'),'true')
   await player.evaluate((v,t)=>{v.currentTime=t},hit.time+3.85)
   await p.waitForFunction(t=>document.querySelector('.viewer video').currentTime<t-6,hit.time)
   await p.keyboard.press('Space')
   await p.keyboard.press('i')
   assert.equal(await looping.getAttribute('aria-pressed'),'false')
   await p.keyboard.press('ArrowRight')
   await p.keyboard.press('o')
   assert.equal(await p.locator('.trimbar span').innerText(),'5.00s')
   await p.getByTitle('Next frame at 60 fps (.)').click()
   await p.keyboard.press('o')
   assert.equal(await p.locator('.trimbar span').innerText(),'5.02s')
   await p.getByText('Clip settings',{exact:true}).click()
   await p.getByLabel('Clip before event (seconds)').fill('6')
   await p.getByText('Save settings').click()
   await p.locator('.jump').filter({hasText:'Kill'}).nth(events.filter(e=>e.kind==='Kill'&&e.time<hit.time).length).click()
   assert.equal(await p.locator('.trimbar span').innerText(),'10.00s')
   if(hit.time===209){
     await p.getByText('Clip settings',{exact:true}).click()
     await p.getByLabel('Max gap between kills (seconds)').fill('2')
     await p.getByText('Save settings').click()
     assert.equal(await p.locator('.tl-chain[title^="5K"]').count(),0)
     await p.locator('header').getByText('Highlights').click()
     assert.equal(await p.locator('.cliprow').filter({hasText:'5K'}).count(),1)
   }
   console.log('Local VOD passed',duration,'seconds,',events.length,'events, kill at',hit.time)
 }
 assert.deepEqual(errors,[])
 console.log('Library, practice review, desktop/compact layouts and mocked analysis passed')
}finally{await browser?.close();server.httpServer.close()}
