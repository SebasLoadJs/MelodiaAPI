const test = require('node:test')
const assert = require('node:assert/strict')
const { createGateway, validatedMessages } = require('../src/lib/advancedGateway')
const { openapiDocument } = require('../src/lib/v1Contract')
const env = { AI_GATEWAY_ENABLED:'1', AI_GATEWAY_BASE_URL:'http://gateway:4000/v1', AI_GATEWAY_API_KEY:'private', AI_GATEWAY_CHAT_MODELS:'chat-small', AI_GATEWAY_EMBEDDING_MODELS:'embed-small', AI_GATEWAY_TRANSCRIPTION_MODELS:'speech-small', REMBG_ENABLED:'1', REMBG_BASE_URL:'http://rembg:7000', GOTENBERG_ENABLED:'1', GOTENBERG_BASE_URL:'http://gotenberg:3000' }
test('gateway limits models and chat inputs and does not expose provider key', async () => {
  const client = createGateway({ env, http: { post: async (url, body, opts) => {
    assert.equal(url, 'http://gateway:4000/v1/chat/completions')
    assert.equal(body.model, 'chat-small')
    assert.equal(body.max_tokens, 512)
    assert.equal(opts.headers.Authorization, 'Bearer private')
    assert.equal(opts.maxRedirects, 0)
    return { data: { choices: [{ message: { content: 'Hello' } }] } }
  } } })
  assert.equal(client.models().length, 3)
  assert.deepEqual(await client.chat({ messages: [{ role:'user', content:'Hi' }] }), { model:'chat-small', text:'Hello' })
  await assert.rejects(client.chat({ model:'expensive', messages: [{ role:'user', content:'Hi' }] }), { statusCode:400 })
  assert.throws(() => validatedMessages([{ role:'tool', content:'x' }]), { statusCode:400 })
  await assert.rejects(client.chat({ messages: [{ role:'user', content:'Hi' }], maxTokens:50000 }), { statusCode:400 })
})
test('embedding validates finite numeric vectors', async () => {
  const client = createGateway({ env, http: { post: async () => ({ data: { data: [{ embedding: [0.1, -0.2] }] } }) } })
  assert.equal((await client.embeddings({text:'test'})).dimensions, 2)
  const bad = createGateway({ env, http: { post: async () => ({ data: { data: [{ embedding: [NaN] }] } }) } })
  await assert.rejects(bad.embeddings({text:'test'}), {statusCode:502})
})
test('file adapters send fixed multipart routes and validate output', async () => {
  const png = Buffer.from([137,80,78,71,13,10,26,10,0,0,0,0])
  const zip = Buffer.from([80,75,3,4,0,0,0,0])
  const calls = []
  const client = createGateway({ env, http: { post: async (url, form, opts) => {
    calls.push(url)
    assert.match(opts.headers['content-type'], /multipart\/form-data/)
    assert.equal(opts.maxRedirects, 0)
    return { data: url.endsWith('/api/remove') ? png : Buffer.from('%PDF-1.7') }
  } } })
  assert.equal((await client.removeBackground(png)).mime, 'image/png')
  assert.equal((await client.officePdf(zip, 'report.docx')).mime, 'application/pdf')
  await assert.rejects(client.officePdf(zip, 'macro.docm'), {statusCode:415})
  assert.deepEqual(calls, ['http://rembg:7000/api/remove','http://gotenberg:3000/forms/libreoffice/convert'])
})
test('transcription uploads audio under configured model', async () => {
  const wav = Buffer.alloc(44); wav.write('RIFF',0); wav.write('WAVE',8)
  const client = createGateway({ env, http: { post: async (url, form) => {
    assert.equal(url, 'http://gateway:4000/v1/audio/transcriptions')
    assert.match(form.getBuffer().toString(), /speech-small/)
    return { data: { text:'hello' } }
  } } })
  assert.equal((await client.transcribe(wav, {})).text,'hello')
  await assert.rejects(client.transcribe(wav,{model:'not-allowed'}), {statusCode:400})
})
test('new methods are documented and disabled services fail closed', async () => {
  const client = createGateway({ env:{} })
  assert.throws(() => client.models(), {statusCode:503})
  await assert.rejects(client.removeBackground(Buffer.alloc(12)), {statusCode:503})
  const spec = openapiDocument()
  for (const path of ['/ai/chat','/ai/embeddings','/ai/transcribe','/tools/remove-background','/tools/office-pdf']) {
    assert.ok(spec.paths['/v1'+path].post.requestBody)
    assert.equal(spec.paths['/v1'+path].get, undefined)
  }
})
