const crypto = require('crypto')
const fs = require('fs')
const path = require('path')

function base64urlEncode(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
}

function base64urlDecode(str) {
  const s = String(str || '').replace(/-/g, '+').replace(/_/g, '/')
  const pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4))
  return Buffer.from(s + pad, 'base64')
}

function timingSafeEqualStr(a, b) {
  const ba = Buffer.from(String(a || ''))
  const bb = Buffer.from(String(b || ''))
  if (ba.length !== bb.length) return false
  return crypto.timingSafeEqual(ba, bb)
}

function parseCookies(header) {
  const out = {}
  const raw = String(header || '')
  if (!raw) return out
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=')
    if (idx === -1) continue
    const k = part.slice(0, idx).trim()
    const v = part.slice(idx + 1).trim()
    if (!k) continue
    out[k] = decodeURIComponent(v)
  }
  return out
}

function registrationEnabled() {
  return String(process.env.WEB_REGISTRATION || '1') === '1'
}

function getSecret() {
  // Prefer a dedicated secret; fallback to WEB_PASS.
  const fromEnv = String(process.env.AUTH_SECRET || process.env.WEB_PASS || '')
  if (fromEnv) return fromEnv

  // Convenience: if running with registration enabled and no env secret,
  // generate a persistent secret in ./data/auth_secret.txt.
  if (!registrationEnabled()) return ''

  try {
    const dataDir = path.join(__dirname, '..', '..', 'data')
    const secretFile = path.join(dataDir, 'auth_secret.txt')
    fs.mkdirSync(dataDir, { recursive: true })

    if (fs.existsSync(secretFile)) {
      const s = String(fs.readFileSync(secretFile, 'utf8') || '').trim()
      if (s) return s
    }

    const generated = crypto.randomBytes(32).toString('hex')
    fs.writeFileSync(secretFile, generated, { mode: 0o600 })
    return generated
  } catch {
    return ''
  }
}

function signToken(payload, secret) {
  const body = base64urlEncode(JSON.stringify(payload))
  const sig = base64urlEncode(crypto.createHmac('sha256', secret).update(body).digest())
  return `${body}.${sig}`
}

function verifyToken(token, secret) {
  const t = String(token || '')
  const [body, sig] = t.split('.')
  if (!body || !sig) return null

  const expected = base64urlEncode(crypto.createHmac('sha256', secret).update(body).digest())
  if (!timingSafeEqualStr(sig, expected)) return null

  let payload
  try {
    payload = JSON.parse(base64urlDecode(body).toString('utf8'))
  } catch {
    return null
  }

  const now = Math.floor(Date.now() / 1000)
  if (payload && typeof payload.exp === 'number' && now > payload.exp) return null
  return payload
}

function getSessionFromCookieHeader(cookieHeader) {
  const cookieName = process.env.WEB_COOKIE_NAME || 'melodia_web'
  const secret = getSecret()
  if (!secret) return null
  const cookies = parseCookies(cookieHeader)
  const token = cookies[cookieName]
  return verifyToken(token, secret)
}

module.exports = {
  parseCookies,
  getSecret,
  signToken,
  verifyToken,
  getSessionFromCookieHeader
}
