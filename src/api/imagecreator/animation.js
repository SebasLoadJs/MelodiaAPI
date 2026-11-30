'use strict'
const multer=require('multer')
const {MAX_INPUT}=require('../../lib/mediaProcessing')
const {animatedSticker,animatedBrat,acquire}=require('../../lib/botAnimation')
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:MAX_INPUT,files:1,fields:0,parts:2}}).single('file')
module.exports=function(app){
 const handle=work=>async(req,res)=>{
  res.setHeader('Cache-Control','no-store')
  if(process.env.BOT_ANIMATION_ENABLED!=='1'||process.env.BOT_CREATIVE_ENABLED!=='1')return res.status(503).json({status:false,errorCode:'ENDPOINT_UNAVAILABLE',error:'Motor de animación no configurado'})
  let release
  try{
   release=await acquire(req.abortSignal)
   const signal=req.abortSignal?AbortSignal.any([req.abortSignal,AbortSignal.timeout(20000)]):AbortSignal.timeout(20000)
   const result=await work(req,res,signal)
   if(req.abortSignal?.aborted)return
   signal.throwIfAborted()
   return res.type(result.mime).send(result.buffer)
  }catch(e){
   if(req.abortSignal?.aborted)return
   const status=e.name==='TimeoutError'?504:e.code==='LIMIT_FILE_SIZE'?413:e instanceof multer.MulterError?400:[400,413,415,422,503,504].includes(e.statusCode)?e.statusCode:500
   return res.status(status).json({status:false,error:status===500?'Error de procesamiento':status===504?'Tiempo de procesamiento agotado':e.message})
  }finally{release?.()}
 }
 app.get('/imagecreator/brat-animated',handle((req,_res,signal)=>animatedBrat(req.query.text,signal)))
 app.post('/imagecreator/sticker-animated',handle(async(req,res,signal)=>{
  await new Promise((resolve,reject)=>upload(req,res,error=>error?reject(error):resolve()))
  if(!req.file?.buffer)throw Object.assign(new Error('Archivo requerido'),{statusCode:400})
  return animatedSticker(req.file.buffer,req.query,signal)
 }))
}
