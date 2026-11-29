'use strict'
// Browser UI verification with the actual static portal and deterministic fixture APIs.
const assert=require('node:assert/strict')
const express=require('express')
const http=require('node:http')
const path=require('node:path')
const fs=require('node:fs')
const puppeteer=require('puppeteer-core')
const executablePath=[process.env.CHROMIUM_BIN,'/usr/bin/google-chrome','/usr/bin/google-chrome-stable','/usr/bin/chromium','/usr/bin/chromium-browser'].find(p=>p&&fs.existsSync(p))
async function main(){
 if(!executablePath)throw Error('No Chromium binary available for portal verification')
 const app=express()
 const product={id:'tools',name:'Herramientas de desarrollo',description:'Utilidades locales',endpoints:1,credits:{min:1,max:1}}
 app.get('/v1/api/catalog',(_,res)=>res.json({success:true,data:{products:[product],categories:[{items:[{schemaStatus:'specific'}]}]}}))
 app.get('/status.json',(_,res)=>res.json({status:true,result:{services:{test:{lastCheckedAt:'2026-01-01'}},broadcasts:[{title:'Fixture',body:'Announcement',href:'javascript:alert(1)'}]}}))
 app.get('/me',(_,res)=>res.json({role:'user'}))
 app.use(express.static(path.join(__dirname,'../api-page')))
 const server=http.createServer(app)
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 let browser
 try{
  browser=await puppeteer.launch({executablePath,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']})
  const page=await browser.newPage()
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  await page.setRequestInterception(true)
  const base='http://127.0.0.1:'+server.address().port
  page.on('request',r=>r.url().startsWith(base+'/')?r.continue():r.abort())
  for(const width of [1440,390]){
   await page.setViewport({width,height:900})
   await page.goto(base+'/',{waitUntil:'domcontentloaded'})
   await page.waitForFunction(()=>document.querySelector('#home-products')?.textContent==='1')
   await page.waitForFunction(()=>document.querySelector('#homeBroadcasts')?.textContent.includes('Fixture'))
   assert.equal(await page.$eval('#home-operations',n=>n.textContent),'1')
   assert.equal(await page.$eval('#home-contracts',n=>n.textContent),'1')
   assert.equal(await page.$eval('#home-product-grid a',n=>n.getAttribute('href')),'/apis#product-tools')
   assert.equal(await page.$$eval('#homeBroadcasts a',nodes=>nodes.length),0)
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,'horizontal overflow '+width)
   const original=await page.$eval('html',n=>n.dataset.theme)
   await page.click('#portal-theme')
   assert.notEqual(await page.$eval('html',n=>n.dataset.theme),original)
   await page.reload({waitUntil:'domcontentloaded'})
   await page.waitForFunction(t=>document.documentElement.dataset.theme!==t,{},original)
   assert.ok(await page.$('a[href="/developers"]'))
   assert.deepEqual(errors,[])
   await fs.promises.mkdir('artifacts/portal',{recursive:true})
   await page.screenshot({path:'artifacts/portal/home-'+width+'.png',fullPage:true})
  }
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
}
main().catch(error=>{console.error(error);process.exitCode=1})
