'use strict'
const {runLocal}=require('./localDocuments')
const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode})
function color(v,fallback){if(v===undefined&&fallback!==undefined)return fallback;if(typeof v!=='string'||!/^#?[a-fA-F0-9]{6}$/.test(v))throw fail(400,'Color hexadecimal inválido');return '#'+v.replace(/^#/,'').toUpperCase()}
function integer(v,d,min,max){if(v===undefined)return d;if(!Number.isInteger(v)||v<min||v>max)throw fail(400,'Número inválido');return v}
function clean(v,max){if(typeof v!=='string'||!v.trim()||Array.from(v).length>max||/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/u.test(v))throw fail(400,'Texto inválido');return v.trim()}
function xml(v){return v.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]))}
function dimensions(body){return {w:integer(body?.width,800,64,1600),h:integer(body?.height,450,64,1600)}}
function luminance(hex){const rgb=hex.slice(1).match(/../g).map(x=>parseInt(x,16)/255).map(x=>x<=0.04045?x/12.92:((x+0.055)/1.055)**2.4);return 0.2126*rgb[0]+0.7152*rgb[1]+0.0722*rgb[2]}
function contrast(a,b){const first=color(a),second=color(b),l=[luminance(first),luminance(second)].sort((x,y)=>y-x),ratio=(l[0]+0.05)/(l[1]+0.05);return {foreground:first,background:second,ratio:Number(ratio.toFixed(3)),aaNormal:ratio>=4.5,aaLarge:ratio>=3,aaaNormal:ratio>=7}}
function svgContent(kind,body){
 const {w,h}=dimensions(body)
 let content
 if(kind==='gradient'){
  const a=color(body?.from,'#183047'),b=color(body?.to,'#7056BC')
  const dir=body?.direction??'horizontal'
  const coords={horizontal:['100%','0%'],vertical:['0%','100%'],diagonal:['100%','100%']}[dir]
  if(!['horizontal','vertical','diagonal'].includes(dir))throw fail(400,'Dirección inválida')
  content='<defs><linearGradient id="g" x1="0%" y1="0%" x2="'+coords[0]+'" y2="'+coords[1]+'"><stop offset="0%" stop-color="'+a+'"/><stop offset="100%" stop-color="'+b+'"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/>'
 }else if(kind==='swatch'){
  if(!Array.isArray(body?.colors)||body.colors.length<1||body.colors.length>8)throw fail(400,'Entre uno y ocho colores')
  const colors=body.colors.map(x=>color(x)),step=w/colors.length
  content=colors.map((c,i)=>'<rect x="'+(i*step)+'" y="0" width="'+(step+0.1)+'" height="'+h+'" fill="'+c+'"/>').join('')
 }else if(kind==='card'){
  const title=clean(body?.text,160),bg=color(body?.background,'#183047'),fg=color(body?.foreground,'#FFFFFF')
  const lines=title.split(/\r?\n/).flatMap(line=>{const chars=Array.from(line);const parts=[];for(let i=0;i<chars.length;i+=24)parts.push(chars.slice(i,i+24).join(''));return parts.length?parts:['']})
  if(lines.length>8)throw fail(400,'Máximo ocho líneas')
  const longest=Math.max(1,...lines.map(x=>Array.from(x).length))
  const size=Math.min(72,Math.floor(w*0.82/longest),Math.floor(h*0.75/(lines.length*1.3)))
  const y0=(h-(lines.length-1)*size*1.3)/2
  content='<rect width="100%" height="100%" fill="'+bg+'"/>'+lines.map((line,i)=>'<text x="'+w/2+'" y="'+(y0+i*size*1.3)+'" font-family="Liberation Sans, sans-serif" font-size="'+size+'" font-weight="bold" text-anchor="middle" dominant-baseline="middle" fill="'+fg+'">'+xml(line)+'</text>').join('')
 }else throw fail(400,'Plantilla inválida')
 return Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+h+'" viewBox="0 0 '+w+' '+h+'">'+content+'</svg>')
}
async function graphic(kind,body,{signal}={}){
 signal?.throwIfAborted?.()
 const svg=svgContent(kind,body)
 try{
  const buffer=await require('sharp')(svg,{limitInputPixels:2560000}).timeout({seconds:8}).png().toBuffer()
  signal?.throwIfAborted?.()
  return {buffer,mime:'image/png'}
 }catch(e){
  if(signal?.aborted)throw e
  throw fail(422,'No se pudo renderizar')
 }
}
function normalizeWav(buffer){
 if(!Buffer.isBuffer(buffer)||buffer.length<44||buffer.toString('ascii',0,4)!=='RIFF'||buffer.toString('ascii',8,12)!=='WAVE')throw fail(422,'Audio inválido')
 // espeak stdout can advertise a placeholder RIFF size. Recompute data size
 // only for the final PCM data chunk, preserving preceding chunk boundaries.
 const out=Buffer.from(buffer)
 let offset=12,fmt=false
 while(offset+8<=out.length){
  const type=out.toString('ascii',offset,offset+4),size=out.readUInt32LE(offset+4)
  if(type==='data'){
   if(!fmt||out.length<=offset+8||(out.length-offset-8)%2)throw fail(422,'Audio inválido')
   out.writeUInt32LE(out.length-8,4);out.writeUInt32LE(out.length-offset-8,offset+4)
   return out
  }
  if(size>out.length-offset-8)break
  if(type==='fmt '&&size>=16&&out.readUInt16LE(offset+8)===1&&out.readUInt16LE(offset+22)===16)fmt=true
  offset+=8+size+(size%2)
 }
 throw fail(422,'Audio inválido')
}
const voices=['es','en-us','pt-br']
async function speech(body,{signal,runner=runLocal}={}){
 const text=clean(body?.text,300),voice=body?.voice??'es'
 if(!voices.includes(voice))throw fail(400,'Voz no disponible')
 const speed=integer(body?.speed,165,100,220),pitch=integer(body?.pitch,50,0,99)
 const buffer=await runner(process.env.ESPEAK_BIN||'espeak-ng',['--stdin','--stdout','-v',voice,'-s',String(speed),'-p',String(pitch)],Buffer.from(text),{signal,timeout:12000,maxOutput:4*1024*1024})
 return {buffer:normalizeWav(buffer),mime:'audio/wav'}
}
module.exports={color,contrast,svgContent,graphic,speech,voices,normalizeWav}
