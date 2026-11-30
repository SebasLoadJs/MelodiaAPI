'use strict'
const {Bulkhead}=require('./bulkhead')
const {MAX_INPUT}=require('./mediaProcessing')
const sharp=require('sharp')
const gate=new Bulkhead({name:'bot-creative',concurrency:2,maxQueue:0})
const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode})
const transparent={r:0,g:0,b:0,alpha:0}
const xml=s=>s.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]))
function wrap(text,width){
 const lines=[]
 for(const paragraph of text.split(/\r?\n/)){
  let line=''
  for(const word of paragraph.split(/\s+/u).filter(Boolean)){
   const chars=Array.from(word)
   for(let i=0;i<chars.length;i+=width){
    const chunk=chars.slice(i,i+width).join('')
    if(line&&Array.from(line+' '+chunk).length>width){lines.push(line);line=''}
    line=line?line+' '+chunk:chunk
   }
  }
  lines.push(line)
 }
 return lines
}
async function brat(text,signal){
 signal?.throwIfAborted()
 if(typeof text!=='string'||!text.trim()||Array.from(text).length>120||/[\x00-\x08\x0B-\x0C\x0E-\x1F\uFFFE\uFFFF]/u.test(text))throw fail(400,'Introduce entre 1 y 120 caracteres')
 const lines=wrap(text.trim(),16)
 if(lines.length>10)throw fail(400,'Máximo 10 líneas')
 const longest=Math.max(1,...lines.map(x=>Array.from(x).length))
 const size=Math.max(18,Math.min(112,Math.floor(450/(longest*.91)),Math.floor(440/(lines.length*1.17))))
 const step=size*1.17,y=256-(lines.length-1)*step/2
 const svg=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><rect width="512" height="512" fill="#8ACE00"/>'+lines.map((line,i)=>'<text x="256" y="'+(y+i*step)+'" text-anchor="middle" dominant-baseline="middle" font-family="Liberation Sans, sans-serif" font-size="'+size+'" fill="#111111">'+xml(line)+'</text>').join('')+'</svg>')
 try{
  const buffer=await sharp(svg,{limitInputPixels:262144}).timeout({seconds:5}).png().toBuffer()
  signal?.throwIfAborted()
  return {buffer,mime:'image/png'}
 }catch(e){if(signal?.aborted)throw signal.reason;throw fail(422,'No se pudo renderizar el texto')}
}
function allowed(buffer){
 if(!Buffer.isBuffer(buffer)||buffer.length<12)throw fail(400,'Archivo inválido')
 if(buffer.length>MAX_INPUT)throw fail(413,'Archivo demasiado grande')
 if(buffer.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||buffer[0]===255&&buffer[1]===216&&buffer[2]===255||buffer.toString('ascii',0,4)==='RIFF'&&buffer.toString('ascii',8,12)==='WEBP')return
 throw fail(415,'Usa PNG, JPEG o WebP estático')
}
async function sticker(buffer,query={},signal){
 signal?.throwIfAborted()
 allowed(buffer)
 const fit=query.fit??'contain'
 if(!['contain','cover'].includes(fit))throw fail(400,'Ajuste inválido')
 try{
  const input=sharp(buffer,{limitInputPixels:16_000_000,animated:false,failOn:'error'}).timeout({seconds:8})
  const metadata=await input.metadata()
  signal?.throwIfAborted()
  if(!['png','jpeg','webp'].includes(metadata.format))throw fail(415,'Formato inválido')
  if((metadata.pages||1)>1)throw fail(415,'Los stickers animados no están disponibles en esta operación')
  if(!metadata.width||!metadata.height||metadata.width*metadata.height>16_000_000)throw fail(413,'Imagen demasiado grande')
  const raw=await input.autoOrient().resize(512,512,{fit,background:transparent}).toColourspace('srgb').ensureAlpha().raw().toBuffer({resolveWithObject:true})
  // Bound the work: at most five encodes, no unbounded loop or remote fetch.
  for(const quality of [80,60,40,25,15]){
   signal?.throwIfAborted()
   const result=await sharp(raw.data,{raw:{width:512,height:512,channels:raw.info.channels}}).timeout({seconds:3}).webp({quality,alphaQuality:80,effort:2}).toBuffer()
   signal?.throwIfAborted()
   if(result.length<=100*1024)return {buffer:result,mime:'image/webp'}
  }
  throw fail(422,'La imagen no cabe en el límite de 100 KiB; utiliza una imagen más sencilla')
 }catch(e){if(signal?.aborted)throw signal.reason;if(e.statusCode)throw e;throw fail(422,'No se pudo generar el sticker')}
}
module.exports={brat,sticker,gate}
