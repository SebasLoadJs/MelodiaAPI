'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { normalizeAniList, searchAnime } = require('../src/lib/animeSearchProvider')

test('normalizes AniList media into the public anime contract', () => {
  const result = normalizeAniList([{ id: 20, title: { romaji: 'Naruto', english: 'Naruto' }, siteUrl: 'https://anilist.co/anime/20', coverImage: { extraLarge: 'image.jpg' }, status: 'FINISHED', format: 'TV', description: '<b>Ninja</b>', averageScore: 79 }])
  assert.deepEqual(result, [{ title: 'Naruto', link: 'https://anilist.co/anime/20', image: 'image.jpg', status: 'FINISHED', type: 'TV', synopsis: 'Ninja', score: 7.9 }])
})

test('falls back to Jikan when AniList fails', async () => {
  const http = {
    post: async () => { throw new Error('AniList down') },
    get: async () => ({ data: { data: [{ title: 'Fallback', url: 'https://myanimelist.net/anime/1', images: { jpg: {} }, status: 'Finished Airing', type: 'TV', score: 8.0 }] } })
  }
  const result = await searchAnime('fallback', { http })
  assert.equal(result[0].title, 'Fallback')
})
