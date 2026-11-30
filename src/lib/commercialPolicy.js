'use strict'
const manifest=require('../commercial-policy.json')
const net=require('node:net')
function canonical(path){
 if(typeof path!=='string')return ''
 let p=path.split('?')[0].toLowerCase().replace(/\/+$/,'')
 if(p==='/v1/tools/qr')return '/tools/txt2qr'
 if(p.startsWith('/v1/'))p=p.slice(3)
 return p
}
function entry(path){return manifest.routes[canonical(path)]||null}
function operatorBase(raw){
 try{
  const u=new URL(raw)
  // Explicit internal deployment only: no public provider endpoint. Network
  // controls and model licences still require an operator review.
  return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password&&!u.search&&!u.hash&&(
   ['localhost','127.0.0.1','[::1]'].includes(u.hostname)||
   /^[a-z][a-z0-9-]*$/.test(u.hostname)||
   (net.isIP(u.hostname)===4&&(/^10\./.test(u.hostname)||/^192\.168\./.test(u.hostname)||/^172\.(1[6-9]|2[0-9]|3[01])\./.test(u.hostname)))
  )
 }catch{return false}
}
function approved(path,env=process.env){
 const p=canonical(path),rule=entry(p)
 if(!rule)return false
 if(rule.class==='platform'||rule.class==='local')return true
 if(rule.class==='native')return env[rule.flag]==='1'&&(p!=='/tools/audio-cover'||env.SHARP_ENABLED==='1')&&(rule.flag!=='BOT_ANIMATION_ENABLED'||env.BOT_CREATIVE_ENABLED==='1')
 if(rule.class==='geo-data')return require('./regionalCatalog').geoReady(env)
 if(rule.class==='anime-data')return require('./regionalCatalog').animeReady(env)
 if(rule.class==='local-data')return env[rule.flag]==='1'&&Boolean(env.LOCAL_CATALOG_DB?.trim())
 if(rule.class==='open-data')return env[rule.flag]==='1'&&Boolean(env.OPEN_DATA_CONTACT?.trim())
 if(rule.class==='reviewed-source'){
  if(env[rule.flag]!=='1')return false
  try{
   const registry=JSON.parse(env.SCRAPER_SOURCES_JSON||'{}')
   if(!registry||typeof registry!=='object'||Array.isArray(registry))return false
   return Object.keys(registry).some(id=>{try{require('./scraperEngine').source(id,env);return true}catch{return false}})
  }catch{return false}
 }
 if(rule.class==='selfhost'){
  const allow=new Set(String(env.COMMERCIAL_SELF_HOSTED_ROUTES||'').split(',').map(x=>x.trim()).filter(Boolean))
  return allow.has(p)&&env[rule.flag]==='1'&&operatorBase(env[rule.baseEnv])
 }
 return false
}
function platformRoute(path){
 return /^\/v1\/(?:projects|keys|usage|jobs|files)(?:\/[^/]+)?\/?$/i.test(path)
}
function canServe(path,env=process.env){return platformRoute(path)||approved(path,env)}
function visibleCategories(categories,env=process.env){
 return (categories||[]).map(c=>({...c,items:(c.items||[]).filter(i=>approved(i.path,env))})).filter(c=>c.items.length)
}
function blockedResponse(res){return res.status(503).json({status:false,code:503,errorCode:'ENDPOINT_UNAVAILABLE',error:'Endpoint no habilitado comercialmente'})}
module.exports={canonical,entry,approved,canServe,visibleCategories,blockedResponse,operatorBase}
