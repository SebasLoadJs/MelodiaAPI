'use strict'

const axios = require('axios')
const { normalizeGifResults } = require('./contentProviders')

async function searchGifs(query, options = {}) {
  const http = options.http || axios
  const limit = Math.min(20, Math.max(1, Number(options.limit) || 10))
  const upstream = String(process.env.GIF_SEARCH_API_URL || 'https://gifsnap.com/api/v1/gifs/search').trim()
  const response = await http.get(upstream, { timeout: 10_000, params: { q: query, page: 1, limit } })
  return normalizeGifResults(response.data?.data || response.data?.result || response.data).slice(0, limit)
}

module.exports = { searchGifs }
