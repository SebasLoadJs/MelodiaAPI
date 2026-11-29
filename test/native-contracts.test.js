'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {contracts}=require('../src/lib/nativeContracts')
const {openapiDocument}=require('../src/lib/v1Contract')
const {request}=require('../api-page/js/playground-request')
test('all sixteen native contracts describe real MIME and query limits',()=>{
 const spec=openapiDocument()
 assert.equal(Object.keys(contracts).length,16)
 for(const [path,c] of Object.entries(contracts)){
  const op=Object.values(spec.paths['/v1'+path])[0]
  assert.equal(op['x-melodia'].schemaStatus,'specific',path)
  assert.deepEqual(Object.keys(op.responses[200].content),c.mimes||['application/json'])
  assert.deepEqual(Object.keys(op.responses[415].content),['application/json'])
 }
 const transform=spec.paths['/v1/tools/image-transform'].post
 assert.equal(transform.parameters.find(p=>p.name==='width').schema.maximum,2048)
 assert.equal(transform.parameters.find(p=>p.name==='format').required,false)
 const op={...transform,path:'/v1/tools/image-transform',method:'POST'}
 assert.throws(()=>request(op,{width:'9999'},'',null,'https://example.test'),/rango/)
 assert.throws(()=>request(op,{format:'exe'},'',null,'https://example.test'),/permitido/)
})
