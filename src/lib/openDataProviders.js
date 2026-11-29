'use strict'
const axios=require('axios')
const {createProviderChain}=require('./providerChain')
const {paced,queryText,integer}=require('./metadataProviders')
const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode})
const arr=x=>Array.isArray(x)?x:[]
const str=(x,n=500)=>typeof x==='string'?x.slice(0,n):null
const num=x=>Number.isFinite(x)?x:null
function language(x){if(x===undefined)return 'es';if(!['es','en','pt'].includes(x))throw fail(400,'Idioma inválido');return x}
function qid(x){if(typeof x!=='string'||!/^Q[1-9][0-9]{0,12}$/.test(x))throw fail(400,'ID Wikidata inválido');return x}
function doi(x){if(typeof x!=='string'||x.length>250||!/^10\.\d{4,9}\/[A-Za-z0-9._;()/:%+-]+$/.test(x)||x.split('/').some(p=>p==='.'||p==='..'))throw fail(400,'DOI inválido');return x}
function uuid(x){if(typeof x!=='string'||! /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x))throw fail(400,'ID de estación inválido');return x.toLowerCase()}
function country(x){if(typeof x!=='string'||! /^[A-Za-z]{2}$/.test(x))throw fail(400,'País inválido');return x.toUpperCase()}
function homepage(x){try{const u=new URL(x);return ['http:','https:'].includes(u.protocol)&&!u.username&&!u.password?u.href:null}catch{return null}}
function entity(r,lang){
 const label=r.labels?.[lang]?.value??r.labels?.en?.value
 const description=r.descriptions?.[lang]?.value??r.descriptions?.en?.value
 const properties={}
 // Only factual entity IDs, no arbitrary claims, images or personal contact data.
 for(const p of ['P31','P279','P136','P495','P17','P57','P50','P175','P123']){
  const values=arr(r.claims?.[p]).filter(x=>x.rank!=='deprecated').map(x=>x.mainsnak?.datavalue?.value?.id).filter(x=>typeof x==='string'&&/^Q[1-9][0-9]{0,12}$/.test(x)).slice(0,25)
  if(values.length)properties[p]=values
 }
 return {id:r.id,label:str(label),description:str(description),aliases:arr(r.aliases?.[lang]).slice(0,20).map(x=>str(x.value)),properties,url:'https://www.wikidata.org/wiki/'+r.id}
}
function paper(r){
 return {doi:str(r.DOI,250),title:str(arr(r.title)[0],1000),type:str(r.type),publisher:str(r.publisher),journal:str(arr(r['container-title'])[0]),year:num(r.issued?.['date-parts']?.[0]?.[0]),authors:arr(r.author).slice(0,20).map(x=>({name:str([x.given,x.family].filter(Boolean).join(' '))})),citations:num(r['is-referenced-by-count']),url:r.DOI?'https://doi.org/'+r.DOI:null}
}
function station(r){return {id:str(r.stationuuid),name:str(r.name),country:str(r.countrycode),language:str(r.language),tags:str(r.tags,1000),codec:str(r.codec),bitrate:num(r.bitrate),homepage:homepage(r.homepage),directoryUrl:'https://www.radio-browser.info/history/'+r.stationuuid}}
function createOpenData({env=process.env,http=axios,now=Date.now}={}){
 const names=['wikidata','crossref','radio-browser']
 const gates=Object.fromEntries(names.map(n=>[n,paced(1500,now)]))
 const chains=Object.fromEntries(names.map(n=>[n,createProviderChain({name:'open-data-'+n,timeoutMs:8000,cacheTtlMs:300000,cacheMax:100})]))
 async function get(name,url,params,s,normalize,license){
  if(env.OPEN_DATA_ENABLED!=='1'||!env.OPEN_DATA_CONTACT?.trim())throw fail(503,'Datos abiertos no configurados')
  const result=await chains[name].run([{name,run:({signal})=>gates[name](async()=>{
   try{
    const r=await http.get(url,{params,signal,timeout:7000,maxRedirects:0,proxy:false,maxContentLength:2*1024*1024,headers:{'User-Agent':'MelodiaAPI/1.0 ('+env.OPEN_DATA_CONTACT+')',Accept:'application/json'}})
    if(r.data?.error)throw Object.assign(new Error('Upstream error'),{code:r.data.error.code==='maxlag'?'PROVIDER_BUSY':'PROVIDER_FAILED'})
    return normalize(r.data)
   }catch(e){if(e.response?.status===404)return {missing:true};if(e.response?.status===429)throw Object.assign(new Error('Provider busy'),{code:'PROVIDER_BUSY'});throw e}
  },signal)}],{signal:s,cacheKey:JSON.stringify([url,params])})
  if(result.value?.missing)throw fail(404,'No encontrado')
  if(result.value==null){if(result.errors.some(x=>x.code==='PROVIDER_BUSY'))throw fail(429,'Proveedor ocupado');throw fail(502,'Proveedor no disponible')}
  return {provider:name,license,...result.value}
 }
 const wd=(params,s,f)=>get('wikidata','https://www.wikidata.org/w/api.php',{...params,format:'json',maxlag:5},s,f,'CC0-1.0')
 const cr=(path,params,s,f)=>get('crossref','https://api.crossref.org/works'+path,params,s,f,'Crossref reusable bibliographic metadata; excludes abstracts')
 const radio=(path,params,s,f)=>get('radio-browser','https://de1.api.radio-browser.info/json/stations'+path,params,s,f,'Public-domain directory data; not broadcast rights')
 return {
  wikiSearch:(q,lang,l,s)=>wd({action:'wbsearchentities',search:q,language:lang,uselang:lang,limit:l,type:'item'},s,d=>({items:arr(d.search).slice(0,l).filter(x=>/^Q\d+$/.test(x.id)).map(x=>({id:x.id,label:str(x.label),description:str(x.description),url:'https://www.wikidata.org/wiki/'+x.id}))})),
  wikiEntity:(id,lang,s)=>wd({action:'wbgetentities',ids:id,languages:lang+'|en',props:'labels|descriptions|aliases|claims'},s,d=>d.entities?.[id]&&!Object.hasOwn(d.entities[id],'missing')?{item:entity(d.entities[id],lang)}:{missing:true}),
  papers:(q,l,s)=>cr('',{query:q,rows:l,select:'DOI,title,type,publisher,container-title,issued,author,is-referenced-by-count'},s,d=>({items:arr(d.message?.items).slice(0,l).map(paper)})),
  paper:(id,s)=>cr('/'+encodeURIComponent(id),{},s,d=>d.message?.DOI?{item:paper(d.message)}:{missing:true}),
  radios:(q,l,s)=>radio('/search',{name:q,limit:l,hidebroken:true,order:'clickcount',reverse:true},s,d=>({items:arr(d).slice(0,l).map(station)})),
  radioCountry:(cc,l,s)=>radio('/bycountrycodeexact/'+cc,{limit:l,hidebroken:true,order:'clickcount',reverse:true},s,d=>({items:arr(d).slice(0,l).map(station)})),
  radioDetail:(id,s)=>radio('/byuuid/'+id,{},s,d=>arr(d)[0]?{item:station(d[0])}:{missing:true})
 }
}
module.exports={createOpenData,language,qid,doi,uuid,country,queryText,integer}
