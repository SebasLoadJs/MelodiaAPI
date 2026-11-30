'use strict'
// Contracts reviewed against mediaProcessing, advancedMedia, localDocuments and localCreative.
const string={type:'string'},nullable={type:['string','null']},integer={type:'integer',minimum:0},number={type:['number','null']},bool={type:'boolean'}
const obj=properties=>({type:'object',properties,required:Object.keys(properties)})
const arr=items=>({type:'array',items})
const opt=(schema,description)=>({required:false,schema,description})
const choice=(values,d,description)=>opt({type:'string',enum:values,default:d},description)
const int=(min,max,d,description)=>opt({type:'integer',minimum:min,maximum:max,default:d},description)
const dimensions={width:int(1,2048,1024,'Ancho máximo en píxeles'),height:int(1,2048,1024,'Alto máximo en píxeles')}
const imageOutput=['image/png','image/jpeg']
const binary=(mimes,query={},bodyExample)=>({mimes,query,bodyExample})
const json=(schema,query={},example)=>({schema,query,example})
const contracts={
 '/imagecreator/brat-animated':binary(['image/webp'],{text:{required:true,schema:{type:'string',minLength:3,maxLength:120},description:'Texto de 2 a 12 palabras, máximo 120 caracteres',example:'hola mundo melodia'}}),
 '/imagecreator/sticker-animated':binary(['image/webp'],{fit:choice(['contain','cover'],'contain','Mantener proporción con transparencia o recortar al cuadrado')}),
 '/imagecreator/brat':binary(['image/png'],{text:{required:true,schema:{type:'string',minLength:1,maxLength:120},description:'Texto de 1 a 120 caracteres',example:'hola mundo'}}),
 '/imagecreator/sticker':binary(['image/webp'],{fit:choice(['contain','cover'],'contain','Mantener proporción con transparencia o recortar al cuadrado')}),
 '/tools/image-convert':binary(imageOutput,{...dimensions,format:choice(['png','jpg'],'png','Formato de salida')}),
 '/tools/audio-convert':binary(['audio/mpeg','audio/wav'],{format:choice(['mp3','wav'],'mp3','Formato de salida'),start:int(0,600,0,'Inicio en segundos'),duration:int(1,60,60,'Duración máxima en segundos')}),
 '/tools/video-thumbnail':binary(imageOutput,{...dimensions,format:choice(['png','jpg'],'png','Formato de salida'),at:int(0,600,0,'Posición en segundos')}),
 '/tools/image-info':json(obj({format:string,width:integer,height:integer,channels:integer,hasAlpha:bool,orientation:{type:['integer','null']},bytes:integer})),
 '/tools/image-transform':binary(['image/png','image/jpeg','image/webp','image/avif'],{...dimensions,format:choice(['png','jpeg','webp','avif'],'webp','Formato de salida'),fit:choice(['inside','cover','contain','fill'],'inside','Ajuste de dimensiones'),rotate:opt({type:'integer',enum:[0,90,180,270],default:0},'Rotación en grados'),quality:int(1,100,80,'Calidad de codificación'),grayscale:choice(['0','1'],'0','Escala de grises')}),
 '/tools/audio-metadata':json(obj({title:nullable,artist:nullable,artists:arr(nullable),album:nullable,albumArtist:nullable,year:number,genres:arr(nullable),track:obj({number,total:number}),duration:number,bitrate:number,sampleRate:number,channels:number,codec:nullable,container:nullable})),
 '/tools/audio-cover':binary(['image/png']),
 '/tools/audio-fingerprint':json(obj({algorithm:{const:'chromaprint'},duration:{type:'number',minimum:5,maximum:60},fingerprint:string})),
 '/tools/pdf-info-local':json(obj({pages:{type:'integer',minimum:1},version:nullable,encrypted:bool,pageSize:nullable,bytes:integer})),
 '/tools/pdf-text-local':json(obj({text:string,maxPages:{type:'integer',minimum:1,maximum:25}}),{pages:int(1,25,10,'Máximo de páginas a extraer')}),
 '/tools/ocr-file':json(obj({text:string,language:{enum:['eng','spa','eng+spa']}}),{lang:choice(['eng','spa','eng+spa'],'eng','Idioma OCR')}),
 '/imagecreator/text-card':binary(['image/png'],{},{text:'Hello Melodia',width:800,height:450,background:'#183047',foreground:'#FFFFFF'}),
 '/imagecreator/gradient':binary(['image/png'],{},{from:'#183047',to:'#7056BC',direction:'diagonal',width:800,height:450}),
 '/imagecreator/color-palette':binary(['image/png'],{},{colors:['#183047','#7056BC','#FFFFFF'],width:800,height:450}),
 '/tools/tts-local':binary(['audio/wav'],{},{text:'Hola Melodia',voice:'es',speed:165,pitch:50}),
 '/tools/tts-voices':json(obj({engine:{const:'espeak-ng'},voices:arr({enum:['es','en-us','pt-br']})}),{},{engine:'espeak-ng',voices:['es','en-us','pt-br']})
}
function enrichNative(operation,path){
 const contract=contracts[path]
 if(!contract)return
 const byName=new Map((operation.parameters||[]).map(p=>[p.name,p]))
 for(const [name,param] of Object.entries(contract.query||{}))byName.set(name,{...byName.get(name),name,in:'query',...param})
 operation.parameters=[...byName.values()]
 operation['x-melodia'].schemaStatus='specific'
 if(contract.mimes){
  operation.responses[200]={description:'Archivo generado',content:Object.fromEntries(contract.mimes.map(m=>[m,{schema:{type:'string',format:'binary'}}]))}
 }else{
  const content={schema:{type:'object',required:['success','data','meta'],properties:{success:{const:true},data:contract.schema,meta:{$ref:'#/components/schemas/ResponseMeta'}}}}
  if(contract.example)content.example={success:true,data:contract.example,meta:{requestId:'12345678-1234-4234-8234-123456789abc',creditsUsed:operation['x-melodia'].credits}}
  operation.responses[200]={description:'Respuesta JSON exitosa',content:{'application/json':content}}
 }
 if(contract.bodyExample)operation.requestBody.content['application/json'].example=contract.bodyExample
}
module.exports={contracts,enrichNative}
