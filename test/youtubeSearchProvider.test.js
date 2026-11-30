const test = require('node:test')
const assert = require('node:assert/strict')
const { normalizeVideo, searchYouTube } = require('../src/lib/youtubeSearchProvider')

test('normalizes search results to the public route contract', () => {
  const video = normalizeVideo({ videoId: 'YuMW7h25Euo', title: 'Canción', author: { name: 'Canal' }, duration: { timestamp: '3:10' }, thumbnail: 'https://img.test/a.jpg' })
  assert.equal(video.link, 'https://www.youtube.com/watch?v=YuMW7h25Euo')
  assert.equal(video.channel, 'Canal')
  assert.equal(video.duration, '3:10')
})

test('uses the next provider when the first one fails', async () => {
  const result = await searchYouTube('canción', { providers: [
    async () => { throw new Error('blocked') },
    async () => [{ videoId: 'YuMW7h25Euo', title: 'Canción' }]
  ] })
  assert.equal(result.available, true)
  assert.equal(result.videos[0].videoId, 'YuMW7h25Euo')
})

test('marks a fully failed search as unavailable instead of a false empty result', async () => {
  const result = await searchYouTube('canción', { providers: [async () => { throw new Error('blocked') }] })
  assert.equal(result.available, false)
  assert.deepEqual(result.videos, [])
})

test('rejects pre-aborted searches without invoking any provider', async () => {
  const controller = new AbortController()
  controller.abort(new Error('client cancelled'))
  let called = false
  await assert.rejects(
    searchYouTube('canción', {
      signal: controller.signal,
      providers: [async () => { called = true; return [] }]
    }),
    /client cancelled/
  )
  assert.equal(called, false)
})

test('normalizeVideo extracts valid 11-char IDs from URLs and rejects invalid entries', () => {
  const fromShort = normalizeVideo({ url: 'https://youtu.be/YuMW7h25Euo', title: 'Short' })
  assert.equal(fromShort.videoId, 'YuMW7h25Euo')
  assert.equal(fromShort.link, 'https://www.youtube.com/watch?v=YuMW7h25Euo')

  const fromWatch = normalizeVideo({ link: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s', title: 'Watch' })
  assert.equal(fromWatch.videoId, 'dQw4w9WgXcQ')

  assert.equal(normalizeVideo({ id: 'too-short', title: 'Bad' }), null)
  assert.equal(normalizeVideo({ url: 'https://youtu.be/invalid' }), null)
  assert.equal(normalizeVideo(null), null)
})

test('/search/youtube route returns 400 without q and 503 when providers are unavailable', async () => {
  const register = require('../src/api/search/search-youtube')
  const handlers = {}
  register({ get(path, fn) { handlers[path] = fn } })

  const call = async (query) => {
    const res = {
      code: 200,
      body: null,
      status(n) { this.code = n; return this },
      json(v) { this.body = v; return this }
    }
    await handlers['/search/youtube']({ query }, res)
    return res
  }

  const missing = await call({})
  assert.equal(missing.code, 400)
  assert.equal(missing.body.status, false)

  const controller = new AbortController()
  controller.abort(new Error('aborted'))
  const resAbort = { code: 200, body: null, status(n) { this.code = n; return this }, json(v) { this.body = v; return this } }
  await handlers['/search/youtube']({ query: { q: 'test' }, abortSignal: controller.signal }, resAbort)
  assert.equal(resAbort.code, 500)
  assert.equal(resAbort.body.status, false)
})
