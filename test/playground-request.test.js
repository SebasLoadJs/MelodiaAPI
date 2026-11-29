const test=require('node:test')
const assert=require('node:assert/strict')
const {request,curl,sample}=require('../api-page/js/playground-request')
const origin='https://example.test'
test('GET query optional and secret fields filtered',()=>{
 const op={path:'/v1/tools/uuid',method:'GET',parameters:[{name:'q',in:'query',required:true},{name:'limit',in:'query'},{name:'apiKey',in:'query'}]}
 assert.throws(()=>request(op,{},'',null,origin),/Completa/)
 const req=request(op,{q:'hello world',apiKey:'secret'},'',null,origin)
 assert.equal(new URL(req.url).searchParams.get('q'),'hello world')
 assert.equal(new URL(req.url).searchParams.has('apiKey'),false)
 assert.equal(new URL(req.url).searchParams.has('limit'),false)
 assert.equal(req.body,undefined)
 assert.match(curl(req),/\$MELODIA_API_KEY/)
})
test('JSON and multipart bodies follow operation method',()=>{
 const op={path:'/v1/tools/html-metadata',method:'POST',requestBody:{content:{'application/json':{schema:{required:['html']}}}}}
 assert.throws(()=>request(op,{},'{}',null,origin),/html/)
 const req=request(op,{},'{"html":"<p>test</p>"}',null,origin)
 assert.equal(req.method,'POST')
 assert.equal(req.headers['Content-Type'],'application/json')
 assert.equal(JSON.parse(req.body).html,'<p>test</p>')
 const upload={path:'/v1/tools/image-info',method:'POST',requestBody:{content:{'multipart/form-data':{}}}}
 const file=new File(['test'],'example.png')
 const multi=request(upload,{},'',file,origin)
 assert.ok(multi.body instanceof FormData);assert.equal(multi.headers['Content-Type'],undefined)
 assert.match(curl(multi),/file=@\/path\/to\/file/)
 assert.throws(()=>request({...op,path:'//evil.test/v1/x'}, {}, '{}',null,origin))
 assert.deepEqual(sample({type:'object',required:['text'],properties:{text:{type:'string'}}}),{text:''})
})
