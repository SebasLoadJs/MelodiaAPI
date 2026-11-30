'use strict'

const axios = require('axios')
const { createProviderChain } = require('./providerChain')

const mangaChain = createProviderChain({ name: 'manga-search', timeoutMs: 13_000, cacheTtlMs: 10 * 60_000, validate: value => Array.isArray(value) && value.length > 0 })

function stripHtml(value) {
  return String(value || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() || null
}

function normalizeJikan(item) {
  return {
    title: item.title || null, titleJapanese: item.title_japanese || null,
    chapters: item.chapters ?? null, volumes: item.volumes ?? null, type: item.type || null,
    status: item.status || null, score: item.score ?? null, members: item.members ?? null,
    favorites: item.favorites ?? null, authors: (item.authors || []).map(author => author.name).filter(Boolean),
    synopsis: item.synopsis || null, background: item.background || null, url: item.url || null,
    image: item.images?.jpg?.large_image_url || item.images?.jpg?.image_url || null
  }
}

function normalizeAniList(item) {
  return {
    title: item.title?.english || item.title?.romaji || item.title?.native || null,
    titleJapanese: item.title?.native || null, chapters: item.chapters ?? null, volumes: item.volumes ?? null,
    type: item.format || null, status: item.status || null,
    score: typeof item.averageScore === 'number' ? item.averageScore / 10 : null,
    members: null, favorites: null,
    authors: (item.staff?.edges || []).filter(edge => /story|art/i.test(edge.role || '')).map(edge => edge.node?.name?.full).filter(Boolean),
    synopsis: stripHtml(item.description), background: null, url: item.siteUrl || null,
    image: item.coverImage?.extraLarge || item.coverImage?.large || null
  }
}

async function searchManga(query, options = {}) {
  const http = options.http || axios
  const providers = [{ name: 'anilist', run: async ({ signal }) => {
    const response = await http.post('https://graphql.anilist.co', {
      query: 'query ($search: String!) { Page(page: 1, perPage: 10) { media(search: $search, type: MANGA, isAdult: false) { title { romaji english native } siteUrl coverImage { extraLarge large } status format description averageScore chapters volumes staff { edges { role node { name { full } } } } } } }',
      variables: { search: String(query || '') }
    }, { timeout: 12_000, signal, headers: { Accept: 'application/json', 'Content-Type': 'application/json' } })
    return (response.data?.data?.Page?.media || []).map(normalizeAniList)
  } }, { name: 'jikan', run: async ({ signal }) => {
    const response = await http.get('https://api.jikan.moe/v4/manga', { timeout: 12_000, signal, params: { q: query, limit: 10, sfw: true } })
    return (response.data?.data || []).map(normalizeJikan)
  } }]
  const result = await mangaChain.run(providers, { cacheKey: String(query).trim().toLowerCase(), cache: !options.http, signal: options.signal })
  if (result.value) return result.value
  throw new Error('No hay proveedores de manga disponibles.')
}

module.exports = { searchManga, normalizeJikan, normalizeAniList }
