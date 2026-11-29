'use strict'
const fs=require('node:fs')
const fsp=require('node:fs/promises')
const path=require('node:path')
const readline=require('node:readline')
const {DatabaseSync}=require('node:sqlite')
const {initialize,insert,rebuild}=require('../src/lib/localCatalog')
const {city,country,anime}=require('../src/lib/regionalCatalog')
async function main(args=process.argv.slice(2)){
 const [mode,target,...inputs]=args
 if(!['geo','anime'].includes(mode)||!target||!inputs.length)throw new Error('Usage: import-regional-catalog.js geo output.sqlite cities=path countries=path OR anime output.sqlite anime=path')
 const output=path.resolve(target),parsers=mode==='geo'?{cities:city,countries:country}:{anime:line=>anime(JSON.parse(line))}
 await fsp.mkdir(path.dirname(output),{recursive:true})
 const dir=await fsp.mkdtemp(path.join(path.dirname(output),'.regional-')),temp=path.join(dir,'index.sqlite')
 let db
 try{
  db=new DatabaseSync(temp);initialize(db)
  const save=insert(db)
  let total=0
  for(const spec of inputs){
   const at=spec.indexOf('='),source=spec.slice(0,at),file=spec.slice(at+1)
   if(at<1||!Object.hasOwn(parsers,source)||!file||path.resolve(file)===output)throw new Error('Invalid input')
   const lines=readline.createInterface({input:fs.createReadStream(file,{encoding:'utf8'}),crlfDelay:Infinity})
   db.exec('BEGIN')
   let lineNo=0
   for await(let line of lines){
    lineNo++
    if(!line.trim()||line.startsWith('#'))continue
    if(Buffer.byteLength(line)>1024*1024)throw new Error('Oversized input line')
    if(mode==='anime'&&lineNo===1){const meta=JSON.parse(line);if(!meta.title)continue}
    for(const row of parsers[source](line)){save(row);total++;if(total%10000===0)db.exec('COMMIT; BEGIN')}
   }
   db.exec('COMMIT')
  }
  if(!total)throw new Error('No eligible records')
  rebuild(db)
  const count=db.prepare('SELECT count(*) AS n FROM records').get().n
  db.close();db=null
  await fsp.chmod(temp,0o640)
  await fsp.rename(temp,output)
  console.log('Published '+count+' records to '+output)
  return count
 }finally{if(db)db.close();await fsp.rm(dir,{recursive:true,force:true})}
}
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1})
module.exports={main}
