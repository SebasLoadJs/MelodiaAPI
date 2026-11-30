'use strict'
const sharp=require('sharp')
const {Bulkhead}=require('./bulkhead')
const {brat,gate}=require('./botCreative')
const {MAX_INPUT}=require('./mediaProcessing')
const animationGate=new Bulkhead({name:'bot-animation',concurrency:1,maxQueue:0})
const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode})
const MAX_FRAMES=16,MAX_DURATION=6000,MAX_PIXELS=8_000_000,MAX_OUTPUT=500_000
const transparent={r:0,g:0,b:0,alpha:0}
function check(signal){signal?.throwIfAborted()}
async function encode(frames,delay,signal){
 const raw=Buffer.concat(frames)
 for(const quality of [65,40,20]){
  check(signal)
  const out=await sharp(raw,{raw:{width:512,height:512*frames.length,channels:4,pageHeight:512},limitInputPixels:MAX_PIXELS}).timeout({seconds:6}).webp({quality,alphaQuality:60,effort:1,loop:0,delay}).toBuffer()
  if(out.length<=MAX_OUTPUT){
   // Default metadata reads one page: pageHeight can be absent even for a valid animation.
   check(signal)
   const info=await sharp(out,{animated:true,limitInputPixels:MAX_PIXELS}).metadata()
   if((info.pages||1)<2)throw fail(422,'La animación no contiene fotogramas diferentes')
   if(info.width!==512||info.pageHeight!==512||info.height!==512*info.pages)throw fail(422,'Dimensiones de animación inválidas')
   // Encoders may coalesce identical adjacent frames, but must preserve total duration.
   if(!Array.isArray(info.delay)||info.delay.length!==info.pages||info.delay.reduce((a,b)=>a+b,0)!==delay.reduce((a,b)=>a+b,0))throw fail(422,'Duración de animación inválida')
   check(signal)
   return {buffer:out,mime:'image/webp'}
  }
 }
 throw fail(422,'La animación supera el límite de 500 KB; utiliza menos fotogramas o imágenes más sencillas')
}
async function frame(input,options,fit,signal){
 check(signal)
 const result=await sharp(input,{...options,limitInputPixels:MAX_PIXELS,failOn:'warning'}).timeout({seconds:4}).resize(512,512,{fit,background:transparent}).toColourspace('srgb').ensureAlpha().raw().toBuffer()
 if(result.length!==512*512*4)throw fail(422,'Fotograma inválido')
 return result
}
async function animatedSticker(buffer,query={},signal){
 if(!Buffer.isBuffer(buffer)||buffer.length<12)throw fail(400,'Archivo inválido')
 if(buffer.length>MAX_INPUT)throw fail(413,'Archivo demasiado grande')
 const gif=['GIF87a','GIF89a'].includes(buffer.toString('ascii',0,6))
 const webp=buffer.toString('ascii',0,4)==='RIFF'&&buffer.toString('ascii',8,12)==='WEBP'
 if(!gif&&!webp)throw fail(415,'Usa GIF o WebP animado')
 const fit=query.fit??'contain'
 if(!['contain','cover'].includes(fit))throw fail(400,'Ajuste inválido')
 try{
  check(signal)
  const m=await sharp(buffer,{animated:true,limitInputPixels:MAX_PIXELS,failOn:'warning'}).metadata()
  const count=m.pages||1,h=m.pageHeight||m.height
  if(count<2)throw fail(415,'El archivo debe ser animado')
  if(count>MAX_FRAMES||!m.width||!h||m.width*h*count>MAX_PIXELS)throw fail(413,'Máximo 16 fotogramas y 8 megapíxeles acumulados')
  // Very short delays are normalized to 100 ms to avoid flicker and decoder-specific defaults.
  const delay=Array.from({length:count},(_,i)=>Math.max(100,m.delay?.[i]||100))
  if(delay.reduce((a,b)=>a+b,0)>MAX_DURATION)throw fail(413,'Máximo seis segundos por ciclo')
  // Decode the composed animation once. Selecting individual pages can repeat
  // the first frame with some animated WebP/GIF decoder paths.
  check(signal)
  const {data,info}=await sharp(buffer,{pages:-1,limitInputPixels:MAX_PIXELS,failOn:'warning'})
   .timeout({seconds:6}).toColourspace('srgb').ensureAlpha().raw().toBuffer({resolveWithObject:true})
  const stride=m.width*h*4
  if(info.width!==m.width||info.height!==h*count||info.channels!==4||data.length!==stride*count)throw fail(422,'Fotogramas inválidos')
  const frames=[]
  for(let i=0;i<count;i++){
   frames.push(await frame(data.subarray(i*stride,(i+1)*stride),{raw:{width:m.width,height:h,channels:4}},fit,signal))
  }
  return await encode(frames,delay,signal)
 }catch(e){if(signal?.aborted)throw signal.reason;if(e.statusCode)throw e;throw fail(422,'No se pudo procesar la animación')}
}
async function animatedBrat(text,signal){
 if(typeof text!=='string'||!text.trim()||Array.from(text).length>120||/[\x00-\x08\x0B-\x0C\x0E-\x1F\uFFFE\uFFFF]/u.test(text))throw fail(400,'Introduce entre 1 y 120 caracteres')
 const words=text.trim().split(/\s+/u)
 if(words.length<2||words.length>12)throw fail(400,'Introduce entre 2 y 12 palabras')
 try{
  const frames=[]
  for(let i=0;i<words.length;i++){
   check(signal)
   const image=await brat(words.slice(0,i+1).join(' '),signal)
   frames.push(await frame(image.buffer,{},'contain',signal))
  }
  const delay=words.map((_,i)=>i===words.length-1?1000:300)
  return await encode(frames,delay,signal)
 }catch(e){if(signal?.aborted)throw signal.reason;if(e.statusCode)throw e;throw fail(422,'No se pudo generar Brat animado')}
}
async function acquire(signal){
 const releaseAnimation=await animationGate.acquire({signal})
 try{
  const release=await gate.acquire({signal})
  return ()=>{release();releaseAnimation()}
 }catch(e){releaseAnimation();throw e}
}
module.exports={animatedSticker,animatedBrat,acquire,MAX_FRAMES,MAX_DURATION,MAX_OUTPUT}
