const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs/promises')
const os=require('node:os')
const path=require('node:path')
const {main}=require('../scripts/import-local-catalog')
const {createCatalog,normalize,fts,musicBrainzId}=require('../src/lib/localCatalog')
const {openapiDocument}=require('../src/lib/v1Contract')
const {approved}=require('../src/lib/commercialPolicy')
const mbid='12345678-1234-1234-1234-123456789abc'
test('offline imports official JSON-lines shapes, builds FTS and excludes noncore fields',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'melodia-catalog-'))
 t.after(()=>fs.rm(dir,{recursive:true,force:true}))
 const mb=path.join(dir,'recording'),wd=path.join(dir,'wikidata'),db=path.join(dir,'catalog.sqlite')
 await fs.writeFile(mb,JSON.stringify({id:mbid,title:'Canción Example',length:1234,'artist-credit':[{name:'Example Artist'}],isrcs:['us-abc-26-00001','USABC2600001','invalid'],tags:[{name:'restricted'}],rating:{value:5}})+'\n')
 await fs.writeFile(wd,'[\n'+JSON.stringify({id:'Q123',labels:{es:{value:'Anime Ejemplo'},en:{value:'Sample Anime'}},claims:{P31:[{mainsnak:{datavalue:{value:{id:'Q1107'}}}}]}})+',\n'+JSON.stringify({id:'Q999',labels:{en:{value:'Ignored'}}})+'\n]\n')
 assert.equal(await main([db,'musicbrainz-recording='+mb,'wikidata='+wd]),2)
 const c=createCatalog({env:{LOCAL_CATALOG_ENABLED:'1',LOCAL_CATALOG_DB:db}})
 t.after(()=>c.close())
 const found=c.search('track','cancion',10)
 assert.equal(found.items[0].id,mbid)
 assert.equal(found.items[0].tags,undefined)
 assert.deepEqual(found.items[0].isrcs,['USABC2600001'])
 assert.equal(c.search('track','us-abc-26-00001',10).items[0].id,mbid)
 assert.equal(c.search('track','USABC2600001',10).items[0].id,mbid)
 assert.equal(c.search('track','USABC2600002',10).items.length,0)
 assert.equal(found.items[0].url,'https://musicbrainz.org/recording/'+mbid)
 assert.equal(c.search('anime','sample',10).items[0].id,'Q123')
 assert.equal(c.detail('anime','Q123').item.license,'CC0-1.0')
 assert.throws(()=>c.detail('anime','Q999'),{statusCode:404})
 assert.throws(()=>fts('***'),{statusCode:400})
 assert.equal(c.search('track','"example" OR unknown',10).items.length,0)
 await fs.writeFile(mb,'bad json')
 await assert.rejects(main([db,'musicbrainz-recording='+mb]),/Invalid JSON/)
 assert.equal(c.detail('track',mbid).item.title,'Canción Example')
})
test('missing index and disabled catalog fail closed',()=>{
 assert.throws(()=>createCatalog({env:{}}).search('artist','x'),{statusCode:503})
 assert.equal(approved('/search/local-tracks',{}),false)
 const env={LOCAL_CATALOG_ENABLED:'1',LOCAL_CATALOG_DB:'/example/catalog.sqlite'}
 const spec=openapiDocument('',{commercialOnly:true,env})
 for(const p of ['/search/local-tracks','/search/local-artists','/search/local-albums','/anime/local-search','/anime/local-manga','/search/local-films','/search/local-series','/search/local-books','/search/local-entity'])assert.ok(spec.paths['/v1'+p].get)
})

test('ISRC lookup excludes title-only matches and returns multiple recordings deterministically',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'melodia-isrc-'))
 const source=path.join(dir,'recordings'),db=path.join(dir,'catalog.sqlite')
 const ids=['12345678-1234-1234-1234-123456789ab0','12345678-1234-1234-1234-123456789ab1','12345678-1234-1234-1234-123456789ab2']
 await fs.writeFile(source,[{id:ids[0],title:'USABC2600001'},{id:ids[1],title:'First',isrcs:['USABC2600001']},{id:ids[2],title:'Second',isrcs:['usabc2600001']}].map(x=>JSON.stringify(x)).join('\n'))
 await main([db,'musicbrainz-recording='+source])
 const c=createCatalog({env:{LOCAL_CATALOG_ENABLED:'1',LOCAL_CATALOG_DB:db}})
 t.after(async()=>{c.close();await fs.rm(dir,{recursive:true,force:true})})
 assert.deepEqual(c.search('track','USABC2600001').items.map(x=>x.id),ids.slice(1))
 assert.deepEqual(c.search('track','USABC2600001',1).items.map(x=>x.id),[ids[1]])
 assert.equal(c.search('track','First').items[0].id,ids[1])
})

const mb=n=>'abcdef01-2345-4678-9abc-def0123456'+String(n).padStart(2,'0')
async function musicIndex(t,rows){
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'melodia-music-'))
 t.after(()=>fs.rm(dir,{recursive:true,force:true}))
 const files={}
 const db=path.join(dir,'catalog.sqlite')
 const args=[db]
 for(const [source,list] of Object.entries(rows)){
  const f=path.join(dir,source);await fs.writeFile(f,list.map(x=>JSON.stringify(x)).join('\n'));args.push(source+'='+f)
 }
 await main(args)
 const c=createCatalog({env:{LOCAL_CATALOG_ENABLED:'1',LOCAL_CATALOG_DB:db}})
 t.after(()=>c.close())
 return {c,db}
}
const musicRows={
 'musicbrainz-recording':[{id:mb(1),title:'Canción Ñandú',length:1000,'artist-credit':[{name:'Ana'}],isrcs:['USABC2600001']},{id:mb(2),title:'Second Song',isrcs:['USABC2600002']}],
 'musicbrainz-artist':[{id:mb(3),name:'Ana'}],
 'musicbrainz-release-group':[{id:mb(4),title:'Album Uno','artist-credit':[{name:'Ana'}]}]
}
test('MBID resolves exactly by uuid, mbid: prefix or canonical URL for the matching kind only',async t=>{
 const {c}=await musicIndex(t,musicRows)
 const ids=(k,q)=>c.search(k,q,10).items.map(x=>x.id)
 assert.deepEqual(ids('track',mb(1)),[mb(1)])
 assert.deepEqual(ids('track',mb(1).toUpperCase()),[mb(1)])
 assert.deepEqual(ids('track','mbid:'+mb(1)),[mb(1)])
 assert.deepEqual(ids('track','MBID: '+mb(1)),[mb(1)])
 assert.deepEqual(ids('track','https://musicbrainz.org/recording/'+mb(1)+'/'),[mb(1)])
 assert.deepEqual(ids('artist','https://musicbrainz.org/artist/'+mb(3)),[mb(3)])
 assert.deepEqual(ids('album','https://musicbrainz.org/release-group/'+mb(4)),[mb(4)])
 assert.deepEqual(ids('album',mb(4)),[mb(4)])
 // unknown id, wrong kind and wrong-entity URL never produce a guess
 assert.deepEqual(ids('track',mb(9)),[])
 assert.deepEqual(ids('artist',mb(1)),[])
 assert.deepEqual(ids('track','https://musicbrainz.org/artist/'+mb(3)),[])
 assert.equal(c.search('track',mb(1),10).provider,'local-catalog')
 assert.equal(c.search('track',mb(1),10).items[0].url,'https://musicbrainz.org/recording/'+mb(1))
})
test('malformed mbid: queries return 400 and non-MBID kinds ignore MBID parsing',async t=>{
 const {c}=await musicIndex(t,musicRows)
 for(const q of ['mbid:','mbid:abc','mbid:'+mb(1)+'x','mbid:12345678-1234-1234-1234-12345678'])assert.throws(()=>c.search('track',q,10),{statusCode:400},q)
 assert.throws(()=>musicBrainzId('mbid:zzz','track'),{statusCode:400})
 assert.equal(musicBrainzId('Canción Ñandú','track'),null)
 assert.equal(musicBrainzId(mb(1),'anime'),null)
 assert.equal(musicBrainzId(mb(1),'track').id,mb(1))
 assert.equal(musicBrainzId('https://musicbrainz.org/artist/'+mb(3),'track').mismatch,true)
 assert.equal(musicBrainzId('https://evil.example/recording/'+mb(1),'track'),null)
 // text search still works
 assert.deepEqual(c.search('track','canción ñandú',10).items.map(x=>x.id),[mb(1)])
})
test('ISRC edge cases: unknown code, Unicode, limits, malformed code and legacy index',async t=>{
 const {c,db}=await musicIndex(t,musicRows)
 const {DatabaseSync}=require('node:sqlite')
 assert.deepEqual(c.search('track','USABC2600099',10).items,[])
 assert.deepEqual(c.search('track','US-ABC-26-00002',10).items.map(x=>x.id),[mb(2)])
 // Unicode text search with diacritics folded; full-width/odd characters never match an ISRC
 assert.deepEqual(c.search('track','CANCION NANDU',10).items.map(x=>x.id),[mb(1)])
 assert.deepEqual(c.search('track','ＵＳＡＢＣ２６００００１',10).items,[])
 // malformed code: not an ISRC lookup and not an error. A truncated code is ordinary
 // prefix text search over the indexed tokens; an over-long one matches nothing.
 assert.deepEqual(c.search('track','USABC26000',10).items.map(x=>x.id).sort(),[mb(1),mb(2)])
 assert.deepEqual(c.search('track','USABC26000012',10).items,[])
 assert.deepEqual(c.search('track','US-ABC-26-0000',10).items,[])
 // limits
 assert.throws(()=>c.search('track','a'.repeat(201),10),{statusCode:400})
 assert.throws(()=>c.search('track','a b c d e f g h i j k l m',10),{statusCode:400})
 assert.throws(()=>c.search('track','USABC2600001',0),{statusCode:400})
 assert.throws(()=>c.search('track','USABC2600001',26),{statusCode:400})
 assert.throws(()=>c.search('track','***',10),{statusCode:400})
 // legacy index whose searchable column has no ISRC tokens: no hit, no failure
 c.close()
 const raw=new DatabaseSync(db)
 raw.exec("UPDATE records SET searchable=title; INSERT INTO records_fts(records_fts) VALUES('rebuild')")
 raw.close()
 const legacy=createCatalog({env:{LOCAL_CATALOG_ENABLED:'1',LOCAL_CATALOG_DB:db}})
 t.after(()=>legacy.close())
 assert.deepEqual(legacy.search('track','USABC2600001',10).items,[])
 assert.deepEqual(legacy.search('track','second song',10).items.map(x=>x.id),[mb(2)])
})
