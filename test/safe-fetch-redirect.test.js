const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const { Headers } = require('node-fetch')
const safeFetch = require('../src/lib/safeFetch')

async function server(t, handler) {
  const instance = http.createServer(handler)
  await new Promise(resolve => instance.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => { instance.close(resolve); instance.closeAllConnections?.() }))
  return 'http://127.0.0.1:' + instance.address().port
}

test('cross-origin redirects remove credentials for object, tuple and Headers inputs', async t => {
  const target = await server(t, (req, res) => res.end(JSON.stringify(req.headers)))
  const source = await server(t, (_req, res) => { res.writeHead(302, { Location: target }); res.end() })
  const entries = [['Authorization', 'Bearer test'], ['Cookie', 'a=b'], ['X-API-Key', 'test'], ['X-Auth-Token', 'test'], ['Accept', 'application/json']]
  for (const headers of [Object.fromEntries(entries), entries, new Headers(entries)]) {
    const response = await safeFetch(source, { headers })
    const received = await response.json()
    for (const key of ['authorization', 'cookie', 'x-api-key', 'x-auth-token']) assert.equal(received[key], undefined)
    assert.equal(received.accept, 'application/json')
  }
})

test('303 drops POST body headers and preserves HEAD method', async t => {
  let observed
  const origin = await server(t, (req, res) => {
    if (req.url === '/redirect') { req.resume(); res.writeHead(303, { Location: '/target' }); return res.end() }
    observed = { method: req.method, headers: req.headers }
    res.end()
  })
  const post = await safeFetch(origin + '/redirect', { method: 'POST', body: 'abc', headers: { 'Content-Type': 'text/plain', 'Content-Length': '3' } })
  await post.text()
  assert.equal(observed.method, 'GET')
  assert.equal(observed.headers['content-length'], undefined)
  assert.equal(observed.headers['content-type'], undefined)
  const head = await safeFetch(origin + '/redirect', { method: 'HEAD' })
  await head.text()
  assert.equal(observed.method, 'HEAD')
})
