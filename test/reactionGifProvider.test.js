'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { searchReactionGifs } = require('../src/lib/reactionGifProvider')

test('uses an exact action collection for slap', async () => {
  const calls = []
  const http = { get: async (url) => { calls.push(url); return { data: { link: 'https://cdn.test/slap.gif' } } } }
  const result = await searchReactionGifs('slap', { http })
  assert.match(calls[0], /\/slap\/gif$/)
  assert.deepEqual(result, [{ id: 'purrbot-slap', title: 'slap', mp4: null, gif: 'https://cdn.test/slap.gif' }])
})

test('falls back to GIF search for actions without a dedicated collection', async () => {
  const http = { get: async (_url, config) => ({ data: { data: [{ id: '1', title: config.params.q, url: 'https://cdn.test/run.gif' }] } }) }
  const result = await searchReactionGifs('run', { http })
  assert.equal(result[0].title, 'anime run')
})

test('removes WebP files from reaction results', async () => {
  const http = { get: async () => ({ data: { data: [
    { id: 'webp', title: 'Wrong', url: 'https://cdn.test/wrong.webp' },
    { id: 'gif', title: 'Right', url: 'https://cdn.test/right.gif' }
  ] } }) }
  const result = await searchReactionGifs('punch', { http })
  assert.deepEqual(result.map(item => item.gif), ['https://cdn.test/right.gif'])
})
