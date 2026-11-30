'use strict'

const axios = require('axios')
const { normalizeGifResults } = require('./contentProviders')
const { createProviderChain } = require('./providerChain')

const gifChain = createProviderChain({
  name: 'gif-search',
  timeoutMs: 10_000,
  cacheTtlMs: 5 * 60_000,
  cacheMax: 300,
  validate: value => Array.isArray(value) && value.length > 0
})

function isValidHttpsGifUrl(value) {
  try {
    const parsed = new URL(String(value || '').trim())
    return parsed.protocol === 'https:' && !parsed.username && !parsed.password && /\.gif$/i.test(parsed.pathname)
  } catch {
    return false
  }
}

function onlyGifFiles(items) {
  return normalizeGifResults(items).filter(item => isValidHttpsGifUrl(item.gif))
}

function configuredSources() {
  const primary = String(process.env.GIF_SEARCH_API_URLS || process.env.GIF_SEARCH_API_URL || 'https://gifsnap.com/api/v1/gifs/search')
    .split(',').map(value => value.trim()).filter(Boolean)
  const reseller = String(process.env.GIF_RESELLER_API_URL || '').trim()
  return reseller ? [...primary, reseller] : primary
}

async function searchGifs(query, options = {}) {
  const http = options.http || axios
  const limit = Math.min(20, Math.max(1, Number(options.limit) || 10))
  const urls = options.sources || configuredSources()
  const providers = urls.map((upstream, index) => ({
    name: index === urls.length - 1 && process.env.GIF_RESELLER_API_URL === upstream ? 'reseller' : `gif-source-${index + 1}`,
    run: async ({ signal }) => {
      const headers = {}
      if (process.env.GIF_RESELLER_API_URL === upstream && process.env.GIF_RESELLER_API_KEY) {
        headers.Authorization = `Bearer ${process.env.GIF_RESELLER_API_KEY}`
      }
      const response = await http.get(upstream, { timeout: 10_000, signal, headers, params: { q: query, page: 1, limit } })
      return onlyGifFiles(response.data?.data || response.data?.result || response.data).slice(0, limit)
    }
  }))
  const result = await gifChain.run(providers, {
    cacheKey: `${String(query).trim().toLowerCase()}:${limit}`,
    signal: options.signal,
    cache: !options.http && !options.sources
  })
  if (!result.value) {
    const error = new Error('No hay proveedores GIF disponibles.')
    error.code = 'GIF_PROVIDERS_UNAVAILABLE'
    error.providers = result.errors
    throw error
  }
  return result.value
}

module.exports = { searchGifs, gifChain, onlyGifFiles, isValidHttpsGifUrl }
