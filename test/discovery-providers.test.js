const test=require('node:test')
const assert=require('node:assert/strict')
const {createDiscovery,isbn,workId}=require('../src/lib/discoveryProviders')
const register=require('../src/api/search/discovery')
const {openapiDocument}=require('../src/lib/v1Contract')
const env={TMDB_ENABLED:'1',TMDB_READ_TOKEN:'secret',TVMAZE_ENABLED:'1',RAWG_ENABLED:'1',RAWG_API_KEY:'secret',OPENLIBRARY_ENABLED:'1',OPENLIBRARY_CONTACT:'test@example.test'}
test('TMDB search filters adult records and respects cached limits',async()=>{
  let calls=0
  const client=createDiscovery({env,http:{get:async(url,opts)=>{
    calls++
    assert.equal(url,'https://api.themoviedb.org/3/search/movie')
    assert.equal(opts.headers.Authorization,'Bearer secret')
    assert.equal(opts.params.include_adult,false)
    assert.equal(opts.maxRedirects,0)
    return {data:{results:[{id:1,title:'Film',poster_path:'/poster.jpg'},{id:2,title:'Other'},{id:3,adult:true,title:'Excluded'}]}}
  }}})
  assert.equal((await client.movies('film',1)).items.length,1)
  const result=await client.movies('film',10)
  assert.equal(result.items.length,2)
  assert.equal(result.items[0].poster,'https://image.tmdb.org/t/p/w500/poster.jpg')
  assert.equal(calls,1)
})
test('TVmaze returns attribution and plain summaries',async()=>{
  const client=createDiscovery({env,http:{get:async(url)=>{assert.equal(url,'https://api.tvmaze.com/search/shows');return {data:[{show:{id:1,name:'Series',summary:'<p>Hello <b>world</b></p>',url:'https://www.tvmaze.com/shows/1'}}]}}}})
  const r=await client.shows('series',10)
  assert.equal(r.items[0].summary,'Hello world')
  assert.match(r.attribution,/CC BY-SA/)
})
test('RAWG normalizes games without exposing credentials',async()=>{
  const client=createDiscovery({env,http:{get:async(url,opts)=>{
    assert.equal(url,'https://api.rawg.io/api/games')
    assert.equal(opts.params.key,'secret')
    return {data:{count:1,results:[{id:10,name:'Game',slug:'game',platforms:[{platform:{name:'PC'}}]}]}}
  }}})
  const r=await client.games('game',10)
  assert.equal(r.items[0].platforms[0],'PC')
  assert.equal(JSON.stringify(r).includes('secret'),false)
})
test('Open Library supports search and checks ISBN checksums',async()=>{
  const client=createDiscovery({env,http:{get:async(url,opts)=>{
    assert.equal(url,'https://openlibrary.org/search.json')
    assert.equal(opts.params.title,'book')
    assert.match(opts.headers['User-Agent'],/test@example.test/)
    return {data:{numFound:1,docs:[{key:'/works/OL123W',title:'Book',author_name:['Author']}]}}
  }}})
  assert.equal((await client.books('book',10)).items[0].id,'OL123W')
  assert.equal(isbn('978-0-14-032872-1'),'9780140328721')
  assert.equal(isbn('0-306-40615-2'),'0306406152')
  assert.throws(()=>isbn('9780140328722'),{statusCode:400})
  assert.throws(()=>workId('../bad'),{statusCode:400})
})
test('missing or disabled providers fail closed; all routes documented',async()=>{
  const service=createDiscovery({env:{}})
  await assert.rejects(service.movies('x',10),{statusCode:503})
  const handlers={}
  register({get:(path,fn)=>{handlers[path]=fn}},service)
  assert.equal(Object.keys(handlers).length,10)
  for(const route of Object.keys(handlers))assert.ok(openapiDocument().paths['/v1'+route].get)
  let code
  const res={status:n=>{code=n;return res},json:x=>x}
  await handlers['/search/game']({query:{id:'bad'}},res)
  assert.equal(code,400)
})
