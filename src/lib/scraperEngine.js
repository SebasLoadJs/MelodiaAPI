'use strict'
const cheerio=require('cheerio')
const https=require('node:https')
const net=require('node:net')
const axios=require('axios')
const {createProviderChain}=require('./providerChain')
const {paced}=require('./metadataProviders')
const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode})
const MAX=65536
const clean=(x,n=500)=>typeof x==='string'?x.replace(/\s+/gu,' ').trim().slice(0,n)||null:null
function input(x){if(typeof x!=='string'||!x.trim()||Buffer.byteLength(x)>MAX)throw fail(400,'Documento inválido o demasiado grande');return x}
function webUrl(x,base){
 if(typeof x!=='string'||!x.trim())return null
 try{
  const u=new URL(x,base)
  if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.href.length>2048)return null
  return u.href
 }catch{return null}
}
function baseUrl(x){if(x===undefined)return undefined;const u=webUrl(x);if(!u)throw fail(400,'URL base inválida');return u}
function parseHtml(body){
 const base=baseUrl(body?.baseUrl)
 const $=cheerio.load(input(body?.html))
 $('script,style,template,noscript,iframe,object,embed').remove()
 return {$,base}
}
function metadata(body){
 const {$,base}=parseHtml(body)
 const meta=name=>clean($('meta').filter((_,e)=>$(e).attr('property')===name||$(e).attr('name')===name).first().attr('content'),1000)
 const link=rel=>$('link').filter((_,e)=>($(e).attr('rel')||'').toLowerCase().split(/\s+/).includes(rel)).first().attr('href')
 return {title:meta('og:title')||clean($('title').first().text()),description:meta('description')||meta('og:description'),language:clean($('html').attr('lang'),32),canonical:webUrl(link('canonical'),base),image:webUrl(meta('og:image'),base),siteName:meta('og:site_name'),feed:webUrl($('link[type="application/rss+xml"],link[type="application/atom+xml"]').first().attr('href'),base)}
}
function links(body){
 const {$,base}=parseHtml(body),seen=new Set(),items=[]
 for(const e of $('a[href]').toArray()){
  const url=webUrl($(e).attr('href'),base)
  if(!url||seen.has(url))continue
  seen.add(url);items.push({url,text:clean($(e).text(),200)})
  if(items.length>=100)break
 }
 return {items}
}
function tables(body){
 const {$}=parseHtml(body)
 return {tables:$('table').slice(0,5).toArray().map(t=>({rows:$(t).find('tr').slice(0,30).toArray().map(r=>$(r).children('td,th').slice(0,20).toArray().map(c=>clean($(c).text(),300)))}))}
}
function feed(body){
 const xml=input(body?.xml),base=baseUrl(body?.baseUrl)
 if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw fail(400,'DTD y entidades no permitidas')
 const $=cheerio.load(xml,{xmlMode:true})
 const rss=$('rss > channel').first(),atom=$('feed').first()
 if(!rss.length&&!atom.length)throw fail(400,'RSS o Atom requerido')
 const isRss=!!rss.length,root=isRss?rss:atom
 const items=root.children(isRss?'item':'entry').slice(0,50).toArray().map(e=>{
  const el=$(e),get=k=>clean(el.children(k).first().text())
  const href=isRss?get('link'):el.children('link').filter((_,l)=>!$(l).attr('rel')||$(l).attr('rel')==='alternate').first().attr('href')
  return {title:get('title'),url:webUrl(href,base),published:get(isRss?'pubDate':'published')||get('updated'),id:get(isRss?'guid':'id')}
 })
 return {format:isRss?'rss':'atom',title:clean(root.children('title').first().text()),items}
}
// Operator-reviewed exact URL registry. Never accept a URL from the customer.
function sources(env){
 let value
 try{value=JSON.parse(env.SCRAPER_SOURCES_JSON||'{}')}catch{throw fail(503,'Registro de fuentes inválido')}
 if(!value||typeof value!=='object'||Array.isArray(value))throw fail(503,'Registro de fuentes inválido')
 return value
}
function source(id,env){
 if(typeof id!=='string'||! /^[a-z0-9-]{1,40}$/.test(id))throw fail(400,'ID de fuente inválido')
 const registry=sources(env)
 if(!Object.hasOwn(registry,id))throw fail(404,'Fuente no disponible')
 const s=registry[id]
 let u
 try{u=new URL(s.url)}catch{throw fail(503,'Fuente inválida')}
 if(u.protocol!=='https:'||u.username||u.password||u.port||u.hash||net.isIP(u.hostname.replace(/^\[|\]$/g,''))||!u.hostname.includes('.')||!['metadata','links','feed'].includes(s.type)||typeof s.attribution!=='string'||!s.attribution.trim()||typeof s.rightsEvidence!=='string'||!s.rightsEvidence.trim())throw fail(503,'Fuente no aprobada')
 return {...s,url:u.href}
}
function createScraper({env=process.env,http=axios,now=Date.now,lookupFactory=()=>global.createSafeLookup?.(),validate=async url=>{if(typeof global.assertSafeUrl!=='function')throw fail(503,'Protección de red no disponible');return global.assertSafeUrl(url)}}={}){
 const gate=paced(1500,now)
 const chain=createProviderChain({name:'approved-scraper',timeoutMs:8000,cacheTtlMs:120000,cacheMax:64})
 async function scrape(id,signal){
  if(env.SCRAPER_ENABLED!=='1')throw fail(503,'Scraper no habilitado')
  const s=source(id,env)
  const result=await chain.run([{name:'approved-source',run:({signal:deadline})=>gate(async()=>{
   const lookup=lookupFactory()
   if(typeof lookup!=='function')throw fail(503,'Protección DNS no disponible')
   await validate(s.url)
   const agent=new https.Agent({lookup,keepAlive:false,maxSockets:2})
   try{
    const r=await http.get(s.url,{signal:deadline,httpsAgent:agent,proxy:false,maxRedirects:0,timeout:6500,maxContentLength:MAX,responseType:'text',headers:{'User-Agent':'MelodiaAPI/1.0 (approved source)',Accept:s.type==='feed'?'application/rss+xml, application/atom+xml, application/xml, text/xml':'text/html'}})
    const type=String(r.headers?.['content-type']||'').toLowerCase()
    if(s.type==='feed'?!/^(application\/(rss\+xml|atom\+xml|xml)|text\/xml)(;|$)/.test(type):!/^text\/html(;|$)/.test(type))throw new Error('Invalid content type')
    const data=s.type==='feed'?feed({xml:r.data,baseUrl:s.url}):({metadata,links}[s.type])({html:r.data,baseUrl:s.url})
    return {source:id,url:s.url,attribution:s.attribution,data}
   }finally{agent.destroy()}
  },deadline)}],{signal,cacheKey:JSON.stringify([id,s.url,s.type,s.attribution,s.rightsEvidence])})
  if(result.value==null){if(result.errors.some(x=>x.code==='PROVIDER_BUSY'))throw fail(429,'Proveedor ocupado');throw fail(502,'Fuente no disponible')}
  return result.value
 }
 return {scrape}
}
module.exports={metadata,links,tables,feed,source,createScraper}
