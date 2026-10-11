const test = require('node:test')
const assert = require('node:assert/strict')
const { createMediaSigner } = require('../src/lib/signedMedia')
const { authorizeMedia } = require('../src/lib/mediaAuthorization')

test('signed downloads immediately reject revoked keys and other users', async () => {
  const signer = createMediaSigner({ secret: 'only-for-test' })
  const path = '/download/ytmp3'
  const query = { raw: '1', url: 'https://youtu.be/dQw4w9WgXcQ' }
  const token = signer.sign({ path, query, userId: 'alice', apiKeyId: 'key' })
  const req = { method: 'GET', path, query: { ...query, media_token: token } }
  const allowed = await authorizeMedia(req, { signer, findKey: async () => ({ id: 'key', userId: 'alice' }) })
  assert.equal(allowed.userId, 'alice')
  assert.equal(await authorizeMedia(req, { signer, findKey: async () => null }), null)
  assert.equal(await authorizeMedia(req, { signer, findKey: async () => ({ id: 'key', userId: 'bob' }) }), null)
})

test('signed media never grants a POST or a non-media operation', async () => {
  const signer = createMediaSigner({ secret: 'only-for-test' })
  for (const [method, path, query] of [['POST', '/download/ytmp3', { raw: '1' }], ['GET', '/tools/uuid', {}]]) {
    const token = signer.sign({ path, query, userId: 'alice', apiKeyId: 'key' })
    assert.equal(await authorizeMedia({ method, path, query: { ...query, media_token: token } }, { signer }), null)
  }
})
