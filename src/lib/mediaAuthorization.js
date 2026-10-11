const { getMediaSigner } = require('./signedMedia')

const RAW_PATHS = new Set(['/download/ytdl', '/download/ytmp3', '/download/ytmp4', '/download/spotify-direct', '/download/spotify-preview'])

async function authorizeMedia(req, { signer = getMediaSigner(), findKey, findUser } = {}) {
  const token = req.query?.media_token
  if (!token) return null
  if (req.method !== 'GET' || (!RAW_PATHS.has(req.path) && !/^\/v1\/files\/[A-Za-z0-9-]+$/.test(req.path))) return null
  if (['/download/ytdl', '/download/ytmp3', '/download/ytmp4'].includes(req.path) && req.query.raw !== '1') return null
  const claims = signer.verify(token, { path: req.path, query: req.query })
  if (!claims) return null
  if (!claims.userId) return ['off', 'disabled', '0', 'false', 'optional'].includes(String(process.env.API_AUTH_MODE || 'required').trim().toLowerCase()) ? { userId: null, apiKeyId: null } : null
  if (claims.apiKeyId) {
    const key = await findKey(claims.apiKeyId)
    if (!key || key.userId !== claims.userId) return null
    if ((claims.mediaVersion || 0) !== (key.mediaVersion || 0)) return null
    if (!require('./apiKeys').canAccess(key.scopes || ['*'], req.path)) return null
    return { ...key, apiKeyId: key.id }
  }
  const user = await findUser(claims.userId)
  return user ? { userId: claims.userId, apiKeyId: null, userRole: user.role } : null
}

module.exports = { authorizeMedia }
