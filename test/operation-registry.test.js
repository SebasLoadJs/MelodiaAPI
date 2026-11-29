'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {catalog,describe,queryParameters,readCreditWeights}=require('../src/lib/operationRegistry')
const {openapiDocument}=require('../src/lib/v1Contract')
const {publicCategories}=require('../src/api/api/catalog')
test('each catalog operation uses its implemented HTTP method and a unique operation ID',()=>{
 const root=path.join(__dirname,'../src/api')
 const routes=new Set()
 for(const category of fs.readdirSync(root)){
  const dir=path.join(root,category)
  if(!fs.statSync(dir).isDirectory())continue
  for(const file of fs.readdirSync(dir).filter(n=>n.endsWith('.js'))){
   for(const m of fs.readFileSync(path.join(dir,file),'utf8').matchAll(/app\.(get|post|put|patch|delete)\(\s*['"]([^'"]+)/g))routes.add(m[1].toUpperCase()+' '+m[2])
  }
 }
 const ids=new Set()
 const spec=openapiDocument('',{env:{}})
 for(const r of catalog){
  assert.ok(routes.has(r.method+' '+r.legacyPath),r.method+' '+r.legacyPath)
  assert.ok(!ids.has(r.operationId),r.operationId);ids.add(r.operationId)
  const op=spec.paths[r.versionedPath][r.method.toLowerCase()]
  assert.equal(op.operationId,r.operationId)
  assert.equal(op['x-melodia'].method,r.method)
  if(r.method==='POST')assert.ok(op.requestBody,r.legacyPath)
 }
})
test('catalog, OpenAPI and billing weights agree without inventing health',()=>{
 const env={API_CREDIT_WEIGHTS:'{"/tools/uuid":4}'}
 const items=publicCategories(env).flatMap(c=>c.items)
 const uuid=items.find(i=>i.versionedPath==='/v1/tools/uuid')
 assert.equal(uuid.credits,4)
 assert.equal(uuid.scope,'tools')
 assert.equal(uuid.availability,'configured')
 assert.equal(uuid.health,'unknown')
 assert.equal(uuid.verification.checkedAt,null)
 assert.ok(!items.some(i=>i.versionedPath==='/v1/search/movie'))
 const spec=openapiDocument('',{commercialOnly:true,env})
 assert.equal(spec.paths[uuid.versionedPath].get['x-melodia'].credits,uuid.credits)
 const html=items.find(i=>i.versionedPath==='/v1/tools/html-metadata')
 assert.equal(html.method,'POST')
 assert.ok(html.requestBody.content['application/json'])
 assert.equal(spec.paths['/v1/tools/qr'].get['x-melodia'].versionedPath,'/v1/tools/qr')
 assert.throws(()=>readCreditWeights({API_CREDIT_WEIGHTS:'{"a":0}'}))
 assert.deepEqual(queryParameters({path:'/tools/x?apikey=&apiKey=&media_token=&q=',params:{q:'Query'}}).map(p=>p.name),['q'])
})
