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
 '/tools/txt2qr':{binary:'image/png',query:{text:{schema:{type:'string',maxLength:1000},required:true,example:'https://example.com/'}}},
 '/search/youtube':record(arr(obj({videoId:string,title:string,channel:string,duration:string,seconds:integer,imageUrl:string,link:string,views:integer,ago:string})),[{videoId:'dQw4w9WgXcQ',title:'Example Video',channel:'Example Channel',duration:'3:33',seconds:213,imageUrl:'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',link:'https://www.youtube.com/watch?v=dQw4w9WgXcQ',views:1000,ago:'1 year ago'}],{q:{schema:text,required:true,example:'daft punk'}}),
 '/anime/animedao/search':record(arr(obj({title:nullable,link:nullable,image:nullable,status:nullable,type:nullable,synopsis:nullable,score:{type:['number','null']}})),[{title:'Naruto',link:'https://anilist.co/anime/20',image:'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx20.jpg',status:'FINISHED',type:'TV',synopsis:'Example synopsis',score:7.9}],{query:{schema:text,required:true,example:'naruto'}}),
 '/anime/manga':record(arr(obj({title:nullable,titleJapanese:nullable,chapters:{type:['integer','null']},volumes:{type:['integer','null']},type:nullable,status:nullable,score:{type:['number','null']},members:{type:['integer','null']},favorites:{type:['integer','null']},authors:arr(string),synopsis:nullable,background:nullable,url:nullable,image:nullable})),[{title:'One Piece',titleJapanese:'ONE PIECE',chapters:1100,volumes:108,type:'MANGA',status:'RELEASING',score:9.1,members:null,favorites:null,authors:['Eiichiro Oda'],synopsis:'Example synopsis',background:null,url:'https://anilist.co/manga/30013',image:null}],{q:{schema:text,required:true,example:'one piece'}}),
 '/anime/reaction':record(arr(obj({id:string,title:string,mp4:nullable,gif:string})),[{id:'purrbot-hug',title:'hug',mp4:null,gif:'https://cdn.purrbot.site/sfw/hug/gif/hug_001.gif'}],{type:{schema:text,required:true,example:'hug'}}),
 '/anime/waifu':record(obj({image:string}),{image:'https://safebooru.org/images/1/sample.jpg'}),
 '/search/tenor':record(arr(obj({id:string,title:string,mp4:nullable,gif:string})),[{id:'1',title:'anime hug',mp4:null,gif:'https://media.tenor.com/example.gif'}],{q:{schema:text,required:true,example:'anime hug'}}),
 '/search/booru':record(arr(obj({id:string,url:string,type:{enum:['image','gif','video']}})),[{id:'1',url:'https://safebooru.org/images/1/sample.jpg',type:'image'}],{q:{schema:text,required:true,example:'1girl'}}),
 '/search/pokemon':record(obj({id:integer,name:string,types:arr(string),abilities:arr(string),heightMeters:{type:'number'},weightKg:{type:'number'},description:string,image:nullable}),{id:25,name:'pikachu',types:['electric'],abilities:['static'],heightMeters:0.4,weightKg:6,description:'Mouse Pokémon',image:'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/25.png'},{q:{schema:text,required:true,example:'pikachu'}})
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
