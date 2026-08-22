'use strict'

const axios = require('axios')

function normalizePosts(items) {
  return (Array.isArray(items) ? items : []).map((post, index) => {
    const value = post?.file_url || post?.large_file_url || post?.image || post?.url || post?.media_asset?.variants?.[0]?.url
    let parsed
    try { parsed = new URL(String(value || '')) } catch { return null }
    if (parsed.protocol !== 'https:') return null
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
  for (const [url, params] of sources) {
    try {
      const response = await http.get(url, { timeout: 12_000, params, headers: { Accept: 'application/json', 'User-Agent': 'MelodiaAPI/1.0' } })
      const result = normalizePosts(response.data?.post || response.data?.data || response.data)
      if (result.length) return result
    } catch {}
  }
  return []
}

module.exports = { normalizePosts, searchBooru }
