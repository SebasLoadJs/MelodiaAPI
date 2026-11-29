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
test('lyrics catalog returns flags only and text needs separate authorization',async()=>{
 let calls=0
 const http={get:async()=>{calls++;return {data:[{id:1,trackName:'Song',plainLyrics:'example',syncedLyrics:'[00:00.00]example'}]}}}
 const c=createCatalog({env,http})
 const r=await c.lyricSearch('song',10)
 assert.equal(r.items[0].hasSyncedLyrics,true)
 assert.equal(r.items[0].syncedLyrics,undefined)
 await assert.rejects(c.lyricDetail(1),{statusCode:503})
 assert.equal(calls,1)
 const authorized=createCatalog({env:{...env,LRCLIB_LYRICS_AUTHORIZED:'1'},http:{get:async()=>({data:{id:1,trackName:'Original test',syncedLyrics:'[00:00.00]test fixture'}})}})
 assert.equal((await authorized.lyricDetail(1)).item.syncedLyrics,'[00:00.00]test fixture')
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
