const test=require('node:test')
const assert=require('node:assert/strict')
const {createUtilities,source}=require('../src/lib/documentMediaServices')
const {openapiDocument}=require('../src/lib/v1Contract')
const env={STIRLING_PDF_ENABLED:'1',STIRLING_PDF_BASE_URL:'http://pdf:8080',STIRLING_PDF_API_KEY:'private',ACOUSTID_ENABLED:'1',ACOUSTID_CLIENT_KEY:'test',COBALT_ENABLED:'1',COBALT_BASE_URL:'http://cobalt:9000',COBALT_API_KEY:'private'}
test('PDF adapter uses fixed multipart routes and validates output',async()=>{
  const client=createUtilities({env,http:{post:async(url,form,opts)=>{
    assert.equal(opts.maxRedirects,0)
    assert.equal(opts.headers['X-API-KEY'],'private')
    assert.match(form.getBuffer().toString(),/fileInput/)
    if(url.endsWith('/compress-pdf')){
      assert.match(form.getBuffer().toString(),/optimizeLevel/)
      return {data:Buffer.from('%PDF-1.7')}
    }
    assert.equal(url,'http://pdf:8080/api/v1/convert/pdf/text')
    return {data:Buffer.from('hello'),headers:{'content-type':'text/plain'}}
  }}})
  const b=Buffer.from('%PDF-1.7')
  assert.equal((await client.pdf('compress',b,'2')).mime,'application/pdf')
  assert.equal((await client.pdf('text',b)).text,'hello')
  await assert.rejects(client.pdf('compress',b,'10'),{statusCode:400})
  await assert.rejects(client.pdf('compress',Buffer.from('bad')),{statusCode:415})
})
test('AcoustID lookup submits duration and fingerprint and sorts matches',async()=>{
  const client=createUtilities({env,http:{post:async(url,form)=>{
    assert.equal(url,'https://api.acoustid.org/v2/lookup')
    const p=new URLSearchParams(form)
    assert.equal(p.get('duration'),'180')
    assert.equal(p.get('meta'),'recordings')
    return {data:{status:'ok',results:[{id:'a',score:0.5},{id:'b',score:0.9,recordings:[{id:'r',title:'Song',artists:[{name:'Artist'}]}]}]}}
  }}})
  const result=await client.identify({fingerprint:'ABCDEFGHIJK',duration:180})
  assert.equal(result.matches[0].recordings[0].title,'Song')
  await assert.rejects(client.identify({fingerprint:'x',duration:180}),{statusCode:400})
})
test('Cobalt accepts supported source hosts but never fetches returned links',async()=>{
  let calls=0
  const client=createUtilities({env,http:{post:async(url,body,opts)=>{
    calls++
    assert.equal(url,'http://cobalt:9000/')
    assert.equal(opts.headers.Authorization,'Api-Key private')
    assert.equal(body.downloadMode,'audio')
    return {data:{status:'tunnel',url:'https://cobalt.example.test/tunnel',filename:'song.mp3'}}
  }}})
  const result=await client.resolveMedia({url:'https://youtu.be/example',mode:'audio'})
  assert.equal(result.status,'tunnel')
  assert.equal(calls,1)
  for(const url of ['http://youtube.com/watch','https://youtube.com.evil.test/','https://127.0.0.1/','https://user@youtube.com/']) assert.throws(()=>source(url),{statusCode:400})
})
test('services are disabled by default and all routes documented as POST',async()=>{
  const client=createUtilities({env:{}})
  await assert.rejects(client.identify({}),{statusCode:503})
  await assert.rejects(client.resolveMedia({}),{statusCode:503})
  const spec=openapiDocument()
  for(const path of ['/tools/pdf-compress','/tools/pdf-text','/search/music-identify','/download/media-resolve']){
    assert.ok(spec.paths['/v1'+path].post.requestBody)
    assert.equal(spec.paths['/v1'+path].get,undefined)
  }
})
