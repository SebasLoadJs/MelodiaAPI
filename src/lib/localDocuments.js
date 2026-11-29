'use strict'
const {spawn}=require('node:child_process')
const {MAX_INPUT}=require('./mediaProcessing')
const {transformImage}=require('./advancedMedia')
const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode})
function runLocal(binary,args,input,{signal,timeout=15000,maxOutput=1024*1024}={}){
 if(signal?.aborted)return Promise.reject(signal.reason)
 return new Promise((resolve,reject)=>{
  let child
  try{child=spawn(binary,args,{stdio:['pipe','pipe','pipe'],windowsHide:true})}
  catch{reject(fail(503,'Motor local no disponible'));return}
  let error=null,size=0
  const chunks=[]
  const stop=e=>{if(!error)error=e;child.kill('SIGKILL')}
  const abort=()=>stop(signal.reason||fail(503,'Operación cancelada'))
  const timer=setTimeout(()=>stop(fail(503,'Tiempo de procesamiento agotado')),timeout)
  signal?.addEventListener('abort',abort,{once:true})
  if(signal?.aborted)abort()
  child.stdout.on('data',b=>{if(error)return;size+=b.length;if(size>maxOutput){stop(fail(413,'Resultado demasiado grande'));return}chunks.push(b)})
  child.stderr.resume()
  child.stdin.on('error',()=>{})
  child.on('error',()=>{if(!error)error=fail(503,'Motor local no disponible')})
  child.on('close',status=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);if(error)reject(error);else if(status!==0)reject(fail(422,'No se pudo procesar el archivo'));else resolve(Buffer.concat(chunks,size))})
  child.stdin.end(input)
 })
}
function pdf(buffer){
 if(!Buffer.isBuffer(buffer)||buffer.length>MAX_INPUT||buffer.subarray(0,5).toString('ascii')!=='%PDF-')throw fail(415,'PDF requerido')
}
function pages(x){if(x===undefined)return 10;if(typeof x!=='string'||! /^[1-9][0-9]?$/.test(x)||Number(x)>25)throw fail(400,'Máximo 25 páginas');return Number(x)}
async function pdfInfo(buffer,{signal,runner=runLocal}={}){
 pdf(buffer)
 const out=await runner(process.env.PDFINFO_BIN||'pdfinfo',['-'],buffer,{signal,maxOutput:65536})
 const fields=Object.fromEntries(out.toString('utf8').split(/\r?\n/).map(l=>l.match(/^([A-Za-z ]+):\s*(.*)$/)).filter(Boolean).map(m=>[m[1].trim(),m[2]]))
 const total=Number(fields.Pages)
 if(!Number.isSafeInteger(total)||total<1)throw fail(422,'PDF inválido')
 return {pages:total,version:fields['PDF version']||null,encrypted:fields.Encrypted?.startsWith('yes')===true,pageSize:fields['Page size']||null,bytes:buffer.length}
}
async function pdfText(buffer,query={}, {signal,runner=runLocal}={}){
 pdf(buffer)
 const limit=pages(query.pages)
 const out=await runner(process.env.PDFTOTEXT_BIN||'pdftotext',['-f','1','-l',String(limit),'-enc','UTF-8','-','-'],buffer,{signal})
 return {text:out.toString('utf8').trim(),maxPages:limit}
}
async function ocrFile(buffer,query={}, {signal,runner=runLocal,prepare=transformImage}={}){
 const lang=query.lang??'eng'
 if(!['eng','spa','eng+spa'].includes(lang))throw fail(400,'Idioma inválido')
 // Decode/re-encode only supported images, stripping metadata and capping pixels.
 const image=await prepare(buffer,{format:'png',width:'2048',height:'2048'})
 const out=await runner(process.env.TESSERACT_BIN||'tesseract',['stdin','stdout','-l',lang,'--psm','6'],image.buffer,{signal,timeout:20000})
 return {text:out.toString('utf8').trim(),language:lang}
}
module.exports={runLocal,pdfInfo,pdfText,ocrFile}
