'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {contracts}=require('../src/lib/serviceContracts')
const {openapiDocument}=require('../src/lib/v1Contract')
const {catalog}=require('../src/lib/operationRegistry')
const manifest=require('../src/commercial-policy.json')
test('all 68 commercial candidates have operation-specific contracts, including optional services',()=>{
 const spec=openapiDocument('',{env:{}})
 const candidates=catalog.filter(r=>manifest.routes[r.legacyPath].class!=="hold")
 assert.equal(Object.keys(contracts).length,15)
 assert.equal(candidates.length,68)
 for(const r of candidates){
  const op=spec.paths[r.versionedPath][r.method.toLowerCase()]
  assert.equal(op['x-melodia'].schemaStatus,'specific',r.legacyPath)
 }
 for(const path of ['/ai/chat','/tools/remove-background','/tools/scrape-source'])assert.equal(openapiDocument('',{commercialOnly:true,env:{}}).paths['/v1'+path],undefined)
 assert.equal(spec.paths['/v1/api/catalog'].get.parameters[0].name,'category')
 assert.equal(spec.paths['/v1/tools/pdf-compress'].post.parameters[0].schema.default,2)
})
test('SDK uploads files without overriding multipart boundaries and supports free discovery filters',async()=>{
 const {MelodiaClient}=await import('../packages/sdk/index.js')
 let captured
 const api=new MelodiaClient({apiKey:'test',baseUrl:'https://example.test',fetch:async(url,opts)=>{
  captured={url,opts}
  if(opts.body instanceof FormData)return new Response(new Uint8Array([1,2]),{headers:{'content-type':'application/pdf'}})
  return new Response(JSON.stringify({success:true,data:{ok:true},meta:{}}),{headers:{'content-type':'application/json'}})
 }})
 await api.catalog({category:'tools'})
 assert.equal(captured.url.searchParams.get('category'),'tools')
 const output=await api.compressPdf(new Blob(['%PDF-']),{filename:'example.pdf',level:3})
 assert.ok(output instanceof ArrayBuffer)
 assert.equal(captured.url.pathname,'/v1/tools/pdf-compress')
 assert.equal(captured.url.searchParams.get('level'),'3')
 assert.equal(captured.opts.body.get('file').name,'example.pdf')
 assert.equal(captured.opts.headers['Content-Type'],undefined)
 await assert.rejects(api.officePdf(new Blob([new Uint8Array(8*1024*1024+1)])),/8 MiB/)
 await api.requestHistory({limit:5})
 assert.equal(captured.url.pathname,'/v1/usage/requests')
 assert.equal(captured.url.searchParams.get('limit'),'5')
})
