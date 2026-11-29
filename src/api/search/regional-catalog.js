'use strict'
const {createRegional}=require('../../lib/regionalCatalog')
const {integer}=require('../../lib/metadataProviders')
let client
module.exports=function(app,service){
 const handle=work=>async(req,res)=>{
  try{return res.json({status:true,result:work(service||(client??=createRegional()),req.query)})}
  catch(e){const status=[400,404,503].includes(e.statusCode)?e.statusCode:503;return res.status(status).json({status:false,error:status===503?'Catálogo local no disponible':e.message})}
 }
 const limit=q=>integer(q.limit,10,25)
 app.get('/search/local-cities',handle((c,q)=>c.cities(q.q,limit(q))))
 app.get('/search/local-city',handle((c,q)=>c.city(q.id)))
 app.get('/search/local-countries',handle((c,q)=>c.countries(q.q,limit(q))))
 app.get('/search/local-country',handle((c,q)=>c.country(typeof q.id==='string'?q.id.toUpperCase():q.id)))
 app.get('/anime/offline-search',handle((c,q)=>c.anime(q.q,limit(q))))
 app.get('/anime/offline-detail',handle((c,q)=>c.animeDetail(q.id)))
}
