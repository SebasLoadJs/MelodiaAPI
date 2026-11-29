'use strict'
const axios = require('axios')
const cheerio = require('cheerio')
const { createProviderChain } = require('./providerChain')
const { paced, queryText, integer } = require('./metadataProviders')
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode })
const text = (v, n=500) => typeof v === 'string' ? v.slice(0,n) : null
const num = v => Number.isFinite(v) ? v : null
const list = v => Array.isArray(v) ? v : []
function httpsUrl(value) {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null
  } catch { return null }
}
function plain(value) {
  if (typeof value !== 'string') return null
  return cheerio.load(value.slice(0,20000)).root().text().trim().slice(0,4000)
}
function movie(row) {
  const poster = typeof row.poster_path === 'string' && /^\/[a-zA-Z0-9_.-]+$/.test(row.poster_path) ? 'https://image.tmdb.org/t/p/w500' + row.poster_path : null
  return { id:row.id,title:text(row.title),originalTitle:text(row.original_title),overview:text(row.overview,4000),releaseDate:text(row.release_date,20),rating:num(row.vote_average),votes:num(row.vote_count),runtimeMinutes:num(row.runtime),poster,url:'https://www.themoviedb.org/movie/'+row.id,genres:list(row.genres).slice(0,20).map(x=>text(x.name)) }
}
function show(row) {
  return {id:row.id,title:text(row.name),summary:plain(row.summary),premiered:text(row.premiered,20),ended:text(row.ended,20),status:text(row.status),genres:list(row.genres).slice(0,20).map(x=>text(x)),rating:num(row.rating?.average),image:httpsUrl(row.image?.medium),url:httpsUrl(row.url)}
}
function episode(row) {
  return {id:row.id,title:text(row.name),season:num(row.season),number:num(row.number),airdate:text(row.airdate,20),runtimeMinutes:num(row.runtime),summary:plain(row.summary),url:httpsUrl(row.url)}
}
function game(row) {
  return {id:row.id,title:text(row.name),released:text(row.released,20),rating:num(row.rating),metacritic:num(row.metacritic),description:text(row.description_raw,4000),image:httpsUrl(row.background_image),platforms:list(row.platforms).slice(0,30).map(x=>text(x.platform?.name)),genres:list(row.genres).slice(0,20).map(x=>text(x.name)),url:typeof row.slug==='string' && /^[a-z0-9-]+$/.test(row.slug) ? 'https://rawg.io/games/'+row.slug : 'https://rawg.io/'}
}
function work(row) {
  const key=typeof row.key==='string' ? row.key.match(/^(?:\/works\/)?(OL[0-9]+W)$/)?.[1] : null
  return {id:key,title:text(row.title),authors:list(row.author_name).slice(0,20).map(x=>text(x)),firstPublishedYear:num(row.first_publish_year),editions:num(row.edition_count),cover:Number.isSafeInteger(row.cover_i)&&row.cover_i>0?'https://covers.openlibrary.org/b/id/'+row.cover_i+'-M.jpg':null,url:key?'https://openlibrary.org/works/'+key:null}
}
function workId(value) {
  if(typeof value!=='string'||!/^OL[0-9]{1,12}W$/.test(value))throw fail(400,'ID de obra inválido')
  return value
}
function isbn(value) {
  if(typeof value!=='string'||value.length>25)throw fail(400,'ISBN inválido')
  const v=value.replace(/[- ]/g,'').toUpperCase()
  if(/^[0-9]{9}[0-9X]$/.test(v)){
    const sum=[...v].reduce((a,c,i)=>a+(c==='X'?10:Number(c))*(10-i),0)
    if(sum%11===0)return v
  }else if(/^[0-9]{13}$/.test(v)){
    const sum=[...v].reduce((a,c,i)=>a+Number(c)*(i%2?3:1),0)
    if(sum%10===0)return v
  }
  throw fail(400,'ISBN inválido')
}
function createDiscovery({ env=process.env,http=axios,now=Date.now }={}){
  const names=['tmdb','tvmaze','rawg','openlibrary']
  const gates=Object.fromEntries(names.map(name=>[name,paced(1100,now)]))
  const chains=Object.fromEntries(names.map(name=>[name,createProviderChain({name:'discovery-'+name,timeoutMs:8000,cacheTtlMs:300000,cacheMax:100})]))
  async function request(name,url,params,headers,signal,normalize){
    const result=await chains[name].run([{name,run:({signal:deadline})=>gates[name](async()=>{
      try{
        const response=await http.get(url,{params,headers,signal:deadline,timeout:7500,maxContentLength:2*1024*1024,maxRedirects:0,proxy:false})
        return normalize(response.data)
      }catch(e){
        if(e.response?.status===404)return {missing:true}
        if(e.response?.status===429)throw Object.assign(new Error('Provider busy'),{code:'PROVIDER_BUSY'})
        throw e
      }
    },deadline)}],{signal,cacheKey:JSON.stringify([url,params])})
    if(result.value?.missing)throw fail(404,'No encontrado')
    if(result.value==null){
      if(result.errors.some(x=>x.code==='PROVIDER_BUSY'))throw fail(429,'Proveedor ocupado')
      throw fail(502,'Proveedor no disponible')
    }
    return {provider:name,...result.value}
  }
  function tmdb(path,params,signal,normalize){
    if(env.TMDB_ENABLED!=='1'||!env.TMDB_READ_TOKEN)throw fail(503,'TMDB no configurado')
    return request('tmdb','https://api.themoviedb.org/3'+path,params,{Authorization:'Bearer '+env.TMDB_READ_TOKEN},signal,data=>({attribution:'This product uses the TMDB API but is not endorsed or certified by TMDB.',...normalize(data)}))
  }
  function tvmaze(path,params,signal,normalize){
    if(env.TVMAZE_ENABLED!=='1')throw fail(503,'TVmaze no configurado')
    return request('tvmaze','https://api.tvmaze.com'+path,params,{},signal,data=>({attribution:'TVmaze (CC BY-SA 4.0)',source:'https://www.tvmaze.com/',license:'https://creativecommons.org/licenses/by-sa/4.0/',...normalize(data)}))
  }
  function rawg(path,params,signal,normalize){
    if(env.RAWG_ENABLED!=='1'||!env.RAWG_API_KEY)throw fail(503,'RAWG no configurado')
    return request('rawg','https://api.rawg.io/api'+path,{...params,key:env.RAWG_API_KEY},{},signal,data=>({attribution:'RAWG',source:'https://rawg.io/',...normalize(data)}))
  }
  function library(path,params,signal,normalize){
    if(env.OPENLIBRARY_ENABLED!=='1'||!env.OPENLIBRARY_CONTACT?.trim())throw fail(503,'Open Library no configurado')
    return request('openlibrary','https://openlibrary.org'+path,params,{'User-Agent':'MelodiaAPI/1.0 ('+env.OPENLIBRARY_CONTACT+')'},signal,normalize)
  }
  return {
    movies:async(q,limit,s)=>{const r=await tmdb('/search/movie',{query:q,include_adult:false,language:'es-ES'},s,d=>({items:list(d.results).filter(x=>!x.adult).map(movie)}));return {...r,items:r.items.slice(0,limit)}},
    movie:async(id,s)=>tmdb('/movie/'+id,{language:'es-ES'},s,d=>{if(d.adult)return {missing:true};return {item:movie(d)}}),
    shows:async(q,limit,s)=>{const r=await tvmaze('/search/shows',{q},s,d=>({items:list(d).map(x=>show(x.show))}));return {...r,items:r.items.slice(0,limit)}},
    show:(id,s)=>tvmaze('/shows/'+id,{},s,d=>({item:show(d)})),
    episodes:async(id,limit,s)=>{const r=await tvmaze('/shows/'+id+'/episodes',{},s,d=>({total:list(d).length,items:list(d).slice(0,100).map(episode)}));return {...r,items:r.items.slice(0,limit)}},
    games:(q,limit,s)=>rawg('/games',{search:q,page_size:limit},s,d=>({total:num(d.count),items:list(d.results).slice(0,limit).map(game)})),
    game:(id,s)=>rawg('/games/'+id,{},s,d=>({item:game(d)})),
    books:(q,limit,s)=>library('/search.json',{title:q,limit,fields:'key,title,author_name,first_publish_year,edition_count,cover_i'},s,d=>({total:num(d.numFound??d.num_found),items:list(d.docs).slice(0,limit).map(work)})),
    book:(id,s)=>library('/works/'+id+'.json',{},s,d=>({item:{id,title:text(d.title),description:text(typeof d.description==='string'?d.description:d.description?.value,4000),subjects:list(d.subjects).slice(0,30).map(x=>text(x)),url:'https://openlibrary.org/works/'+id}})),
    bookIsbn:(code,s)=>library('/api/books',{bibkeys:'ISBN:'+code,format:'json',jscmd:'data'},s,d=>{const b=d['ISBN:'+code];return b?{item:{isbn:code,title:text(b.title),authors:list(b.authors).slice(0,20).map(a=>text(a.name)),publishDate:text(b.publish_date),pages:num(b.number_of_pages),url:httpsUrl(b.url),cover:httpsUrl(b.cover?.medium)}}:{missing:true}})
  }
}
module.exports={createDiscovery,queryText,integer,workId,isbn}
