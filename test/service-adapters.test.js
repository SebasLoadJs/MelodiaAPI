const test = require('node:test')
const assert = require('node:assert/strict')
const { createService, language, coordinate } = require('../src/lib/serviceAdapters')
const register = require('../src/api/search/service-adapters')
const { openapiDocument } = require('../src/lib/v1Contract')
test('search normalizes links, enables safe search and caches results', async () => {
  let calls = 0
  const client = createService({ env: { SEARXNG_ENABLED: '1', SEARXNG_BASE_URL: 'http://searx:8080' }, http: { request: async opts => {
    calls++
    assert.equal(opts.url, 'http://searx:8080/search')
    assert.equal(opts.params.safesearch, 2)
    assert.equal(opts.maxRedirects, 0)
    return { data: { results: [{ title: 'Good', url: 'https://example.test/a' }, { title: 'Bad', url: 'javascript:alert(1)' }, { title: 'Other', url: 'https://example.test/b' }] } }
  } } })
  assert.equal((await client.search('news', 'hello', 1)).items.length, 1)
  assert.equal((await client.search('news', 'hello', 10)).items.length, 2)
  assert.equal(calls, 1)
})
test('translation posts private text and never caches it', async () => {
  let calls = 0
  const client = createService({ env: { LIBRETRANSLATE_ENABLED: '1', LIBRETRANSLATE_BASE_URL: 'http://translate:5000', LIBRETRANSLATE_API_KEY: 'test' }, http: { request: async opts => {
    calls++
    assert.equal(opts.method, 'POST')
    assert.equal(opts.data.q, 'Hello')
    assert.equal(opts.data.api_key, 'test')
    assert.equal(opts.params, undefined)
    return { data: { translatedText: 'Hola' } }
  } } })
  assert.equal((await client.translate('Hello', 'en', 'es')).text, 'Hola')
  await client.translate('Hello', 'en', 'es')
  assert.equal(calls, 2)
})
test('weather retains attribution and validates coordinates', async () => {
  const client = createService({ env: { OPEN_METEO_ENABLED: '1', OPEN_METEO_BASE_URL: 'https://weather.example.test' }, http: { request: async opts => {
    assert.equal(opts.params.latitude, -25.5)
    assert.equal(opts.params.forecast_days, 3)
    return { data: { current: { temperature_2m: 30 }, daily: {} } }
  } } })
  assert.match((await client.weather(-25.5, -57, 3)).attribution, /Open-Meteo/)
  assert.throws(() => coordinate('91', 90), { statusCode: 400 })
  assert.throws(() => coordinate([], 90), { statusCode: 400 })
  assert.throws(() => language('en/other'), { statusCode: 400 })
})
test('optional providers fail closed, POST methods are registered and documented', async () => {
  const client = createService({ env: {} })
  await assert.rejects(client.search('news', 'hi', 10), { statusCode: 503 })
  const handlers = {}
  register({ get: (p, fn) => { handlers['GET ' + p] = fn }, post: (p, fn) => { handlers['POST ' + p] = fn } }, client)
  assert.equal(Object.keys(handlers).length, 7)
  const spec = openapiDocument()
  for (const path of ['/v1/tools/translate', '/v1/tools/detect-language']) {
    assert.ok(spec.paths[path].post.requestBody)
    assert.equal(spec.paths[path].get, undefined)
  }
})
