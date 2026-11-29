'use strict'
const {createCatalog,country,videoId,channelId,playlistId,pageToken,queryText,integer}=require('../../lib/mediaCatalogProviders')
const client=createCatalog()
module.exports=function(app,service=client){
 const handle=work=>async(req,res)=>{
  try{return res.json({status:true,result:await work(req.query,req.abortSignal)})}
  catch(e){if(req.abortSignal?.aborted)return;const code=[400,404,429,502,503].includes(e.statusCode)?e.statusCode:502;if(code===429)res.setHeader('Retry-After','4');return res.status(code).json({status:false,code,error:code===502?'Proveedor no disponible':e.message})}
 }
 const id=q=>integer(q.id,undefined,Number.MAX_SAFE_INTEGER)
 const limit=q=>integer(q.limit,10,25)
 const term=q=>queryText(q.q)
 app.get('/search/itunes-songs',handle((q,s)=>service.songs(term(q),country(q.country),limit(q),s)))
 app.get('/search/itunes-albums',handle((q,s)=>service.albums(term(q),country(q.country),limit(q),s)))
 app.get('/search/itunes-artists',handle((q,s)=>service.artists(term(q),country(q.country),limit(q),s)))
 app.get('/search/itunes-lookup',handle((q,s)=>service.lookup(id(q),country(q.country),s)))
 app.get('/search/lyrics-catalog',handle((q,s)=>service.lyricSearch(term(q),limit(q),s)))
 app.get('/search/lyrics-synced',handle((q,s)=>service.lyricDetail(id(q),s)))
 app.get('/search/steam-players',handle((q,s)=>service.steamPlayers(integer(q.id,undefined,4294967295),s)))
 app.get('/search/youtube-video',handle((q,s)=>service.video(videoId(q.id),s)))
 app.get('/search/youtube-channel',handle((q,s)=>service.channel(channelId(q.id),s)))
 app.get('/search/youtube-playlist',handle((q,s)=>service.playlist(playlistId(q.id),s)))
 app.get('/search/youtube-playlist-items',handle((q,s)=>service.playlistItems(playlistId(q.id),limit(q),pageToken(q.page),s)))
}
