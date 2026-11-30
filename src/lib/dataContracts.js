'use strict'
const str={type:'string'},ns={type:['string','null']},nn={type:['number','null']},ni={type:['integer','null']}
const arr=items=>({type:'array',items})
const obj=properties=>({type:'object',properties,required:Object.keys(properties)})
const literal=constValue=>({const:constValue})
const enumOf=(...values)=>({type:'string',enum:values})
const query=(schema,required,description,example)=>({schema,required,description,...(example===undefined?{}:{example})})
const q=query({type:'string',minLength:1,maxLength:200},true,'Término de búsqueda','Example')
const limit=query({type:'integer',minimum:1,maximum:25,default:10},false,'Máximo de resultados')
const lang=query({...enumOf('es','en','pt'),default:'es'},false,'Idioma de los datos')
const id=(pattern,description)=>query({type:'string',pattern},true,description)
const qid=id('^Q[1-9][0-9]{0,12}$','Identificador Wikidata')
const mbid='[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}'
const iso=id('^[A-Za-z]{2}$','Código ISO alfa-2')
const kinds=['track','artist','album','anime','manga','film','series','book']
const music=kind=>obj({id:str,kind:kind?literal(kind):enumOf('track','artist','album'),title:str,artists:arr(str),durationMs:ni,firstReleaseDate:ns,isrcs:arr(str),source:literal('MusicBrainz'),license:literal('CC0-1.0'),url:str})
const wiki=kind=>obj({id:str,kind:kind?literal(kind):enumOf('anime','manga','film','series','book'),title:str,labels:{type:'object',additionalProperties:str},aliases:arr(str),source:literal('Wikidata'),license:literal('CC0-1.0'),url:str})
const geo={source:literal('GeoNames'),license:literal('CC-BY-4.0'),attribution:str,id:str,title:str,aliases:arr(str),url:str}
const city=obj({...geo,kind:literal('city'),country:str,adminCode:ns,latitude:{type:'number',minimum:-90,maximum:90},longitude:{type:'number',minimum:-180,maximum:180},population:ni,timezone:ns,modified:ns})
const country=obj({...geo,kind:literal('country'),iso3:ns,capital:ns,continent:ns,currency:ns,currencyName:ns,languages:arr(str)})
const animeLicense='ODbL-1.0 + DbCL-1.0'
const anime=obj({source:literal('Anime Offline Database (cedya77 / manami-project)'),license:literal(animeLicense),attribution:str,id:str,kind:literal('anime-index'),title:str,aliases:arr(str),externalIds:{type:'object',additionalProperties:false,properties:Object.fromEntries(['anilist','mal','anidb','kitsu'].map(p=>[p,str]))},type:ns,status:ns,episodes:ni,season:ns,year:ni})
const wikiHit={id:str,label:ns,description:ns,url:str}
const entity=obj({...wikiHit,aliases:arr(ns),properties:{type:'object',additionalProperties:arr(str)}})
const paper=obj({doi:ns,title:ns,type:ns,publisher:ns,journal:ns,year:nn,authors:arr(obj({name:ns})),citations:nn,url:ns})
const radio=obj({id:ns,name:ns,country:ns,language:ns,tags:ns,codec:ns,bitrate:nn,homepage:ns,directoryUrl:str})
const local={provider:literal('local-catalog')}
const licensed=(provider,license)=>({provider:literal(provider),license:literal(license)})
const offline={...local,license:literal(animeLicense),attribution:str,derivedDatabase:str}
const wd=licensed('wikidata','CC0-1.0'),cr=licensed('crossref','Crossref reusable bibliographic metadata; excludes abstracts'),rb=licensed('radio-browser','Public-domain directory data; not broadcast rights')
const search=(row,base=local,parameters={q,limit})=>({schema:obj({...base,items:{...arr(row),maxItems:25}}),parameters,example:Object.fromEntries([...Object.entries(base).filter(([,s])=>Object.hasOwn(s,'const')).map(([k,s])=>[k,s.const]),['items',[]]])})
const detail=(row,parameters,base=local)=>({schema:obj({...base,item:row}),parameters})
const contracts={
 '/search/local-tracks':search(music('track'),local,{q:{...q,description:'Título, artista o ISRC exacto (con o sin guiones)'},limit}),
 '/search/local-artists':search(music('artist')),
 '/search/local-albums':search(music('album')),
 '/anime/local-search':search(wiki('anime')),
 '/anime/local-manga':search(wiki('manga')),
 '/search/local-films':search(wiki('film')),
 '/search/local-series':search(wiki('series')),
 '/search/local-books':search(wiki('book')),
 '/search/local-entity':detail({oneOf:[music(),wiki()]},{kind:query(enumOf(...kinds),true,'Tipo de entidad'),id:id('^(?:'+mbid+'|Q[1-9][0-9]{0,12})$','MBID o QID')}),
 '/search/local-cities':search(city),
 '/search/local-city':detail(city,{id:id('^[1-9][0-9]{0,11}$','Identificador GeoNames')}),
 '/search/local-countries':search(country),
 '/search/local-country':detail(country,{id:iso}),
 '/anime/offline-search':search(anime,offline),
 '/anime/offline-detail':detail(anime,{id:id('^a[a-f0-9]{32}$','Identificador local del snapshot')},offline),
 '/search/wikidata':search(obj(wikiHit),wd,{q,limit,lang}),
 '/search/wikidata-entity':detail(entity,{id:qid,lang},wd),
 '/search/scientific-works':search(paper,cr),
 '/search/doi':detail(paper,{id:query({type:'string',maxLength:250,pattern:'^10\\.[0-9]{4,9}/.+'},true,'Identificador DOI')},cr),
 '/search/radio-stations':search(radio,rb),
 '/search/radio-country':search(radio,rb,{country:iso,limit}),
 '/search/radio-station':detail(radio,{id:id('^'+mbid+'$','Identificador UUID de estación')},rb)
}
// Offline anime requires runtime attribution and derived-database URL; don't invent them in examples.
delete contracts['/anime/offline-search'].example
function enrichData(operation,path){
 const c=contracts[path]
 if(!c)return
 operation.parameters=Object.entries(c.parameters).map(([name,param])=>({name,in:'query',...param}))
 operation['x-melodia'].schemaStatus='specific'
 const content={schema:{type:'object',required:['success','data','meta'],properties:{success:{const:true},data:c.schema,meta:{$ref:'#/components/schemas/ResponseMeta'}}}}
 if(c.example)content.example={success:true,data:c.example,meta:{requestId:'12345678-1234-4234-8234-123456789abc',creditsUsed:operation['x-melodia'].credits}}
 operation.responses[200]={description:'Datos estructurados; ejemplos ilustrativos, no resultados en vivo',content:{'application/json':content}}
}
module.exports={contracts,enrichData}
