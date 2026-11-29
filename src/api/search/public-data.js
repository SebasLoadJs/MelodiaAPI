'use strict'
const {createPublicData,token,currency,coins,quotes,date,amount,queryText,integer}=require('../../lib/publicDataProviders')
const client=createPublicData()
module.exports=function(app,service=client){
 const handle=work=>async(req,res)=>{
  try{return res.json({status:true,result:await work(req.query,req.abortSignal)})}
  catch(e){if(req.abortSignal?.aborted)return;const code=[400,404,429,502,503].includes(e.statusCode)?e.statusCode:502;if(code===429)res.setHeader('Retry-After','3');return res.status(code).json({status:false,code,error:code===502?'Proveedor no disponible':e.message})}
 }
 const id=q=>integer(q.id,undefined,2147483647)
 const limit=q=>integer(q.limit,10,25)
 const qtext=q=>queryText(q.q)
 app.get('/anime/anilist-search',handle((q,s)=>service.animeSearch('ANIME',qtext(q),limit(q),s)))
 app.get('/anime/anilist-detail',handle((q,s)=>service.animeDetail('ANIME',id(q),s)))
 app.get('/anime/anilist-manga',handle((q,s)=>service.animeSearch('MANGA',qtext(q),limit(q),s)))
 app.get('/anime/anilist-manga-detail',handle((q,s)=>service.animeDetail('MANGA',id(q),s)))
 app.get('/search/pokemon-species',handle((q,s)=>service.species(token(q.id),s)))
 app.get('/search/pokemon-ability',handle((q,s)=>service.ability(token(q.id),s)))
 app.get('/search/pokemon-move',handle((q,s)=>service.move(token(q.id),s)))
 app.get('/search/pokemon-type',handle((q,s)=>service.type(token(q.id),s)))
 app.get('/tools/exchange-rates',handle((q,s)=>service.rates(currency(q.base),quotes(q.quotes),q.date===undefined?undefined:date(q.date),s)))
 app.get('/tools/currency-convert',handle((q,s)=>service.convert(currency(q.base),currency(q.quote),amount(q.amount),s)))
 app.get('/search/crypto-prices',handle((q,s)=>service.prices(coins(q.ids),currency(q.currency??'USD'),s)))
 app.get('/search/crypto-markets',handle((q,s)=>service.markets(currency(q.currency??'USD'),limit(q),s)))
}
