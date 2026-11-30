'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const sharp=require('sharp')
const {animatedSticker,animatedBrat,acquire}=require('../src/lib/botAnimation')
const {approved}=require('../src/lib/commercialPolicy')
const {openapiDocument}=require('../src/lib/v1Contract')
async function fixture(count=3,delay=200,format='gif'){
 const frames=[]
 for(let i=0;i<count;i++)frames.push(await sharp({create:{width:32,height:16,channels:4,background:{r:(i*47)%256,g:40,b:120,alpha:1}}}).raw().toBuffer())
 const img=sharp(Buffer.concat(frames),{raw:{width:32,height:16*count,channels:4,pageHeight:16}})
 const delays=Array.isArray(delay)?delay:Array(count).fill(delay)
 const input=await (format==='gif'?img.gif({delay:delays,loop:0}):img.webp({delay:delays,loop:0})).toBuffer()
 const metadata=await sharp(input,{animated:true}).metadata()
 assert.equal(metadata.pages,count,'fixture frame count: '+format)
 assert.deepEqual(metadata.delay,delays,'fixture delays: '+format)
 return input
}
test('animated sticker retains distinct frames, duration and bounded WebP output',async()=>{
 for(const format of ['gif','webp']){
  const output=await animatedSticker(await fixture(3,[200,350,450],format))
  const m=await sharp(output.buffer,{animated:true}).metadata()
  assert.equal(output.mime,'image/webp');assert.equal(m.format,'webp')
  assert.equal(m.width,512);assert.equal(m.pageHeight,512);assert.equal(m.height,1536);assert.equal(m.pages,3)
  assert.deepEqual(m.delay,[200,350,450]);assert.ok(output.buffer.length<=500000)
  // Verify frame content and order, not merely animation metadata.
  const {data,info}=await sharp(output.buffer,{pages:-1}).ensureAlpha().raw().toBuffer({resolveWithObject:true})
  assert.equal(info.height,1536);assert.equal(info.channels,4)
  const reds=Array.from({length:3},(_,i)=>data[((i*512+256)*512+256)*4])
  for(let i=0;i<reds.length;i++){
   assert.ok(Math.abs(reds[i]-i*47)<18,'unexpected frame '+i+': '+reds[i])
   assert.equal(data[i*512*512*4+3],0,'transparent corner in frame '+i)
  }
 }
})
test('progressive brat preserves timing and invalid input is rejected',async()=>{
 const result=await animatedBrat('hola mundo melodia')
 const meta=await sharp(result.buffer,{animated:true}).metadata()
 assert.equal(meta.pages,3);assert.equal(meta.width,512);assert.equal(meta.pageHeight,512);assert.equal(meta.height,1536);assert.deepEqual(meta.delay,[300,300,1000])
 await assert.rejects(animatedBrat('hola'),e=>e.statusCode===400)
 await assert.rejects(animatedSticker(await fixture(17)),e=>e.statusCode===413)
 await assert.rejects(animatedSticker(await fixture(3,2500)),e=>e.statusCode===413)
 const short=await animatedSticker(await fixture(3,[40,80,200],'webp'))
 assert.deepEqual((await sharp(short.buffer,{animated:true}).metadata()).delay,[100,100,200])
 await assert.rejects(animatedSticker(await fixture(3),{fit:'fill'}),e=>e.statusCode===400)
 await assert.rejects(animatedSticker(await sharp({create:{width:16,height:16,channels:3,background:'#fff'}}).webp().toBuffer()),e=>e.statusCode===415)
})
test('animations need both flags, and only one heavy operation is admitted',async()=>{
 const env={BOT_CREATIVE_ENABLED:'1',BOT_ANIMATION_ENABLED:'1'}
 for(const p of ['/imagecreator/brat-animated','/imagecreator/sticker-animated']){
  assert.equal(approved(p,{}),false)
  assert.equal(approved(p,{BOT_ANIMATION_ENABLED:'1'}),false)
  assert.equal(approved(p,env),true)
 }
 const spec=openapiDocument('',{commercialOnly:true,env})
 assert.ok(spec.paths['/v1/imagecreator/brat-animated'].get.responses[200].content['image/webp'])
 assert.ok(spec.paths['/v1/imagecreator/sticker-animated'].post.requestBody.content['multipart/form-data'])
 const release=await acquire()
 try{await assert.rejects(acquire(),e=>e.statusCode===503)}finally{release()}
})
