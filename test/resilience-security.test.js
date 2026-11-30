'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const safeFetch = require('../src/lib/safeFetch')
const { createProviderChain } = require('../src/lib/providerChain')
const { createService } = require('../src/lib/serviceAdapters')

async function localServer(t, handler) {
  const instance = http.createServer(handler)
  await new Promise(resolve => instance.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => { instance.close(resolve); instance.closeAllConnections?.() }))
  return 'http://127.0.0.1:' + instance.address().port
}

test('providerChain safeError redacts secret query params and Bearer tokens', async () => {
  const chain = createProviderChain({ name: 'redact-test', logger: { warn() {} } })
  const res = await chain.run([{
    name: 'upstream',
    run: async () => {
      throw new Error('Request failed: https://api.test/v1?apikey=SECRET_KEY_123&token=TOK99 Bearer SECRET_BEARER_XYZ')
    }
  }])
  assert.equal(res.value, null)
  assert.equal(res.errors.length, 1)
  assert.equal(res.errors[0].message.includes('SECRET_KEY_123'), false)
  assert.equal(res.errors[0].message.includes('TOK99'), false)
  assert.equal(res.errors[0].message.includes('SECRET_BEARER_XYZ'), false)
  assert.match(res.errors[0].message, /\[REDACTED\]/)
})

test('serviceAdapters weather excludes apikey from cache key and preserves cache reuse across keys', async () => {
  let calls = 0
  const env = { OPEN_METEO_ENABLED: '1', OPEN_METEO_BASE_URL: 'http://127.0.0.1:8080', OPEN_METEO_API_KEY: 'SUPER_SECRET_OPENMETEO_KEY' }
  const svc = createService({
    env,
    http: {
      request: async () => {
        calls += 1
        return { data: { latitude: 1, longitude: 2, timezone: 'UTC', current: { temperature_2m: 20 }, current_units: {}, daily: { time: [] }, daily_units: {} } }
      }
    }
  })
  const first = await svc.weather(1, 2, 1)
  assert.equal(JSON.stringify(first).includes('SUPER_SECRET_OPENMETEO_KEY'), false)
  env.OPEN_METEO_API_KEY = 'ROTATED_SECRET_OPENMETEO_KEY'
  const second = await svc.weather(1, 2, 1)
  assert.equal(calls, 1)
  assert.deepEqual(first, second)
})

test('safeFetch enforces max redirects and max byte size limits', async t => {
  let hop = 0
  const base = await localServer(t, (req, res) => {
    if (req.url === '/big') {
      res.writeHead(200, { 'Content-Type': 'text/plain' })
      return res.end('x'.repeat(4096))
    }
    hop += 1
    res.writeHead(302, { Location: `/hop-${hop}` })
    res.end()
  })

  await assert.rejects(safeFetch(base + '/hop-0', { follow: 2 }), /Too many redirects/)
  const bigRes = await safeFetch(base + '/big', { size: 1024 })
  await assert.rejects(bigRes.text(), /over limit|maximum/i)
})

test('function.js createSafeLookup rejects private IPv4 and IPv4-mapped IPv6 addresses', () => {
  require('../function.js')
  const lookupPrivate = global.createSafeLookup((_host, _opts, cb) => cb(null, '169.254.169.254', 4))
  const lookupMapped = global.createSafeLookup((_host, _opts, cb) => cb(null, '::ffff:127.0.0.1', 6))
  const lookupHexMapped = global.createSafeLookup((_host, _opts, cb) => cb(null, '::ffff:7f00:0001', 6))
  const lookupPublic = global.createSafeLookup((_host, _opts, cb) => cb(null, '93.184.216.34', 4))

  for (const fn of [lookupPrivate, lookupMapped, lookupHexMapped]) {
    let err = null
    fn('example.test', {}, e => { err = e })
    assert.equal(err?.code, 'ERR_SSRF_PRIVATE_ADDRESS')
  }

  let okErr = null, okAddr = null
  lookupPublic('example.test', {}, (e, addr) => { okErr = e; okAddr = addr })
  assert.equal(okErr, null)
  assert.equal(okAddr, '93.184.216.34')
})
