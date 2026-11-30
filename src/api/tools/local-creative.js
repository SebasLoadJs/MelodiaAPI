'use strict'
const {Bulkhead}=require('../../lib/bulkhead')
const {graphic,speech,voices,contrast}=require('../../lib/localCreative')
const gate=new Bulkhead({name:'local-creative',concurrency:2,maxQueue:0})
module.exports=function(app){
 const binary=(flag,work)=>async(req,res)=>{
  res.setHeader('Cache-Control','no-store')
  if(process.env[flag]!=='1')return res.status(503).json({status:false,error:'Motor local no configurado'})
  try{
   const result=await gate.run(()=>work(req.body,{signal:req.abortSignal}),{signal:req.abortSignal})
   if(req.abortSignal?.aborted)return
   res.setHeader('Content-Type',result.mime);return res.send(result.buffer)
  }catch(e){
   if(req.abortSignal?.aborted)return
   const status=[400,413,422,503].includes(e.statusCode)?e.statusCode:500
   return res.status(status).json({status:false,error:status===500?'Error de procesamiento':e.message})
  }
 }
 app.post('/imagecreator/text-card',binary('LOCAL_GRAPHICS_ENABLED',(body,opts)=>graphic('card',body,opts)))
 app.post('/imagecreator/gradient',binary('LOCAL_GRAPHICS_ENABLED',(body,opts)=>graphic('gradient',body,opts)))
 app.post('/imagecreator/color-palette',binary('LOCAL_GRAPHICS_ENABLED',(body,opts)=>graphic('swatch',body,opts)))
 app.post('/tools/tts-local',binary('LOCAL_TTS_ENABLED',speech))
 app.get('/tools/tts-voices',(_req,res)=>{
  if(process.env.LOCAL_TTS_ENABLED!=='1')return res.status(503).json({status:false,error:'Motor local no configurado'})
  return res.json({status:true,result:{engine:'espeak-ng',voices}})
 })
 app.get('/tools/color-contrast',(req,res)=>{
  try{return res.json({status:true,result:contrast(req.query.foreground,req.query.background)})}
  catch(e){return res.status(400).json({status:false,error:e.message})}
 })
}
