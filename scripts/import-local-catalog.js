'use strict'
// Offline operator command only. Inputs are official decompressed JSON-lines
// dumps; no requests to any provider, no remote access or user uploads.
const fs=require('node:fs')
const fsp=require('node:fs/promises')
const path=require('node:path')
const readline=require('node:readline')
const {DatabaseSync}=require('node:sqlite')
const {normalize,initialize,insert,rebuild,mbKinds}=require('../src/lib/localCatalog')
async function main(args=process.argv.slice(2)){
 const [target,...inputs]=args
 if(!target||!inputs.length)throw new Error('Usage: node scripts/import-local-catalog.js output.sqlite musicbrainz-recording=/path/recording.json ... wikidata=/path/entities.json')
 const output=path.resolve(target)
 await fsp.mkdir(path.dirname(output),{recursive:true})
 const dir=await fsp.mkdtemp(path.join(path.dirname(output),'.catalog-'))
 const temp=path.join(dir,'index.sqlite')
 let db
 try{
  db=new DatabaseSync(temp)
  initialize(db)
  const save=insert(db)
  let total=0
  for(const spec of inputs){
   const at=spec.indexOf('='),source=spec.slice(0,at),file=spec.slice(at+1)
   if(at<1||(!Object.hasOwn(mbKinds,source)&&source!=='wikidata')||!file)throw new Error('Unknown source: '+source)
   if(path.resolve(file)===output)throw new Error('Input and output must differ')
   const lines=readline.createInterface({input:fs.createReadStream(file,{encoding:'utf8'}),crlfDelay:Infinity})
   let count=0,lineNo=0
   db.exec('BEGIN')
   for await(let line of lines){
    lineNo++
    line=line.trim()
    if(!line||line==='['||line===']')continue
    if(source==='wikidata'&&line.endsWith(','))line=line.slice(0,-1)
    if(Buffer.byteLength(line)>16*1024*1024)throw new Error('Oversized record at '+source+':'+lineNo)
    let raw
    try{raw=JSON.parse(line)}catch{throw new Error('Invalid JSON at '+source+':'+lineNo)}
    for(const row of normalize(source,raw)){save(row);count++;total++;if(total%10000===0){db.exec('COMMIT; BEGIN')}}
   }
   db.exec('COMMIT')
   console.log(source+': '+count+' records')
  }
  if(!total)throw new Error('No eligible records')
  rebuild(db)
  const count=db.prepare('SELECT count(*) AS n FROM records').get().n
  db.close();db=null
  await fsp.chmod(temp,0o640)
  await fsp.rename(temp,output)
  console.log('Published '+count+' unique records to '+output)
  return count
 }finally{if(db)db.close();await fsp.rm(dir,{recursive:true,force:true})}
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1})
module.exports={main}
