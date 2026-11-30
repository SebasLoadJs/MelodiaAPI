'use strict'

const axios = require('axios')
const { createProviderChain } = require('./providerChain')

const animeChain = createProviderChain({ name: 'anime-search', timeoutMs: 13_000, cacheTtlMs: 10 * 60_000, validate: value => Array.isArray(value) && value.length > 0 })

function stripHtml(value) {
  return String(value || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() || null
}

function normalizeAniList(items) {
  return (Array.isArray(items) ? items : []).map(item => ({
    title: item?.title?.english || item?.title?.romaji || item?.title?.native || null,
    link: item?.siteUrl || null,
    image: item?.coverImage?.extraLarge || item?.coverImage?.large || null,
    status: item?.status || null,
    type: item?.format || null,
    synopsis: stripHtml(item?.description),
    score: typeof item?.averageScore === 'number' ? item.averageScore / 10 : null
  }))
}

function normalizeJikan(items) {
  return (Array.isArray(items) ? items : []).map(item => ({
    title: item?.title || null,
    link: item?.url || null,
    image: item?.images?.jpg?.large_image_url || item?.images?.jpg?.image_url || null,
    status: item?.status || null,
    type: item?.type || null,
    synopsis: item?.synopsis || null,
    score: typeof item?.score === 'number' ? item.score : null
  }))
}

async function searchAnime(query, options = {}) {
  const http = options.http || axios
  const providers = [{ name: 'anilist', run: async ({ signal }) => {
    const response = await http.post('https://graphql.anilist.co', {
      query: 'query ($search: String!) { Page(page: 1, perPage: 12) { media(search: $search, type: ANIME, isAdult: false) { id title { romaji english native } siteUrl coverImage { extraLarge large } status format description averageScore } } }',
      variables: { search: String(query || '') }
    }, {
      timeout: 12000, signal,
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' }
    })
    return normalizeAniList(response.data?.data?.Page?.media)
  } }, { name: 'jikan', run: async ({ signal }) => {
    const response = await http.get('https://api.jikan.moe/v4/anime', {
      params: { q: query, limit: 12 },
      timeout: 12000, signal,
      headers: { Accept: 'application/json', 'User-Agent': 'MelodiaAPI/1.2' }
    })
    return normalizeJikan(response.data?.data)
  } }]
  const result = await animeChain.run(providers, { cacheKey: String(query).trim().toLowerCase(), cache: !options.http, signal: options.signal })
  if (result.value) return result.value
  throw new Error('No hay proveedores de anime disponibles.')
}

module.exports = { searchAnime, normalizeAniList, normalizeJikan }
