const crypto = require('crypto')
const path = require('path')
const fs = require('fs')
const userStore = require('./userStore')
const mailer = require('./mailer')
const notifications = require('./notifications')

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

function signToken(payload, secret) {
  const body = base64urlEncode(JSON.stringify(payload))
  const sig = base64urlEncode(
    crypto.createHmac('sha256', secret).update(body).digest()
  )
  return `${body}.${sig}`
}

function verifyToken(token, secret) {
  const t = String(token || '')
  const [body, sig] = t.split('.')
  if (!body || !sig) return null

  const expected = base64urlEncode(
    crypto.createHmac('sha256', secret).update(body).digest()
  )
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

function isAuthEnabled() {
  // If registration is enabled, we protect the web even without a single admin account.
  // Keep legacy env-based login as a valid option.
  const legacy = !!((process.env.WEB_ID || process.env.WEB_USER) && process.env.WEB_PASS)
  const registration = String(process.env.WEB_REGISTRATION || '1') === '1'
  return legacy || registration
}

function getId() {
  // WEB_ID is preferred; WEB_USER is legacy.
  return String(process.env.WEB_ID || process.env.WEB_USER || '')
}

function getSecret() {
  // Prefer a dedicated secret; fallback to WEB_PASS.
  const fromEnv = String(process.env.AUTH_SECRET || process.env.WEB_PASS || '')
  if (fromEnv) return fromEnv

  // Convenience: if running with registration enabled and no env secret,
  // generate a persistent secret in ./data/auth_secret.txt.
  // This avoids "login disabled" surprises on fresh installs.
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

function registrationEnabled() {
  return String(process.env.WEB_REGISTRATION || '1') === '1'
}

function getOwnerCreds() {
  const id = String(process.env.OWNER_ID || '').trim()
  const pass = String(process.env.OWNER_PASS || '').trim()
  return { id, pass }
}

function getDevCreds() {
  const id = String(process.env.DEV_ID || '').trim()
  const pass = String(process.env.DEV_PASS || '').trim()
  return { id, pass }
}

function buildBaseUrl(req) {
  const fromEnv = String(process.env.PUBLIC_BASE_URL || '').trim()
  if (fromEnv) return fromEnv.replace(/\/$/, '')
  const proto = req.protocol || (req.headers['x-forwarded-proto'] ? String(req.headers['x-forwarded-proto']).split(',')[0].trim() : 'http')
  const host = req.headers.host || 'localhost'
  return `${proto}://${host}`
}

function isAssetPath(reqPath) {
  const ext = path.extname(String(reqPath || '')).toLowerCase()
  if (!ext) return false
  return [
    '.css',
    '.js',
    '.png',
    '.jpg',
    '.jpeg',
    '.webp',
    '.gif',
    '.svg',
    '.ico',
    '.map',
    '.txt'
  ].includes(ext)
}

function isHtmlNavigation(req) {
  if (req.method !== 'GET') return false
  if (isAssetPath(req.path)) return false

  // Most navigations send text/html. Some send */*.
  const accept = String(req.headers.accept || '')
  if (accept.includes('text/html')) return true

  // Fallback: treat root and .html as HTML navigations.
  return req.path === '/' || req.path.endsWith('.html')
}

function createAuth() {
  const secret = getSecret()
  const enabled = isAuthEnabled() && !!secret
  const cookieName = process.env.WEB_COOKIE_NAME || 'melodia_web'
  const ttlSeconds = Number(process.env.WEB_SESSION_TTL || 60 * 60 * 24 * 7)

  function setSessionCookie(res, token) {
    const isProd = String(process.env.NODE_ENV || '').toLowerCase() === 'production'
    res.cookie(cookieName, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: isProd,
      path: '/',
      maxAge: ttlSeconds * 1000
    })
  }

  function clearSessionCookie(res) {
    res.cookie(cookieName, '', {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      maxAge: 0
    })
  }

  function getSession(req) {
    if (!enabled || !secret) return null
    const cookies = parseCookies(req.headers.cookie)
    const token = cookies[cookieName]
    return verifyToken(token, secret)
  }

  function requireWebAuth(isApiPathFn) {
    return function requireWebAuthMiddleware(req, res, next) {
      if (!enabled) return next()
      if (typeof isApiPathFn === 'function' && isApiPathFn(req.path)) return next()

      // Always allow auth routes and public JSON.
      if (
        req.path === '/login' ||
        req.path === '/dev/login' ||
        req.path === '/owner/login' ||
        req.path === '/logout' ||
        req.path === '/healthz' ||
        req.path === '/livez' ||
        req.path === '/readyz'
      ) return next()
      if (req.path === '/register' || req.path === '/forgot' || req.path === '/reset') return next()
      if (req.path === '/status.json') return next()
      if (isAssetPath(req.path)) return next()

      const session = getSession(req)
      if (session) {
        req.webSession = session
        return next()
      }

      if (isHtmlNavigation(req)) {
        const nextUrl = req.originalUrl && String(req.originalUrl).startsWith('/') ? String(req.originalUrl) : '/'
        return res.redirect(`/login?next=${encodeURIComponent(nextUrl)}`)
      }

      return res.status(401).json({ status: false, code: 401, error: 'Unauthorized' })
    }
  }

  function loginPathForMode(mode) {
    if (mode === 'owner') return '/owner/login'
    if (mode === 'developer') return '/dev/login'
    return '/login'
  }

  async function handleLogin(mode, req, res) {
    if (!enabled) return res.status(400).send('Login deshabilitado.')
    if (!secret) return res.status(500).send('AUTH_SECRET no configurado.')

    const loginPath = loginPathForMode(mode)
    const id = String((req.body && (req.body.id || req.body.user || req.body.email)) || '')
    const pass = String((req.body && req.body.pass) || '')
    const nextCandidate = (req.body && req.body.next) || req.query.next
    const nextUrl = typeof nextCandidate === 'string' && nextCandidate.startsWith('/') ? nextCandidate : '/'

    const fail = () => res.redirect(`${loginPath}?err=1&next=${encodeURIComponent(nextUrl)}`)

    // Owner login
    if (mode === 'owner') {
      const owner = getOwnerCreds()
      if (owner.id && owner.pass) {
        const okId = timingSafeEqualStr(id, owner.id)
        const okPass = timingSafeEqualStr(pass, owner.pass)
        if (okId && okPass) {
          const now = Math.floor(Date.now() / 1000)
          const payload = { uid: 'owner', role: 'owner', email: null, iat: now, exp: now + ttlSeconds }
          setSessionCookie(res, signToken(payload, secret))
           await notifications
             .createNotification('owner', { type: 'success', title: 'Owner login', body: 'Sesion iniciada.' })
             .catch(() => {})
           return res.redirect(nextUrl)
        }
      }

      // Legacy single-admin login maps to owner.
      const legacyId = getId()
      const legacyPass = String(process.env.WEB_PASS || '')
      if (legacyId && legacyPass) {
        const okId = timingSafeEqualStr(id, legacyId)
        const okPass = timingSafeEqualStr(pass, legacyPass)
        if (okId && okPass) {
          const now = Math.floor(Date.now() / 1000)
          const payload = { uid: 'admin', role: 'owner', email: null, iat: now, exp: now + ttlSeconds }
          setSessionCookie(res, signToken(payload, secret))
           await notifications
             .createNotification('admin', { type: 'success', title: 'Owner login', body: 'Sesion iniciada.' })
             .catch(() => {})
           return res.redirect(nextUrl)
        }
      }

      // Optional: allow userStore accounts with role=owner.
       const user = await userStore.authenticateUser({ email: id, password: pass }).catch(() => null)
       if (user) {
         const u = await userStore.getUserById(user.id)
         if (u && String(u.role || '').toLowerCase() === 'owner') {
           const now = Math.floor(Date.now() / 1000)
           const payload = { uid: user.id, role: 'owner', email: user.email, iat: now, exp: now + ttlSeconds }
           setSessionCookie(res, signToken(payload, secret))
           return res.redirect(nextUrl)
         }
       }

      return fail()
    }

    // Developer login
    if (mode === 'developer') {
      const dev = getDevCreds()
      if (dev.id && dev.pass) {
        const okId = timingSafeEqualStr(id, dev.id)
        const okPass = timingSafeEqualStr(pass, dev.pass)
        if (okId && okPass) {
          const now = Math.floor(Date.now() / 1000)
          const payload = { uid: 'developer', role: 'developer', email: null, iat: now, exp: now + ttlSeconds }
          setSessionCookie(res, signToken(payload, secret))
           await notifications
             .createNotification('developer', { type: 'success', title: 'Developer login', body: 'Sesion iniciada.' })
             .catch(() => {})
           return res.redirect(nextUrl)
        }
      }

      // Optional: allow userStore accounts with role=developer (or owner).
       const user = await userStore.authenticateUser({ email: id, password: pass }).catch(() => null)
       if (user) {
         const u = await userStore.getUserById(user.id)
         const role = String((u && u.role) || 'user').toLowerCase()
         if (role === 'developer' || role === 'owner') {
           const now = Math.floor(Date.now() / 1000)
           const payload = { uid: user.id, role, email: user.email, iat: now, exp: now + ttlSeconds }
           setSessionCookie(res, signToken(payload, secret))
           return res.redirect(nextUrl)
         }
       }

      return fail()
    }

    // User login (default)
    const user = await userStore.authenticateUser({ email: id, password: pass }).catch(() => null)
    if (!user) return fail()

     const u = await userStore.getUserById(user.id)
     const role = String((u && u.role) || 'user').toLowerCase()
     if (role !== 'user') return fail()

    const now = Math.floor(Date.now() / 1000)
    const payload = { uid: user.id, role: 'user', email: user.email, iat: now, exp: now + ttlSeconds }
    setSessionCookie(res, signToken(payload, secret))

     await notifications
       .createNotification(user.id, {
         type: 'success',
         title: 'Login exitoso',
         body: 'Entraste correctamente.'
       })
       .catch(() => {})

    return res.redirect(nextUrl)
  }

  async function loginUserHandler(req, res) {
    return handleLogin('user', req, res)
  }

  async function loginDevHandler(req, res) {
    return handleLogin('developer', req, res)
  }

  async function loginOwnerHandler(req, res) {
    return handleLogin('owner', req, res)
  }

  async function registerHandler(req, res) {
    if (!enabled) return res.status(400).send('Registro deshabilitado.')
    if (!registrationEnabled()) return res.status(403).send('Registro deshabilitado.')
    if (!secret) return res.status(500).send('AUTH_SECRET no configurado.')

    const email = String((req.body && req.body.email) || '')
    const pass = String((req.body && (req.body.pass || req.body.password)) || '')
    const name = String((req.body && req.body.name) || '')
    const nextCandidate = (req.body && req.body.next) || req.query.next
    const nextUrl = typeof nextCandidate === 'string' && nextCandidate.startsWith('/') ? nextCandidate : '/'

    try {
      const user = await userStore.createUser({ email, password: pass, name })
      const now = Math.floor(Date.now() / 1000)
      const payload = { uid: user.id, role: 'user', email: user.email, iat: now, exp: now + ttlSeconds }
      setSessionCookie(res, signToken(payload, secret))

      await notifications
        .createNotification(user.id, {
          type: 'success',
          title: 'Bienvenido',
          body: 'Tu cuenta fue creada.'
        })
        .catch(() => {})

      return res.redirect(nextUrl)
    } catch (e) {
      const msg = e && e.message ? e.message : 'No se pudo registrar.'
      return res.redirect(`/register?err=1&msg=${encodeURIComponent(msg)}&next=${encodeURIComponent(nextUrl)}`)
    }
  }

  async function forgotHandler(req, res) {
    if (!enabled) return res.status(400).send('Recuperacion deshabilitada.')
    if (!secret) return res.status(500).send('AUTH_SECRET no configurado.')

    const email = String((req.body && req.body.email) || '')
    const ttlMs = Number(process.env.RESET_TOKEN_TTL_MS || 1000 * 60 * 30)
    const rec = await userStore.createPasswordReset(email, ttlMs)

    if (rec) {
      try {
        const u = await userStore.findUserByEmail(rec.email)
        if (u) {
          await notifications
            .createNotification(u.id, {
              type: 'info',
              title: 'Recuperacion solicitada',
              body: 'Se solicito un link para recuperar tu contrasena.'
            })
            .catch(() => {})
        }
      } catch {}

      const base = buildBaseUrl(req)
      const link = `${base}/reset?token=${encodeURIComponent(rec.token)}`
      const subject = 'Recuperar contrasena'
      const text = `Hola.\n\nPara cambiar tu contrasena, abre este link (expira en 30 min):\n${link}\n\nSi no lo pediste, ignora este email.`
      const html = `<p>Hola.</p><p>Para cambiar tu contrasena, abre este link (expira en 30 min):</p><p><a href="${link}">${link}</a></p><p>Si no lo pediste, ignora este email.</p>`
      await mailer.sendMail({ to: rec.email, subject, text, html }).catch((err) => {
        console.error('[mailer] failed:', err && err.message ? err.message : err)
      })
    }

    return res.redirect('/forgot?ok=1')
  }

  async function resetHandler(req, res) {
    if (!enabled) return res.status(400).send('Reset deshabilitado.')
    if (!secret) return res.status(500).send('AUTH_SECRET no configurado.')

    const token = String((req.body && req.body.token) || '')
    const pass = String((req.body && (req.body.pass || req.body.password)) || '')
    const rec = await userStore.consumePasswordReset(token)
    if (!rec) return res.redirect('/reset?err=1')

    try {
      await userStore.setUserPasswordById(rec.userId, pass)

      await notifications
        .createNotification(rec.userId, {
          type: 'success',
          title: 'Contrasena actualizada',
          body: 'Tu contrasena fue cambiada correctamente.'
        })
        .catch(() => {})

      return res.redirect('/login')
    } catch {
      return res.redirect('/reset?err=1')
    }
  }

  function logoutHandler(req, res) {
    clearSessionCookie(res)
    return res.redirect('/login')
  }

  return {
    enabled,
    requireWebAuth,
    // Back-compat: loginHandler behaves like user login
    loginHandler: loginUserHandler,
    loginUserHandler,
    loginDevHandler,
    loginOwnerHandler,
    registerHandler,
    forgotHandler,
    resetHandler,
    logoutHandler
  }
}

module.exports = { createAuth }
