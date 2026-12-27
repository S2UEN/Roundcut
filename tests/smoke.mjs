import { chromium } from 'playwright-core'
import {preview} from 'vite'
import assert from 'node:assert/strict'
const server=await preview({preview:{host:'127.0.0.1',port:4179,strictPort:true}})
let browser
try{
 browser=await chromium.launch({executablePath:process.env.BROWSER_EXE||String.raw`C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe`})
 const p=await browser.newPage({viewport:{width:1280,height:800}})
 p.setDefaultTimeout(4000)
 p.on('pageerror',console.error)
 await p.goto('http://127.0.0.1:4179')
 await p.waitForSelector('.jump')
 await p.screenshot({path:'preview.png'})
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
 console.log('Practice review passed')
}finally{await browser?.close();server.httpServer.close()}
