'use strict'
const {createCatalog}=require('../../lib/localCatalog')
const {integer}=require('../../lib/metadataProviders')
let client
module.exports=function(app,service){
 const handle=work=>async(req,res)=>{
  try{return res.json({status:true,result:work(service||(client??=createCatalog()),req.query)})}
  catch(e){const status=[400,404,503].includes(e.statusCode)?e.statusCode:503;return res.status(status).json({status:false,error:status===503?'Catálogo local no disponible':e.message})}
 }
 const search=kind=>handle((c,q)=>c.search(kind,q.q,integer(q.limit,10,25)))
 const detail=kind=>handle((c,q)=>c.detail(kind??q.kind,q.id))
 app.get('/search/local-tracks',search('track'))
 app.get('/search/local-artists',search('artist'))
 app.get('/search/local-albums',search('album'))
 app.get('/anime/local-search',search('anime'))
 app.get('/anime/local-manga',search('manga'))
 app.get('/search/local-films',search('film'))
 app.get('/search/local-series',search('series'))
 app.get('/search/local-books',search('book'))
 app.get('/search/local-entity',detail(null))
}
