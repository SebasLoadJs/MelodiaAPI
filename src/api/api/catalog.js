'use strict'
const settings=require('../../settings.json')
const {visibleCategories}=require('../../lib/commercialPolicy')
const {byPath,categoryId,describe,readCreditWeights}=require('../../lib/operationRegistry')
const {openapiDocument}=require('../../lib/v1Contract')
const {publicProducts}=require('../../lib/productCatalog')
function publicCategories(env=process.env){
  const weights=readCreditWeights(env)
  const spec=openapiDocument('',{commercialOnly:true,env})
  return visibleCategories(settings.categories,env).map(category=>({
    id:categoryId(category.name),name:String(category.name||''),
    items:category.items.flatMap(item=>{
      const record=byPath.get(item.path.split('?')[0])
      if(!record)return []
      const op=spec.paths[record.versionedPath]?.[record.method.toLowerCase()]
      if(!op)return []
      return [{
        name:String(item.name||''),description:String(item.desc||''),path:String(item.path||''),
        status:String(item.status||'unknown').toLowerCase(), // legacy lifecycle value; not health
        params:item.params&&typeof item.params==='object'?{...item.params}:{},
        ...describe(record,{env,weights}),
        parameters:op.parameters||[],requestBody:op.requestBody||null,
        responseTypes:Object.keys(op.responses?.[200]?.content||{}),
        schemaStatus:op['x-melodia'].schemaStatus,
        responseExample:op.responses?.[200]?.content?.['application/json']?.example||null
      }]
    })
  })).filter(c=>c.items.length)
}
module.exports=function(app){
  app.get('/api/categories',(_req,res)=>res.json({status:true,result:publicCategories().map(c=>({id:c.id,name:c.name,endpoints:c.items.length}))}))
  app.get('/api/catalog',(req,res)=>{
    const requested=categoryId(req.query?.category)
    const categories=publicCategories().filter(c=>!requested||c.id===requested)
    const endpoints=categories.reduce((n,c)=>n+c.items.length,0)
    return res.json({status:true,result:{name:settings.name,version:settings.version,endpoints,products:publicProducts(categories),categories}})
  })
}
module.exports.categoryId=categoryId
module.exports.publicCategories=publicCategories
