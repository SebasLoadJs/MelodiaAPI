'use strict'
const {contracts:local}=require('./responseContracts')
const str={type:'string'},integer={type:'integer',minimum:0},bool={type:'boolean'},num={type:'number'}
const obj=properties=>({type:'object',required:Object.keys(properties),properties})
const arr=items=>({type:'array',items})
const constant=value=>({const:value})
const nullable=schema=>({anyOf:[schema,{type:'null'}]})
const optional=(schema,description)=>({schema,required:false,description})
const mime=type=>({mime:type})
const translation={provider:constant('libretranslate')}
const language={type:'string',pattern:'^[a-z]{2,3}(?:-[A-Za-z]{2,8})?$'}
const query={type:'string',minLength:1}
const category=obj({id:str,name:str,endpoints:integer})
const verification=obj({kind:constant('not-probed'),checkedAt:{type:'null'}})
const parameter=obj({name:str,in:constant('query'),required:bool,schema:{type:'object'}})
const operation=obj({
 name:str,description:str,path:str,status:str,params:{type:'object'},operationId:str,productId:str,method:{enum:['GET','POST']},versionedPath:str,scope:str,credits:integer,availability:constant('configured'),health:constant('unknown'),verification,parameters:arr(parameter),requestBody:nullable({type:'object'}),responseTypes:arr(str),schemaStatus:{enum:['specific','generic']},responseExample:nullable({type:'object'})
})
const product=obj({id:str,name:str,description:str,icon:str,operations:arr(str),credits:obj({min:integer,max:integer}),endpoints:integer})
const contracts={
 '/ai/models':{schema:arr(obj({id:str,capability:{enum:['chat','embeddings','transcribe']}}))},
 '/ai/chat':{schema:obj({model:str,text:str}),bodyExample:{messages:[{role:'user',content:'Hello'}],maxTokens:128}},
 '/ai/embeddings':{schema:obj({model:str,dimensions:{type:'integer',minimum:1,maximum:8192},embedding:{...arr(num),minItems:1,maxItems:8192}}),bodyExample:{text:'Example'}},
 '/ai/transcribe':{schema:obj({model:str,text:str}),query:{model:optional(str,'Modelo habilitado por el operador'),language:optional({type:'string',pattern:'^[a-z]{2}$'},'Idioma ISO de dos letras')}},
 '/tools/translate':{schema:obj({...translation,text:str,detectedLanguage:nullable(obj({language:str,confidence:num}))}),bodyExample:{text:'Hello',source:'en',target:'es'}},
 '/tools/detect-language':{schema:obj({...translation,languages:arr(obj({language:str,confidence:num}))}),bodyExample:{text:'Hello'}},
 '/tools/languages':{schema:obj({...translation,items:arr(obj({code:str,name:str,targets:arr(str)}))})},
 '/tools/remove-background':mime('image/png'),
 '/tools/office-pdf':mime('application/pdf'),
 '/tools/pdf-compress':{...mime('application/pdf'),query:{level:optional({type:'integer',enum:[1,2,3],default:2},'Nivel de compresión')}},
 '/tools/pdf-text':{schema:obj({text:str})},
 '/tools/scrape-source':{schema:obj({source:str,url:str,attribution:str,data:{oneOf:['/tools/html-metadata','/tools/html-links','/tools/feed-parse'].map(p=>local[p].schema)}}),query:{id:{schema:{type:'string',pattern:'^[a-z0-9-]{1,40}$'},required:true,description:'Identificador de fuente aprobada por el operador'}}},
 '/api/categories':{schema:arr(category)},
 '/api/catalog':{schema:obj({name:str,version:str,endpoints:integer,products:arr(product),categories:arr(obj({id:str,name:str,items:arr(operation)}))}),query:{category:optional({type:'string',maxLength:80},'Filtrar por identificador de categoría')}},
 // Legacy status telemetry includes variable provider/group maps; no per-endpoint health claim.
 '/api/status':{schema:obj({status:str,totalrequest:str,totalfitur:str,runtime:str,domain:str,baseUrl:str,load:nullable({type:'object'}),resources:{type:'object',properties:{runtime:{type:'object'},database:{type:'object'},ytdlp:{type:'object'},media:{type:'object'},providers:{type:'object'},memoryMb:obj({rss:integer,heapUsed:integer})}}})}
}
function enrichService(operation,path){
 const c=contracts[path]
 if(!c)return
 if(c.query)operation.parameters=Object.entries(c.query).map(([name,param])=>({name,in:'query',...param}))
 if(c.bodyExample)operation.requestBody.content['application/json'].example=c.bodyExample
 if(path==='/tools/translate'){
  const props=operation.requestBody.content['application/json'].schema.properties
  props.source={anyOf:[language,constant('auto')],default:'auto'}
  props.target=language
 }
 if(path==='/ai/chat')operation.requestBody.content['application/json'].schema.description='Hasta 24 mensajes, 24000 caracteres en total, al menos un mensaje de usuario.'
 operation['x-melodia'].schemaStatus='specific'
 if(c.mime)operation.responses[200]={description:'Archivo generado',content:{[c.mime]:{schema:{type:'string',format:'binary'}}}}
 else operation.responses[200]={description:'Respuesta JSON; disponibilidad sujeta a configuración',content:{'application/json':{schema:obj({success:constant(true),data:c.schema,meta:{$ref:'#/components/schemas/ResponseMeta'}})}}}
}
module.exports={contracts,enrichService}
