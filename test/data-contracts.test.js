'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {contracts}=require('../src/lib/dataContracts')
const {openapiDocument}=require('../src/lib/v1Contract')
const {normalize}=require('../src/lib/localCatalog')
const {city,country,anime}=require('../src/lib/regionalCatalog')
// Deliberately small structural checker for the schema keywords used by these fixtures.
function check(s,v){
 if(s.oneOf){assert.equal(s.oneOf.filter(x=>{try{check(x,v);return true}catch{return false}}).length,1);return}
 if(Object.hasOwn(s,'const'))assert.equal(v,s.const)
 if(s.enum)assert.ok(s.enum.includes(v))
 if(s.type){const t=v===null?'null':Array.isArray(v)?'array':typeof v;assert.ok([s.type].flat().some(x=>x===t||(x==='integer'&&Number.isInteger(v))))}
 if(v==null)return
 if(s.type==='object'){
  for(const k of s.required||[])assert.ok(Object.hasOwn(v,k),k)
  for(const [k,x] of Object.entries(v)){if(s.properties?.[k])check(s.properties[k],x);else if(s.additionalProperties&&typeof s.additionalProperties==='object')check(s.additionalProperties,x);else assert.notEqual(s.additionalProperties,false)}
 }
 if(s.type==='array'){if(s.maxItems!==undefined)assert.ok(v.length<=s.maxItems);for(const x of v)check(s.items,x)}
}
test('22 data contracts correspond to the documented methods and bounded filters',()=>{
 const spec=openapiDocument()
 assert.equal(Object.keys(contracts).length,22)
 for(const [path,c] of Object.entries(contracts)){
  const op=spec.paths['/v1'+path].get
  assert.equal(op['x-melodia'].schemaStatus,'specific')
  assert.deepEqual(op.responses[200].content['application/json'].schema.properties.data,c.schema)
  if(c.example)check(c.schema,c.example)
  if(c.parameters.limit)assert.equal(c.parameters.limit.schema.maximum,25)
 }
})
test('schemas accept records emitted by real local normalizers',()=>{
 const m=normalize('musicbrainz-recording',{id:'12345678-1234-1234-1234-123456789abc',title:'Example'})[0]
 const w=normalize('wikidata',{id:'Q123',labels:{en:{value:'Example'}},claims:{P31:[{mainsnak:{datavalue:{value:{id:'Q1107'}}}}]}})[0]
 check(contracts['/search/local-tracks'].schema,{provider:'local-catalog',items:[m]})
 for(const item of [m,w])check(contracts['/search/local-entity'].schema,{provider:'local-catalog',item})
 const c=city(['123','Asunción','Asuncion','Asuncion','-25.3','-57.6','P','PPLC','PY','','01','','','','100000','','','America/Asuncion','2026-01-01'].join('\t'))[0]
 const n=country(['PY','PRY','600','PA','Paraguay','Asunción','406752','7000000','SA','.py','PYG','Guarani','595','','','es,gn','123','',''].join('\t'))[0]
 check(contracts['/search/local-city'].schema,{provider:'local-catalog',item:c})
 check(contracts['/search/local-country'].schema,{provider:'local-catalog',item:n})
 const a=anime({title:'Example',sources:['https://anilist.co/anime/123']})[0]
 check(contracts['/anime/offline-detail'].schema,{provider:'local-catalog',item:a,license:a.license,attribution:a.attribution,derivedDatabase:'https://example.test/index.sqlite'})
})
test('every typed SDK method maps to the expected versioned operation',async()=>{
 const {MelodiaClient}=await import('../packages/sdk/index.js')
 let captured
 const client=new MelodiaClient({apiKey:'test-only',baseUrl:'https://example.test',fetch:async(url,opts)=>{
  captured={url,opts}
  return new Response(JSON.stringify({success:true,data:{ok:true},meta:{}}),{headers:{'content-type':'application/json'}})
 }})
 for(const [name,path,first,other] of [["searchTracks","/search/local-tracks","q","limit"],["searchArtists","/search/local-artists","q","limit"],["searchAlbums","/search/local-albums","q","limit"],["searchLocalAnime","/anime/local-search","q","limit"],["searchLocalManga","/anime/local-manga","q","limit"],["searchFilms","/search/local-films","q","limit"],["searchSeries","/search/local-series","q","limit"],["searchBooks","/search/local-books","q","limit"],["getLocalEntity","/search/local-entity","kind","id"],["searchCities","/search/local-cities","q","limit"],["getCity","/search/local-city","id",""],["searchCountries","/search/local-countries","q","limit"],["getCountry","/search/local-country","id",""],["searchOfflineAnime","/anime/offline-search","q","limit"],["getOfflineAnime","/anime/offline-detail","id",""],["searchWikidata","/search/wikidata","q","limit,lang"],["getWikidata","/search/wikidata-entity","id","lang"],["searchScientificWorks","/search/scientific-works","q","limit"],["getDOI","/search/doi","id",""],["searchRadioStations","/search/radio-stations","q","limit"],["searchRadioCountry","/search/radio-country","country","limit"],["getRadioStation","/search/radio-station","id",""]]){
  if(name==='getLocalEntity')await client[name]('track','abc')
  else await client[name]('value',{limit:5,lang:'en'})
  assert.equal(captured.url.pathname,'/v1'+path)
  assert.equal(captured.url.searchParams.get(first),name==='getLocalEntity'?'track':'value')
  if(other.includes('limit'))assert.equal(captured.url.searchParams.get('limit'),'5')
  if(other.includes('lang'))assert.equal(captured.url.searchParams.get('lang'),'en')
 }
 await assert.rejects(client.get('/v1/../account'),/Untrusted/)
})
