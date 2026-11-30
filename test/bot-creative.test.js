'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const sharp=require('sharp')
const {brat,sticker}=require('../src/lib/botCreative')
const {approved}=require('../src/lib/commercialPolicy')
const {openapiDocument}=require('../src/lib/v1Contract')
test('bot graphics are generated locally with bounded static sticker output',async()=>{
 const image=await brat('hola <world> & amigos')
 const meta=await sharp(image.buffer).metadata()
 assert.equal(meta.width,512);assert.equal(meta.height,512);assert.equal(meta.format,'png')
 const input=await sharp({create:{width:640,height:320,channels:3,background:'#112233'}}).png().toBuffer()
 const result=await sticker(input)
 assert.equal(result.mime,'image/webp')
 assert.ok(result.buffer.length<=100*1024)
 const m=await sharp(result.buffer).metadata()
 assert.equal(m.width,512);assert.equal(m.height,512);assert.equal(m.hasAlpha,true)
 const pixel=await sharp(result.buffer).extract({left:0,top:0,width:1,height:1}).raw().toBuffer()
 assert.equal(pixel[3],0)
 await assert.rejects(brat('a'.repeat(121)),e=>e.statusCode===400)
 await assert.rejects(sticker(input,{fit:'fill'}),e=>e.statusCode===400)
 await assert.rejects(sticker(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')),e=>e.statusCode===415)
})
test('bot endpoints are explicitly opt-in with documented formats and methods',()=>{
 const env={BOT_CREATIVE_ENABLED:'1'}
 for(const path of ['/imagecreator/brat','/imagecreator/sticker']){
  assert.equal(approved(path,{}),false)
  assert.equal(approved(path,env),true)
 }
 const spec=openapiDocument('',{commercialOnly:true,env})
 assert.ok(spec.paths['/v1/imagecreator/brat'].get.responses[200].content['image/png'])
 assert.ok(spec.paths['/v1/imagecreator/sticker'].post.requestBody.content['multipart/form-data'])
 assert.ok(spec.paths['/v1/imagecreator/sticker'].post.responses[200].content['image/webp'])
})

test('creative operations honor cancellation and normalize grayscale input to RGBA',async()=>{
 const controller=new AbortController()
 const reason=new Error('client disconnected')
 controller.abort(reason)
 await assert.rejects(brat('hola',controller.signal),e=>e===reason)
 await assert.rejects(sticker(Buffer.alloc(0),{},controller.signal),e=>e===reason)
 const gray=await sharp({create:{width:32,height:16,channels:3,background:'#888'}}).greyscale().png().toBuffer()
 const out=await sticker(gray)
 const {data,info}=await sharp(out.buffer).raw().toBuffer({resolveWithObject:true})
 assert.equal(info.channels,4);assert.equal(data[3],0)
 const center=(256*512+256)*4
 assert.ok(Math.abs(data[center]-136)<12);assert.equal(data[center+3],255)
})
