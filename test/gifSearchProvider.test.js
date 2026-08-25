'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { searchGifs } = require('../src/lib/gifSearchProvider')

test('GIF search normalizes and limits provider results', async () => {
  const http = { get: async () => ({ data: { data: [
    { id: 'webp', title: 'No es GIF', url: 'https://cdn/a.webp' },
    { id: '1', title: 'Abrazo', url: 'https://cdn/a.gif' }
  ] } }) }
  const result = await searchGifs('anime hug', { http, limit: 1 })
  assert.deepEqual(result, [{ id: '1', title: 'Abrazo', mp4: null, gif: 'https://cdn/a.gif' }])
})
