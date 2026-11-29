const test = require('node:test')
const assert = require('node:assert/strict')
const { createMetadataService, queryText, integer, mbid, paced } = require('../src/lib/metadataProviders')
const register = require('../src/api/search/metadata')
const tools = require('../src/api/tools/local-utilities')

test('metadata search normalizes MusicBrainz and escapes literal queries', async () => {
  let calls = 0
  const service = createMetadataService({ env: { MUSICBRAINZ_ENABLED: '1', MUSICBRAINZ_CONTACT: 'test@example.test' }, http: { get: async (url, options) => {
    calls++
    assert.equal(url, 'https://musicbrainz.org/ws/2/recording')
    assert.equal(options.params.query, 'recording:"A \\"B\\""')
    assert.equal(options.maxRedirects, 0)
    return { data: { count: 1, recordings: [{ id: 'id', title: 'Song', length: 123, 'artist-credit': [{ name: 'Artist', artist: { id: 'artist' } }] }] } }
  } } })
  const result = await service.musicSearch('recording', 'A "B"', 10)
  assert.equal(result.items[0].artists[0].name, 'Artist')
  assert.equal(result.items[0].durationMs, 123)
  await service.musicSearch('recording', 'A "B"', 10)
  assert.equal(calls, 1)
})

test('providers require explicit activation and inputs are validated', async () => {
  const service = createMetadataService({ env: {} })
  await assert.rejects(service.musicSearch('artist', 'Name', 10), { statusCode: 503 })
  await assert.rejects(service.jikan('/top/anime', {}, x => x), { statusCode: 503 })
  for (const value of ['', [], {}, 'x'.repeat(201)]) assert.throws(() => queryText(value), { statusCode: 400 })
  assert.throws(() => integer('0', undefined, 25), { statusCode: 400 })
  assert.throws(() => mbid('bad'), { statusCode: 400 })
})

test('provider pacing rejects concurrent calls rather than building an unbounded queue', async () => {
  const gate = paced(1100, () => 100)
  let release
  const pending = gate(() => new Promise(resolve => { release = resolve }))
  await assert.rejects(gate(() => 1), { code: 'PROVIDER_BUSY' })
  release(42)
  assert.equal(await pending, 42)
  await assert.rejects(gate(() => 1), { code: 'PROVIDER_BUSY' })
})

test('Jikan normalizes results and forwards cancellation', async () => {
  const service = createMetadataService({ env: { JIKAN_METADATA_ENABLED: '1' }, http: { get: async (url, options) => {
    assert.equal(url, 'https://api.jikan.moe/v4/top/anime')
    assert.equal(options.params.sfw, true)
    assert.ok(options.signal)
    return { data: { data: [{ mal_id: 1, title: 'Anime', score: 8 }], pagination: { has_next_page: true } } }
  } } })
  const handlers = {}
  register({ get: (path, fn) => { handlers[path] = fn } }, service)
  const response = await handlers['/anime/top']({ query: {} }, { json: x => x })
  assert.equal(response.result.items[0].title, 'Anime')
  assert.equal(response.result.pagination.has_next_page, true)
})

test('local utility routes handle text, JSON, duplicate URL keys and secure tokens', () => {
  const handlers = {}
  tools({ get: (path, fn) => { handlers[path] = fn } })
  let status, headers = {}
  const res = { json: x => x, status: x => { status = x; return res }, setHeader: (k, v) => { headers[k] = v } }
  const call = (name, query) => handlers['/tools/' + name]({ query }, res)
  assert.deepEqual(call('text-stats', { text: 'a 😀' }).result, { characters: 3, bytes: 6, words: 2, lines: 1 })
  assert.equal(call('json-format', { text: '{"a":1}' }).result.text, '{\n  "a": 1\n}')
  assert.equal(call('json-format', { text: 'bad' }).status, false)
  assert.equal(status, 400)
  assert.deepEqual(call('url-parse', { url: 'https://example.test/?a=1&a=2' }).result.query, [['a','1'],['a','2']])
  const a = call('random-token', {}).result.token, b = call('random-token', {}).result.token
  assert.equal(a.length, 43)
  assert.notEqual(a, b)
  assert.equal(headers['Cache-Control'], 'no-store')
})
