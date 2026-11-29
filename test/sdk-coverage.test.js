'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {catalog}=require('../src/lib/operationRegistry')
const manifest=require('../src/commercial-policy.json')
const fs=require('node:fs')
const path=require('node:path')
const mapping=[{"name":"uuid","path":"/tools/uuid","kind":"get","required":[],"optional":[]},{"name":"base64","path":"/tools/base64","kind":"get","required":["text"],"optional":["mode"]},{"name":"hash","path":"/tools/hash","kind":"get","required":["text"],"optional":["algo"]},{"name":"slugify","path":"/tools/slugify","kind":"get","required":["text"],"optional":[]},{"name":"urlCodec","path":"/tools/urlcodec","kind":"get","required":["text"],"optional":["mode"]},{"name":"textStats","path":"/tools/text-stats","kind":"get","required":["text"],"optional":[]},{"name":"formatJson","path":"/tools/json-format","kind":"get","required":["text"],"optional":[]},{"name":"parseUrl","path":"/tools/url-parse","kind":"get","required":["url"],"optional":[]},{"name":"randomToken","path":"/tools/random-token","kind":"get","required":[],"optional":[]},{"name":"colorContrast","path":"/tools/color-contrast","kind":"get","required":["foreground","background"],"optional":[]},{"name":"qrCode","path":"/tools/txt2qr","kind":"get","required":["text"],"optional":[]},{"name":"htmlMetadata","path":"/tools/html-metadata","kind":"post","required":["body"],"optional":[]},{"name":"htmlLinks","path":"/tools/html-links","kind":"post","required":["body"],"optional":[]},{"name":"htmlTables","path":"/tools/html-tables","kind":"post","required":["body"],"optional":[]},{"name":"parseFeed","path":"/tools/feed-parse","kind":"post","required":["body"],"optional":[]},{"name":"convertImage","path":"/tools/image-convert","kind":"file","required":["file"],"optional":["format","width","height"]},{"name":"convertAudio","path":"/tools/audio-convert","kind":"file","required":["file"],"optional":["format","start","duration"]},{"name":"videoThumbnail","path":"/tools/video-thumbnail","kind":"file","required":["file"],"optional":["format","width","height","at"]},{"name":"imageInfo","path":"/tools/image-info","kind":"file","required":["file"],"optional":[]},{"name":"transformImage","path":"/tools/image-transform","kind":"file","required":["file"],"optional":["format","width","height","fit","rotate","quality","grayscale"]},{"name":"audioMetadata","path":"/tools/audio-metadata","kind":"file","required":["file"],"optional":[]},{"name":"audioCover","path":"/tools/audio-cover","kind":"file","required":["file"],"optional":[]},{"name":"audioFingerprint","path":"/tools/audio-fingerprint","kind":"file","required":["file"],"optional":[]},{"name":"pdfInfo","path":"/tools/pdf-info-local","kind":"file","required":["file"],"optional":[]},{"name":"pdfText","path":"/tools/pdf-text-local","kind":"file","required":["file"],"optional":["pages"]},{"name":"ocr","path":"/tools/ocr-file","kind":"file","required":["file"],"optional":["lang"]},{"name":"textCard","path":"/imagecreator/text-card","kind":"post","required":["body"],"optional":[]},{"name":"gradient","path":"/imagecreator/gradient","kind":"post","required":["body"],"optional":[]},{"name":"colorPalette","path":"/imagecreator/color-palette","kind":"post","required":["body"],"optional":[]},{"name":"textToSpeech","path":"/tools/tts-local","kind":"post","required":["body"],"optional":[]},{"name":"voices","path":"/tools/tts-voices","kind":"get","required":[],"optional":[]}]
test('every candidate route is represented by a dedicated SDK method and declaration',()=>{
 const sdk=fs.readFileSync(path.join(__dirname,'../packages/sdk/index.js'),'utf8')
 const types=fs.readFileSync(path.join(__dirname,'../packages/sdk/index.d.ts'),'utf8')
 const entries=new Map([...sdk.matchAll(/async\s+(\w+)\([^\n]*?['"](\/v1\/[^'"]+)['"]/g)].map(m=>[m[2],m[1]]))
 const candidates=catalog.filter(r=>manifest.routes[r.legacyPath].class!=='hold')
 assert.equal(candidates.length,68)
 for(const r of candidates){
  const method=entries.get(r.versionedPath)
  assert.ok(method,r.versionedPath)
  assert.match(types,new RegExp('\\b'+method+'\\('),r.versionedPath)
 }
})
test('31 local SDK helpers send the correct method, query and input format',async()=>{
 const {MelodiaClient}=await import('../packages/sdk/index.js')
 let captured
 const api=new MelodiaClient({apiKey:'test',baseUrl:'https://example.test',fetch:async(url,opts)=>{
  captured={url,opts}
  return new Response(JSON.stringify({success:true,data:{ok:true},meta:{}}),{headers:{'content-type':'application/json'}})
 }})
 for(const m of mapping){
  const body={text:'hello'},file=new Blob(['sample'])
  const args=m.required.map(k=>k==='body'?body:k==='file'?file:'sample')
  const options=Object.fromEntries(m.optional.map(k=>[k,'sample']))
  await api[m.name](...args,options)
  assert.equal(captured.url.pathname,'/v1'+m.path)
  assert.equal(captured.opts.method,m.kind==='get'?'GET':'POST')
  for(const k of m.optional)assert.equal(captured.url.searchParams.get(k),'sample')
  if(m.kind==='get'){for(const k of m.required)assert.equal(captured.url.searchParams.get(k),'sample');assert.equal(captured.opts.body,undefined)}
  if(m.kind==='post')assert.deepEqual(JSON.parse(captured.opts.body),body)
  if(m.kind==='file')assert.ok(captured.opts.body instanceof FormData)
 }
 await api.uuid({method:'POST',body:{bad:true}})
 assert.equal(captured.opts.method,'GET')
 assert.equal(captured.opts.body,undefined)
})
