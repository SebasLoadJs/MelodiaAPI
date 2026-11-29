'use strict'
const axios = require('axios')
const FormData = require('form-data')
const { Bulkhead } = require('./bulkhead')
const { MAX_INPUT, MAX_OUTPUT } = require('./mediaProcessing')
const fail = (statusCode,message) => Object.assign(new Error(message), { statusCode })
function root(value) {
  try {
    const u = new URL(value)
    if (!['http:','https:'].includes(u.protocol) || u.username || u.password || u.hash || u.search) throw new Error()
    return u.href.replace(/\/+$/, '')
  } catch { throw fail(503,'Servicio no configurado') }
}
function validatePdf(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length > MAX_INPUT || buffer.subarray(0,5).toString('ascii') !== '%PDF-') throw fail(415,'PDF requerido')
}
function link(value) {
  try {
    const u = new URL(value)
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return null
    return u.href
  } catch { return null }
}
function source(value) {
  if (typeof value !== 'string' || value.length > 2048) throw fail(400,'URL inválida')
  const url = link(value)
  if (!url) throw fail(400,'URL HTTPS requerida')
  const u = new URL(url)
  const allowed = ['youtube.com','youtu.be','tiktok.com','vimeo.com','soundcloud.com','instagram.com','reddit.com','x.com','twitter.com','facebook.com','bsky.app','pinterest.com']
  if (!allowed.some(domain => u.hostname === domain || u.hostname.endsWith('.'+domain))) throw fail(400,'Plataforma no permitida')
  return url
}
function createUtilities({ env = process.env, http = axios } = {}) {
  const pdfGate = new Bulkhead({ name:'pdf-services',concurrency:2,maxQueue:0 })
  const networkGate = new Bulkhead({ name:'media-network',concurrency:2,maxQueue:0 })
  async function post(url,data,{signal,headers={},binary=false,timeout=15000}={}) {
    try {
      return await http.post(url,data,{signal,timeout,proxy:false,maxRedirects:0,maxBodyLength:MAX_INPUT+65536,maxContentLength:binary?MAX_OUTPUT:2*1024*1024,responseType:binary?'arraybuffer':'json',headers})
    } catch (e) {
      if(signal?.aborted) throw signal.reason
      if(e.response?.status===429) throw fail(429,'Proveedor ocupado')
      throw fail(502,'Proveedor no disponible')
    }
  }
  async function pdf(operation,buffer,level,signal) {
    if(env.STIRLING_PDF_ENABLED!=='1') throw fail(503,'Stirling PDF no configurado')
    validatePdf(buffer)
    const form = new FormData()
    form.append('fileInput',buffer,{filename:'document.pdf',contentType:'application/pdf'})
    if(operation==='compress') {
      if(level===undefined) level='2'
      if(typeof level!=='string'||! /^[1-3]$/.test(level)) throw fail(400,'Nivel de compresión inválido')
      form.append('optimizeLevel',level)
      form.append('linearize','false')
      form.append('normalize','false')
    } else if(operation==='text') form.append('outputFormat','txt')
    else throw fail(400,'Operación inválida')
    const endpoint = operation==='compress'?'/api/v1/misc/compress-pdf':'/api/v1/convert/pdf/text'
    const response = await pdfGate.run(()=>post(root(env.STIRLING_PDF_BASE_URL)+endpoint,form,{signal,binary:true,timeout:45000,headers:{...form.getHeaders(),...(env.STIRLING_PDF_API_KEY?{'X-API-KEY':env.STIRLING_PDF_API_KEY}:{})}}),{signal})
    const output=Buffer.from(response.data)
    if(output.length>MAX_OUTPUT) throw fail(413,'Resultado demasiado grande')
    if(operation==='compress') {
      validatePdfOutput(output)
      return {buffer:output,mime:'application/pdf'}
    }
    // Never return active HTML or arbitrary binary as text.
    const contentType=String(response.headers?.['content-type']||'').toLowerCase()
    if(!/^text\/plain(?:;|$)/.test(contentType) && !/^application\/octet-stream(?:;|$)/.test(contentType)) throw fail(502,'Tipo de respuesta inválido')
    if(output.includes(0)||output.length>2*1024*1024) throw fail(502,'Texto inválido o demasiado grande')
    return {text:output.toString('utf8')}
  }
  async function identify(body,signal) {
    if(env.ACOUSTID_ENABLED!=='1'||!env.ACOUSTID_CLIENT_KEY) throw fail(503,'AcoustID no configurado')
    const fingerprint=body?.fingerprint, duration=body?.duration
    if(typeof fingerprint!=='string'||fingerprint.length<8||fingerprint.length>60000||! /^[A-Za-z0-9_-]+={0,2}$/.test(fingerprint)||!Number.isInteger(duration)||duration<5||duration>86400) throw fail(400,'Huella o duración inválida')
    const form=new URLSearchParams({client:env.ACOUSTID_CLIENT_KEY,format:'json',meta:'recordings',fingerprint,duration:String(duration)})
    const response=await networkGate.run(()=>post('https://api.acoustid.org/v2/lookup',form.toString(),{signal,headers:{'Content-Type':'application/x-www-form-urlencoded'}}),{signal})
    const data=response.data
    if(data?.status!=='ok'||!Array.isArray(data.results)) throw fail(502,'Respuesta de identificación inválida')
    return {provider:'acoustid',matches:data.results.filter(x=>Number.isFinite(x.score)).sort((a,b)=>b.score-a.score).slice(0,10).map(x=>({id:x.id,score:x.score,recordings:(Array.isArray(x.recordings)?x.recordings:[]).slice(0,10).map(r=>({id:r.id,title:r.title||null,duration:r.duration??null,artists:(Array.isArray(r.artists)?r.artists:[]).slice(0,20).map(a=>({id:a.id,name:a.name}))}))}))}
  }
  async function resolveMedia(body,signal) {
    if(env.COBALT_ENABLED!=='1') throw fail(503,'Cobalt no configurado')
    const url=source(body?.url)
    const mode=body?.mode??'auto'
    if(!['auto','audio','mute'].includes(mode)) throw fail(400,'Modo inválido')
    const response=await networkGate.run(()=>post(root(env.COBALT_BASE_URL)+'/',{url,downloadMode:mode},{signal,headers:{Accept:'application/json','Content-Type':'application/json',...(env.COBALT_API_KEY?{Authorization:'Api-Key '+env.COBALT_API_KEY}:{})}}),{signal})
    const data=response.data
    if(['tunnel','redirect'].includes(data?.status)) {
      const url=link(data.url)
      if(!url) throw fail(502,'Enlace de respuesta inválido')
      return {provider:'cobalt',status:data.status,url,filename:typeof data.filename==='string'?data.filename.slice(0,255):null}
    }
    if(data?.status==='picker'&&Array.isArray(data.picker)) return {provider:'cobalt',status:'picker',items:data.picker.slice(0,25).map(x=>({type:x.type,url:link(x.url),thumb:link(x.thumb)})).filter(x=>x.url)}
    throw fail(502,'Formato no disponible')
  }
  return {pdf,identify,resolveMedia}
}
function validatePdfOutput(b) { if(b.subarray(0,5).toString('ascii')!=='%PDF-') throw fail(502,'PDF de salida inválido') }
module.exports={createUtilities,source,validatePdf}
