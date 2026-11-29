const test=require('node:test')
const assert=require('node:assert/strict')
const {createPublicData,token,currency,coins,quotes,date,amount}=require('../src/lib/publicDataProviders')
const register=require('../src/api/search/public-data')
const {openapiDocument}=require('../src/lib/v1Contract')
const env={ANILIST_ENABLED:'1',POKEAPI_EXTRA_ENABLED:'1',FRANKFURTER_ENABLED:'1',COINGECKO_ENABLED:'1',COINGECKO_API_KEY:'private'}
test('AniList uses fixed GraphQL query and variables, not interpolated search',async()=>{
 let calls=0
 const c=createPublicData({env,now:()=>calls*2000,http:{post:async(url,body,opts)=>{
  calls++;assert.equal(url,'https://graphql.anilist.co')
  assert.equal(body.variables.q,'a"b');assert.equal(body.query.includes('a"b'),false)
  assert.equal(opts.maxRedirects,0)
  return {data:{data:{Page:{media:[{id:1,type:'ANIME',title:{english:'Title'}},{id:2,isAdult:true}]}}}}
 }}})
 const r=await c.animeSearch('ANIME','a"b',10)
 assert.equal(r.items.length,1);assert.equal(r.items[0].title.english,'Title')
 await c.animeSearch('ANIME','a"b',10);assert.equal(calls,2)
})
test('PokeAPI move returns normalized stats and text',async()=>{
 const c=createPublicData({env,http:{get:async(url)=>{assert.equal(url,'https://pokeapi.co/api/v2/move/tackle');return {data:{id:1,name:'tackle',power:40,type:{name:'normal'},effect_entries:[{language:{name:'en'},short_effect:'test'}]}}}}})
 assert.equal((await c.move('tackle')).item.power,40)
 assert.throws(()=>token('../bad'),{statusCode:400})
})
test('Frankfurter uses v2 reference rates and retains observation date',async()=>{
 const c=createPublicData({env,http:{get:async(url,opts)=>{
  assert.equal(url,'https://api.frankfurter.dev/v2/rates')
  assert.deepEqual(opts.params,{base:'USD',quotes:'PYG,EUR',date:'2025-01-03'})
  return {data:[{base:'USD',quote:'PYG',rate:7000,date:'2025-01-03'}]}
 }}})
 assert.equal((await c.rates('USD',['PYG','EUR'],'2025-01-03')).items[0].rate,7000)
 const pair=createPublicData({env,http:{get:async()=>({data:{base:'USD',quote:'EUR',rate:0.9,date:'2025-01-03'}})}})
 assert.equal((await pair.convert('USD','EUR',100)).converted,90)
 assert.equal((await pair.convert('USD','EUR',200)).converted,180)
 assert.throws(()=>date('2025-02-30'),{statusCode:400})
 assert.throws(()=>amount('1e100'),{statusCode:400})
 assert.equal(currency('pyg'),'PYG');assert.deepEqual(quotes('EUR,EUR,USD'),['EUR','USD'])
})
test('CoinGecko uses key header, returns prices without secret',async()=>{
 const c=createPublicData({env,http:{get:async(url,opts)=>{
  assert.equal(url,'https://api.coingecko.com/api/v3/simple/price')
  assert.equal(opts.headers['x-cg-demo-api-key'],'private')
  assert.equal(opts.params.ids,'bitcoin')
  return {data:{bitcoin:{usd:100,usd_24h_change:2,last_updated_at:123}}}
 }}})
 const r=await c.prices(['bitcoin'],'USD')
 assert.equal(r.items[0].price,100);assert.equal(JSON.stringify(r).includes('private'),false)
 assert.throws(()=>coins('a,../bad'),{statusCode:400})
})
test('providers are optional; new routes documented and validated',async()=>{
 const c=createPublicData({env:{}})
 await assert.rejects(c.rates('USD',['EUR']),{statusCode:503})
 await assert.rejects(c.animeSearch('ANIME','x',10),{statusCode:503})
 const handlers={}
 register({get:(p,fn)=>{handlers[p]=fn}},c)
 assert.equal(Object.keys(handlers).length,12)
 const spec=openapiDocument()
 for(const p of Object.keys(handlers))assert.ok(spec.paths['/v1'+p].get)
})
