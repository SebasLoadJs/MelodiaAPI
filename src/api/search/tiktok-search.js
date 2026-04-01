const axios = require('axios')

const CACHE_TTL_MS = Math.max(5_000, Number(process.env.TIKTOK_SEARCH_CACHE_TTL_MS || 5 * 60_000))
const CACHE_MAX_ENTRIES = Math.max(10, Number(process.env.TIKTOK_SEARCH_CACHE_MAX || 200))

// queryKey -> { expiresAt, value }
const _cache = new Map()

function cacheKey(query) {
  return String(query || '').trim().toLowerCase()
}

function cacheGet(key) {
  const k = String(key || '')
  if (!k) return null
  const hit = _cache.get(k)
  if (!hit) return null
  if (typeof hit.expiresAt === 'number' && hit.expiresAt <= Date.now()) {
    _cache.delete(k)
    return null
  }
  return hit.value
}

function cacheSet(key, value) {
  const k = String(key || '')
  if (!k) return
  _cache.set(k, { value, expiresAt: Date.now() + CACHE_TTL_MS })
  while (_cache.size > CACHE_MAX_ENTRIES) {
    const first = _cache.keys().next().value
    if (!first) break
    _cache.delete(first)
  }
}

function joinBase(base, pathOrUrl) {
  const v = typeof pathOrUrl === 'string' ? pathOrUrl.trim() : ''
  if (!v) return null
  if (/^https?:\/\//i.test(v)) return v
  if (v.startsWith('//')) return 'https:' + v
  if (v.startsWith('/')) return String(base || '').replace(/\/+$/, '') + v
  return String(base || '').replace(/\/+$/, '') + '/' + v
}

function isTransientAxiosError(e) {
  const code = e && e.code ? String(e.code) : ''
  const status = e && e.response && typeof e.response.status === 'number' ? e.response.status : 0
  if ([429, 500, 502, 503, 504].includes(status)) return true
  if (['ECONNRESET', 'ETIMEDOUT', 'ECONNABORTED', 'EAI_AGAIN', 'ENOTFOUND'].includes(code)) return true
  const msg = e && e.message ? String(e.message).toLowerCase() : ''
  if (msg.includes('timeout')) return true
  return false
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, Math.max(0, Number(ms) || 0)))
}

async function tikwmSearchOnce(endpoint, query) {
  const body = new URLSearchParams()
  body.set('keywords', String(query || ''))
  body.set('count', '15')
  body.set('cursor', '0')
  body.set('web', '1')
  body.set('hd', '1')

  const resp = await axios.post(endpoint, body.toString(), {
    headers: {
      Accept: 'application/json, text/plain, */*',
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      Origin: 'https://tikwm.com',
      Referer: 'https://tikwm.com/',
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36'
    },
    timeout: 20000,
    maxContentLength: 1024 * 1024 * 8,
    validateStatus: (s) => s >= 200 && s < 400
  })
  return resp.data
}

async function ttSearch(query) {
  const q = String(query || '').trim()
  if (!q) throw new Error('Parametro "q" es requerido.')

  const baseURL = 'https://tikwm.com'
  const endpoints = ['https://tikwm.com/api/feed/search', 'https://www.tikwm.com/api/feed/search']

  let data = null
  let lastErr = null

  for (let attempt = 1; attempt <= 3; attempt++) {
    for (const endpoint of endpoints) {
      try {
        data = await tikwmSearchOnce(endpoint, q)
        lastErr = null
        break
      } catch (e) {
        lastErr = e
        data = null
      }
    }

    if (data) break
    const transient = lastErr ? isTransientAxiosError(lastErr) : false
    if (attempt < 3 && transient) {
      await sleep(350 * attempt)
      continue
    }
    break
  }

  if (!data) {
    const msg = lastErr && lastErr.message ? lastErr.message : 'TikWM request failed'
    throw new Error(String(msg))
  }

  const list = data && data.data && Array.isArray(data.data.videos) ? data.data.videos : null
  if (!list) throw new Error('Respuesta inesperada de TikWM.')

  const videos = list.map((video) => {
    const out = { ...video }
    out.play = joinBase(baseURL, out.play)
    out.wmplay = joinBase(baseURL, out.wmplay)
    out.music = joinBase(baseURL, out.music)
    out.cover = joinBase(baseURL, out.cover)

    if (out.author && typeof out.author === 'object' && out.author.avatar) {
      out.author.avatar = joinBase(baseURL, out.author.avatar)
    }
    const a = joinBase(baseURL, out.avatar)
    out.avatar = a || (out.author && out.author.avatar ? out.author.avatar : null)
    return out
  })

  cacheSet(cacheKey(q), videos)
  return videos
}

module.exports = function (app) {
  app.get('/search/tiktok', async (req, res) => {
    const q = String(req.query.q || '').trim()
    if (!q) {
      return res.status(400).json({ status: false, code: 400, error: 'Parametro "q" es requerido.' })
    }

    try {
      const results = await ttSearch(q)
      return res.status(200).json({ status: true, cached: false, result: results })
    } catch (error) {
      const hit = cacheGet(cacheKey(q))
      if (hit) {
        return res.status(200).json({ status: true, cached: true, stale: true, result: hit })
      }

      return res.status(502).json({
        status: false,
        code: 502,
        error: error && error.message ? error.message : 'Search failed'
      })
    }
  })
}
