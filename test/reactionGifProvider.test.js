'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { searchReactionGifs } = require('../src/lib/reactionGifProvider')
const { onlyGifFiles } = require('../src/lib/gifSearchProvider')

test('uses an exact action collection for slap', async () => {
  const calls = []
  const http = { get: async (url) => { calls.push(url); return { data: { link: 'https://cdn.test/slap.gif' } } } }
  const result = await searchReactionGifs('slap', { http })
  assert.match(calls[0], /\/slap\/gif$/)
  assert.deepEqual(result, [{ id: 'purrbot-slap', title: 'slap', mp4: null, gif: 'https://cdn.test/slap.gif' }])
})

test('falls back to GIF search for actions without a dedicated collection', async () => {
  const http = { get: async (_url, config) => ({ data: { data: [{ id: '1', title: config?.params?.q || 'anime custom', url: 'https://cdn.test/custom.gif' }] } }) }
  const result = await searchReactionGifs('custompose', { http })
  assert.equal(result[0].title, 'anime custompose')
})

test('uses nekos.best and otakugifs when purrbot lacks or fails an action', async () => {
  const nekosHttp = {
    get: async (url) => {
      if (url.includes('nekos.best')) return { data: { results: [{ anime_name: 'Frieren', url: 'https://nekos.best/api/v2/wave/1.gif' }] } }
      throw new Error('unexpected')
    }
  }
  const nekosRes = await searchReactionGifs('wave', { http: nekosHttp })
  assert.deepEqual(nekosRes, [{ id: 'nekos-wave-0', title: 'Frieren', mp4: null, gif: 'https://nekos.best/api/v2/wave/1.gif' }])

  const otakuHttp = {
    get: async (url) => {
      if (url.includes('otakugifs.xyz')) return { data: { url: 'https://cdn.otakugifs.xyz/gifs/run.gif' } }
      throw new Error('down')
    }
  }
  const otakuRes = await searchReactionGifs('run', { http: otakuHttp })
  assert.deepEqual(otakuRes, [{ id: 'otakugifs-run', title: 'run', mp4: null, gif: 'https://cdn.otakugifs.xyz/gifs/run.gif' }])
})

test('removes WebP files from reaction results', async () => {
  const http = { get: async () => ({ data: { data: [
    { id: 'webp', title: 'Wrong', url: 'https://cdn.test/wrong.webp' },
    { id: 'gif', title: 'Right', url: 'https://cdn.test/right.gif' }
  ] } }) }
  const result = await searchReactionGifs('punch', { http })
  assert.deepEqual(result.map(item => item.gif), ['https://cdn.test/right.gif'])
})

test('onlyGifFiles rejects non-https, credentialed, malformed and non-gif URLs', () => {
  const items = onlyGifFiles([
    { id: '1', url: 'http://cdn.test/insecure.gif' },
    { id: '2', url: 'javascript:alert(1).gif' },
    { id: '3', url: 'https://user:pass@cdn.test/creds.gif' },
    { id: '4', url: 'https://cdn.test/notgif.png' },
    { id: '5', url: 'https://cdn.test/valid.GIF?size=small' }
  ])
  assert.deepEqual(items.map(i => i.gif), ['https://cdn.test/valid.GIF?size=small'])
})

test('searchReactionGifs validates purrbot URLs, bounds results and propagates AbortSignal', async () => {
  const httpBadPurrbot = {
    get: async (url) => {
      if (url.includes('purrbot.site')) return { data: { link: 'http://cdn.test/insecure.gif' } }
      return { data: { data: Array.from({ length: 15 }, (_, i) => ({ id: String(i), url: `https://cdn.test/${i}.gif` })) } }
    }
  }
  const res = await searchReactionGifs('hug', { http: httpBadPurrbot })
  assert.equal(res.length, 10)
  assert.ok(res.every(item => item.gif.startsWith('https://cdn.test/')))

  const controller = new AbortController()
  controller.abort(new Error('aborted by caller'))
  let called = false
  await assert.rejects(
    searchReactionGifs('hug', {
      signal: controller.signal,
      http: { get: async () => { called = true; return { data: {} } } }
    }),
    /aborted by caller/
  )
  assert.equal(called, false)
})
