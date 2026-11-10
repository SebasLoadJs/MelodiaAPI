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
  const base = process.env.PUBLIC_BASE_URL || `${req.protocol}://${req.get('host')}`
  const url = new URL(String(pathname || '/'), base)

  for (const [key, value] of Object.entries(params || {})) {
    if (['apikey', 'api_key', 'apiKey', 'media_token'].includes(key)) continue
    if (value === null || typeof value === 'undefined') continue
    const text = String(value)
    if (!text.trim()) continue
    url.searchParams.set(key, text)
  }

  const actor = req.apiActor || req.apiAuth || {}
  const signer = req.mediaSigner || require('./signedMedia').getMediaSigner()
  url.searchParams.set('media_token', signer.sign({
    path: url.pathname,
    query: Object.fromEntries(url.searchParams),
    userId: actor.userId || null,
    apiKeyId: actor.apiKeyId || null,
    mediaVersion: actor.mediaVersion
  }))

  return url.toString()
}

module.exports = {
  extractRequestApiKey,
  buildSelfApiUrl
}
