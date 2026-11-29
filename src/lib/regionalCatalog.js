'use strict'
const {createCatalog}=require('./localCatalog')
const {createHash}=require('node:crypto')
const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode})
const text=(x,n=300)=>typeof x==='string'?x.trim().slice(0,n)||null:null
const arr=x=>Array.isArray(x)?x:[]
const GEO='GeoNames',GEO_LICENSE='CC-BY-4.0',ANIME='Anime Offline Database (cedya77 / manami-project)',ANIME_LICENSE='ODbL-1.0 + DbCL-1.0'
const geoBase={source:GEO,license:GEO_LICENSE,attribution:'GeoNames — https://www.geonames.org/'}
const animeBase={source:ANIME,license:ANIME_LICENSE,attribution:'https://github.com/cedya77/anime-offline-database'}
function city(line){
 const p=line.split('\t')
 if(p.length!==19||! /^[1-9][0-9]{0,11}$/.test(p[0])||! /^[A-Z]{2}$/.test(p[8])||p[6]!=='P'||!text(p[1])||!p[4]||!p[5])return []
 const lat=Number(p[4]),lon=Number(p[5])
 if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180)return []
 const population=Number(p[14])
 return [{...geoBase,id:p[0],kind:'city',title:text(p[1]),aliases:[text(p[2]),...p[3].split(',').slice(0,25).map(x=>text(x))].filter(Boolean),country:p[8],adminCode:text(p[10],20),latitude:lat,longitude:lon,population:Number.isSafeInteger(population)&&population>=0?population:null,timezone:text(p[17],100),modified:text(p[18],20),url:'https://www.geonames.org/'+p[0]+'/'}]
}
function country(line){
 const p=line.split('\t')
 if(p.length<19||! /^[A-Z]{2}$/.test(p[0])||!text(p[4]))return []
 return [{...geoBase,id:p[0],kind:'country',title:text(p[4]),aliases:[text(p[1]),text(p[0]),text(p[5])].filter(Boolean),iso3:text(p[1],3),capital:text(p[5]),continent:text(p[8],2),currency:text(p[10],3),currencyName:text(p[11]),languages:(p[15]||'').split(',').slice(0,20).filter(Boolean),url:'https://www.geonames.org/countries/'+p[0]+'/'}]
}
const providers=[
 ['anilist', /^https:\/\/anilist\.co\/anime\/([1-9]\d{0,11})\/?$/],
 ['mal', /^https:\/\/myanimelist\.net\/anime\/([1-9]\d{0,11})\/?$/],
 ['anidb', /^https:\/\/anidb\.net\/anime\/([1-9]\d{0,11})\/?$/],
 ['kitsu', /^https:\/\/kitsu\.(?:io|app)\/anime\/([1-9]\d{0,11})\/?$/]
]
function anime(r){
 const title=text(r?.title)
 if(!title)return []
 const externalIds={}
 for(const url of arr(r.sources).slice(0,100)){
  if(typeof url!=='string'||url.length>500)continue
  for(const [name,pattern] of providers){const match=url.match(pattern);if(match&&!Object.hasOwn(externalIds,name))externalIds[name]=match[1]}
 }
 const entries=Object.entries(externalIds).sort(([a],[b])=>a.localeCompare(b))
 if(!entries.length)return []
 // Stable within the imported snapshot; external ID lookups are indexed independently.
 const id='a'+createHash('sha256').update(JSON.stringify(entries)).digest('hex').slice(0,32)
 const y=r.animeSeason?.year
 return [{...animeBase,id,kind:'anime-index',title,aliases:arr(r.synonyms).slice(0,30).map(x=>text(x)).filter(Boolean),externalIds,type:text(r.type,40),status:text(r.status,40),episodes:Number.isSafeInteger(r.episodes)&&r.episodes>=0?r.episodes:null,season:text(r.animeSeason?.season,20),year:Number.isSafeInteger(y)&&y>=1900&&y<=2200?y:null}]
}
function animeLicenseUrl(env){
 try{const u=new URL(env.ANIME_DERIVED_DB_URL);return u.protocol==='https:'&&!u.username&&!u.password?u.href:null}catch{return null}
}
function geoReady(env){return env.GEO_CATALOG_ENABLED==='1'&&Boolean(env.GEO_CATALOG_DB?.trim())}
function animeReady(env){return env.ANIME_INDEX_ENABLED==='1'&&Boolean(env.ANIME_INDEX_DB?.trim())&&Boolean(animeLicenseUrl(env))}
function createRegional({env=process.env}={}){
 const geo=createCatalog({env:{get LOCAL_CATALOG_ENABLED(){return geoReady(env)?'1':'0'},get LOCAL_CATALOG_DB(){return env.GEO_CATALOG_DB}},allowedKinds:new Set(['city','country']),validateId:(kind,id)=>kind==='city'?/^[1-9]\d{0,11}$/.test(id):/^[A-Z]{2}$/.test(id)})
 const index=createCatalog({env:{get LOCAL_CATALOG_ENABLED(){return animeReady(env)?'1':'0'},get LOCAL_CATALOG_DB(){return env.ANIME_INDEX_DB}},allowedKinds:new Set(['anime-index']),validateId:(_,id)=>/^a[a-f0-9]{32}$/.test(id)})
 function wrap(result){return {...result,license:ANIME_LICENSE,attribution:animeBase.attribution,derivedDatabase:animeLicenseUrl(env)}}
 return {cities:(q,l)=>geo.search('city',q,l),city:id=>geo.detail('city',id),countries:(q,l)=>geo.search('country',q,l),country:id=>geo.detail('country',id),anime:(q,l)=>wrap(index.search('anime-index',q,l)),animeDetail:id=>wrap(index.detail('anime-index',id)),close(){geo.close();index.close()}}
}
module.exports={city,country,anime,geoReady,animeReady,createRegional}
