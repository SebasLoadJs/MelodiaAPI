'use strict'
const {brat,gate}=require('../../lib/botCreative')
module.exports=function(app){
 app.get('/imagecreator/brat',async(req,res)=>{
  res.setHeader('Cache-Control','no-store')
  if(process.env.BOT_CREATIVE_ENABLED!=='1')return res.status(503).json({status:false,errorCode:'ENDPOINT_UNAVAILABLE',error:'Motor local no configurado'})
  try{
   const result=await gate.run(()=>brat(req.query.text,req.abortSignal),{signal:req.abortSignal})
   if(req.abortSignal?.aborted)return
   return res.type(result.mime).send(result.buffer)
  }catch(e){
   if(req.abortSignal?.aborted)return
   const status=[400,413,415,422,503].includes(e.statusCode)?e.statusCode:500
   return res.status(status).json({status:false,error:status===500?'Error de procesamiento':e.message})
  }
 })
}
