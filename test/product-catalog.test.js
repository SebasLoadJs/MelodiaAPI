'use strict'
const fs=require('node:fs')
const path=require('node:path')
const test=require('node:test')
const assert=require('node:assert/strict')
const {publicProducts}=require('../src/lib/productCatalog')
const {publicCategories}=require('../src/api/api/catalog')
const {openapiDocument}=require('../src/lib/v1Contract')
const snippets=require('../api-page/js/playground-request')
test('each configured operation belongs to exactly one product, no held operations leak',()=>{
 const categories=publicCategories({})
 const products=publicProducts(categories)
 const expected=categories.flatMap(c=>c.items.map(i=>i.operationId))
 const actual=products.flatMap(p=>p.operations)
 assert.deepEqual([...actual].sort(),[...expected].sort())
 assert.equal(new Set(actual).size,actual.length)
 assert.ok(products.some(p=>p.id==='api'&&p.credits.min===0&&p.credits.max===0))
 assert.ok(!actual.includes('search_movie'))
})
test('language snippets preserve JSON and use placeholders instead of actual API keys',()=>{
 const req=snippets.request({path:'/v1/tools/html-metadata',method:'POST',requestBody:{content:{'application/json':{schema:{required:['html']}}}}},{},JSON.stringify({html:'<title>Test quote </title>'}),null,'https://example.test')
 for(const language of ['curl','node','python']){
  const result=snippets[language](req)
  assert.match(result,/MELODIA_API_KEY/)
  assert.match(result,/POST/)
  assert.match(result,/html-metadata/)
 }
 assert.match(snippets.node(req),/redirect: "error"/)
 assert.match(snippets.python(req),/allow_redirects=False/)
})
test('every default-approved operation has OpenAPI and SDK coverage and SDK docs use placeholders',()=>{
 const categories=publicCategories({})
 const sdk=fs.readFileSync(path.join(__dirname,'..','packages','sdk','index.js'),'utf8')
 const dts=fs.readFileSync(path.join(__dirname,'..','packages','sdk','index.d.ts'),'utf8')
 const readme=fs.readFileSync(path.join(__dirname,'..','packages','sdk','README.md'),'utf8')
 const spec=openapiDocument()
 const sdkPaths=new Set([...sdk.matchAll(/'(\/v1\/[^']*)'/g)].map(m=>m[1]))
 for(const category of categories)for(const item of category.items){
  assert.ok(spec.paths[item.versionedPath],'Missing OpenAPI path: '+item.versionedPath)
  const expectedPath=item.versionedPath==='/v1/tools/txt2qr'?'/v1/tools/txt2qr':item.versionedPath
  assert.ok(sdkPaths.has(expectedPath),'Missing SDK path: '+expectedPath)
 }
 assert.match(dts,/searchOfflineAnime\(/)
 assert.match(dts,/searchTracks\(/)
 assert.match(readme,/MELODIA_API_KEY/)
 assert.ok(!/sk_live_|ghp_|gho_|AIza[0-9A-Za-z_-]{20}/.test(readme))
})
