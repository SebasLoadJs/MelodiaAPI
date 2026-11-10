'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { buildSelfApiUrl } = require('../src/lib/apiUrlAuth')

const TEST_SECRET = 'media-security-test-only-secret'
const TEST_API_KEY = 'test-permanent-api-key-must-never-be-disclosed'
const START_MS = 1700000000000
const MEDIA_PATH = '/api/download/ytmp3'
const MEDIA_QUERY = { url: 'https://www.youtube.com/watch?v=example123', quality: '128' }
const ACTOR = { userId: 'user-test-123', apiKeyId: 'key-record-test-456' }

function createSigner(options = {}) {
  // Load inside each test so the URL disclosure reproduction runs even before
  // the signed-media module has been implemented.
  const { createMediaSigner } = require('../src/lib/signedMedia')
  return createMediaSigner({ secret: TEST_SECRET, now: () => START_MS, ...options })
}

function requestWith(signer, credentials = {}) {
  return {
    protocol: 'https',
    get: name => name === 'host' ? 'media.example.test' : undefined,
    query: {},
    headers: {},
    ...credentials,
    apiActor: { ...ACTOR },
    mediaSigner: signer
  }
}

test('generated media URLs never disclose permanent API keys from query or headers', () => {
  const signer = { sign: () => 'test-signed-media-token' }
  for (const credentials of [
    { query: { apikey: TEST_API_KEY } },
    { query: { api_key: TEST_API_KEY } },
    { query: { apiKey: TEST_API_KEY } },
    { headers: { 'x-api-key': TEST_API_KEY } },
    { headers: { 'x-apikey': TEST_API_KEY } },
    { headers: { authorization: `Bearer ${TEST_API_KEY}` } },
    { headers: { authorization: `ApiKey ${TEST_API_KEY}` } }
  ]) {
    const raw = buildSelfApiUrl(requestWith(signer, credentials), MEDIA_PATH, MEDIA_QUERY)
    const url = new URL(raw)
    assert.equal(raw.includes(TEST_API_KEY), false, 'permanent key leaked in media URL')
    for (const alias of ['apikey', 'api_key', 'apiKey']) {
      assert.equal(url.searchParams.has(alias), false, `credential parameter ${alias} was retained`)
    }
    assert.equal(url.searchParams.get('media_token'), 'test-signed-media-token')
  }
})

test('generated media URLs remove credential parameters supplied with media options', () => {
  const signer = { sign: () => 'test-signed-media-token' }
  const raw = buildSelfApiUrl(requestWith(signer), MEDIA_PATH, {
    ...MEDIA_QUERY,
    apikey: TEST_API_KEY,
    api_key: TEST_API_KEY,
    apiKey: TEST_API_KEY
  })
  const url = new URL(raw)
  assert.equal(raw.includes(TEST_API_KEY), false)
  for (const alias of ['apikey', 'api_key', 'apiKey']) {
    assert.equal(url.searchParams.has(alias), false)
  }
  assert.equal(url.searchParams.get('media_token'), 'test-signed-media-token')
})

test('generated media URL carries an expiring signature bound to the actor and media request', () => {
  const signer = createSigner({ ttlSeconds: 60 })
  const url = new URL(buildSelfApiUrl(
    requestWith(signer, { headers: { 'x-api-key': TEST_API_KEY } }),
    MEDIA_PATH,
    MEDIA_QUERY
  ))
  assert.equal(url.origin, 'https://media.example.test')
  assert.equal(url.pathname, MEDIA_PATH)
  assert.equal(url.searchParams.get('url'), MEDIA_QUERY.url)
  assert.equal(url.searchParams.get('quality'), MEDIA_QUERY.quality)
  const token = url.searchParams.get('media_token')
  assert.ok(token, 'media_token must authorize the generated media URL')
  url.searchParams.delete('media_token')
  assert.deepEqual(signer.verify(token, {
    path: url.pathname,
    query: Object.fromEntries(url.searchParams)
  }), { ...ACTOR, expiresAt: START_MS / 1000 + 60 })
})

test('signed media claims use a 900-second default lifetime', () => {
  const signer = createSigner()
  const token = signer.sign({ path: MEDIA_PATH, query: MEDIA_QUERY, ...ACTOR })
  assert.deepEqual(signer.verify(token, { path: MEDIA_PATH, query: MEDIA_QUERY }), {
    ...ACTOR,
    expiresAt: START_MS / 1000 + 900
  })
})

test('signed media expires exactly at the expiration time', () => {
  let clock = START_MS
  const signer = createSigner({ ttlSeconds: 60, now: () => clock })
  const token = signer.sign({ path: MEDIA_PATH, query: MEDIA_QUERY, ...ACTOR })
  clock = START_MS + 59999
  assert.ok(signer.verify(token, { path: MEDIA_PATH, query: MEDIA_QUERY }))
  clock = START_MS + 60000
  assert.equal(signer.verify(token, { path: MEDIA_PATH, query: MEDIA_QUERY }), null)
  clock = START_MS + 61000
  assert.equal(signer.verify(token, { path: MEDIA_PATH, query: MEDIA_QUERY }), null)
})

test('signed media rejects tampered tokens', () => {
  const signer = createSigner()
  const token = signer.sign({ path: MEDIA_PATH, query: MEDIA_QUERY, ...ACTOR })
  for (const index of [0, Math.floor(token.length / 2)]) {
    const replacement = token[index] === 'A' ? 'B' : 'A'
    const tampered = token.slice(0, index) + replacement + token.slice(index + 1)
    assert.equal(signer.verify(tampered, { path: MEDIA_PATH, query: MEDIA_QUERY }), null)
  }
})

test('signed media rejects a different route', () => {
  const signer = createSigner()
  const token = signer.sign({ path: MEDIA_PATH, query: MEDIA_QUERY, ...ACTOR })
  assert.equal(signer.verify(token, { path: '/api/download/ytmp4', query: MEDIA_QUERY }), null)
})

test('signed media rejects changed, removed and additional media query parameters', () => {
  const signer = createSigner()
  const token = signer.sign({ path: MEDIA_PATH, query: MEDIA_QUERY, ...ACTOR })
  for (const query of [
    { ...MEDIA_QUERY, url: 'https://www.youtube.com/watch?v=another123' },
    { ...MEDIA_QUERY, quality: '320' },
    { url: MEDIA_QUERY.url },
    { ...MEDIA_QUERY, format: 'video' }
  ]) {
    assert.equal(signer.verify(token, { path: MEDIA_PATH, query }), null)
  }
})

test('signed media rejects tokens created with a different secret', () => {
  const signer = createSigner()
  const token = signer.sign({ path: MEDIA_PATH, query: MEDIA_QUERY, ...ACTOR })
  const otherSigner = createSigner({ secret: 'different-media-test-only-secret' })
  assert.equal(otherSigner.verify(token, { path: MEDIA_PATH, query: MEDIA_QUERY }), null)
})

test('signed media rejects malformed tokens without throwing', () => {
  const signer = createSigner()
  const token = signer.sign({ path: MEDIA_PATH, query: MEDIA_QUERY, ...ACTOR })
  for (const invalid of ['', 'not-a-token', '.', 'a.b', null, undefined, `${token}.extra`]) {
    assert.equal(signer.verify(invalid, { path: MEDIA_PATH, query: MEDIA_QUERY }), null)
  }
})
