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
 await p.getByLabel('Filter markers').selectOption('Stars')
 assert.equal(await p.locator('.jump').count(),4)
 await p.locator('.jump').first().click()
 assert.match(await p.locator('.controls b').innerText(),/01:59/)
 await p.getByTitle('Toggle favorite').first().click()
 assert.equal(await p.locator('.jump').count(),3)
 const download=p.waitForEvent('download')
 await p.getByText('CSV',{exact:true}).click()
 assert.match((await download).suggestedFilename(),/\.csv$/)
 await p.addInitScript(()=>{
   window.isTauri=true
   window.__TAURI_INTERNALS__={invoke:async cmd=>cmd==='list_vods'?[
     {name:'Beta.mp4',path:'Beta',size:2000,modified:2},
     {name:'Alpha.mp4',path:'Alpha',size:4000,modified:1}
   ]:[]}
   localStorage.setItem('review:Alpha:1',JSON.stringify([{favorite:true}]))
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
 assert.deepEqual(errors,[])
 console.log('Library, practice review and desktop/compact layouts passed')
}finally{await browser?.close();server.httpServer.close()}
