const test = require('node:test')
const assert = require('node:assert/strict')

test('SDK supports multipart upload bodies and binary API responses without exposing the key', async () => {
  const { MelodiaClient } = await import('../packages/sdk/index.js')
  const body = new FormData()
  body.append('file', new Blob(['audio']), 'sample.mp3')
  const client = new MelodiaClient({ apiKey: 'test-only-key', fetch: async (_url, options) => {
    assert.equal(options.body, body)
    assert.equal(options.headers['Content-Type'], undefined)
    return new Response(new Uint8Array([1, 2, 3]), { headers: { 'Content-Type': 'image/png', 'X-Request-Id': 'test', 'X-Credits-Used': '1' } })
  } })
  const result = await client.request('/v1/tools/upload', { method: 'POST', body })
  assert.deepEqual(new Uint8Array(result.data), new Uint8Array([1, 2, 3]))
  assert.equal(result.meta.creditsUsed, 1)
})

test('SDK reports a proxy text failure as an API error with the actual HTTP status', async () => {
  const { MelodiaClient } = await import('../packages/sdk/index.js')
  const client = new MelodiaClient({ apiKey: 'test-only-key', fetch: async () => new Response('Bad Gateway', { status: 502 }) })
  await assert.rejects(client.get('/v1/tools/uuid'), error => error.name === 'MelodiaError' && error.status === 502)
})

test('SDK uses header authentication and never sends keys to file downloads', async () => {
  const { MelodiaClient } = await import('../packages/sdk/index.js')
  const calls = []
  const client = new MelodiaClient({ apiKey: 'test-only-permanent-key', baseUrl: 'https://api.example.test', fetch: async (url, options) => {
    calls.push({ url: String(url), options })
    return new Response(JSON.stringify({ success: true, data: ['ok'], meta: { requestId: 'test', creditsUsed: 1 } }), { headers: { 'Content-Type': 'application/json' } })
  } })
  assert.deepEqual(await client.get('/v1/tools/uuid'), ['ok'])
  assert.equal(calls[0].options.headers.Authorization, 'Bearer test-only-permanent-key')
  assert.equal(calls[0].url.includes('test-only-permanent-key'), false)
  await client.download('https://api.example.test/v1/files/id?media_token=test')
  assert.equal(calls[1].options.headers, undefined)
  await assert.rejects(client.request('//evil.test/v1/tools/uuid'), /path/)
  await assert.rejects(client.download('https://evil.test/file?media_token=test'), /signed/)
})
