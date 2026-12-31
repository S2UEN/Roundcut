import { chromium } from 'playwright-core'
import {preview} from 'vite'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
const server=await preview({preview:{host:'127.0.0.1',port:4179,strictPort:true}})
const screenshots=process.env.ROUNDCUT_SCREENSHOTS==='1'
const original=String.raw`M:\VOD`
const alternate=String.raw`D:\Game clips\TDM #2`
const detectedTools=String.raw`D:\Programs\FFmpeg\bin`
const chosenTools=String.raw`E:\Video tools\bin`
const managedTools=String.raw`C:\Roundcut\ffmpeg\bin`
const alphaKey='review:'+original+'\\Alpha.mp4:1'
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
 if(screenshots)await p.screenshot({path:'library.png',animations:'disabled'})
 await practice.click()
 await p.waitForSelector('.jump')
 const review=[p.locator('.controls'),p.locator('.tools'),p.locator('.tl'),p.getByRole('button',{name:'CSV'})]
 await checkFit(review,compact)
 await checkFit(review,desktop)
 if(screenshots)await p.screenshot({path:'preview.png',animations:'disabled'})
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
 await p.addInitScript(({original,alphaKey,detectedTools,managedTools})=>{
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
   // Reset after the previous player's final save on pagehide.
   if(sessionStorage.getItem('reset-on-load'))sessionStorage.clear()
   const rows=JSON.parse(sessionStorage.getItem('mock-db')||'{}')
   function commit(){sessionStorage.setItem('mock-db',JSON.stringify(rows))}
   const library=()=>sessionStorage.getItem('library')??original
   const toolStatus=()=>{
     if(!sessionStorage.getItem('without-bundled')){
       return {source:'bundled',directory:'C:\\Roundcut\\tools',selected:null,detected:[]}
     }
     const selected=sessionStorage.getItem('tools')
     const managed=sessionStorage.getItem('installed')?managedTools:null
     const detected=sessionStorage.getItem('without-detected')?[]:[detectedTools]
     return {source:selected?'selected':managed?'managed':'missing',directory:selected||managed,selected,detected}
   }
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
       if(cmd==='save_review_state'){
         rows[args.key]=args.marks
         rows['analysis:'+args.key]=args.analysis
         return commit()
       }
       if(cmd==='save_state'){
         rows[args.key]=args.value
         return commit()
       }
       if(cmd==='player_fullscreen'){window.full=args.enabled;return}
       if(cmd==='relink_vod'){window.relink=args;throw Error('Recording unavailable during relink')}
       if(cmd==='list_backups')return {items:window.snapshot?[{id:'example',kind:'manual',created:1000}]:[],warning:false}
       if(cmd==='create_backup'){window.snapshot=true;return}
       if(cmd==='check_updates'){
         window.checked=(window.checked||0)+1
         if(window.checked===1)throw Error('Offline')
         return {current:'0.5.0',latest:'0.5.1',available:true,prerelease:false}
       }
       if(cmd==='library_path')return library()
       if(cmd==='choose_library'){
         if(window.pickLibrary)sessionStorage.setItem('library',window.pickLibrary)
         return window.pickLibrary??null
       }
       if(cmd==='tools_status')return toolStatus()
       if(cmd==='install_ffmpeg'){
         const send=callbacks.get(args.onProgress.id)
         const attempts=Number(sessionStorage.getItem('install-attempts'))+1
         sessionStorage.setItem('install-attempts',String(attempts))
         if(attempts===1){
           send({index:0,end:true})
           throw Error('Mock download failed')
         }
         send({index:0,message:'Verifying FFmpeg package'})
         return new Promise(resolve=>{
           window.finishInstall=()=>{
             send({index:1,end:true})
             sessionStorage.setItem('installed','1')
             resolve(toolStatus())
           }
         })
       }
       if(cmd==='open_ffmpeg_download'){window.downloadRequested=true;return}
       if(cmd==='choose_tools')return window.pickTools??null
       if(cmd==='use_tools'){
         if(args.path)sessionStorage.setItem('tools',args.path)
         else sessionStorage.removeItem('tools')
         return toolStatus()
       }
       const destination=library()+'\\Roundcut Exports\\'
       if(cmd==='export_clips'){window.quick=args;return [destination+'Test.mp4']}
       if(cmd==='save_export'){window.exported=args;return destination+args.name}
       if(cmd==='list_vods'){
         const vod=(name,size,modified)=>({name,path:library()+'\\'+name,size,modified})
         // Alpha has the same name and timestamp in both folders, but is a different file.
         if(window.addedSize)return [vod('Fresh.mp4',window.addedSize,3),vod('Beta.mp4',2000,2),vod('Alpha.mp4',4000,1)]
         return library()===original
           ?[vod('Beta.mp4',2000,2),vod('Alpha.mp4',4000,1)]
           :[vod('Gamma.mp4',3000,3),vod('Alpha.mp4',4000,1)]
       }
       if(cmd==='analyze_vod'){
         if(window.tracking)window.tracking.push([args.path,args.expectedModified,args.expectedSize,args.gpu])
         if(!args.jobId||window.pending)throw Error('Invalid scan request')
         const send=callbacks.get(args.onProgress.id)
         if(args.path===original+'\\Beta.mp4'&&window.detections){
           send({index:0,end:true})
           return window.detections
         }
         if(args.path!==original+'\\Alpha.mp4')throw Error('Unexpected recording')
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
   if(!localStorage.getItem(alphaKey))localStorage.setItem(alphaKey,
     JSON.stringify([{id:'manual',kind:'Clutch',time:1,note:'Keep',favorite:true}]))
 },{original,alphaKey,detectedTools,managedTools})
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
 const markers=()=>p.evaluate(key=>JSON.parse(JSON.parse(sessionStorage.getItem('mock-db'))[key]),alphaKey)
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
 assert.deepEqual(await p.evaluate(key=>JSON.parse(localStorage.getItem(key)),alphaKey),initial)
 await p.reload()
 await alpha.click()
 await again.waitFor()
 assert.equal(await p.locator('.jump').count(),3)
 await p.locator('.jump').filter({hasText:'Kill'}).click()
 await p.getByLabel('Marker note').fill('Saved')
 await p.locator('.jump').filter({hasText:'Death'}).click()
 await p.getByTitle('Delete selected marker').click()
 await p.getByRole('button',{name:'Undo delete'}).click()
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

 const setup=p.getByRole('dialog',{name:'Roundcut setup'})
 const install=setup.getByRole('button',{name:'Download and install FFmpeg',exact:true})
 async function openSetup(){
   if(!await setup.isVisible())await p.locator('nav').getByRole('button',{name:/Setup/i}).click()
   await setup.waitFor()
 }
 async function closeSetup(){
   await setup.getByRole('button',{name:'Close',exact:true}).click()
   await setup.waitFor({state:'hidden'})
 }
 async function pickLibrary(folder){
   await p.evaluate(path=>{window.pickLibrary=path},folder)
   await setup.getByRole('button',{name:'Choose folder'}).click()
   if(folder)await p.locator('.path').filter({hasText:folder}).waitFor()
 }
 await openSetup()
 assert.equal(await install.count(),0,'Bundled tools should suppress the installer')
 await pickLibrary(null)
 assert.equal(await p.locator('.path').innerText(),original)
 await pickLibrary(alternate)
 await closeSetup()
 const offline=p.locator('.cliprow').filter({hasText:'First cut'})
 assert.match(await offline.innerText(),/offline/i)
 assert.ok(await offline.getByTitle('Open and preview').isDisabled())
 assert.ok(await p.getByLabel('Select First cut').isDisabled())
 assert.ok(await p.getByRole('button',{name:'Export selected'}).isDisabled())
 assert.ok((await p.locator('.batch').innerText()).includes(alternate+'\\Roundcut Exports'))
 await p.reload()
 await p.getByTitle('Gamma.mp4').waitFor()
 assert.equal(await p.locator('.path').innerText(),alternate)
 assert.equal(await p.getByTitle('Beta.mp4').count(),0)
 await alpha.click()
 await analyze.waitFor()
 assert.equal(await p.locator('.jump').count(),0,'Markers must stay attached to their original path')
 await p.locator('.tools button').filter({hasText:'Kill'}).click()
 await saveHighlight('Alternate cut',/00:00\.00.*00:04\.00/)
 await p.getByLabel('Select Alternate cut').check()
 await p.getByLabel('Export mode').selectOption('xml')
 await p.getByRole('button',{name:'Export selected'}).click()
 await p.locator('.notice').filter({hasText:alternate+'\\Roundcut Exports'}).waitFor()
 const exported=await p.evaluate(()=>window.exported)
 assert.match(exported.content,/file:\/\/\/D:\/Game%20clips\/TDM%20%232\/Alpha\.mp4/)
 await openSetup()
 await pickLibrary(original)
 await closeSetup()
 assert.ok(await p.getByLabel('Select First cut').isEnabled())
 assert.ok(await p.getByLabel('Select Alternate cut').isDisabled())
 assert.deepEqual(await markers(),[initial[0],{...detected[1],note:'Saved'}])

 // A newly extracted build can suggest tools, but needs a user's explicit choice.
 await p.evaluate(()=>sessionStorage.setItem('without-bundled','1'))
 await p.reload()
 await openSetup()
 const useTools=setup.getByRole('button',{name:'Use this folder'})
 const browse=setup.getByRole('button',{name:'Browse for FFmpeg'})
 await setup.filter({hasText:detectedTools}).waitFor()
 assert.equal(await install.count(),0,'Offer the detected installation first')
 assert.equal(await p.evaluate(()=>sessionStorage.getItem('tools')),null)
 await setup.getByRole('button',{name:'Manual download'}).click()
 assert.equal(await p.evaluate(()=>window.downloadRequested),true)
 await browse.click()
 assert.equal(await p.evaluate(()=>sessionStorage.getItem('tools')),null,'Cancel must leave tool selection alone')
 await useTools.click()
 await p.waitForFunction(path=>sessionStorage.getItem('tools')===path,detectedTools)
 await setup.getByRole('button',{name:'Reset tools'}).click()
 await setup.getByText('Setup needed').waitFor()
 assert.equal(await p.evaluate(()=>sessionStorage.getItem('tools')),null)
 await p.evaluate(path=>{window.pickTools=path},chosenTools)
 await browse.click()
 await setup.filter({hasText:chosenTools}).waitFor()
 assert.equal(await p.evaluate(()=>sessionStorage.getItem('tools')),null)
 await useTools.click()
 await p.waitForFunction(path=>sessionStorage.getItem('tools')===path,chosenTools)
 await closeSetup()
 await p.reload()
 await openSetup()
 await setup.filter({hasText:chosenTools}).waitFor()
 await closeSetup()
 // No tools anywhere. Opening setup must not start a download without a click.
 await p.evaluate(()=>{
   sessionStorage.removeItem('tools')
   sessionStorage.setItem('without-detected','1')
 })
 await p.reload()
 await openSetup()
 await install.waitFor()
 assert.equal(await p.evaluate(()=>sessionStorage.getItem('install-attempts')),null)
 await install.click()
 await setup.getByText(/Mock download failed/).waitFor()
 assert.equal(await p.evaluate(()=>sessionStorage.getItem('installed')),null)
 await install.click()
 await setup.getByText(/Verifying FFmpeg package/).waitFor()
 assert.ok(await browse.isDisabled(),'Disable tool changes until the download finishes')
 await p.evaluate(()=>window.finishInstall())
 await setup.filter({hasText:managedTools}).waitFor()
 assert.equal(await install.count(),0)
 await p.evaluate(path=>{window.pickTools=path},chosenTools)
 await browse.click()
 await useTools.click()
 await setup.getByRole('button',{name:'Reset tools'}).click()
 await setup.filter({hasText:managedTools}).waitFor()
 await closeSetup()
 await p.reload()
 await openSetup()
 await setup.filter({hasText:managedTools}).waitFor()
 assert.equal(await install.count(),0)
 assert.equal(await p.evaluate(()=>sessionStorage.getItem('install-attempts')),'2')
 await closeSetup()
 console.log('FFmpeg installer opt-in, progress, retry and persistence passed')
 await p.getByTitle('Beta.mp4').waitFor()
 console.log('Folder selection, offline clips, path-aware XML and FFmpeg setup passed')
 // Local recordings and precomputed detector output stay on this computer.
 async function openLocalRecording(path,report){
   p.setDefaultTimeout(15000)
   await p.getByRole('button',{name:/^Recordings/}).click()
   await p.evaluate(()=>{
     const picker=document.createElement('input')
     picker.type='file'
     picker.hidden=true
     document.body.append(picker)
   })
   const picker=p.locator('input[type=file][hidden]')
   await picker.setInputFiles(path)
   await picker.evaluate((el,report)=>{
     const source=URL.createObjectURL(el.files[0])
     window.__TAURI_INTERNALS__.convertFileSrc=()=>source
     window.detections=report
     el.remove()
   },report)
   await p.getByTitle('Beta.mp4').click()
   await p.waitForFunction(()=>document.querySelector('video:not([aria-hidden])')?.videoWidth>0)
 }
 async function verifyBest(report){
   const events=Array.isArray(report)?report:report.events
   const hs=events.filter(m=>m.headshot).length
   await p.getByRole('button',{name:'Best moments'}).click()
   const rows=p.locator('.best-jump')
   await rows.first().waitFor()
   await checkFit([...review,p.locator('.review-tabs'),p.locator('.best-list'),rows.first()],compact)
   const points=(await rows.locator('strong').allTextContents()).map(Number)
   assert.ok(points.length>1&&points.every((n,i)=>n>0&&n<=100&&(!i||n<=points[i-1])))
   const top=await rows.first().innerText()
   if(report.mode==='Swiftplay')assert.match(top,/R8.*3K/)
   if(report.mode==='Competitive'&&report.opponents)assert.match(top,/R19.*1v2 Clutch/)
   if(report.mode==='Team Deathmatch')assert.match(top,/5K/)
   await rows.first().click()
   await p.locator('.best-reasons').waitFor()
   const title=await rows.first().locator('b').innerText()
   await p.getByRole('button',{name:'Save clip',exact:true}).click()
   const details=p.getByRole('dialog',{name:'Highlight details'})
   assert.equal(await details.getByLabel('Name',{exact:true}).inputValue(),title)
   const weapon=await details.getByLabel('Weapon',{exact:true}).inputValue()
   if(weapon)assert.ok(top.includes(weapon))
   await details.getByRole('button',{name:'Close'}).click()
   await p.getByTitle('Quick export to precise MP4').click()
   const quick=await p.evaluate(()=>window.quick)
   const cut=quick.clips[0]
   assert.ok(cut.start>=0&&cut.end>cut.start)
   if(report.mode==='Competitive')assert.ok(cut.start<1764&&cut.end>=1777)
   await p.getByRole('button',{name:/^Markers/}).click()
   await p.getByLabel('Filter markers').selectOption('Headshots')
   assert.equal(await p.locator('.jump').count(),hs)
   assert.equal(await p.locator('.tl-hs[title*="Headshot"]').count(),hs)
   if(events.some(e=>e.weapon)){
     assert.equal(hs,{'Swiftplay':3,'Competitive':9,'Team Deathmatch':18}[report.mode])
     assert.equal(events.filter(e=>e.weapon).length,events.filter(e=>e.kind==='Kill').length)
   }
   await p.getByLabel('Filter markers').selectOption('All')
   console.log('Ranked highlights passed',points.length,'picks,',hs,'headshots, top pick',title)
 }
 if(process.env.ROUNDCUT_VOD){
   const report=JSON.parse((await readFile(process.env.ROUNDCUT_MARKERS||'node_modules/.vodtest/actual.json','utf8')).replace(/^\uFEFF/,''))
   const events=Array.isArray(report)?report:report.events
   const hit=events.find(e=>e.kind==='Kill'&&e.time===209)??events.find(e=>e.kind==='Kill'&&e.time>=8)
   assert.ok(hit,'Expected a kill with room for the full lead-in')
   await openLocalRecording(process.env.ROUNDCUT_VOD,report)
   await analyze.click()
   await again.waitFor()
   assert.equal(await p.locator('.jump').count(),events.length+Number(report.start!=null)+Number(report.end!=null))
   await verifyBest(report)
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
 const {ROUNDCUT_ROUND_VOD:roundFile,ROUNDCUT_ROUND_REPORT:reportFile}=process.env
 if(roundFile||reportFile){
   assert.ok(roundFile&&reportFile,'Provide both ROUNDCUT_ROUND_VOD and ROUNDCUT_ROUND_REPORT')
   const report=JSON.parse((await readFile(reportFile,'utf8')).replace(/^\uFEFF/,''))
   const {rounds,mode,events}=report
   // Independent reference totals from the two post-match scoreboards.
   const expected={
     swiftplay:{rounds:8,wins:3,kills:7,deaths:8},
     competitive:{rounds:24,wins:13,kills:24,deaths:15},
   }[mode.toLowerCase()]
   assert.ok(expected,'Unexpected match mode '+mode)
   assert.equal(rounds.length,expected.rounds)
   assert.equal(rounds.filter(r=>r.won).length,expected.wins)
   assert.equal(events.filter(m=>m.kind==='Kill').length,expected.kills)
   assert.equal(events.filter(m=>m.kind==='Death').length,expected.deaths)
   // Start this fixture with a fresh mock database even when TDM ran above.
   await p.evaluate(()=>sessionStorage.removeItem('mock-db'))
   await p.reload()
   await openLocalRecording(roundFile,report)
   const duration=await p.locator('.viewer video').evaluate(v=>v.duration)
   rounds.forEach((r,i)=>{
     assert.equal(r.number,i+1)
     assert.ok(r.start>=0&&r.start<=r.live&&r.live<r.end&&r.end<=duration,'Round '+r.number+' times')
     if(i)assert.ok(r.start>rounds[i-1].live)
   })
   await analyze.click()
   await again.waitFor()
   const rows=p.locator('.round-jump'),chips=p.locator('.round-chip')
   async function verifyRounds(){
     await rows.first().waitFor()
     assert.equal(await rows.count(),expected.rounds)
     assert.equal(await chips.count(),expected.rounds)
     assert.equal(await p.locator('.round-summary b').innerText(),expected.wins+'–'+(expected.rounds-expected.wins))
     const labels=await rows.evaluateAll(buttons=>buttons.map(b=>b.getAttribute('aria-label')))
     let kills=0,deaths=0,groups=0
     for(const [i,label] of labels.entries()){
       assert.ok(label.startsWith('Round '+(i+1)+' · '+(rounds[i].won?'Won':'Lost')))
       const [,k,d]=label.match(/(\d+)K \/ (\d+)D/)
       kills+=Number(k)
       deaths+=Number(d)
       if(Number(k)>=2)groups++
     }
     assert.deepEqual([kills,deaths],[expected.kills,expected.deaths])
     return groups
   }
   const groups=await verifyRounds()
   await p.getByLabel('Match mode').selectOption('Unrated')
   assert.equal(await p.getByLabel('Match mode').inputValue(),'Unrated')
   await p.getByLabel('Match mode').selectOption('')
   await verifyBest(report)
   await p.getByRole('button',{name:'Best moments'}).click()
   const bookmark=p.locator('.best-save').first()
   await bookmark.click()
   assert.ok(await bookmark.isDisabled())
   await p.getByRole('button',{name:/^Rounds/}).click()
   await checkFit([...review,p.locator('.review-tabs'),p.locator('.round-list')],compact)
   async function jumpToRound(i,overlay=false){
     if(overlay)await p.locator('.viewer').hover()
     await (overlay?chips:rows).nth(i).click()
     await p.waitForFunction(t=>{
       const v=document.querySelector('.viewer video')
       return !v.seeking&&Math.abs(v.currentTime-t)<.1
     },rounds[i].live)
     assert.equal(await rows.nth(i).getAttribute('aria-current'),'true')
     assert.equal(await chips.nth(i).getAttribute('aria-current'),'true')
   }
   await jumpToRound(0)
   await p.getByRole('button',{name:'Save clip',exact:true}).click()
   const details=p.getByRole('dialog',{name:'Highlight details'})
   assert.equal(await details.getByLabel('Name',{exact:true}).inputValue(),mode+' R1 · Won')
   await details.getByRole('button',{name:'Close'}).click()
   if(mode==='Competitive'){
     await jumpToRound(18)
     assert.match(await rows.nth(18).getAttribute('aria-label'),/3K \/ 1D · Clutch candidate/)
   }
   await jumpToRound(Math.floor(rounds.length/2),true)
   await jumpToRound(rounds.length-1)
   await p.getByRole('button',{name:/^Multi-kills/}).click()
   assert.equal(await p.locator('.chain-item').count(),groups)
   await p.getByRole('button',{name:/^Markers/}).click()
   for(const [kind,total] of [['Kill',expected.kills],['Death',expected.deaths]]){
     await p.getByLabel('Filter markers').selectOption(kind)
     assert.equal(await p.locator('.jump').count(),total)
   }
   await p.reload()
   await openLocalRecording(roundFile,report)
   await again.waitFor()
   assert.equal(await verifyRounds(),groups)
   await p.getByRole('button',{name:'Best moments'}).click()
   assert.ok(await p.locator('.best-save').first().isDisabled(),'Saved pick survives reload')
   await p.getByRole('button',{name:/^Rounds/}).click()
   await jumpToRound(1)
   await p.getByRole('button',{name:/^Markers/}).click()
   await p.locator('.jump').filter({hasText:'Kill'}).first().click()
   const weapon=p.getByLabel('Kill weapon',{exact:true}),shot=p.getByLabel('Headshot',{exact:true})
   await checkFit([weapon,shot,p.locator('.review-tabs')],compact)
   const autoKill=events.find(e=>e.kind==='Kill')
   assert.equal(await weapon.inputValue(),autoKill.weapon??'')
   assert.equal(await shot.inputValue(),autoKill.headshot==null?'':String(autoKill.headshot))
   await weapon.selectOption('Classic')
   await shot.selectOption('true')
   await again.click()
   await again.waitFor()
   await p.getByRole('button',{name:/^Markers/}).click()
   await p.locator('.jump').filter({hasText:'Kill'}).first().click()
   assert.equal(await weapon.inputValue(),'Classic')
   assert.equal(await shot.inputValue(),'true')
   console.log(mode,'round navigation and reload passed',rounds.length,'rounds,',groups,'multi-kills,',expected.kills,'kills,',expected.deaths,'deaths')
 }
 // A fresh mock database exercises queued work without real exports or user state.
 await p.clock.install()
 await p.evaluate(()=>sessionStorage.setItem('reset-on-load','1'))
 await p.reload()
 await p.getByTitle('Alpha.mp4').waitFor()
 await p.getByRole('button',{name:'Setup',exact:true}).click()
 const checkButton=setup.getByRole('button',{name:'Check for updates'})
 assert.equal(await p.evaluate(()=>window.checked),undefined)
 await checkButton.click()
 await setup.getByText(/Offline/).waitFor()
 await checkButton.click()
 await setup.getByText(/New version v0.5.1/).waitFor()
 await setup.getByRole('button',{name:/Backups and recovery/}).click()
 await setup.getByRole('button',{name:'Back up now'}).click()
 await setup.getByText(/Manual backup saved/).waitFor()
 await setup.getByRole('button',{name:'Restore backup'}).click()
 await setup.getByRole('button',{name:'Restore and reload'}).waitFor()
 await setup.getByRole('button',{name:'Cancel',exact:true}).click()
 await setup.getByLabel('Use hardware decoding when available').uncheck()
 await setup.getByRole('button',{name:'Done'}).click()
 await p.evaluate(()=>{window.tracking=[];window.detections=[{kind:'Kill',time:4}]})
 await p.getByLabel('Sort recordings').selectOption('Largest')
 await p.getByRole('button',{name:'Analyze new (2)'}).click()
 const panel=p.locator('.queue-panel')
 await panel.getByText(/1 waiting/).waitFor()
 await checkFit([p.locator('.rc-views'),panel,p.locator('.recording-slot').first()],compact)
 await p.getByRole('button',{name:'Cancel analysis of Beta.mp4'}).click()
 await panel.getByText(/0 waiting/).waitFor()
 await p.getByRole('button',{name:'Analyze Beta.mp4'}).click()
 await p.getByTitle('Alpha.mp4').click()
 await p.locator('progress[value="37"]').waitFor()
 await p.locator('.jump').first().click()
 await p.getByLabel('Marker note').fill('During scan')
 await p.locator('header').getByRole('button',{name:'Recordings'}).click()
 await panel.getByText(/1 waiting/).waitFor()
 await p.getByTitle('Beta.mp4').click()
 await p.getByText(/Queued · 2/).waitFor()
 await p.evaluate(()=>window.pending.finish())
 await again.waitFor()
 assert.equal(await p.locator('.jump').count(),1)
 assert.deepEqual(await p.evaluate(()=>window.tracking),[
  [original+'\\Alpha.mp4',1,4000,false],[original+'\\Beta.mp4',2,2000,false]
 ])
 assert.equal((await markers())[0].note,'During scan')
 await p.locator('header').getByRole('button',{name:'Recordings'}).click()
 await p.getByRole('button',{name:'Analyze again Alpha.mp4'}).click()
 await p.getByRole('button',{name:'Analyze again Beta.mp4'}).click()
 await panel.getByRole('button',{name:'Cancel all'}).click()
 await panel.waitFor({state:'hidden'})
 assert.equal((await markers())[0].note,'During scan')
 assert.equal(await p.evaluate(()=>window.tracking.length),3)
 await p.evaluate(()=>{window.addedSize=100})
 await p.clock.fastForward(12001)
 assert.equal(await p.getByTitle('Fresh.mp4').count(),0)
 await p.evaluate(()=>{window.addedSize=500})
 await p.clock.fastForward(12001)
 assert.equal(await p.getByTitle('Fresh.mp4').count(),0)
 await p.clock.fastForward(12001)
 await p.getByTitle('Fresh.mp4').waitFor()
 assert.equal(await p.evaluate(()=>window.tracking.length),3)
 await p.getByRole('button',{name:'Analyze new (1)'}).click()
 await panel.getByText(/Unexpected recording/).waitFor()
 await p.getByRole('button',{name:'Dismiss analysis errors'}).click()
 await p.evaluate(()=>{window.addedSize=0})
 await p.clock.fastForward(12001)
 await p.getByTitle('Fresh.mp4').waitFor({state:'detached'})
 console.log('Growing MP4, automatic discovery, removal and scan errors passed')
 await p.getByRole('button',{name:'Analyze again Alpha.mp4'}).click()
 await panel.getByText(/Analyzing · 37%/).waitFor()
 await p.waitForFunction(()=>JSON.parse(JSON.parse(sessionStorage.getItem('mock-db'))['roundcut:queue']).length===1)
 await p.reload()
 await p.getByRole('button',{name:'Resume (1)'}).click()
 await panel.getByText(/Analyzing · 37%/).waitFor()
 await p.evaluate(()=>window.pending.finish())
 await panel.waitFor({state:'hidden'})
 await p.reload()
 await p.getByTitle('Alpha.mp4').waitFor()
 assert.equal(await p.getByText(/Interrupted scans/).count(),0)
 console.log('Queue restart, backup confirmation and marker undo passed')
 console.log('Queue, navigation, cancellation, concurrent edits, hardware preference and opt-in updates passed')
 await p.evaluate(()=>sessionStorage.clear())

 await p.evaluate(key=>{
   const data=JSON.parse(sessionStorage.getItem("mock-db")||'{}')
   data[key]=JSON.stringify([{id:'k',time:4,kind:'Kill',note:'keep',favorite:true},{id:'k2',time:8,kind:'Kill',note:'',favorite:false},{id:'d',time:9,kind:'Death',note:'',favorite:false}])
   data['analysis:'+key]=JSON.stringify({complete:true,duration:10,dismissed:[],match:{mode:'Team Deathmatch',solo:[],rounds:[]}})
   sessionStorage.setItem("mock-db",JSON.stringify(data))
 },alphaKey)
 await p.reload()
 const slot=p.getByTitle("Alpha.mp4")
 const beta=p.getByTitle("Beta.mp4")
 await slot.waitFor()
 await checkFit([slot,beta,p.locator('.rc-summary')],compact)
 assert.match(await slot.innerText(),/Team Deathmatch/)
 assert.match(await slot.innerText(),/2K \/ 1D/)
 assert.match(await slot.innerText(),/1 pick/)
 await p.locator('.rc-duration').nth(1).waitFor()
 assert.deepEqual(await p.locator('.rc-duration').allTextContents(),['00:10','00:10'])
 await p.getByLabel('Sort recordings').selectOption('Largest')
 await p.getByTitle('List view').click()
 await checkFit([slot,beta,p.locator('.rc-summary')],compact)
 await slot.click({button:'right'})
 await p.getByRole('button',{name:'Rename',exact:true}).waitFor()
 await p.getByRole('button',{name:'Rename',exact:true}).click()
 await p.getByLabel('Display name').fill('My 2K')
 await p.getByRole('button',{name:'Save name'}).click()
 assert.equal(await slot.locator('b').innerText(),'My 2K')
 await p.reload()
 await slot.waitFor()
 assert.equal(await slot.locator('b').innerText(),'My 2K')
 assert.equal(await p.getByLabel('Sort recordings').inputValue(),'Largest')
 assert.equal(await p.getByTitle('List view').getAttribute('aria-pressed'),'true')
 for(const text of ['alpha','2k']){
   await p.getByLabel('Search recordings').fill(text)
   assert.equal(await p.locator('.rc-recording').count(),1)
 }
 await p.getByLabel('Clear search').click()
 await p.getByRole('button',{name:'Recording options for My 2K'}).click()
 await p.getByRole('button',{name:'Open recording',exact:true}).click()
 await p.getByLabel('Volume',{exact:true}).fill('37')
 await p.getByTitle('Toggle sound').click()
 await p.locator('header').getByRole('button',{name:'Recordings'}).click()
 await p.reload()
 await slot.click()
 await p.waitForFunction(()=>{const v=document.querySelector('.viewer video');return v?.muted&&v.volume===.37})
 await p.getByTitle('Toggle sound').click()
 assert.equal(await p.getByLabel('Volume',{exact:true}).inputValue(),'37')
 await p.locator('header').getByRole('button',{name:'Recordings'}).click()
 await slot.click({button:'right'})
 await p.getByRole('button',{name:'Rename',exact:true}).click()
 await p.getByLabel('Display name').fill('')
 await p.getByRole('button',{name:'Save name'}).click()
 assert.equal(await slot.locator('b').innerText(),'Alpha.mp4')
 await slot.click({button:'right'})
 await p.getByRole('dialog',{name:'Recording options'}).getByRole('button',{name:'Analyze again'}).click()
 await p.locator('.queue-panel').waitFor()
 await p.locator('.queue-panel').getByRole('button',{name:'Cancel',exact:true}).click()

 console.log('Library summaries, alias, search, view and audio persistence passed')
 await panel.waitFor({state:'hidden'})
 await p.evaluate(()=>{
   const db=JSON.parse(sessionStorage.getItem('mock-db')||'{}')
   db['review:missing.mp4:42']='[{"id":"kept","time":2,"kind":"Kill"}]'
   db['analysis:review:missing.mp4:42']='{"complete":true,"duration":10,"size":2000}'
   sessionStorage.setItem('mock-db',JSON.stringify(db))
 })
 await p.reload()
 await p.getByRole('button',{name:'Setup',exact:true}).click()
 await setup.getByText(/Reconnect offline recordings/).click()
 await setup.getByLabel('Offline recording').selectOption('review:missing.mp4:42')
 const dest=setup.getByLabel('Replacement recording')
 assert.equal(await dest.locator('option').count(),2)
 await dest.selectOption({index:1})
 const relink=setup.getByRole('button',{name:'Reconnect and reload'})
 assert.ok(await relink.isDisabled())
 await setup.getByLabel('I verified this is the same recording.').check()
 await relink.click()
 await setup.getByText(/Recording unavailable during relink/).waitFor()
 assert.equal(await p.evaluate(()=>window.relink.expectedSize),2000)
 console.log('Offline recording filter, preview, confirmation and error handling passed')
 assert.deepEqual(errors,[])
 console.log('Library, practice review, desktop/compact layouts and mocked analysis passed')
}finally{await browser?.close();server.httpServer.close()}
