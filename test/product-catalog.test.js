'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {publicProducts}=require('../src/lib/productCatalog')
const {publicCategories}=require('../src/api/api/catalog')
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
