'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { assertYouTubeUrl } = require('../src/lib/youtubeUrl')

test('assertYouTubeUrl accepts canonical YouTube hosts', () => {
  assert.equal(assertYouTubeUrl('https://youtu.be/abc123'), 'https://youtu.be/abc123')
  assert.equal(assertYouTubeUrl('https://www.youtube.com/watch?v=abc123'), 'https://www.youtube.com/watch?v=abc123')
  assert.equal(assertYouTubeUrl('https://music.youtube.com/watch?v=abc123'), 'https://music.youtube.com/watch?v=abc123')
  assert.equal(assertYouTubeUrl('https://www.youtube-nocookie.com/embed/abc123'), 'https://www.youtube-nocookie.com/embed/abc123')
  assert.equal(assertYouTubeUrl('https://www.youtube.com/shorts/abc123'), 'https://www.youtube.com/shorts/abc123')
})

test('assertYouTubeUrl rejects lookalikes, credentials and internal URLs', () => {
  for (const value of [
    'https://youtube.com.evil.example/watch?v=x',
    'https://evil-youtube.com/watch?v=x',
    'http://127.0.0.1/watch?v=x',
    'https://user:pass@youtube.com/watch?v=x',
    'file:///etc/passwd',
    'javascript:alert(1)',
    ''
  ]) {
    assert.throws(() => assertYouTubeUrl(value), /YouTube invalida/)
  }
})
