const test=require('node:test')
const assert=require('node:assert/strict')
const {createCatalog,country,videoId,channelId,playlistId,pageToken}=require('../src/lib/mediaCatalogProviders')
const register=require('../src/api/search/media-catalog')
const {openapiDocument}=require('../src/lib/v1Contract')
const env={ITUNES_ENABLED:'1',LRCLIB_ENABLED:'1',LRCLIB_CONTACT:'test@example.test',STEAM_ENABLED:'1',YOUTUBE_DATA_ENABLED:'1',YOUTUBE_DATA_API_KEY:'private'}
test('Apple metadata excludes promotional media and validates country',async()=>{
 const c=createCatalog({env,http:{get:async(url,opts)=>{
  assert.equal(url,'https://itunes.apple.com/search')
  assert.equal(opts.params.entity,'song')
  assert.equal(opts.params.country,'PY')
  assert.equal(opts.maxRedirects,0)
  return {data:{results:[{trackId:123,trackName:'Song',artistName:'Artist',previewUrl:'https://example.test/preview',artworkUrl100:'https://example.test/image',trackViewUrl:'https://music.apple.com/us/album/song/123'}]}}
 }}})
 const r=await c.songs('song','PY',10)
 assert.equal(r.items[0].id,123)
 assert.equal(r.items[0].previewUrl,undefined)
 assert.equal(r.items[0].artworkUrl100,undefined)
 assert.throws(()=>country('abc'),{statusCode:400})
})
test('lyrics catalog and detail work by default without keys and allow explicit opt-out',async()=>{
 let calls=0
 const http={get:async(url)=>{
  calls++
  if(url.includes('/api/get/'))return {data:{id:1,trackName:'Original test',syncedLyrics:'[00:00.00]test fixture'}}
  return {data:[{id:1,trackName:'Song',plainLyrics:'example',syncedLyrics:'[00:00.00]example'}]}
 }}
 const tick=(()=>{let t=0;return()=>t+=5000})()
 const c=createCatalog({env:{},now:tick,http})
 const r=await c.lyricSearch('song',10)
 assert.equal(r.items[0].hasSyncedLyrics,true)
 assert.equal(r.items[0].syncedLyrics,undefined)
 assert.equal((await c.lyricDetail(1)).item.syncedLyrics,'[00:00.00]test fixture')
 assert.equal(calls,2)
 const disabled=createCatalog({env:{ITUNES_ENABLED:'0',LRCLIB_ENABLED:'0',LRCLIB_LYRICS_AUTHORIZED:'0'},http})
 await assert.rejects(disabled.songs('song','US',10),{statusCode:503})
 await assert.rejects(disabled.lyricSearch('song',10),{statusCode:503})
 const noDetail=createCatalog({env:{LRCLIB_LYRICS_AUTHORIZED:'0'},http})
 await assert.rejects(noDetail.lyricDetail(1),{statusCode:503})
})
test('Steam accepts zero active players',async()=>{
 const c=createCatalog({env,http:{get:async(url,opts)=>{
  assert.match(url,/GetNumberOfCurrentPlayers/)
  assert.equal(opts.params.appid,730)
  return {data:{response:{result:1,player_count:0}}}
 }}})
 assert.equal((await c.steamPlayers(730)).players,0)
})
test('YouTube uses official API and retains large statistics as strings',async()=>{
 const c=createCatalog({env,http:{get:async(url,opts)=>{
  assert.equal(url,'https://www.googleapis.com/youtube/v3/videos')
  assert.equal(opts.params.key,'private')
  return {data:{items:[{id:'abcdefghijk',snippet:{title:'Video'},contentDetails:{duration:'PT5M'},statistics:{viewCount:'9007199254740999'}}]}}
 }}})
 const r=await c.video('abcdefghijk')
 assert.equal(r.item.views,'9007199254740999')
 assert.equal(r.item.duration,'PT5M')
 assert.equal(JSON.stringify(r).includes('private'),false)
 assert.throws(()=>videoId('invalid'),{statusCode:400})
 assert.throws(()=>channelId('invalid'),{statusCode:400})
 assert.throws(()=>playlistId('../invalid'),{statusCode:400})
 assert.throws(()=>pageToken('a/b'),{statusCode:400})
})
test('all new endpoints are documented and optional providers fail closed',async()=>{
 const c=createCatalog({env:{}})
 await assert.rejects(c.video('abcdefghijk'),{statusCode:503})
 const handlers={}
 register({get:(p,fn)=>{handlers[p]=fn}},c)
 assert.equal(Object.keys(handlers).length,11)
 for(const p of Object.keys(handlers))assert.ok(openapiDocument().paths['/v1'+p].get)
})
const upstream=status=>Object.assign(new Error('Request failed with status code '+status+' key=private'),{response:{status}})
const never=()=>{throw new Error('upstream must not be called')}
function routes(service){
 const handlers={}
 register({get:(p,fn)=>{handlers[p]=fn}},service)
 return async(path,query,abortSignal)=>{
  const res={code:200,headers:{},body:null,setHeader(k,v){this.headers[k]=v},status(n){this.code=n;return this},json(v){this.body=v;return this}}
  await handlers[path]({query,abortSignal},res)
  return res
 }
}
test('upstream 429 maps to 429 with Retry-After, never to an empty or missing result',async()=>{
 const c=createCatalog({env,http:{get:async()=>{throw upstream(429)}}})
 await assert.rejects(c.video('abcdefghijk'),{statusCode:429})
 const call=routes(createCatalog({env,http:{get:async()=>{throw upstream(429)}}}))
 const res=await call('/search/youtube-video',{id:'abcdefghijk'})
 assert.equal(res.code,429)
 assert.equal(res.headers['Retry-After'],'4')
 assert.equal(res.body.status,false)
 assert.equal(JSON.stringify(res.body).includes('private'),false)
})
test('upstream 5xx, network and malformed responses map to 502 and are not cached',async()=>{
 let mode='fail',calls=0
 const failures=[()=>{throw upstream(503)},()=>{throw Object.assign(new Error('socket hang up key=private'),{code:'ECONNRESET'})},()=>({data:{items:'nope'}})]
 for(const failure of failures){
  const c=createCatalog({env,http:{get:async()=>failure()}})
  await assert.rejects(c.playlistItems('PLabcdefghij',5),{statusCode:502})
 }
 const c=createCatalog({env,now:(()=>{let t=0;return()=>t+=5000})(),http:{get:async()=>{calls++;if(mode==='fail')throw upstream(503);return {data:{items:[{id:'abcdefghijk',snippet:{title:'Video'},contentDetails:{duration:'PT1M'},statistics:{}}]}}}}})
 await assert.rejects(c.video('abcdefghijk'),{statusCode:502})
 mode='ok'
 assert.equal((await c.video('abcdefghijk')).item.title,'Video')
 assert.equal(calls,2)
 const call=routes(createCatalog({env,http:{get:async()=>{throw upstream(503)}}}))
 const res=await call('/search/youtube-video',{id:'abcdefghijk'})
 assert.equal(res.code,502)
 assert.equal(JSON.stringify(res.body).includes('private'),false)
})
test('an empty official YouTube answer is 404 not found, distinct from provider failure',async()=>{
 const tick=(()=>{let t=0;return()=>t+=5000})()
 const c=createCatalog({env,now:tick,http:{get:async()=>({data:{items:[]}})}})
 for(const work of [()=>c.video('abcdefghijk'),()=>c.channel('UCabcdefghijklmnopqrstuv'),()=>c.playlist('PLabcdefghij')])await assert.rejects(work(),{statusCode:404})
 const c404=createCatalog({env,now:tick,http:{get:async()=>{throw upstream(404)}}})
 await assert.rejects(c404.video('abcdefghijk'),{statusCode:404})
 const ok=createCatalog({env,now:tick,http:{get:async()=>({data:{items:[],pageInfo:{totalResults:0}}})}})
 const page=await ok.playlistItems('PLabcdefghij',5)
 assert.deepEqual(page.items,[])
})
test('a pre-aborted caller cancels before any upstream request and the API key is not in the cache key path',async()=>{
 const controller=new AbortController();controller.abort(new Error('client closed'))
 const c=createCatalog({env,http:{get:never}})
 await assert.rejects(c.video('abcdefghijk',controller.signal),/client closed/)
 await assert.rejects(c.songs('song','US',5,controller.signal),/client closed/)
 const seen=[]
 const c2=createCatalog({env,http:{get:async(url,opts)=>{seen.push(opts.params.key);return {data:{items:[{id:'abcdefghijk',snippet:{title:'V'},contentDetails:{},statistics:{}}]}}}}})
 const a=await c2.video('abcdefghijk'),b=await c2.video('abcdefghijk')
 assert.equal(seen.length,1)
 assert.deepEqual(a,b)
 assert.equal(JSON.stringify(a).includes('private'),false)
})
