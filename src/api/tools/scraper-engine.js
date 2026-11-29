'use strict'
const {metadata,links,tables,feed,createScraper}=require('../../lib/scraperEngine')
const client=createScraper()
module.exports=function(app,service=client){
 const handle=work=>async(req,res)=>{
  res.setHeader('Cache-Control','no-store')
  try{return res.json({status:true,result:await work(req)})}
  catch(e){if(req.abortSignal?.aborted)return;const status=[400,404,429,502,503].includes(e.statusCode)?e.statusCode:500;return res.status(status).json({status:false,error:status>=500?'Servicio no disponible':e.message})}
 }
 app.post('/tools/html-metadata',handle(r=>metadata(r.body)))
 app.post('/tools/html-links',handle(r=>links(r.body)))
 app.post('/tools/html-tables',handle(r=>tables(r.body)))
 app.post('/tools/feed-parse',handle(r=>feed(r.body)))
 app.get('/tools/scrape-source',handle(r=>service.scrape(r.query.id,r.abortSignal)))
}
