'use strict'
const {createOpenData,language,qid,doi,uuid,country,queryText,integer}=require('../../lib/openDataProviders')
const service=createOpenData()
module.exports=function(app,client=service){
 const handle=fn=>async(req,res)=>{
  try{return res.json({status:true,result:await fn(req.query,req.abortSignal)})}
  catch(e){if(req.abortSignal?.aborted)return;const status=[400,404,429,502,503].includes(e.statusCode)?e.statusCode:502;if(status===429)res.setHeader('Retry-After','3');return res.status(status).json({status:false,error:status>=500?'Servicio no disponible':e.message})}
 }
 const q=x=>queryText(x.q),l=x=>integer(x.limit,10,25)
 app.get('/search/wikidata',handle((x,s)=>client.wikiSearch(q(x),language(x.lang),l(x),s)))
 app.get('/search/wikidata-entity',handle((x,s)=>client.wikiEntity(qid(x.id),language(x.lang),s)))
 app.get('/search/scientific-works',handle((x,s)=>client.papers(q(x),l(x),s)))
 app.get('/search/doi',handle((x,s)=>client.paper(doi(x.id),s)))
 app.get('/search/radio-stations',handle((x,s)=>client.radios(q(x),l(x),s)))
 app.get('/search/radio-country',handle((x,s)=>client.radioCountry(country(x.country),l(x),s)))
 app.get('/search/radio-station',handle((x,s)=>client.radioDetail(uuid(x.id),s)))
}
