function extractRequestApiKey(req) {
  if (!req) return ''

  const queryKey = req.query && (req.query.apikey || req.query.api_key || req.query.apiKey)
  if (typeof queryKey === 'string' && queryKey.trim()) return queryKey.trim()

  const headerKey = req.headers && (req.headers['x-api-key'] || req.headers['x-apikey'])
  if (typeof headerKey === 'string' && headerKey.trim()) return headerKey.trim()

  const auth = req.headers ? req.headers.authorization : ''
  if (typeof auth === 'string' && auth.trim()) {
    const match = auth.trim().match(/^(Bearer|ApiKey)\s+(.+)$/i)
    if (match && match[2]) return String(match[2]).trim()
  }

  return ''
}

function buildSelfApiUrl(req, pathname, params = {}) {
  const base = `${req.protocol}://${req.get('host')}`
  const url = new URL(String(pathname || '/'), base)

  for (const [key, value] of Object.entries(params || {})) {
    if (value === null || typeof value === 'undefined') continue
    const text = String(value)
    if (!text.trim()) continue
    url.searchParams.set(key, text)
  }

  const apiKey = extractRequestApiKey(req)
  if (apiKey) url.searchParams.set('apikey', apiKey)

  return url.toString()
}

module.exports = {
  extractRequestApiKey,
  buildSelfApiUrl
}
