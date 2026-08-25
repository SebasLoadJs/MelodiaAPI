'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { normalizeTikwm } = require('../src/lib/tiktokProvider')

test('normalizes Tikwm into the bot download contract', () => {
  const result = normalizeTikwm({ data: {
    title: 'Video', hdplay: '/video.mp4', music: '/audio.mp4',
    author: { nickname: 'Autor', unique_id: 'autor' }, duration: 12,
    play_count: 100, digg_count: 20, comment_count: 3, share_count: 4,
    create_time: 1700000000, music_info: { title: 'Sonido', author: 'Músico' }
  } })
  assert.equal(result.video_nowm, 'https://www.tikwm.com/video.mp4')
  assert.equal(result.audio_url, 'https://www.tikwm.com/audio.mp4')
  assert.equal(result.author.unique_id, 'autor')
  assert.deepEqual(result.stats, { views: 100, likes: 20, comments: 3, shares: 4, downloads: 0 })
  assert.equal(result.music.title, 'Sonido')
})

test('normalizes Tikwm photo posts', () => {
  const result = normalizeTikwm({ data: { images: ['/1.jpg', 'https://cdn.test/2.jpg'] } })
  assert.deepEqual(result.slides, [
    { number: 1, url: 'https://www.tikwm.com/1.jpg' },
    { number: 2, url: 'https://cdn.test/2.jpg' }
  ])
})
