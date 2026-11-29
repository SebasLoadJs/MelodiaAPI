const test=require('node:test')
const assert=require('node:assert/strict')
const {metadata,links,tables,feed,source,createScraper}=require('../src/lib/scraperEngine')
const {approved}=require('../src/lib/commercialPolicy')
const {openapiDocument}=require('../src/lib/v1Contract')
test('HTML parsers do not execute scripts, fetch resources or follow links',()=>{
 const body={baseUrl:'https://example.test/',html:'<title>Example</title><meta property="og:image" content="/a.png"><a href="/page">Page</a><a href="javascript:alert(1)">Bad</a><script>bad()</script><table><tr><th>Key</th><td>Value</td></tr></table>'}
 assert.equal(metadata(body).image,'https://example.test/a.png')
 assert.equal(metadata(body).canonical,null)
 assert.equal(metadata(body).feed,null)
 assert.deepEqual(links(body).items,[{url:'https://example.test/page',text:'Page'}])
 assert.deepEqual(tables(body).tables[0].rows,[['Key','Value']])
 assert.throws(()=>metadata({html:'x'.repeat(65537)}),{statusCode:400})
})
test('RSS and Atom parse metadata only; DTD rejected',()=>{
 const result=feed({xml:'<rss><channel><title>News</title><item><title>Post</title><link>https://example.test/1</link><description>body</description></item></channel></rss>'})
 assert.equal(result.items[0].title,'Post')
 assert.equal(result.items[0].description,undefined)
 assert.equal(feed({xml:'<feed xmlns="http://www.w3.org/2005/Atom"><title>Atom</title><entry><title>Item</title><link href="https://example.test/"/></entry></feed>'}).items[0].url,'https://example.test/')
 assert.throws(()=>feed({xml:'<!DOCTYPE x [<!ENTITY y SYSTEM "file:///etc/passwd">]><rss/>'}),{statusCode:400})
})
test('only reviewed exact source IDs can be fetched and no redirects or proxies',async()=>{
 const env={SCRAPER_ENABLED:'1',SCRAPER_SOURCES_JSON:JSON.stringify({test:{url:'https://example.test/feed',type:'feed',attribution:'Example',rightsEvidence:'owner permission fixture'}})}
 assert.equal(approved('/tools/scrape-source',env),true)
 assert.equal(approved('/tools/scrape-source',{}),false)
 assert.throws(()=>source('https://example.test',env),{statusCode:400})
 let calls=0
 const c=createScraper({env,lookupFactory:()=>()=>{},validate:async()=>{},http:{get:async(url,opts)=>{
  calls++;assert.equal(url,'https://example.test/feed');assert.equal(opts.maxRedirects,0);assert.equal(opts.proxy,false)
  return {data:'<rss><channel><title>Example</title></channel></rss>',headers:{'content-type':'application/rss+xml'}}
 }}})
 assert.equal((await c.scrape('test')).attribution,'Example')
 await c.scrape('test');assert.equal(calls,1)
 await assert.rejects(c.scrape('missing'),{statusCode:404})
})
test('new operations are documented and local parsers are eligible by default',()=>{
 const spec=openapiDocument('',{commercialOnly:true,env:{}})
 for(const p of ['html-metadata','html-links','html-tables','feed-parse'])assert.ok(spec.paths['/v1/tools/'+p].post.requestBody)
 assert.equal(spec.paths['/v1/tools/scrape-source'],undefined)
})
