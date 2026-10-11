const crypto = require('node:crypto')
const { getSecret } = require('./session')

function canonicalQuery(query = {}) {
  return JSON.stringify(Object.entries(query).filter(([key]) => key !== 'media_token')
    .sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => [key, String(value)]))
}

function createMediaSigner({ secret, ttlSeconds = 900, now = Date.now } = {}) {
  if (!secret) throw new Error('MEDIA_SIGNING_SECRET no configurado')
  const ttl = Math.max(1, Math.min(3600, Math.floor(Number(ttlSeconds) || 900)))
  const mac = body => crypto.createHmac('sha256', secret).update('melodia-media-v1:' + body).digest('base64url')
  return {
    sign({ path, query, userId, apiKeyId = null }) {
      const claims = { path, query: canonicalQuery(query), userId, apiKeyId, expiresAt: Math.floor(now() / 1000) + ttl }
      const body = Buffer.from(JSON.stringify(claims)).toString('base64url')
      return body + '.' + mac(body)
    },
    verify(token, { path, query }) {
      if (typeof token !== 'string' || token.length > 16_384) return null
      const parts = token.split('.')
      if (parts.length !== 2 || !parts.every(part => /^[A-Za-z0-9_-]+$/.test(part))) return null
      const [body, signature] = parts
      const actual = Buffer.from(signature)
      const expected = Buffer.from(mac(body))
      if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null
      try {
        const claims = JSON.parse(Buffer.from(body, 'base64url').toString())
        if (!Number.isSafeInteger(claims.expiresAt) || claims.expiresAt <= Math.floor(now() / 1000)) return null
        if (claims.path !== path || claims.query !== canonicalQuery(query)) return null
        return { userId: claims.userId, apiKeyId: claims.apiKeyId, expiresAt: claims.expiresAt }
      } catch { return null }
    }
  }
}

let signer
function getMediaSigner() {
  if (!signer) signer = createMediaSigner({
    secret: process.env.MEDIA_SIGNING_SECRET || getSecret(),
    ttlSeconds: process.env.MEDIA_LINK_TTL_SECONDS
  })
  return signer
}

module.exports = { createMediaSigner, getMediaSigner }
