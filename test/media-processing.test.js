const test = require('node:test')
const assert = require('node:assert/strict')
const { makeCommand, processMedia } = require('../src/lib/mediaProcessing')
const { openapiDocument } = require('../src/lib/v1Contract')
const { createMetadataService } = require('../src/lib/metadataProviders')
const { Jimp } = require('jimp')

function wav() {
  const data = Buffer.alloc(44 + 1600)
  data.write('RIFF', 0); data.writeUInt32LE(data.length - 8, 4)
  data.write('WAVEfmt ', 8); data.writeUInt32LE(16, 16)
  data.writeUInt16LE(1, 20); data.writeUInt16LE(1, 22); data.writeUInt32LE(8000, 24)
  data.writeUInt32LE(16000, 28); data.writeUInt16LE(2, 32); data.writeUInt16LE(16, 34)
  data.write('data', 36); data.writeUInt32LE(1600, 40)
  return data
}
test('media commands reject arbitrary protocols, formats and filter injection', () => {
  assert.throws(() => makeCommand('audio', Buffer.from('https://example.test/playlist'), {}), { statusCode: 415 })
  assert.throws(() => makeCommand('audio', wav(), { format: 'concat' }), { statusCode: 400 })
  assert.throws(() => makeCommand('audio', wav(), { duration: '1000' }), { statusCode: 400 })
  const cmd = makeCommand('audio', wav(), {})
  assert.equal(cmd.args[cmd.args.indexOf('-protocol_whitelist') + 1], 'pipe')
  assert.equal(cmd.args.at(-1), 'pipe:1')
})
test('real FFmpeg converts a generated WAV to MP3', async () => {
  const result = await processMedia('audio', wav(), { format: 'mp3' })
  assert.equal(result.mime, 'audio/mpeg')
  assert.ok(result.buffer.length > 100)
})
test('real FFmpeg resizes generated PNG to JPEG', async () => {
  const png = await new Jimp({ width: 80, height: 40, color: 0xff0000ff }).getBuffer('image/png')
  const result = await processMedia('image', png, { width: '40', height: '40', format: 'jpg' })
  const image = await Jimp.read(result.buffer)
  assert.equal(image.width, 40)
  assert.equal(image.height, 20)
})
test('new multipart media endpoints are documented as POST only', () => {
  const spec = openapiDocument()
  for (const path of ['/tools/image-convert', '/tools/audio-convert', '/tools/video-thumbnail']) {
    assert.ok(spec.paths['/v1' + path].post.requestBody.content['multipart/form-data'])
    assert.equal(spec.paths['/v1' + path].get, undefined)
  }
})
test('ISRC and artist lookups normalize MusicBrainz responses', async () => {
  const env = { MUSICBRAINZ_ENABLED: '1', MUSICBRAINZ_CONTACT: 'test@example.test' }
  const service = createMetadataService({ env, http: { get: async (url) => {
    assert.match(url, /\/isrc\/USABC1234567$/)
    return { data: { recordings: [{ id: 'one', title: 'Song' }] } }
  } } })
  assert.equal((await service.musicIsrc('USABC1234567')).items[0].title, 'Song')
  const artist = createMetadataService({ env, http: { get: async () => ({ data: { id: 'one', name: 'Artist' } }) } })
  assert.equal((await artist.musicLookup('artist', 'one')).item.name, 'Artist')
})

test('multipart image endpoint accepts a single real file and rejects invalid media', async t => {
  const express = require('express')
  const http = require('node:http')
  const previous = process.env.MEDIA_PROCESSING_ENABLED
  process.env.MEDIA_PROCESSING_ENABLED = '1'
  t.after(() => { if (previous === undefined) delete process.env.MEDIA_PROCESSING_ENABLED; else process.env.MEDIA_PROCESSING_ENABLED = previous })
  const app = express()
  require('../src/api/tools/media-processing')(app)
  const server = http.createServer(app)
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections?.() }))
  const url = 'http://127.0.0.1:' + server.address().port + '/tools/image-convert?width=40&height=40'
  const png = await new Jimp({ width: 80, height: 40, color: 0xff0000ff }).getBuffer('image/png')
  const form = new FormData()
  form.append('file', new Blob([png], { type: 'image/png' }), 'image.png')
  const response = await fetch(url, { method: 'POST', body: form })
  assert.equal(response.status, 200)
  assert.match(response.headers.get('content-type'), /image\/png/)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const image = await Jimp.read(Buffer.from(await response.arrayBuffer()))
  assert.equal(image.width, 40)
  const invalid = new FormData()
  invalid.append('file', new Blob(['not a valid image']), 'bad.png')
  const rejected = await fetch(url, { method: 'POST', body: invalid })
  assert.equal(rejected.status, 415)
})
