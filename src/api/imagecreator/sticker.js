'use strict'
const multer=require('multer')
const {MAX_INPUT}=require('../../lib/mediaProcessing')
const {sticker,gate}=require('../../lib/botCreative')
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:MAX_INPUT,files:1,fields:0,parts:2}}).single('file')
module.exports=function(app){
 app.post('/imagecreator/sticker',async(req,res)=>{
  res.setHeader('Cache-Control','no-store')
  if(process.env.BOT_CREATIVE_ENABLED!=='1')return res.status(503).json({status:false,errorCode:'ENDPOINT_UNAVAILABLE',error:'Motor local no configurado'})
  let release
  try{
   release=await gate.acquire({signal:req.abortSignal})
   await new Promise((resolve,reject)=>upload(req,res,error=>error?reject(error):resolve()))
   if(req.abortSignal?.aborted)return
   if(!req.file?.buffer)return res.status(400).json({status:false,error:'Archivo requerido'})
   const result=await sticker(req.file.buffer,req.query,req.abortSignal)
   if(req.abortSignal?.aborted)return
   return res.type(result.mime).send(result.buffer)
  }catch(e){
   if(req.abortSignal?.aborted)return
   const status=e.code==='LIMIT_FILE_SIZE'?413:e instanceof multer.MulterError?400:[400,413,415,422,503].includes(e.statusCode)?e.statusCode:500
   return res.status(status).json({status:false,error:status===500?'Error de procesamiento':e.message})
  }finally{release?.()}
 })
}
