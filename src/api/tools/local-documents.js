'use strict'
const multer=require('multer')
const {Bulkhead}=require('../../lib/bulkhead')
const {MAX_INPUT}=require('../../lib/mediaProcessing')
const {pdfInfo,pdfText,ocrFile}=require('../../lib/localDocuments')
const gate=new Bulkhead({name:'local-documents',concurrency:2,maxQueue:0})
const upload=multer({storage:multer.memoryStorage(),limits:{fileSize:MAX_INPUT,files:1,fields:0,parts:2}}).single('file')
module.exports=function(app){
 const handle=(flag,work)=>async(req,res)=>{
  res.setHeader('Cache-Control','no-store')
  if(process.env[flag]!=='1')return res.status(503).json({status:false,error:'Procesamiento local no configurado'})
  let release
  try{
   release=await gate.acquire({signal:req.abortSignal})
   await new Promise((resolve,reject)=>upload(req,res,e=>e?reject(e):resolve()))
   if(req.abortSignal?.aborted)return
   if(!req.file?.buffer)return res.status(400).json({status:false,error:'Archivo requerido'})
   const result=await work(req.file.buffer,req.query,{signal:req.abortSignal})
   if(req.abortSignal?.aborted)return
   return res.json({status:true,result})
  }catch(e){
   if(req.abortSignal?.aborted)return
   const status=e.code==='LIMIT_FILE_SIZE'?413:e instanceof multer.MulterError?400:[400,413,415,422,503].includes(e.statusCode)?e.statusCode:500
   return res.status(status).json({status:false,error:status===500?'Error de procesamiento':e.message})
  }finally{release?.()}
 }
 app.post('/tools/pdf-info-local',handle('LOCAL_DOCUMENTS_ENABLED',(b,q,o)=>pdfInfo(b,o)))
 app.post('/tools/pdf-text-local',handle('LOCAL_DOCUMENTS_ENABLED',pdfText))
 app.post('/tools/ocr-file',handle('LOCAL_OCR_ENABLED',ocrFile))
}
