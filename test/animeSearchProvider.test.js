'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { normalizeAniList, searchAnime } = require('../src/lib/animeSearchProvider')

test('normalizes AniList media into the public anime contract', () => {
  const result = normalizeAniList([{ id: 20, title: { romaji: 'Naruto', english: 'Naruto' }, siteUrl: 'https://anilist.co/anime/20', coverImage: { extraLarge: 'image.jpg' }, status: 'FINISHED', format: 'TV', description: '<b>Ninja</b>', averageScore: 79 }])
  assert.deepEqual(result, [{ title: 'Naruto', link: 'https://anilist.co/anime/20', image: 'image.jpg', status: 'FINISHED', type: 'TV', synopsis: 'Ninja', score: 7.9 }])
})

test('falls back to AniList when Jikan fails', async () => {
  const http = {
    get: async () => { throw new Error('Jikan down') },
    post: async () => ({ data: { data: { Page: { media: [{ id: 1, title: { romaji: 'Fallback' }, siteUrl: 'https://anilist.co/anime/1', coverImage: {}, status: 'FINISHED', format: 'TV', averageScore: 80 }] } } } })
  }
  const result = await searchAnime('fallback', { http })
  assert.equal(result[0].title, 'Fallback')
})
