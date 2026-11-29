'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {contracts}=require('../src/lib/responseContracts')
const {openapiDocument}=require('../src/lib/v1Contract')
const {publicCategories}=require('../src/api/api/catalog')
test('specific schema and example exist for every local utility; discovery is public and free',()=>{
 const spec=openapiDocument('',{commercialOnly:true,env:{API_CREDIT_WEIGHTS:'{"/api/catalog":5}'}})
 for(const [path,c] of Object.entries(contracts)){
  const operation=Object.values(spec.paths['/v1'+path])[0]
  assert.equal(operation['x-melodia'].schemaStatus,'specific')
  if(c.binary)assert.ok(operation.responses[200].content[c.binary])
  else assert.deepEqual(operation.responses[200].content['application/json'].example.data,c.example)
 }
 for(const p of ['/api/catalog','/api/categories','/api/status']){
  const op=spec.paths['/v1'+p].get
  assert.equal(op['x-melodia'].credits,0)
  assert.deepEqual(op.security,[])
 }
 const item=publicCategories({}).flatMap(c=>c.items).find(i=>i.versionedPath==='/v1/tools/html-metadata')
 assert.equal(item.schemaStatus,'specific');assert.equal(item.responseExample.data.title,'Example')
})
test('real handler fixtures match examples for deterministic local parsers',()=>{
 const {metadata,links,tables,feed}=require('../src/lib/scraperEngine')
 for(const [path,fn] of [['/tools/html-metadata',metadata],['/tools/html-links',links],['/tools/html-tables',tables],['/tools/feed-parse',feed]]){
  const c=contracts[path];assert.deepEqual(fn(c.bodyExample),c.example)
 }
})
