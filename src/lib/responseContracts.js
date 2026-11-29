'use strict'
const string={type:'string'}
const nullable={type:['string','null']}
const integer={type:'integer',minimum:0}
const bool={type:'boolean'}
const arr=items=>({type:'array',items})
const obj=properties=>({type:'object',properties,required:Object.keys(properties)})
const text={type:'string',maxLength:8192}
const record=(schema,example,query={},bodyExample)=>({schema,example,query,bodyExample})
const sha256='2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824'
const contracts={
 '/tools/uuid':record({type:'string',format:'uuid'},'12345678-1234-4234-8234-123456789abc'),
 '/tools/base64':record(string,'aGVsbG8=',{text:{schema:text,required:true,example:'hello'},mode:{schema:{type:'string',enum:['encode','decode'],default:'encode'},required:false}}),
 '/tools/hash':record(obj({algorithm:string,hash:string}),{algorithm:'sha256',hash:sha256},{text:{schema:text,required:true,example:'hello'},algo:{schema:{type:'string',enum:['md5','sha1','sha224','sha256','sha384','sha512'],default:'sha256'},required:false}}),
 '/tools/slugify':record(obj({input:string,slug:string}),{input:'Hola mundo',slug:'hola-mundo'},{text:{schema:text,required:true,example:'Hola mundo'}}),
 '/tools/urlcodec':record(obj({mode:string,input:string,output:string}),{mode:'encode',input:'hello world',output:'hello%20world'},{text:{schema:text,required:true,example:'hello world'},mode:{schema:{type:'string',enum:['encode','decode'],default:'encode'},required:false}}),
 '/tools/text-stats':record(obj({characters:integer,bytes:integer,words:integer,lines:integer}),{characters:10,bytes:10,words:2,lines:1},{text:{schema:text,required:true,example:'hola mundo'}}),
 '/tools/json-format':record(obj({text:string}),{text:'{\n  "a": 1\n}'},{text:{schema:text,required:true,example:'{"a":1}'}}),
 '/tools/url-parse':record(obj({protocol:string,host:string,port:nullable,path:string,query:arr(arr(string)),fragment:string}),{protocol:'https:',host:'example.com',port:null,path:'/page',query:[['q','hello']],fragment:''},{url:{schema:{type:'string',format:'uri',maxLength:2048},required:true,example:'https://example.com/page?q=hello'}}),
 '/tools/random-token':record(obj({token:string,bits:{type:'integer',const:256}}),{token:'illustrative-not-a-secret',bits:256}),
 '/tools/color-contrast':record(obj({foreground:string,background:string,ratio:{type:'number',minimum:1,maximum:21},aaNormal:bool,aaLarge:bool,aaaNormal:bool}),{foreground:'#000000',background:'#FFFFFF',ratio:21,aaNormal:true,aaLarge:true,aaaNormal:true},{foreground:{schema:{type:'string',pattern:'^#?[0-9a-fA-F]{6}$'},required:true,example:'000000'},background:{schema:{type:'string',pattern:'^#?[0-9a-fA-F]{6}$'},required:true,example:'FFFFFF'}}),
 '/tools/html-metadata':record(obj(Object.fromEntries(['title','description','language','canonical','image','siteName','feed'].map(k=>[k,nullable]))),{title:'Example',description:null,language:null,canonical:null,image:null,siteName:null,feed:null},{},{html:'<title>Example</title>'}),
 '/tools/html-links':record(obj({items:arr(obj({url:string,text:nullable}))}),{items:[{url:'https://example.com/',text:'Example'}]},{},{html:'<a href="https://example.com/">Example</a>'}),
 '/tools/html-tables':record(obj({tables:arr(obj({rows:arr(arr(nullable))}))}),{tables:[{rows:[['Key','Value']]}]},{},{html:'<table><tr><th>Key</th><td>Value</td></tr></table>'}),
 '/tools/feed-parse':record(obj({format:{enum:['rss','atom']},title:nullable,items:arr(obj({title:nullable,url:nullable,published:nullable,id:nullable}))}),{format:'rss',title:'Example',items:[]},{},{xml:'<rss><channel><title>Example</title></channel></rss>'}),
 '/tools/txt2qr':{binary:'image/png',query:{text:{schema:{type:'string',maxLength:1000},required:true,example:'https://example.com/'}}}
}
function enrich(operation,path){
 const c=contracts[path]
 if(!c)return
 operation.parameters=(operation.parameters||[]).map(p=>c.query?.[p.name]?{...p,...c.query[p.name]}:p)
 operation['x-melodia'].schemaStatus='specific'
 if(c.binary){
  operation.responses[200]={description:'Generated PNG image',content:{[c.binary]:{schema:{type:'string',format:'binary'}}}}
  return
 }
 operation.responses[200]={description:'Successful response (example is illustrative)',content:{'application/json':{
  schema:{type:'object',required:['success','data','meta'],properties:{success:{const:true},data:c.schema,meta:{$ref:'#/components/schemas/ResponseMeta'}}},
  example:{success:true,data:c.example,meta:{requestId:'12345678-1234-4234-8234-123456789abc',creditsUsed:1}}
 }}}
 if(c.bodyExample&&operation.requestBody?.content?.['application/json'])operation.requestBody.content['application/json'].example=c.bodyExample
}
module.exports={contracts,enrich}
