const test = require('node:test')
const assert = require('node:assert/strict')
process.env.API_AUTH_MODE = 'off'
process.env.MONITOR_ENABLED = '0'
process.env.AUTH_SECRET = 'test-only-v1-contract'
const app = require('../index')
const http = require('node:http')

test('/v1 returns consistent success, validation and unknown-route responses', async t => {
  const server = http.createServer(app)
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => server.close(resolve)))
  const base = `http://127.0.0.1:${server.address().port}`
  const ok = await (await fetch(base + '/v1/tools/uuid')).json()
  assert.equal(ok.success, true)
  assert.ok(ok.data)
  assert.ok(ok.meta.requestId)
  assert.equal(ok.meta.creditsUsed, 0)
  for (const [path, status] of [['/v1/search/youtube', 400], ['/v1/no-such-operation', 404]]) {
    const response = await fetch(base + path)
    assert.equal(response.status, status)
    const result = await response.json()
    assert.equal(result.success, false)
    assert.equal(typeof result.error.code, 'string')
    assert.ok(result.meta.requestId)
  }
})

test('OpenAPI covers versioned catalog endpoints and excludes permanent query keys', () => {
  const { catalog, openapiDocument } = require('../src/lib/v1Contract')
  const spec = openapiDocument()
  assert.equal(spec.openapi, '3.1.0')
  for (const item of catalog) assert.ok(spec.paths['/v1' + item.legacyPath])
  for (const path of Object.values(spec.paths)) for (const param of path.get?.parameters || []) assert.notEqual(param.name, 'apikey')
})
