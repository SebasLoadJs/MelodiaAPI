'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { searchManga } = require('../src/lib/mangaSearchProvider')

test('manga search falls back to AniList', async () => {
  const http = {
    get: async () => { throw new Error('Jikan down') },
    post: async () => ({ data: { data: { Page: { media: [{ title: { romaji: 'Naruto' }, siteUrl: 'https://anilist.co/manga/1', coverImage: { large: 'image.jpg' }, status: 'FINISHED', format: 'MANGA', chapters: 700, volumes: 72, averageScore: 80, description: '<b>Ninja</b>', staff: { edges: [{ role: 'Story & Art', node: { name: { full: 'Masashi Kishimoto' } } }] } }] } } } })
  }
  const result = await searchManga('naruto', { http })
  assert.equal(result[0].title, 'Naruto')
  assert.equal(result[0].authors[0], 'Masashi Kishimoto')
})
