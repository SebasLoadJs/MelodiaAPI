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
