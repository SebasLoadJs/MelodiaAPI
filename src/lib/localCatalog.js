'use strict'
const fs=require('node:fs')
const path=require('node:path')
const {DatabaseSync}=require('node:sqlite')
const fail=(statusCode,message)=>Object.assign(new Error(message),{statusCode})
const MBID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const QID=/^Q[1-9][0-9]{0,12}$/
const mbKinds={'musicbrainz-recording':'track','musicbrainz-artist':'artist','musicbrainz-release-group':'album'}
const wikiKinds={'Q1107':'anime','Q63952888':'anime','Q8274':'manga','Q21198342':'manga','Q11424':'film','Q5398426':'series','Q571':'book'}
const kinds=new Set(['track','artist','album','anime','manga','film','series','book'])
const string=(s,n=500)=>typeof s==='string'?s.trim().slice(0,n)||null:null
const arr=x=>Array.isArray(x)?x:[]
function isrc(value){
 if(typeof value!=='string')return null
 const v=value.trim().toUpperCase()
 if(!/^(?:[A-Z]{2}[A-Z0-9]{3}\d{7}|[A-Z]{2}-[A-Z0-9]{3}-\d{2}-\d{5})$/.test(v))return null
 return v.replace(/-/g,'')
}
function normalize(source,r){
 if(!r||typeof r!=='object')return []
 if(Object.hasOwn(mbKinds,source)){
  if(typeof r.id!=='string'||!MBID.test(r.id))return []
  const title=string(source==='musicbrainz-artist'?r.name:r.title)
  if(!title)return []
  const credits=arr(r['artist-credit']).slice(0,20).map(x=>string(x.name??x.artist?.name,200)).filter(Boolean)
  const data={id:r.id.toLowerCase(),kind:mbKinds[source],title,artists:credits,durationMs:Number.isSafeInteger(r.length)&&r.length>=0?r.length:null,firstReleaseDate:string(r['first-release-date'],20),isrcs:[...new Set(arr(r.isrcs).slice(0,100).map(isrc).filter(Boolean))].slice(0,20),source:'MusicBrainz',license:'CC0-1.0',url:'https://musicbrainz.org/'+source.slice('musicbrainz-'.length)+'/'+r.id}
  return [data]
 }
 if(source!=='wikidata'||typeof r.id!=='string'||!QID.test(r.id))return []
 const matches=[...new Set(arr(r.claims?.P31).filter(x=>x.rank!=='deprecated').map(x=>wikiKinds[x.mainsnak?.datavalue?.value?.id]).filter(Boolean))]
 const labels=Object.fromEntries(['es','en','pt','ja'].map(lang=>[lang,string(r.labels?.[lang]?.value)]).filter(x=>x[1]))
 const title=labels.es||labels.en||labels.pt||labels.ja
 if(!title)return []
 return matches.map(kind=>({id:r.id,kind,title,labels,aliases:arr(r.aliases?.es).concat(arr(r.aliases?.en)).slice(0,30).map(x=>string(x.value,200)).filter(Boolean),source:'Wikidata',license:'CC0-1.0',url:'https://www.wikidata.org/wiki/'+r.id}))
}
function initialize(db){
 db.exec("PRAGMA journal_mode=DELETE; PRAGMA synchronous=NORMAL; PRAGMA user_version=1; CREATE TABLE records (id TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL, searchable TEXT NOT NULL, data TEXT NOT NULL, UNIQUE(kind,id)); CREATE VIRTUAL TABLE records_fts USING fts5(searchable, content='records', content_rowid='rowid', tokenize='unicode61 remove_diacritics 2');")
}
function insert(db){
 const stmt=db.prepare('INSERT INTO records(id,kind,title,searchable,data) VALUES(?,?,?,?,?) ON CONFLICT(kind,id) DO UPDATE SET title=excluded.title,searchable=excluded.searchable,data=excluded.data')
 return r=>stmt.run(r.id,r.kind,r.title,[r.title,...(r.artists||[]),...Object.values(r.labels||{}),...(r.aliases||[]),...(r.isrcs||[])].join(' ').slice(0,12000),JSON.stringify(r))
}
function rebuild(db){db.exec("INSERT INTO records_fts(records_fts) VALUES('rebuild'); ANALYZE;")}
function fts(q){
 if(typeof q!=='string'||q.length>200)throw fail(400,'Consulta inválida')
 const words=q.match(/[\p{L}\p{N}]+/gu)||[]
 if(!words.length||words.length>12)throw fail(400,'Consulta inválida')
 return words.map(w=>'"'+w+'"*').join(' AND ')
}
function createCatalog({env=process.env,allowedKinds=kinds,validateId=(_kind,id)=>MBID.test(id)||QID.test(id)}={}){
 let db=null,identity=null
 function close(){if(db){db.close();db=null;identity=null}}
 function open(){
  if(env.LOCAL_CATALOG_ENABLED!=='1'||!env.LOCAL_CATALOG_DB)throw fail(503,'Catálogo local no configurado')
  try{
   const file=path.resolve(env.LOCAL_CATALOG_DB),stat=fs.statSync(file)
   if(!stat.isFile())throw new Error('invalid file')
   const key=JSON.stringify([file,stat.ino,stat.size,stat.mtimeMs])
   if(db&&key===identity)return db
   close()
   db=new DatabaseSync(file,{readOnly:true,allowExtension:false})
   db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF;')
   if(db.prepare('PRAGMA user_version').get().user_version!==1)throw new Error('schema')
   identity=key;return db
  }catch{close();throw fail(503,'Índice local no disponible')}
 }
 function search(kind,q,limit=10){
  if(!allowedKinds.has(kind)||!Number.isInteger(limit)||limit<1||limit>25)throw fail(400,'Consulta inválida')
  const code=kind==='track'?isrc(q):null
  const query=fts(code||q)
  try{
   // FTS narrows candidates using the existing index. Verify the actual ISRC
   // array before LIMIT so titles containing a code cannot create false hits.
   const rows=code
    ?open().prepare("SELECT r.data FROM records_fts JOIN records r ON r.rowid=records_fts.rowid WHERE records_fts MATCH ? AND r.kind=? AND EXISTS (SELECT 1 FROM json_each(r.data, '$.isrcs') WHERE upper(value)=?) ORDER BY r.id LIMIT ?").all('"'+code+'"',kind,code,limit)
    :open().prepare('SELECT r.data FROM records_fts JOIN records r ON r.rowid=records_fts.rowid WHERE records_fts MATCH ? AND r.kind=? ORDER BY bm25(records_fts), r.id LIMIT ?').all(query,kind,limit)
   return {provider:'local-catalog',items:rows.map(r=>JSON.parse(r.data))}
  }catch(e){if(e.statusCode)throw e;throw fail(503,'Índice local no disponible')}
 }
 function detail(kind,id){
  if(!allowedKinds.has(kind)||typeof id!=='string'||!validateId(kind,id))throw fail(400,'Identificador inválido')
  try{
   const row=open().prepare('SELECT data FROM records WHERE kind=? AND id=?').get(kind,MBID.test(id)?id.toLowerCase():id)
   if(!row)throw fail(404,'No encontrado')
   return {provider:'local-catalog',item:JSON.parse(row.data)}
  }catch(e){if(e.statusCode)throw e;throw fail(503,'Índice local no disponible')}
 }
 return {search,detail,close}
}
module.exports={normalize,initialize,insert,rebuild,fts,createCatalog,kinds,mbKinds}
