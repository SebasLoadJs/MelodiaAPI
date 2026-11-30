'use strict'

const axios = require('axios')
const { createProviderChain } = require('./providerChain')

const booruChain = createProviderChain({ name: 'booru-search', timeoutMs: 13_000, cacheTtlMs: 3 * 60_000, validate: value => Array.isArray(value) && value.length > 0 })

const UNSAFE_RATINGS = new Set(['q', 'e', 'questionable', 'explicit', 'nsfw'])

function normalizePosts(items, { safeOnly = false } = {}) {
  return (Array.isArray(items) ? items : []).map((post, index) => {
    if (safeOnly && post?.rating != null && UNSAFE_RATINGS.has(String(post.rating).trim().toLowerCase())) return null
    const value = post?.file_url || post?.large_file_url || post?.image || post?.url || post?.media_asset?.variants?.[0]?.url
    let parsed
    try { parsed = new URL(String(value || '')) } catch { return null }
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return null
    const pathname = parsed.pathname.toLowerCase()
    const type = /\.(mp4|webm)$/.test(pathname) ? 'video' : /\.(gif)$/.test(pathname) ? 'gif' : /\.(jpe?g|png|webp)$/.test(pathname) ? 'image' : null
    return type ? { id: String(post?.id || index), url: parsed.toString(), type } : null
  }).filter(Boolean)
}

async function searchBooru(query, options = {}) {
  const http = options.http || axios
  const adult = options.adult === true
  const sources = adult ? [
    ['https://rule34.xxx/index.php', { page: 'dapi', s: 'post', q: 'index', json: 1, limit: 50, tags: query }],
    ['https://danbooru.donmai.us/posts.json', { limit: 50, tags: query }]
  ] : [
    ['https://safebooru.org/index.php', { page: 'dapi', s: 'post', q: 'index', json: 1, limit: 50, tags: query }],
    ['https://danbooru.donmai.us/posts.json', { limit: 50, tags: `${query} rating:general` }]
  ]
  const providers = sources.map(([url, params], index) => ({ name: `booru-${adult ? 'adult' : 'safe'}-${index + 1}`, run: async ({ signal }) => {
      const response = await http.get(url, { timeout: 12_000, signal, params, headers: { Accept: 'application/json', 'User-Agent': 'MelodiaAPI/1.0' } })
      return normalizePosts(response.data?.post || response.data?.data || response.data, { safeOnly: !adult })
  } }))
  const result = await booruChain.run(providers, { cacheKey: `${adult}:${String(query).trim().toLowerCase()}`, cache: !options.http, signal: options.signal })
  return result.value || []
}

module.exports = { normalizePosts, searchBooru }
