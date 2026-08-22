'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const route = require('../src/api/download/xvideos')

test('XVideos URL validation rejects lookalike domains', () => {
  assert.equal(route.validXvideosUrl('https://www.xvideos.com/video.test'), 'https://www.xvideos.com/video.test')
  assert.equal(route.validXvideosUrl('https://xvideos.com.evil.test/video'), null)
})
