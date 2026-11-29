'use strict'
const multer=require('multer')
const {Bulkhead}=require('../../lib/bulkhead')
const {MAX_INPUT}=require('../../lib/mediaProcessing')
const {createUtilities}=require('../../lib/documentMediaServices')
const client=createUtilities()
const gate=new Bulkhead({name:'pdf-uploads',concurrency:2,maxQueue:0})
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:MAX_INPUT,files:1,fields:0,parts:2}}).single('file')
function error(req,res,e) {
  if(req.abortSignal?.aborted)return
  const status=e.code==='LIMIT_FILE_SIZE'?413:e instanceof multer.MulterError?400:[400,413,415,429,502,503].includes(e.statusCode)?e.statusCode:502
  return res.status(status).json({status:false,error:status===502?'Servicio no disponible':e.message})
}
module.exports=function(app,service=client){
  const json=work=>async(req,res)=>{
    res.setHeader('Cache-Control','no-store')
    try{return res.json({status:true,result:await work(req)})}catch(e){return error(req,res,e)}
  }
  const file=operation=>async(req,res)=>{
    res.setHeader('Cache-Control','no-store')
    if(process.env.STIRLING_PDF_ENABLED!=='1')return res.status(503).json({status:false,error:'Stirling PDF no configurado'})
    let release
    try {
      release=await gate.acquire({signal:req.abortSignal})
      await new Promise((resolve,reject)=>upload(req,res,e=>e?reject(e):resolve()))
      if(req.abortSignal?.aborted)return
      if(!req.file?.buffer)return res.status(400).json({status:false,error:'Archivo requerido'})
      const result=await service.pdf(operation,req.file.buffer,req.query.level,req.abortSignal)
      if(req.abortSignal?.aborted)return
      if(result.buffer){res.setHeader('Content-Type',result.mime);return res.send(result.buffer)}
      return res.json({status:true,result})
    }catch(e){return error(req,res,e)}finally{release?.()}
  }
  app.post('/tools/pdf-compress',file('compress'))
  app.post('/tools/pdf-text',file('text'))
  app.post('/search/music-identify',json(r=>service.identify(r.body,r.abortSignal)))
  app.post('/download/media-resolve',json(r=>service.resolveMedia(r.body,r.abortSignal)))
}
