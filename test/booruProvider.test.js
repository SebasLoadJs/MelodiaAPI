'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { normalizePosts } = require('../src/lib/booruProvider')

test('booru posts are reduced to valid media URLs', () => {
  assert.deepEqual(normalizePosts([{ id: 1, file_url: 'https://cdn/a.jpg' }, { id: 2, file_url: 'javascript:bad' }]), [
    { id: '1', url: 'https://cdn/a.jpg', type: 'image' }
  ])
})
