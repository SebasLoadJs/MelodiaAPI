'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {normalizeError}=require('../src/lib/apiErrors')
const {contractMiddleware}=require('../src/lib/v1Contract')
test('errors preserve old code, expose actionable reason, and avoid upstream leakage',()=>{
 const e=normalizeError(429,{errorCode:'CREDIT_LIMIT_REACHED',error:'Quota mensual excedida'},'15')
 assert.equal(e.code,'HTTP_429');assert.equal(e.reason,'CREDIT_LIMIT_REACHED');assert.equal(e.retryable,false);assert.equal(e.retryAfterSeconds,undefined)
 assert.equal(normalizeError(429,{},'3').retryAfterSeconds,3)
 assert.equal(normalizeError(503,{errorCode:'ENDPOINT_UNAVAILABLE',error:'secret upstream'}).retryable,false)
 assert.equal(normalizeError(503,{error:'secret upstream'}).message.includes('secret'),false)
 assert.equal(normalizeError(400,{param:'q'}).param,'q')
 assert.equal(normalizeError(400,{errorCode:'API_KEY_REQUIRED'}).reason,'INVALID_PARAMETER')
})
function responseFixture(req){
 const headers=new Map()
 const res={statusCode:200,setHeader:(k,v)=>headers.set(k,v),getHeader:k=>headers.get(k),status(n){this.statusCode=n;return this},json(d){this.body=d;return this},writeHead(){}}
 contractMiddleware(req,res,()=>{})
 return {res,headers}
}
test('metadata cannot forge request ID or credits; deferred work reports zero',()=>{
 const req={path:'/v1/tools/uuid',url:'/v1/tools/uuid',headers:{},apiAuth:{credits:4},deferUsageSettlement:true}
 const {res,headers}=responseFixture(req)
 res.json({status:true,result:'x',meta:{requestId:'fake',creditsUsed:99,custom:'ok'}});res.writeHead(200)
 assert.equal(res.body.meta.requestId,req.v1RequestId)
 assert.equal(res.body.meta.creditsUsed,0);assert.equal(headers.get('X-Credits-Used'),'0')
 assert.equal(res.body.meta.custom,'ok')
})
test('legacy 200 failure maps to 502 and no charge on versioned API',()=>{
 const req={path:'/v1/tools/uuid',url:'/v1/tools/uuid',headers:{},apiAuth:{credits:2}}
 const {res,headers}=responseFixture(req)
 res.json({status:false,error:'upstream secret'});res.writeHead(res.statusCode)
 assert.equal(res.statusCode,502);assert.equal(res.body.success,false);assert.equal(res.body.error.reason,'PROVIDER_UNAVAILABLE')
 assert.equal(res.body.meta.creditsUsed,0);assert.equal(headers.get('X-Credits-Used'),'0')
})
test('SDK exposes the specific error reason without breaking old code',async()=>{
 const {MelodiaClient,MelodiaError}=await import('../packages/sdk/index.js')
 const client=new MelodiaClient({apiKey:'test',fetch:async(url,opts)=>{
  assert.equal(opts.redirect,'error')
  return new Response(JSON.stringify({success:false,error:{code:'HTTP_429',reason:'CREDIT_LIMIT_REACHED',message:'Quota',hint:'Check plan',retryable:false},meta:{requestId:'test'}}),{status:429,headers:{'content-type':'application/json'}})
 }})
 await assert.rejects(client.get('/v1/tools/uuid'),e=>e instanceof MelodiaError&&e.code==='HTTP_429'&&e.reason==='CREDIT_LIMIT_REACHED'&&e.retryable===false)
})
