const test = require('node:test')
const assert = require('node:assert/strict')
const { Jimp } = require('jimp')
const { spawnSync } = require('node:child_process')
const { imageInfo, transformImage, audioInfo, audioCover, audioFingerprint } = require('../src/lib/advancedMedia')
const { openapiDocument } = require('../src/lib/v1Contract')
function has(name) { try { require.resolve(name); return true } catch { return false } }
const required = process.env.REQUIRE_ADVANCED_MEDIA_DEPS === '1'
const sharpReady = has('sharp')
const metadataReady = has('music-metadata')
const fpReady = spawnSync(process.env.FPCALC_BIN || 'fpcalc', ['-version']).status === 0
test('required media tooling is present in dependency verification', { skip: !required }, () => {
  assert.ok(sharpReady, 'Sharp missing')
  assert.ok(metadataReady, 'Music Metadata missing')
  assert.ok(fpReady, 'fpcalc missing')
})
function wav(seconds = 10) {
  const samples = 11025 * seconds
  const b = Buffer.alloc(44 + samples * 2)
  b.write('RIFF',0); b.writeUInt32LE(b.length-8,4); b.write('WAVEfmt ',8); b.writeUInt32LE(16,16)
  b.writeUInt16LE(1,20); b.writeUInt16LE(1,22); b.writeUInt32LE(11025,24); b.writeUInt32LE(22050,28); b.writeUInt16LE(2,32); b.writeUInt16LE(16,34)
  b.write('data',36); b.writeUInt32LE(samples*2,40)
  for(let i=0;i<samples;i++) b.writeInt16LE(Math.round(10000*Math.sin(i*2*Math.PI*(220+55*Math.floor(i/11025)%4)/11025)),44+2*i)
  return b
}
test('real Sharp reads and transforms a generated PNG', { skip: !sharpReady }, async () => {
  const png = await new Jimp({width:80,height:40,color:0xff0000ff}).getBuffer('image/png')
  assert.equal((await imageInfo(png)).width,80)
  const out = await transformImage(png,{format:'webp',width:'40',height:'40',grayscale:'1'})
  assert.equal(out.mime,'image/webp')
  const info = await imageInfo(out.buffer)
  assert.equal(info.width,40)
  assert.equal(info.height,20)
  await assert.rejects(transformImage(png,{width:'99999'}),{statusCode:400})
  await assert.rejects(transformImage(png,{format:'svg'}),{statusCode:400})
})
test('real Music Metadata reads generated PCM WAV', { skip: !metadataReady }, async () => {
  const result = await audioInfo(wav())
  assert.equal(result.duration,10)
  assert.equal(result.sampleRate,11025)
  assert.equal(result.channels,1)
  await assert.rejects(audioCover(wav()),{statusCode:404})
})
test('embedded image is re-encoded rather than returned raw', { skip: !sharpReady }, async () => {
  const png = await new Jimp({width:12,height:12,color:0x00ff00ff}).getBuffer('image/png')
  const parser = { parseBuffer: async () => ({ common:{ picture:[{data:png}] } }) }
  const cover = await audioCover(wav(),{parser})
  assert.equal(cover.mime,'image/png')
  assert.equal((await imageInfo(cover.buffer)).width,12)
})
test('real Chromaprint generates a fingerprint from generated audio', { skip: !fpReady }, async () => {
  const out = await audioFingerprint(wav())
  assert.equal(out.algorithm,'chromaprint')
  assert.equal(out.duration,10)
  assert.ok(out.fingerprint.length > 8)
})
test('all advanced media routes use multipart POST only', () => {
  const spec = openapiDocument()
  for (const route of ['image-info','image-transform','audio-metadata','audio-cover','audio-fingerprint']) {
    const item = spec.paths['/v1/tools/'+route]
    assert.ok(item.post.requestBody.content['multipart/form-data'])
    assert.equal(item.get,undefined)
  }
})
