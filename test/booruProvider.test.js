'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { normalizePosts } = require('../src/lib/booruProvider')

test('booru posts are reduced to valid media URLs', () => {
  assert.deepEqual(normalizePosts([{ id: 1, file_url: 'https://cdn/a.jpg' }, { id: 2, file_url: 'javascript:bad' }]), [
    { id: '1', url: 'https://cdn/a.jpg', type: 'image' }
  ])
})

test('normalizePosts rejects credentialed URLs and filters explicit ratings in safeOnly mode', () => {
  const posts = [
    { id: 1, file_url: 'https://user:pass@cdn/creds.jpg', rating: 'g' },
    { id: 2, file_url: 'https://cdn/explicit.jpg', rating: 'e' },
    { id: 3, file_url: 'https://cdn/questionable.jpg', rating: 'q' },
    { id: 4, file_url: 'https://cdn/nsfw.jpg', rating: 'explicit' },
    { id: 5, file_url: 'https://cdn/safe.jpg', rating: 'g' }
  ]
  assert.deepEqual(normalizePosts(posts, { safeOnly: true }), [
    { id: '5', url: 'https://cdn/safe.jpg', type: 'image' }
  ])
  assert.deepEqual(normalizePosts(posts, { safeOnly: false }).map(p => p.id), ['2', '3', '4', '5'])
})

test('/search/booru rejects empty query with 400', async () => {
  const register = require('../src/api/search/booru')
  const handlers = {}
  register({ get(path, fn) { handlers[path] = fn } })
  const res = { code: 200, body: null, status(n) { this.code = n; return this }, json(v) { this.body = v; return this } }
  await handlers['/search/booru']({ query: { q: '   ' } }, res)
  assert.equal(res.code, 400)
  assert.equal(res.body.status, false)
})
