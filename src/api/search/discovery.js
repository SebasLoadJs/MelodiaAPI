'use strict'
const {createDiscovery,queryText,integer,workId,isbn}=require('../../lib/discoveryProviders')
const client=createDiscovery()
module.exports=function(app,service=client){
  const handle=work=>async(req,res)=>{
    try{return res.json({status:true,result:await work(req.query,req.abortSignal)})}
    catch(e){
      if(req.abortSignal?.aborted)return
      const code=[400,404,429,502,503].includes(e.statusCode)?e.statusCode:502
      if(code===429)res.setHeader('Retry-After','2')
      return res.status(code).json({status:false,code,error:code===502?'Proveedor no disponible':e.message})
    }
  }
  const id=q=>integer(q.id,undefined,2147483647)
  const limit=q=>integer(q.limit,10,25)
  const qtext=q=>queryText(q.q)
  app.get('/search/movies',handle((q,s)=>service.movies(qtext(q),limit(q),s)))
  app.get('/search/movie',handle((q,s)=>service.movie(id(q),s)))
  app.get('/search/tv-shows',handle((q,s)=>service.shows(qtext(q),limit(q),s)))
  app.get('/search/tv-show',handle((q,s)=>service.show(id(q),s)))
  app.get('/search/tv-episodes',handle((q,s)=>service.episodes(id(q),limit(q),s)))
  app.get('/search/games',handle((q,s)=>service.games(qtext(q),limit(q),s)))
  app.get('/search/game',handle((q,s)=>service.game(id(q),s)))
  app.get('/search/books',handle((q,s)=>service.books(qtext(q),limit(q),s)))
  app.get('/search/book',handle((q,s)=>service.book(workId(q.id),s)))
  app.get('/search/book-isbn',handle((q,s)=>service.bookIsbn(isbn(q.isbn),s)))
}
