'use strict'
const axios=require('axios')
const {createProviderChain}=require('./providerChain')
const {paced,queryText,integer}=require('./metadataProviders')
const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode})
const arr=x=>Array.isArray(x)?x:[]
const str=(x,max=500)=>typeof x==='string'?x.slice(0,max):null
const num=x=>Number.isFinite(x)?x:null
function token(x){if(typeof x!=='string'||! /^[a-z0-9][a-z0-9-]{0,99}$/.test(x))throw fail(400,'Identificador inválido');return x}
function currency(x){if(typeof x!=='string'||! /^[A-Za-z]{3}$/.test(x))throw fail(400,'Moneda inválida');return x.toUpperCase()}
function coins(x){if(typeof x!=='string'||x.length>500)throw fail(400,'Monedas inválidas');const l=[...new Set(x.split(',').map(token))];if(l.length>10)throw fail(400,'Máximo diez monedas');return l}
function quotes(x){if(typeof x!=='string'||x.length>100)throw fail(400,'Monedas inválidas');const l=[...new Set(x.split(',').map(currency))];if(l.length>20)throw fail(400,'Máximo veinte monedas');return l}
function date(x){if(typeof x!=='string'||! /^\d{4}-\d{2}-\d{2}$/.test(x))throw fail(400,'Fecha inválida');const d=new Date(x+'T00:00:00Z');if(!Number.isFinite(d.getTime())||d.toISOString().slice(0,10)!==x||x>'9999-12-31')throw fail(400,'Fecha inválida');return x}
function amount(x){if(typeof x!=='string'||! /^\d{1,10}(?:\.\d{1,6})?$/.test(x))throw fail(400,'Importe inválido');return Number(x)}
function media(row){return {id:row.id,title:{romaji:str(row.title?.romaji),english:str(row.title?.english),native:str(row.title?.native)},format:str(row.format),status:str(row.status),episodes:num(row.episodes),chapters:num(row.chapters),averageScore:num(row.averageScore),genres:arr(row.genres).slice(0,20).map(x=>str(x)),url:'https://anilist.co/'+(row.type==='MANGA'?'manga':'anime')+'/'+row.id}}
const mediaFields='id type title { romaji english native } format status episodes chapters averageScore genres isAdult'
const effects=d=>arr(d.effect_entries).filter(x=>x.language?.name==='en').slice(0,2).map(x=>str(x.short_effect||x.effect,4000))
const named=d=>arr(d).slice(0,100).map(x=>str(x.name)).filter(Boolean)
function rateRow(r){return {date:str(r.date,20),base:str(r.base,10),quote:str(r.quote,10),rate:num(r.rate)}}
function createPublicData({env=process.env,http=axios,now=Date.now}={}){
 const names=['anilist','pokeapi','frankfurter','coingecko']
 const gates=Object.fromEntries(names.map(n=>[n,paced(n==='coingecko'?2200:1100,now)]))
 const chains=Object.fromEntries(names.map(n=>[n,createProviderChain({name:'public-data-'+n,timeoutMs:8000,cacheTtlMs:n==='coingecko'?60000:300000,cacheMax:100})]))
 async function fetch(name,url,params,headers,signal,normalize,{body,cache=true}={}){
  const r=await chains[name].run([{name,run:({signal:deadline})=>gates[name](async()=>{
   const options={params,headers,signal:deadline,timeout:7500,maxContentLength:2*1024*1024,maxBodyLength:65536,maxRedirects:0,proxy:false}
   try{
    const response=body?await http.post(url,body,options):await http.get(url,options)
    if(response.data?.errors?.length)throw new Error('GraphQL error')
    return normalize(response.data)
   }catch(e){
    if(e.response?.status===404)return {missing:true}
    if([400,422].includes(e.response?.status))return {invalid:true}
    if(e.response?.status===429)throw Object.assign(new Error('Provider busy'),{code:'PROVIDER_BUSY'})
    throw e
   }
  },deadline)}],{signal,cache,cacheKey:JSON.stringify([url,params,body])})
  if(r.value?.missing)throw fail(404,'No encontrado')
  if(r.value?.invalid)throw fail(400,'Consulta no admitida por el proveedor')
  if(r.value==null){if(r.errors.some(x=>x.code==='PROVIDER_BUSY'))throw fail(429,'Proveedor ocupado');throw fail(502,'Proveedor no disponible')}
  return {provider:name,...r.value}
 }
 async function anilist(query,variables,s,normalize){
  if(env.ANILIST_ENABLED!=='1')throw fail(503,'AniList no configurado')
  return fetch('anilist','https://graphql.anilist.co',{}, {'Content-Type':'application/json'},s,normalize,{body:{query,variables},cache:false})
 }
 async function poke(kind,id,s,normalize){
  if(env.POKEAPI_EXTRA_ENABLED!=='1')throw fail(503,'PokéAPI no configurado')
  return fetch('pokeapi','https://pokeapi.co/api/v2/'+kind+'/'+id,{}, {},s,d=>({item:normalize(d)}))
 }
 async function fx(path,params,s,normalize){
  if(env.FRANKFURTER_ENABLED!=='1')throw fail(503,'Frankfurter no configurado')
  return fetch('frankfurter','https://api.frankfurter.dev/v2'+path,params,{},s,d=>({attribution:'Exchange rates: Frankfurter (frankfurter.dev)',...normalize(d)}))
 }
 async function crypto(path,params,s,normalize){
  if(env.COINGECKO_ENABLED!=='1'||!env.COINGECKO_API_KEY)throw fail(503,'CoinGecko no configurado')
  const pro=env.COINGECKO_PLAN==='pro'
  return fetch('coingecko',(pro?'https://pro-api.coingecko.com':'https://api.coingecko.com')+'/api/v3'+path,params,{[pro?'x-cg-pro-api-key':'x-cg-demo-api-key']:env.COINGECKO_API_KEY},s,d=>({attribution:'Data provided by CoinGecko',source:'https://www.coingecko.com/',...normalize(d)}))
 }
 return {
  animeSearch:(type,q,l,s)=>anilist('query($q:String!,$type:MediaType!,$limit:Int!){Page(page:1,perPage:$limit){media(search:$q,type:$type,isAdult:false){'+mediaFields+'}}}',{q,type,limit:l},s,d=>({items:arr(d.data?.Page?.media).filter(x=>!x.isAdult).map(media)})),
  animeDetail:(type,id,s)=>anilist('query($id:Int!,$type:MediaType!){Media(id:$id,type:$type,isAdult:false){'+mediaFields+'}}',{id,type},s,d=>d.data?.Media&&!d.data.Media.isAdult?{item:media(d.data.Media)}:{missing:true}),
  species:(id,s)=>poke('pokemon-species',id,s,d=>({id:d.id,name:d.name,generation:d.generation?.name,legendary:d.is_legendary===true,mythical:d.is_mythical===true,color:d.color?.name,habitat:d.habitat?.name||null,evolutionChainId:Number(d.evolution_chain?.url?.match(/\/evolution-chain\/(\d+)\/?$/)?.[1])||null,flavorText:str(arr(d.flavor_text_entries).find(x=>x.language?.name==='en')?.flavor_text?.replace(/\s+/g,' '),1000)})),
  ability:(id,s)=>poke('ability',id,s,d=>({id:d.id,name:d.name,generation:d.generation?.name,effects:effects(d),pokemon:arr(d.pokemon).slice(0,100).map(x=>({name:x.pokemon?.name,hidden:x.is_hidden===true}))})),
  move:(id,s)=>poke('move',id,s,d=>({id:d.id,name:d.name,type:d.type?.name,power:num(d.power),accuracy:num(d.accuracy),pp:num(d.pp),damageClass:d.damage_class?.name,effects:effects(d)})),
  type:(id,s)=>poke('type',id,s,d=>({id:d.id,name:d.name,damageRelations:Object.fromEntries(['double_damage_from','double_damage_to','half_damage_from','half_damage_to','no_damage_from','no_damage_to'].map(k=>[k,named(d.damage_relations?.[k])]))})),
  rates:(base,quote,day,s)=>fx('/rates',{base,quotes:quote.join(','),...(day?{date:day}:{})},s,d=>{if(!Array.isArray(d))throw new Error('Invalid rates');return {items:d.slice(0,20).map(rateRow)}}),
  convert:async(base,quote,value,s)=>{const rate=await fx('/rate/'+base.toLowerCase()+'/'+quote.toLowerCase(),{},s,d=>{const row=rateRow(d);if(row.rate===null||row.rate<=0)throw new Error('Invalid rate');return row});return {...rate,amount:value,converted:value*rate.rate}},
  prices:(ids,vs,s)=>crypto('/simple/price',{ids:ids.join(','),vs_currencies:vs.toLowerCase(),include_last_updated_at:true,include_24hr_change:true},s,d=>({currency:vs,items:ids.filter(id=>Object.hasOwn(d,id)).map(id=>({id,price:num(d[id]?.[vs.toLowerCase()]),change24h:num(d[id]?.[vs.toLowerCase()+'_24h_change']),updatedAt:num(d[id]?.last_updated_at)}))})),
  markets:(vs,l,s)=>crypto('/coins/markets',{vs_currency:vs.toLowerCase(),order:'market_cap_desc',per_page:l,page:1,sparkline:false},s,d=>{if(!Array.isArray(d))throw new Error('Invalid markets');return {currency:vs,items:d.slice(0,l).map(x=>({id:str(x.id),name:str(x.name),symbol:str(x.symbol),price:num(x.current_price),marketCap:num(x.market_cap),rank:num(x.market_cap_rank),change24h:num(x.price_change_percentage_24h),updatedAt:str(x.last_updated,50)}))}})
 }
}
module.exports={createPublicData,token,currency,coins,quotes,date,amount,queryText,integer}
