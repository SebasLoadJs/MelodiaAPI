const test=require('node:test')
const assert=require('node:assert/strict')
const {createOpenData,qid,doi,uuid}=require('../src/lib/openDataProviders')
const {approved}=require('../src/lib/commercialPolicy')
const {openapiDocument}=require('../src/lib/v1Contract')
const env={OPEN_DATA_ENABLED:'1',OPEN_DATA_CONTACT:'test@example.test'}
test('Wikidata uses fixed API and returns CC0 metadata',async()=>{
 const c=createOpenData({env,http:{get:async(url,opts)=>{
  assert.equal(url,'https://www.wikidata.org/w/api.php')
  assert.equal(opts.params.maxlag,5)
  assert.equal(opts.params.action,'wbsearchentities')
  return {data:{search:[{id:'Q42',label:'Example',description:'Test'}]}}
 }}})
 const result=await c.wikiSearch('example','en',10)
 assert.equal(result.license,'CC0-1.0');assert.equal(result.items[0].id,'Q42')
 assert.throws(()=>qid('../bad'),{statusCode:400})
})
test('Crossref metadata never includes abstracts or fulltext',async()=>{
 const c=createOpenData({env,http:{get:async(url,opts)=>{
  assert.equal(url,'https://api.crossref.org/works')
  assert.equal(opts.params.select.includes('abstract'),false)
  return {data:{message:{items:[{DOI:'10.1234/test',title:['Test'],abstract:'Excluded',link:[{URL:'https://example.test'}]}]}}}
 }}})
 const r=await c.papers('test',10)
 assert.equal(r.items[0].doi,'10.1234/test')
 assert.equal(r.items[0].abstract,undefined)
 assert.equal(r.items[0].link,undefined)
 assert.throws(()=>doi('10.1234/../bad'),{statusCode:400})
})
test('radio directory omits streams and copyrighted images',async()=>{
 const c=createOpenData({env,http:{get:async(url,opts)=>{
  assert.equal(url,'https://de1.api.radio-browser.info/json/stations/bycountrycodeexact/PY')
  assert.equal(opts.maxRedirects,0)
  return {data:[{stationuuid:'12345678-1234-1234-1234-123456789abc',name:'Radio',countrycode:'PY',url:'https://example.test/stream',favicon:'https://example.test/logo',homepage:'https://example.test/'}]}
 }}})
 const r=await c.radioCountry('PY',10)
 assert.equal(r.items[0].name,'Radio')
 assert.equal(r.items[0].url,undefined)
 assert.equal(r.items[0].favicon,undefined)
 assert.throws(()=>uuid('bad'),{statusCode:400})
})
test('open-data providers opt in and routes are documented',async()=>{
 const c=createOpenData({env:{}})
 await assert.rejects(c.papers('test',10),{statusCode:503})
 assert.equal(approved('/search/wikidata',{}),false)
 assert.equal(approved('/search/wikidata',env),true)
 const spec=openapiDocument('',{commercialOnly:true,env})
 for(const p of ['wikidata','wikidata-entity','scientific-works','doi','radio-stations','radio-country','radio-station'])assert.ok(spec.paths['/v1/search/'+p].get)
})
