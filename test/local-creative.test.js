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
