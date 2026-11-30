const test=require('node:test')
const assert=require('node:assert/strict')
const {spawnSync}=require('node:child_process')
const sharp=require('sharp')
const {contrast,svgContent,graphic,speech}=require('../src/lib/localCreative')
const {openapiDocument}=require('../src/lib/v1Contract')
const ready=spawnSync('espeak-ng',['--version']).status===0
test('contrast measures WCAG ratios',()=>{assert.equal(contrast('000000','ffffff').ratio,21);assert.equal(contrast('aaaaaa','ffffff').aaNormal,false)})
test('SVG templates escape text and reject untrusted paint',()=>{
 const svg=svgContent('card',{text:'<x>&'}).toString()
 assert.match(svg,/&lt;x&gt;&amp;/)
 assert.throws(()=>svgContent('gradient',{from:'url(https://example.test/a)'}),{statusCode:400})
 assert.throws(()=>svgContent('swatch',{colors:['abc']}),{statusCode:400})
})
test('Sharp renders every fixed template to PNG',async()=>{
 for(const [kind,body] of [['card',{text:'Hello Melodia'}],['gradient',{}],['swatch',{colors:['FF0000','00FF00']}]]) {
  const r=await graphic(kind,{...body,width:400,height:200})
  assert.equal(r.mime,'image/png')
  const m=await sharp(r.buffer).metadata()
  assert.equal(m.width,400);assert.equal(m.height,200)
 }
})
test('local speech engine present when CI requires it',{skip:process.env.REQUIRE_LOCAL_CREATIVE!=='1'},()=>assert.ok(ready))
test('real eSpeak produces playable WAV from text',{skip:!ready},async()=>{
 const r=await speech({text:'Hola Melodia',voice:'es'})
 assert.equal(r.mime,'audio/wav')
 assert.equal(r.buffer.toString('ascii',0,4),'RIFF')
 assert.equal(r.buffer.readUInt32LE(4),r.buffer.length-8)
 assert.ok(r.buffer.length>1000)
 await assert.rejects(speech({text:'hola',voice:'../../bad'}),{statusCode:400})
})
test('all generated file endpoints have JSON POST and binary output',()=>{
 const spec=openapiDocument()
 for(const p of ['/imagecreator/text-card','/imagecreator/gradient','/imagecreator/color-palette','/tools/tts-local']){
  assert.ok(spec.paths['/v1'+p].post.requestBody.content['application/json'])
  assert.equal(spec.paths['/v1'+p].get,undefined)
 }
})

test('graphic honors pre-aborted signal without rendering',async()=>{
 const controller=new AbortController()
 controller.abort(new Error('client cancelled'))
 await assert.rejects(graphic('card',{text:'Hola'},{signal:controller.signal}),/client cancelled/)
})

test('/tools/txt2qr generates a valid PNG, rejects empty or oversized text with 400 and respects abortSignal',async()=>{
 const register=require('../src/api/tools/text2qr')
 const handlers={}
 register({get(p,fn){handlers[p]=fn}})
 const call=async(query,abortSignal)=>{
  const res={code:200,headers:{},body:null,setHeader(k,v){this.headers[k]=v},writeHead(c,h){this.code=c;Object.assign(this.headers,h)},status(n){this.code=n;return this},json(v){this.body=v;return this},end(v){this.body=v;return this}}
  await handlers['/tools/txt2qr']({query,abortSignal},res)
  return res
 }
 const ok=await call({text:'https://example.test/ok'})
 assert.equal(ok.code,200)
 assert.equal(ok.headers['Content-Type'],'image/png')
 assert.equal(ok.headers['Cache-Control'],'no-store')
 assert.ok(Buffer.isBuffer(ok.body)&&ok.body.subarray(0,8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a])))

 const empty=await call({text:'   '})
 assert.equal(empty.code,400)

 const tooLong=await call({text:'a'.repeat(2049)})
 assert.equal(tooLong.code,400)

 const controller=new AbortController()
 controller.abort(new Error('aborted'))
 const aborted=await call({text:'hello'},controller.signal)
 assert.equal(aborted.body,null)
})
