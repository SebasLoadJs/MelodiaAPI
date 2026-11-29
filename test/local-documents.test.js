const test=require('node:test')
const assert=require('node:assert/strict')
const {spawnSync}=require('node:child_process')
const {pdfInfo,pdfText,ocrFile}=require('../src/lib/localDocuments')
const {Jimp,loadFont}=require('jimp')
const {SANS_64_BLACK}=require('jimp/fonts')
const {openapiDocument}=require('../src/lib/v1Contract')
const present=bin=>!spawnSync(bin,['-v']).error
const pdfReady=present('pdfinfo')&&present('pdftotext')
const ocrReady=present('tesseract')
const required=process.env.REQUIRE_LOCAL_DOCUMENTS==='1'
function samplePdf(){
 const stream='BT /F1 24 Tf 30 100 Td (Hello Melodia) Tj ET'
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+Buffer.byteLength(stream)+' >>\nstream\n'+stream+'\nendstream']
 let out='%PDF-1.4\n'
 const offsets=[0]
 for(let i=0;i<objects.length;i++){offsets.push(Buffer.byteLength(out));out+=(i+1)+' 0 obj\n'+objects[i]+'\nendobj\n'}
 const start=Buffer.byteLength(out)
 out+='xref\n0 6\n0000000000 65535 f \n'+offsets.slice(1).map(x=>String(x).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n'
 return Buffer.from(out)
}
test('CI requires the local document engines', {skip:!required},()=>{assert.ok(pdfReady);assert.ok(ocrReady)})
test('real Poppler inspects and extracts text without a remote provider',{skip:!pdfReady},async()=>{
 const buffer=samplePdf()
 assert.equal((await pdfInfo(buffer)).pages,1)
 assert.match((await pdfText(buffer,{pages:'1'})).text,/Hello Melodia/)
 await assert.rejects(pdfText(buffer,{pages:'99'}),{statusCode:400})
 await assert.rejects(pdfInfo(Buffer.from('invalid')),{statusCode:415})
})
test('real Tesseract reads a generated image locally',{skip:!ocrReady},async()=>{
 const png=await new Jimp({width:500,height:160,color:0xffffffff}).print({font:await loadFont(SANS_64_BLACK),x:20,y:40,text:'HELLO'}).getBuffer('image/png')
 const result=await ocrFile(png,{lang:'eng'})
 assert.match(result.text,/HELLO/i)
 await assert.rejects(ocrFile(png,{lang:'../../bad'}),{statusCode:400})
})
test('local document tools are documented as POST only',()=>{
 const spec=openapiDocument()
 for(const p of ['pdf-info-local','pdf-text-local','ocr-file']){
  assert.ok(spec.paths['/v1/tools/'+p].post.requestBody.content['multipart/form-data'])
  assert.equal(spec.paths['/v1/tools/'+p].get,undefined)
 }
})
