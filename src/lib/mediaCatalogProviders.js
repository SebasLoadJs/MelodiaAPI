'use strict'
const axios=require('axios')
const {createProviderChain}=require('./providerChain')
const {paced,queryText,integer}=require('./metadataProviders')
const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode})
const str=(x,n=500)=>typeof x==='string'?x.slice(0,n):null
const arr=x=>Array.isArray(x)?x:[]
const count=x=>Number.isSafeInteger(x)&&x>=0?x:null
const decimal=x=>typeof x==='string'&&/^[0-9]{1,30}$/.test(x)?x:null
function country(x){if(x===undefined)return 'US';if(typeof x!=='string'||! /^[A-Za-z]{2}$/.test(x))throw fail(400,'País inválido');return x.toUpperCase()}
function videoId(x){if(typeof x!=='string'||! /^[A-Za-z0-9_-]{11}$/.test(x))throw fail(400,'ID de video inválido');return x}
function channelId(x){if(typeof x!=='string'||! /^UC[A-Za-z0-9_-]{22}$/.test(x))throw fail(400,'ID de canal inválido');return x}
function playlistId(x){if(typeof x!=='string'||! /^[A-Za-z0-9_-]{10,100}$/.test(x))throw fail(400,'ID de playlist inválido');return x}
function pageToken(x){if(x===undefined)return undefined;if(typeof x!=='string'||! /^[A-Za-z0-9_=+-]{1,512}$/.test(x))throw fail(400,'Token de página inválido');return x}
function storeLink(x){try{const u=new URL(x);return u.protocol==='https:'&&!u.username&&!u.password&&['music.apple.com','itunes.apple.com','podcasts.apple.com'].includes(u.hostname)?u.href:null}catch{return null}}
function apple(x){return {id:x.trackId??x.collectionId??x.artistId??null,kind:str(x.kind||x.wrapperType),title:str(x.trackName||x.collectionName||x.artistName),artist:str(x.artistName),album:str(x.collectionName),genre:str(x.primaryGenreName),durationMs:count(x.trackTimeMillis),releaseDate:str(x.releaseDate,50),explicit:x.trackExplicitness==='explicit'||x.collectionExplicitness==='explicit',url:storeLink(x.trackViewUrl||x.collectionViewUrl||x.artistViewUrl)}}
function lyric(x){return {id:count(x.id),title:str(x.trackName),artist:str(x.artistName),album:str(x.albumName),duration:typeof x.duration==='number'&&Number.isFinite(x.duration)?x.duration:null,instrumental:x.instrumental===true,hasPlainLyrics:x.hasPlainLyrics===true||typeof x.plainLyrics==='string'&&x.plainLyrics.length>0,hasSyncedLyrics:x.hasSyncedLyrics===true||typeof x.syncedLyrics==='string'&&x.syncedLyrics.length>0}}
function yt(x,kind){
 const s=x.snippet||{},d=x.contentDetails||{},stats=x.statistics||{}
 const result={id:x.id,title:str(s.title),description:str(s.description,4000),publishedAt:str(s.publishedAt,50),channelId:str(s.channelId),channelTitle:str(s.channelTitle)}
 if(kind==='video')return {...result,duration:str(d.duration,100),views:decimal(stats.viewCount),likes:decimal(stats.likeCount),url:'https://www.youtube.com/watch?v='+x.id}
 if(kind==='channel')return {...result,subscribers:s.hiddenSubscriberCount||stats.hiddenSubscriberCount?null:decimal(stats.subscriberCount),views:decimal(stats.viewCount),uploadsPlaylistId:str(d.relatedPlaylists?.uploads),url:'https://www.youtube.com/channel/'+x.id}
 return {...result,itemCount:count(d.itemCount),url:'https://www.youtube.com/playlist?list='+x.id}
}
function createCatalog({env=process.env,http=axios,now=Date.now}={}){
 const names=['itunes','lrclib','steam','youtube-data']
 const gates=Object.fromEntries(names.map(n=>[n,paced(n==='itunes'?3100:1100,now)]))
 const chains=Object.fromEntries(names.map(n=>[n,createProviderChain({name:'catalog-'+n,timeoutMs:8000,cacheTtlMs:120000,cacheMax:100})]))
 async function fetch(name,url,params,headers,signal,normalize,{cache=true}={}){
  const key=JSON.stringify([url,Object.fromEntries(Object.entries(params).filter(([k])=>k!=='key'))])
  const r=await chains[name].run([{name,run:({signal:deadline})=>gates[name](async()=>{
   try{
    const response=await http.get(url,{params,headers,signal:deadline,timeout:7500,maxContentLength:2*1024*1024,maxRedirects:0,proxy:false})
    return normalize(response.data)
   }catch(e){
    if(e.response?.status===404)return {missing:true}
    if(e.response?.status===429)throw Object.assign(new Error('Provider busy'),{code:'PROVIDER_BUSY'})
    throw e
   }
  },deadline)}],{signal,cache,cacheKey:key})
  if(r.value?.missing)throw fail(404,'No encontrado')
  if(r.value==null){
   if(r.errors.some(x=>x.code==='PROVIDER_BUSY'))throw fail(429,'Proveedor ocupado')
   throw fail(502,'Proveedor no disponible')
  }
  return {provider:name,...r.value}
 }
 async function itunes(path,params,s){
  if(env.ITUNES_ENABLED==='0')throw fail(503,'iTunes deshabilitado')
  return fetch('itunes','https://itunes.apple.com'+path,params,{},s,d=>{
   if(!Array.isArray(d?.results))throw new Error('Invalid store response')
   return {items:d.results.slice(0,25).map(apple)}
  })
 }
 async function lyrics(path,params,s,normalize,cache=true){
  if(env.LRCLIB_ENABLED==='0')throw fail(503,'LRCLIB deshabilitado')
  const contact=env.LRCLIB_CONTACT?.trim()||'melodiaapi@users.noreply.github.com'
  return fetch('lrclib','https://lrclib.net'+path,params,{'User-Agent':'MelodiaAPI/1.0 ('+contact+')'},s,normalize,{cache})
 }
 async function youtube(path,params,s,normalize){
  if(env.YOUTUBE_DATA_ENABLED!=='1'||!env.YOUTUBE_DATA_API_KEY)throw fail(503,'YouTube Data no configurado')
  return fetch('youtube-data','https://www.googleapis.com/youtube/v3/'+path,{...params,key:env.YOUTUBE_DATA_API_KEY},{},s,normalize)
 }
 return {
  songs:(q,c,l,s)=>itunes('/search',{term:q,media:'music',entity:'song',country:c,limit:l,explicit:'No'},s),
  albums:(q,c,l,s)=>itunes('/search',{term:q,media:'music',entity:'album',country:c,limit:l,explicit:'No'},s),
  artists:(q,c,l,s)=>itunes('/search',{term:q,media:'music',entity:'musicArtist',country:c,limit:l},s),
  lookup:async(id,c,s)=>{const r=await itunes('/lookup',{id,country:c},s);if(!r.items.length)throw fail(404,'No encontrado');return r},
  lyricSearch:async(q,l,s)=>{const r=await lyrics('/api/search',{q},s,d=>{if(!Array.isArray(d))throw new Error('Invalid response');return {items:d.slice(0,25).map(lyric)}});return {...r,items:r.items.slice(0,l)}},
  lyricDetail:async(id,s)=>{
   if(env.LRCLIB_LYRICS_AUTHORIZED==='0')throw fail(503,'Redistribución de letras deshabilitada')
   return lyrics('/api/get/'+id,{},s,d=>{if(!d||!Number.isSafeInteger(d.id))throw new Error('Invalid response');return {item:{...lyric(d),plainLyrics:str(d.plainLyrics,100000),syncedLyrics:str(d.syncedLyrics,100000)}}},false)
  },
  steamPlayers:async(id,s)=>{
   if(env.STEAM_ENABLED!=='1')throw fail(503,'Steam no configurado')
   return fetch('steam','https://api.steampowered.com/ISteamUserStats/GetNumberOfCurrentPlayers/v1/',{appid:id},{},s,d=>{
    if(d?.response?.result!==1||count(d.response.player_count)===null)throw new Error('Invalid player count')
    return {appId:id,players:d.response.player_count}
   })
  },
  video:(id,s)=>youtube('videos',{id,part:'snippet,contentDetails,statistics'},s,d=>d.items?.length?{item:yt(d.items[0],'video')}:{missing:true}),
  channel:(id,s)=>youtube('channels',{id,part:'snippet,contentDetails,statistics'},s,d=>d.items?.length?{item:yt(d.items[0],'channel')}:{missing:true}),
  playlist:(id,s)=>youtube('playlists',{id,part:'snippet,contentDetails'},s,d=>d.items?.length?{item:yt(d.items[0],'playlist')}:{missing:true}),
  playlistItems:(id,l,page,s)=>youtube('playlistItems',{playlistId:id,part:'snippet,contentDetails',maxResults:l,...(page?{pageToken:page}:{})},s,d=>{
   if(!Array.isArray(d?.items))throw new Error('Invalid playlist')
   return {total:count(d.pageInfo?.totalResults),nextPageToken:str(d.nextPageToken,512),items:d.items.slice(0,l).map(x=>({videoId:str(x.contentDetails?.videoId),title:str(x.snippet?.title),position:count(x.snippet?.position),channelTitle:str(x.snippet?.videoOwnerChannelTitle)}))}
  })
 }
}
module.exports={createCatalog,country,videoId,channelId,playlistId,pageToken,queryText,integer}
