const express = require('express');
const http = require('http');
const chalk = require('chalk');
const fs = require('fs');
const cors = require('cors');
const path = require('path');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const pinoHttp = require('pino-http');
const { Server: SocketIOServer } = require('socket.io');
const { z } = require('zod');
const { installAsyncSafety } = require('./src/lib/asyncSafety')
const { createLoadController } = require('./src/lib/loadControl')

// Load environment variables from .env (if present)
require('dotenv').config({ path: path.join(__dirname, '.env') })

const crypto = require('crypto');
const multer = require('multer');
require("./function.js")
const { createAuth } = require('./src/lib/webAuth')
const notifications = require('./src/lib/notifications')
const userStore = require('./src/lib/userStore')
const apiKeys = require('./src/lib/apiKeys')
const billing = require('./src/lib/billing')
const monitor = require('./src/lib/monitor')
const { query, tx, checkReadiness: checkDatabaseReadiness, closePool } = require('./src/lib/db')
const { getSessionFromCookieHeader } = require('./src/lib/session')
const { closeYtDlp } = require('./src/lib/ytdlp')
const { closeUpstream } = require('./src/lib/upstream')
const { closeSpotifyDirect } = require('./src/lib/spotifyDirect')
const { createRedisServices } = require('./src/lib/redisServices')
const redisServices = createRedisServices()
const stripeBilling = require('./src/lib/stripeBilling').createStripeBilling()
const { authorizeMedia } = require('./src/lib/mediaAuthorization')
const { contractMiddleware, openapiDocument } = require('./src/lib/v1Contract')
const commercial = require('./src/lib/commercialPolicy')
const { jobInput, taskRoutes } = require('./src/lib/jobInputs')
const { createUsageAccounting, creditsFor } = require('./src/lib/usageAccounting')
const usageAccounting = createUsageAccounting()
const { byPath: catalogByPath, describe: describeOperation, readCreditWeights } = require('./src/lib/operationRegistry')
const creditWeights = readCreditWeights()

const app = express();
app.enable('case sensitive routing')
installAsyncSafety(app)

const loadController = createLoadController()
app.locals.loadController = loadController
app.locals.pendingUsage = new Set()
const telemetry = require('./src/lib/telemetry')
telemetry.initializeTelemetry()

const PORT = process.env.PORT || 4000;
const HOST = String(process.env.HOST || '127.0.0.1').trim() || '127.0.0.1';

function envInteger(name, fallback, min = 0, max = Number.MAX_SAFE_INTEGER) {
    const value = Number(process.env[name])
    if (!Number.isFinite(value)) return fallback
    return Math.min(max, Math.max(min, Math.floor(value)))
}

// Nginx normally sits in front; keep the number of trusted hops explicit.
app.set('trust proxy', envInteger('TRUST_PROXY_HOPS', 1, 0, 16));
const configuredJsonSpaces = Number(process.env.JSON_SPACES)
app.set(
  'json spaces',
  Number.isFinite(configuredJsonSpaces)
    ? Math.min(4, Math.max(0, Math.floor(configuredJsonSpaces)))
    : (process.env.NODE_ENV === 'production' ? 0 : 2)
);
app.disable('x-powered-by');
app.use(contractMiddleware)

app.use(
  pinoHttp({
    autoLogging: false,
    quietReqLogger: true,
    serializers: { req: req => ({ method: req.method, id: req.id }), res: res => ({ statusCode: res.statusCode }) },
    redact: ['req.headers.authorization', 'req.headers.cookie', 'req.headers["x-api-key"]', 'req.query.apikey', 'req.query.media_token']
  })
)
app.use(telemetry.requestTelemetry)

app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    referrerPolicy: { policy: 'same-origin' }
  })
)

const _corsOrigins = (process.env.CORS_ORIGIN || 'https://api.melodiaauris.qzz.io')
  .split(',').map(s => s.trim()).filter(Boolean)
app.use(cors({
  origin: (origin, cb) => {
    // Allow server-to-server (no Origin header) and listed origins.
    if (!origin || _corsOrigins.includes(origin)) return cb(null, true)
    cb(new Error('CORS'))
  },
  credentials: true,
}));

// Protect the process before body parsing allocates buffers. The default
// express-rate-limit key is the client IP (and handles IPv6 subnet masking).
const edgeLimiter = rateLimit({
  store: redisServices.rateStore('edge'),
  windowMs: envInteger('EDGE_RATE_LIMIT_WINDOW_MS', 60_000, 1000, 24 * 60 * 60_000),
  max: envInteger('EDGE_RATE_LIMIT_MAX', 1200, 1, 1_000_000),
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    return res.status(429).json({
      status: false,
      code: 429,
      error: 'Too Many Requests'
    })
  }
})

app.use(edgeLimiter)

app.post('/billing/webhooks/stripe', express.raw({ type: 'application/json', limit: '256kb' }), async (req, res) => {
    try { return res.json(await stripeBilling.webhook(req.body, req.get('Stripe-Signature'))) }
    catch (error) {
        const status = error.statusCode || 503
        req.log.warn({ code: status }, 'Stripe webhook rejected')
        return res.status(status).json({ status: false, error: status === 400 ? 'Firma Stripe invalida' : 'Facturacion no disponible' })
    }
})

const requestBodyLimit = String(process.env.REQUEST_BODY_LIMIT || '256kb')
app.use(express.json({ limit: requestBodyLimit }));
app.use(express.urlencoded({ extended: false, limit: requestBodyLimit }));

app.get('/openapi.json', (req, res) => res.json(openapiDocument(process.env.PUBLIC_BASE_URL || '', { commercialOnly: true })))
app.get('/reference', require('@scalar/express-api-reference').apiReference({ url: '/openapi.json', cdn: 'https://cdn.jsdelivr.net/npm/@scalar/api-reference@1.73.1/dist/browser/standalone.js' }))

// Uploaded assets
const uploadsRoot = path.join(__dirname, 'data', 'uploads')
app.use('/uploads', express.static(uploadsRoot, { index: false, dotfiles: 'deny', maxAge: '7d' }))

const webAuth = createAuth()
app.use(webAuth.requireWebAuth(isApiPath))

function requireRole(roles) {
    const wanted = new Set((Array.isArray(roles) ? roles : [roles]).map((r) => String(r || '').toLowerCase()))
    return (req, res, next) => {
        const s = req.webSession || null
        if (!s || !s.uid) return res.status(401).json({ status: false, code: 401, error: 'Unauthorized' })
        const role = String(s.role || 'user').toLowerCase()
        if (!wanted.has(role)) return res.status(403).json({ status: false, code: 403, error: 'Forbidden' })
        return next()
    }
}

app.get('/healthz', (req, res) => res.status(200).send('ok'))
app.get('/favicon.ico', (req, res) => res.sendFile(path.join(__dirname, 'src/icon.png')))
app.get('/livez', (req, res) => res.status(200).send('ok'))
app.get('/readyz', async (req, res) => {
    const snapshot = loadController.snapshot()
    const database = await checkDatabaseReadiness()
    const redis = await redisServices.check()
    const schema = database.ok ? await query("SELECT EXISTS(SELECT 1 FROM schema_migrations WHERE id='0011_stripe_provider_state.sql') AS ready").then(result => result.rows[0].ready).catch(() => false) : false
    const ready = snapshot.ready && database.ok && redis.ok && schema
    return res.status(ready ? 200 : 503).json({
        status: ready,
        result: {
            accepting: snapshot.accepting,
            active: snapshot.active,
            queued: snapshot.queued,
            capacity: snapshot.maxActive,
            database: database.ok,
            redis: redis.ok,
            schema
        }
    })
})
app.get('/logout', webAuth.logoutHandler)

const loginLimiter = rateLimit({
  store: redisServices.rateStore('login'),
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { status: false, code: 429, error: 'Demasiados intentos. Intenta de nuevo en 15 minutos.' },
})

const accountLimiter = rateLimit({
  store: redisServices.rateStore('account'),
  windowMs: 15 * 60 * 1000,
  max: envInteger('ACCOUNT_RATE_LIMIT_MAX', 20, 1, 10_000),
  standardHeaders: true,
  legacyHeaders: false,
  message: { status: false, code: 429, error: 'Demasiadas solicitudes. Intenta de nuevo mas tarde.' },
})

app.post('/login', loginLimiter, webAuth.loginUserHandler)
app.get('/login', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.sendFile(path.join(__dirname, 'api-page', 'login.html'))
})

// Separate login routes for developer/owner (same page, different label)
app.get('/dev/login', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.sendFile(path.join(__dirname, 'api-page', 'login.html'))
})
app.post('/dev/login', loginLimiter, webAuth.loginDevHandler)
app.get('/owner/login', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.sendFile(path.join(__dirname, 'api-page', 'login.html'))
})
app.post('/owner/login', loginLimiter, webAuth.loginOwnerHandler)

app.post('/register', accountLimiter, webAuth.registerHandler)
app.get('/register', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.sendFile(path.join(__dirname, 'api-page', 'register.html'))
})

app.post('/forgot', accountLimiter, webAuth.forgotHandler)
app.get('/forgot', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.sendFile(path.join(__dirname, 'api-page', 'forgot.html'))
})

app.post('/reset', accountLimiter, webAuth.resetHandler)
app.get('/reset', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.sendFile(path.join(__dirname, 'api-page', 'reset.html'))
})

// In-app notifications (requires web auth)
app.get('/me', async (req, res) => {
    const s = req.webSession || null
    if (!s || !s.uid) return res.status(401).json({ status: false, code: 401, error: 'Unauthorized' })

    const special = String(s.uid)
    if (special === 'admin' || special === 'owner' || special === 'developer') {
        const role = String(s.role || (special === 'developer' ? 'developer' : 'owner'))
        return res.json({
            status: true,
            result: {
                uid: special,
                email: null,
                name: role === 'developer' ? 'Developer' : 'Owner',
                avatarUrl: null,
                role,
                readOnly: true,
                canManageApiKeys: role === 'owner'
            }
        })
    }

    const u = await userStore.getUserById(s.uid)
    if (!u) return res.status(401).json({ status: false, code: 401, error: 'Unauthorized' })

    return res.json({
        status: true,
        result: {
            uid: u.id,
            email: u.email,
            name: u.name,
            avatarUrl: u.avatarUrl,
            role: u.role,
            createdAt: u.createdAt,
            updatedAt: u.updatedAt,
            readOnly: false,
            canManageApiKeys: true
        }
    })
})

app.post('/me/profile', async (req, res) => {
    const s = req.webSession || null
    if (!s || !s.uid) return res.status(401).json({ status: false, code: 401, error: 'Unauthorized' })
    if (s.uid === 'admin' || s.uid === 'owner' || s.uid === 'developer') return res.status(403).json({ status: false, code: 403, error: 'Forbidden' })

    try {
        const name = req.body && Object.prototype.hasOwnProperty.call(req.body, 'name') ? req.body.name : undefined
        const avatarUrl = req.body && Object.prototype.hasOwnProperty.call(req.body, 'avatarUrl') ? req.body.avatarUrl : undefined
        const u = await userStore.updateUserProfileById(s.uid, { name, avatarUrl })

        await notifications
          .createNotification(s.uid, {
            type: 'success',
            title: 'Perfil actualizado',
            body: 'Tus cambios se guardaron.',
            kind: 'profile'
          })
          .catch(() => {})

        return res.json({ status: true, result: u })
    } catch (e) {
        return res.status(400).json({ status: false, code: 400, error: e && e.message ? e.message : 'Bad Request' })
    }
})

async function ensureInternalUserRow(uid, role) {
    const id = String(uid || '').trim()
    if (!id) throw new Error('Missing userId')

    const existing = await query('SELECT id FROM users WHERE id = $1 LIMIT 1', [id])
    if (existing && existing.rowCount) return { id, existed: true }

    const baseEmail = `${id}@internal.invalid`
    const safeRole = String(role || 'user').toLowerCase()
    const name = safeRole === 'owner' ? 'Owner' : (safeRole === 'developer' ? 'Developer' : 'Internal')
    const algo = 'disabled'
    const salt = crypto.randomBytes(16).toString('hex')
    const hash = crypto.randomBytes(32).toString('hex')

    async function tryInsert(email) {
        await query(
            `INSERT INTO users (
               id, email, name, avatar_url, role,
               password_algo, password_salt, password_hash,
               created_at, updated_at
             ) VALUES (
               $1,$2,$3,NULL,$4,$5,$6,$7, now(), now()
             )
             ON CONFLICT (id) DO NOTHING`,
            [id, String(email || '').trim(), name, safeRole, algo, salt, hash]
        )
    }

    try {
        await tryInsert(baseEmail)
    } catch (e) {
        // Email conflict
        if (e && String(e.code) === '23505') {
            const email = `${id}+${crypto.randomBytes(6).toString('hex')}@internal.invalid`
            await tryInsert(email)
        } else {
            throw e
        }
    }

    return { id, existed: false }
}

// API Keys (per-user)
app.get('/me/api-keys', async (req, res) => {
    const s = req.webSession || null
    if (!s || !s.uid) return res.status(401).json({ status: false, code: 401, error: 'Unauthorized' })
    if (s.uid === 'developer') {
        return res.status(403).json({ status: false, code: 403, error: 'Forbidden' })
    }

    try {
        const monthStart = billing.monthStartDate()
        const keys = await apiKeys.listKeys(s.uid, { monthStart })
        return res.json({ status: true, result: { monthStart, keys } })
    } catch (e) {
        return res.status(500).json({ status: false, code: 500, error: e && e.message ? e.message : 'Internal Error' })
    }
})

app.post('/me/api-keys', async (req, res) => {
    const s = req.webSession || null
    if (!s || !s.uid) return res.status(401).json({ status: false, code: 401, error: 'Unauthorized' })
    if (s.uid === 'developer') {
        return res.status(403).json({ status: false, code: 403, error: 'Forbidden' })
    }

    try {
        const sid = String(s.uid)
        const srole = String(s.role || 'user').toLowerCase()
        if (sid === 'owner' || (sid === 'admin' && srole === 'owner')) {
            await ensureInternalUserRow(sid, srole)
        }

        const label = req.body && Object.prototype.hasOwnProperty.call(req.body, 'label') ? req.body.label : null
        const customKey = req.body && Object.prototype.hasOwnProperty.call(req.body, 'customKey') ? req.body.customKey : null
        const length = req.body && Object.prototype.hasOwnProperty.call(req.body, 'length') ? req.body.length : null

        const created = await apiKeys.createKey(s.uid, { label, customKey, length, projectId: req.body?.projectId, scopes: req.body?.scopes })
        return res.json({
            status: true,
            result: {
                id: created.id,
                label: created.label,
                prefix: created.prefix,
                // Show only once
                apiKey: created.secret
            }
        })
    } catch (e) {
        const msg = e && e.message ? e.message : 'Bad Request'
        const code = msg === 'API key ya existe' ? 409 : 400
        return res.status(code).json({ status: false, code, error: msg })
    }
})

app.post('/me/api-keys/:id/revoke', async (req, res) => {
    const s = req.webSession || null
    if (!s || !s.uid) return res.status(401).json({ status: false, code: 401, error: 'Unauthorized' })
    if (s.uid === 'developer') {
        return res.status(403).json({ status: false, code: 403, error: 'Forbidden' })
    }

    const ok = await apiKeys.revokeKey(s.uid, req.params.id)
    if (!ok) return res.status(404).json({ status: false, code: 404, error: 'Not Found' })
    return res.json({ status: true, result: { revoked: true } })
})

app.post('/me/api-keys/:id/rotate', async (req, res) => {
    const s = req.webSession || null
    if (!s || !s.uid) return res.status(401).json({ status: false, code: 401, error: 'Unauthorized' })
    if (s.uid === 'developer') {
        return res.status(403).json({ status: false, code: 403, error: 'Forbidden' })
    }

    try {
        const customKey = req.body && Object.prototype.hasOwnProperty.call(req.body, 'customKey') ? req.body.customKey : null
        const length = req.body && Object.prototype.hasOwnProperty.call(req.body, 'length') ? req.body.length : null

        const rotated = await apiKeys.rotateKey(s.uid, req.params.id, { customKey, length })
        return res.json({ status: true, result: { id: rotated.id, prefix: rotated.prefix, apiKey: rotated.secret } })
    } catch (e) {
        const msg = e && e.message ? e.message : 'Bad Request'
        const code = msg === 'Not Found' ? 404 : (msg === 'API key ya existe' ? 409 : 400)
        return res.status(code).json({ status: false, code, error: msg })
    }
})

app.post('/me/api-keys/revoke-by-key', async (req, res) => {
    const s = req.webSession || null
    if (!s || !s.uid) return res.status(401).json({ status: false, code: 401, error: 'Unauthorized' })
    if (s.uid === 'developer') {
        return res.status(403).json({ status: false, code: 403, error: 'Forbidden' })
    }

    const apiKey = req.body && (req.body.apiKey || req.body.apikey || req.body.key)
    const out = await apiKeys.revokeBySecret(s.uid, apiKey)
    if (!out || !out.found) return res.status(404).json({ status: false, code: 404, error: 'Not Found' })
    return res.json({ status: true, result: { revoked: true, already: !!out.already } })
})

// Billing (minimal)
app.get('/billing/plans', async (req, res) => {
    const s = req.webSession || null
    if (!s || !s.uid) return res.status(401).json({ status: false, code: 401, error: 'Unauthorized' })
    const plans = await billing.listPlans({ activeOnly: true })
    return res.json({ status: true, result: { plans } })
})

// Staff: manage plans (manual billing)
app.get('/admin/plans', requireRole(['owner', 'developer']), async (req, res) => {
    const plans = await billing.listPlans({ activeOnly: false })

    // Add subscriber counts (best effort)
    const counts = await query(
        `SELECT plan_id,
                COUNT(*)::int AS total,
                SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END)::int AS active
           FROM user_subscriptions
          GROUP BY plan_id`
    ).catch(() => null)

    const map = new Map()
    if (counts && counts.rows) {
        for (const row of counts.rows) {
            map.set(String(row.plan_id), { total: Number(row.total || 0), active: Number(row.active || 0) })
        }
    }

    const withCounts = plans.map((p) => ({
        ...p,
        subscribers: map.get(String(p.id)) || { total: 0, active: 0 }
    }))

    return res.json({ status: true, result: { plans: withCounts } })
})

app.post('/admin/plans', requireRole(['owner', 'developer']), async (req, res) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {}

    const schema = z.object({
        id: z.string().min(2).max(32),
        name: z.string().min(1).max(120),
        description: z.string().max(600).optional().nullable(),
        currency: z.string().min(1).max(12).optional().nullable(),
        price: z.union([z.number(), z.string()]).optional().nullable(),
        priceCents: z.number().int().min(0).optional().nullable(),
        monthlyRequestLimit: z.number().int().min(0).optional().nullable(),
        active: z.boolean().optional(),
        sortOrder: z.number().int().optional()
    })

    const parsed = schema.safeParse(body)
    if (!parsed.success) {
        return res.status(400).json({ status: false, code: 400, error: 'Bad Request', details: parsed.error.issues })
    }

    const d = parsed.data
    const id = String(d.id).trim().toLowerCase()
    if (!/^[a-z][a-z0-9_-]{1,31}$/.test(id)) {
        return res.status(400).json({ status: false, code: 400, error: 'id invalido (usa letras/numeros/_/-)' })
    }

    const name = String(d.name).trim()
    const description = d.description === null || typeof d.description === 'undefined' ? null : String(d.description)
    const currency = d.currency ? String(d.currency).trim().toUpperCase() : 'USD'
    const active = typeof d.active === 'boolean' ? d.active : true
    const sortOrder = Number.isFinite(d.sortOrder) ? Number(d.sortOrder) : 0

    let priceCents = 0
    if (Object.prototype.hasOwnProperty.call(d, 'priceCents') && d.priceCents !== null && typeof d.priceCents !== 'undefined') {
        priceCents = Number(d.priceCents)
    } else if (Object.prototype.hasOwnProperty.call(d, 'price') && d.price !== null && typeof d.price !== 'undefined') {
        const n = Number(d.price)
        if (!Number.isFinite(n) || n < 0) {
            return res.status(400).json({ status: false, code: 400, error: 'price invalido' })
        }
        priceCents = Math.round(n * 100)
    }

    const limit = (Object.prototype.hasOwnProperty.call(d, 'monthlyRequestLimit'))
        ? (d.monthlyRequestLimit === null ? null : Number(d.monthlyRequestLimit))
        : null

    try {
        await query(
            `INSERT INTO api_plans (id, name, description, currency, price_cents, monthly_request_limit, active, sort_order)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
            [id, name, description, currency, priceCents, limit, active, sortOrder]
        )
    } catch (e) {
        if (e && String(e.code) === '23505') {
            return res.status(409).json({ status: false, code: 409, error: 'Plan ya existe' })
        }
        return res.status(500).json({ status: false, code: 500, error: e && e.message ? e.message : 'Internal Error' })
    }

    billing.invalidatePlanCaches({ planId: id })
    const plans = await billing.listPlans({ activeOnly: false })
    return res.json({ status: true, result: { plans } })
})

app.post('/admin/plans/:id', requireRole(['owner', 'developer']), async (req, res) => {
    const planId = String(req.params.id || '').trim()
    if (!planId) return res.status(400).json({ status: false, code: 400, error: 'Bad Request' })

    const body = req.body && typeof req.body === 'object' ? req.body : {}
    const updates = {}

    if (Object.prototype.hasOwnProperty.call(body, 'name')) updates.name = body.name
    if (Object.prototype.hasOwnProperty.call(body, 'description')) updates.description = body.description
    if (Object.prototype.hasOwnProperty.call(body, 'currency')) updates.currency = body.currency
    if (Object.prototype.hasOwnProperty.call(body, 'price')) updates.price = body.price
    if (Object.prototype.hasOwnProperty.call(body, 'priceCents')) updates.priceCents = body.priceCents
    if (Object.prototype.hasOwnProperty.call(body, 'monthlyRequestLimit')) updates.monthlyRequestLimit = body.monthlyRequestLimit
    if (Object.prototype.hasOwnProperty.call(body, 'active')) updates.active = body.active
    if (Object.prototype.hasOwnProperty.call(body, 'sortOrder')) updates.sortOrder = body.sortOrder

    const schema = z
        .object({
            name: z.string().min(1).max(120).nullable().optional(),
            description: z.string().max(600).nullable().optional(),
            currency: z.string().min(1).max(12).nullable().optional(),
            price: z.union([z.number(), z.string()]).nullable().optional(),
            priceCents: z.number().int().min(0).nullable().optional(),
            monthlyRequestLimit: z.number().int().min(0).nullable().optional(),
            active: z.boolean().optional(),
            sortOrder: z.number().int().optional()
        })
        .strict()

    const parsed = schema.safeParse(updates)
    if (!parsed.success) {
        return res.status(400).json({ status: false, code: 400, error: 'Bad Request', details: parsed.error.issues })
    }

    const d = parsed.data
    const sets = []
    const vals = [planId]
    let i = 2

    if (Object.prototype.hasOwnProperty.call(d, 'name')) {
        const v = d.name === null ? null : String(d.name).trim()
        if (!v) return res.status(400).json({ status: false, code: 400, error: 'name requerido' })
        sets.push(`name = $${i++}`)
        vals.push(v)
    }
    if (Object.prototype.hasOwnProperty.call(d, 'description')) {
        sets.push(`description = $${i++}`)
        vals.push(d.description === null ? null : String(d.description))
    }
    if (Object.prototype.hasOwnProperty.call(d, 'currency')) {
        const v = d.currency === null ? null : String(d.currency).trim().toUpperCase()
        if (!v) return res.status(400).json({ status: false, code: 400, error: 'currency requerida' })
        sets.push(`currency = $${i++}`)
        vals.push(v)
    }

    if (Object.prototype.hasOwnProperty.call(d, 'priceCents')) {
        sets.push(`price_cents = $${i++}`)
        vals.push(d.priceCents === null ? 0 : Number(d.priceCents))
    } else if (Object.prototype.hasOwnProperty.call(d, 'price')) {
        const raw = d.price
        const n = raw === null ? 0 : Number(raw)
        if (!Number.isFinite(n) || n < 0) {
            return res.status(400).json({ status: false, code: 400, error: 'price invalido' })
        }
        const cents = Math.round(n * 100)
        sets.push(`price_cents = $${i++}`)
        vals.push(cents)
    }

    if (Object.prototype.hasOwnProperty.call(d, 'monthlyRequestLimit')) {
        sets.push(`monthly_request_limit = $${i++}`)
        vals.push(d.monthlyRequestLimit === null ? null : Number(d.monthlyRequestLimit))
    }

    if (Object.prototype.hasOwnProperty.call(d, 'active')) {
        sets.push(`active = $${i++}`)
        vals.push(!!d.active)
    }

    if (Object.prototype.hasOwnProperty.call(d, 'sortOrder')) {
        sets.push(`sort_order = $${i++}`)
        vals.push(Number(d.sortOrder || 0))
    }

    if (!sets.length) {
        return res.status(400).json({ status: false, code: 400, error: 'No updates' })
    }

    sets.push('updated_at = now()')

    const r = await query(
        `UPDATE api_plans
            SET ${sets.join(', ')}
          WHERE id = $1
          RETURNING id`,
        vals
    )

    if (!r.rowCount) return res.status(404).json({ status: false, code: 404, error: 'Not Found' })
    billing.invalidatePlanCaches({ planId })
    const plans = await billing.listPlans({ activeOnly: false })
    return res.json({ status: true, result: { plans } })
})

app.get('/me/billing', async (req, res) => {
    const s = req.webSession || null
    if (!s || !s.uid) return res.status(401).json({ status: false, code: 401, error: 'Unauthorized' })

    const role = String(s.role || '').toLowerCase()
    if (isSpecialUserId(String(s.uid)) || role === 'owner' || role === 'developer') {
        try {
            const uid = String(s.uid)
            const r = role || (uid === 'developer' ? 'developer' : 'owner')
            await ensureInternalUserRow(uid, r).catch(() => {})
            const usage = await billing.getMonthlyUsage(uid)
            return res.json({
                status: true,
                result: {
                    plan: { id: 'internal', name: 'Internal', monthlyRequestLimit: null },
                    subscription: null,
                    usage
                }
            })
        } catch {
            return res.json({ status: true, result: { plan: { id: 'internal', name: 'Internal', monthlyRequestLimit: null }, usage: { monthStart: billing.monthStartDate(), count: 0 } } })
        }
    }

    const plan = await billing.getEffectivePlan(s.uid)
    const sub = await billing.getUserSubscription(s.uid)
    const usage = await billing.getMonthlyUsage(s.uid)
    return res.json({ status: true, result: { plan, subscription: sub, usage } })
})

// Staff: list users + subscription/usage
app.get('/admin/users', requireRole(['owner', 'developer']), async (req, res) => {
    try {
        const q = String(req.query.q || '').trim()
        const limit = Math.min(200, Math.max(1, Number(req.query.limit || 50)))
        const offset = Math.max(0, Number(req.query.offset || 0))
        const monthStart = billing.monthStartDate()

        // Hide internal pseudo-accounts from the users admin.
        const internalIds = ['owner', 'developer', 'admin']

        const values = [monthStart, limit, offset, internalIds]
        let where = `WHERE u.id != ALL($4)`
        if (q) {
            values.push(`%${q}%`)
            where += ' AND (u.email ILIKE $5 OR u.name ILIKE $5 OR u.id ILIKE $5)'
        }

        const r = await query(
            `SELECT u.id, u.email, u.name, u.role, u.avatar_url, u.created_at, u.updated_at,
                    COALESCE(us.plan_id, 'free') AS plan_id,
                    us.status AS sub_status,
                    us.current_period_start,
                    us.current_period_end,
                    us.cancel_at_period_end,
                    p.name AS plan_name,
                    p.price_cents,
                    p.currency,
                    p.monthly_request_limit,
                    COALESCE(um.count, 0)::int AS month_used,
                    COALESCE(k.keys_total, 0)::int AS keys_total,
                    COALESCE(k.keys_active, 0)::int AS keys_active
               FROM users u
               LEFT JOIN user_subscriptions us
                 ON us.user_id = u.id
               LEFT JOIN api_plans p
                 ON p.id = COALESCE(us.plan_id, 'free')
               LEFT JOIN (
                 SELECT user_id,
                        COUNT(*)::int AS keys_total,
                        SUM(CASE WHEN revoked_at IS NULL THEN 1 ELSE 0 END)::int AS keys_active
                   FROM api_keys
                  GROUP BY user_id
               ) k
                 ON k.user_id = u.id
               LEFT JOIN api_usage_monthly_user um
                 ON um.user_id = u.id AND um.month_start = $1::date
               ${where}
              ORDER BY u.created_at DESC
              LIMIT $2 OFFSET $3`,
            values
        )

        const countValues = [internalIds]
        let countWhere = `WHERE u.id != ALL($1)`
        if (q) {
            countValues.push(`%${q}%`)
            countWhere += ' AND (u.email ILIKE $2 OR u.name ILIKE $2 OR u.id ILIKE $2)'
        }
        const c = await query(`SELECT COUNT(*)::int AS c FROM users u ${countWhere}`, countValues)
        const total = Number((c.rows[0] && c.rows[0].c) || 0)

        const users = r.rows.map((u) => ({
            id: String(u.id),
            email: String(u.email),
            name: u.name ? String(u.name) : null,
            role: u.role ? String(u.role) : 'user',
            avatarUrl: u.avatar_url ? String(u.avatar_url) : null,
            createdAt: u.created_at ? new Date(u.created_at).toISOString() : null,
            updatedAt: u.updated_at ? new Date(u.updated_at).toISOString() : null,
            plan: {
                id: String(u.plan_id || 'free'),
                name: u.plan_name ? String(u.plan_name) : 'Free',
                currency: u.currency ? String(u.currency) : 'USD',
                priceCents: Number(u.price_cents || 0),
                monthlyRequestLimit: (u.monthly_request_limit === null || typeof u.monthly_request_limit === 'undefined')
                    ? null
                    : Number(u.monthly_request_limit)
            },
            subscription: {
                status: u.sub_status ? String(u.sub_status) : null,
                currentPeriodStart: u.current_period_start ? new Date(u.current_period_start).toISOString() : null,
                currentPeriodEnd: u.current_period_end ? new Date(u.current_period_end).toISOString() : null,
                cancelAtPeriodEnd: !!u.cancel_at_period_end
            },
            usage: {
                monthStart,
                used: Number(u.month_used || 0)
            },
            apiKeys: {
                total: Number(u.keys_total || 0),
                active: Number(u.keys_active || 0)
            }
        }))

        return res.json({ status: true, result: { monthStart, total, limit, offset, users } })
    } catch (e) {
        return res.status(500).json({ status: false, code: 500, error: e && e.message ? e.message : 'Internal Error' })
    }
})

// Staff: revoke all API keys for a user
app.post('/admin/users/:id/api-keys/revoke-all', requireRole(['owner', 'developer']), async (req, res) => {
    const uid = String(req.params.id || '')
    if (!uid) return res.status(400).json({ status: false, code: 400, error: 'Bad Request' })

    try {
        const r = await query(
            `UPDATE api_keys
                SET revoked_at = COALESCE(revoked_at, now())
              WHERE user_id = $1 AND revoked_at IS NULL`,
            [uid]
        )
        return res.json({ status: true, result: { revoked: Number(r.rowCount || 0) } })
    } catch (e) {
        return res.status(500).json({ status: false, code: 500, error: e && e.message ? e.message : 'Internal Error' })
    }
})

// Owner: delete a user account (destructive)
app.post('/admin/users/:id/delete', requireRole('owner'), async (req, res) => {
    const uid = String(req.params.id || '')
    if (!uid) return res.status(400).json({ status: false, code: 400, error: 'Bad Request' })

    if (isSpecialUserId(uid)) {
        return res.status(403).json({ status: false, code: 403, error: 'Forbidden' })
    }

    try {
        const out = await tx(async (client) => {
            const exists = await client.query('SELECT id, email FROM users WHERE id = $1 LIMIT 1', [uid])
            if (!exists.rowCount) return { deleted: false }

            // Cleanup auxiliary tables without FK constraints.
            await client.query('DELETE FROM password_resets WHERE user_id = $1', [uid]).catch(() => {})
            await client.query('DELETE FROM notification_reads WHERE user_id = $1', [uid]).catch(() => {})
            await client.query('DELETE FROM notification_clears WHERE user_id = $1', [uid]).catch(() => {})
            await client.query("DELETE FROM notifications WHERE scope = 'user' AND user_id = $1", [uid]).catch(() => {})

            // Finally delete user (cascades to api_keys/subscriptions/usage tables).
            await client.query('DELETE FROM users WHERE id = $1', [uid])
            return { deleted: true, email: exists.rows[0].email }
        })

        if (!out.deleted) return res.status(404).json({ status: false, code: 404, error: 'Not Found' })
        return res.json({ status: true, result: { deleted: true, userId: uid, email: out.email } })
    } catch (e) {
        return res.status(500).json({ status: false, code: 500, error: e && e.message ? e.message : 'Internal Error' })
    }
})

app.post('/owner/billing/set-plan', requireRole(['owner', 'developer']), async (req, res) => {
    const body = req.body || {}
    const userId = body.userId
    const email = body.email
    const planId = body.planId
    const periodEnd = body.periodEnd

    let uid = userId ? String(userId) : ''
    if (!uid && email) {
        const u = await userStore.findUserByEmail(email)
        uid = u && u.id ? String(u.id) : ''
    }
    if (!uid) return res.status(400).json({ status: false, code: 400, error: 'userId o email requerido' })

    try {
        const out = await billing.setUserPlan({ userId: uid, planId, periodEnd })

        // Notify the user (best effort)
        try {
            const p = await billing.getPlanById(planId)
            const planName = p && p.name ? String(p.name) : String(planId)
            await notifications.createNotification(uid, {
                type: 'info',
                title: 'Suscripcion actualizada',
                body: `Tu plan ahora es: ${planName}.`,
                kind: 'billing'
            })
        } catch {
            // ignore
        }

        return res.json({ status: true, result: out })
    } catch (e) {
        return res.status(400).json({ status: false, code: 400, error: e && e.message ? e.message : 'Bad Request' })
    }
})

// Avatar upload (multipart/form-data, field: avatar)
const avatarDir = path.join(uploadsRoot, 'avatars')
const avatarMaxBytes = envInteger('AVATAR_MAX_MB', 5, 1, 50) * 1024 * 1024

const avatarUpload = multer({
    storage: multer.diskStorage({
        destination: (req, file, cb) => {
            try {
                fs.mkdirSync(avatarDir, { recursive: true })
                cb(null, avatarDir)
            } catch (e) {
                cb(e)
            }
        },
        filename: (req, file, cb) => {
            const ext = (path.extname(file.originalname || '') || '').toLowerCase()
            const safeExt = ['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(ext) ? ext : ''
            const name = `${Date.now()}-${crypto.randomBytes(10).toString('hex')}${safeExt}`
            cb(null, name)
        }
    }),
    limits: { fileSize: avatarMaxBytes },
    fileFilter: (req, file, cb) => {
        const mt = String(file.mimetype || '').toLowerCase()
        const ok = /^image\/(jpeg|png|webp|gif)$/.test(mt)
        if (ok) return cb(null, true)
        if (mt === 'image/heic' || mt === 'image/heif') {
            return cb(new Error('Formato HEIC/HEIF no soportado. Converti a JPG/PNG/WebP.'))
        }
        return cb(new Error('Formato no permitido. Usa JPG/PNG/WebP/GIF.'))
    }
})

app.post('/me/avatar', (req, res) => {
    const s = req.webSession || null
    if (!s || !s.uid) return res.status(401).json({ status: false, code: 401, error: 'Unauthorized' })
    if (s.uid === 'admin' || s.uid === 'owner' || s.uid === 'developer') return res.status(403).json({ status: false, code: 403, error: 'Forbidden' })

    avatarUpload.single('avatar')(req, res, async (err) => {
        if (err) {
            const msg = err && err.message ? err.message : 'Upload failed'
            return res.status(400).json({ status: false, code: 400, error: msg })
        }
        if (!req.file) return res.status(400).json({ status: false, code: 400, error: 'Archivo requerido' })

        const publicUrl = `/uploads/avatars/${req.file.filename}`
        try {
            const u = await userStore.updateUserProfileById(s.uid, { avatarUrl: publicUrl })
            await notifications
              .createNotification(s.uid, {
                type: 'success',
                title: 'Foto actualizada',
                body: 'Tu avatar se actualizo.',
                kind: 'profile'
              })
              .catch(() => {})
            return res.json({ status: true, result: u })
        } catch (e) {
            return res.status(400).json({ status: false, code: 400, error: e && e.message ? e.message : 'Bad Request' })
        }
    })
})

// Monitor admin APIs
app.get('/monitor/state', requireRole(['owner', 'developer']), async (req, res) => {
    return res.json({ status: true, result: await monitor.loadState() })
})

app.get('/monitor/targets', requireRole('owner'), async (req, res) => {
    return res.json({ status: true, result: { targets: await monitor.loadTargets() } })
})

app.post('/monitor/targets', requireRole('owner'), async (req, res) => {
    const t = req.body && req.body.targets
    const targets = Array.isArray(t) ? t : []
    await monitor.saveTargets(targets)
    return res.json({ status: true, result: { targets: await monitor.loadTargets() } })
})

// Public status JSON (for status page / monitoring)
app.get('/status.json', async (req, res) => {
    try {
        const state = await monitor.loadState()
        const targets = await monitor.loadTargets().catch(() => [])
        const monitorBaseUrl = resolveMonitorBaseUrl()
        const publicBaseUrl = normalizeBaseUrl(process.env.PUBLIC_BASE_URL, 'https') || getRequestBaseUrl(req) || monitorBaseUrl
        const services = normalizeStatusServices(state.services || {}, targets, { monitorBaseUrl, publicBaseUrl })
        const incidents = await monitor.listIncidents({ limit: 12 })
        const b = await query(
          `SELECT id, scope, role, type, title, body, href, created_at
             FROM notifications
            WHERE kind = 'broadcast' AND scope IN ('global', 'role')
            ORDER BY created_at DESC
            LIMIT 8`
        )
        const broadcasts = b.rows.map((n) => ({
          id: n.id,
          scope: n.scope,
          role: n.role,
          type: n.type,
          title: n.title,
          body: n.body,
          href: n.href,
          createdAt: n.created_at ? new Date(n.created_at).toISOString() : null
        }))

        return res.json({
            status: true,
            result: {
                services,
                incidents,
                broadcasts,
                uptime: process.uptime(),
                totalreq: global.totalreq || 0
            }
        })
    } catch (e) {
        return res.status(500).json({
            status: false,
            code: 500,
            error: e && e.message ? e.message : 'Internal Error'
        })
    }
})

// Owner broadcast
const broadcastSchema = z.object({
    type: z.enum(['info', 'success', 'warning', 'error']).default('info'),
    title: z.string().min(1).max(120),
    body: z.string().min(1).max(2000),
    href: z.string().max(512).optional().nullable(),
    audience: z.enum(['global', 'users']).default('global')
})

app.post('/owner/broadcast', requireRole('owner'), async (req, res) => {
    const parsed = broadcastSchema.safeParse(req.body || {})
    if (!parsed.success) {
        return res.status(400).json({
            status: false,
            code: 400,
            error: 'Bad Request',
            details: parsed.error.issues
        })
    }

    const payload = parsed.data
    const href = payload.href ? String(payload.href).trim() : null
    const input = {
        type: payload.type,
        title: payload.title,
        body: payload.body,
        href: href && href.length ? href : null,
        kind: 'broadcast'
    }

    const created = payload.audience === 'users'
        ? await notifications.createRole('user', input)
        : await notifications.createGlobal(input)

    const io = app.locals && app.locals.io ? app.locals.io : null
    if (io) {
        if (payload.audience === 'users') io.to('role:user').emit('notification:new', created)
        else io.to('global').emit('notification:new', created)
    }

    return res.json({ status: true, result: created })
})

app.get('/notifications', async (req, res) => {
    const s = req.webSession || null
    if (!s || !s.uid) return res.status(401).json({ status: false, code: 401, error: 'Unauthorized' })
    const role = String(s.role || 'user').toLowerCase()
    const limit = Number(req.query.limit || 25)
    const list = await notifications.listNotifications(s.uid, { limit, role })
    const unread = await notifications.unreadCount(s.uid, { role })
    return res.json({ status: true, result: { unread, notifications: list } })
})

app.get('/notifications/unread', async (req, res) => {
    const s = req.webSession || null
    if (!s || !s.uid) return res.status(401).json({ status: false, code: 401, error: 'Unauthorized' })
    const role = String(s.role || 'user').toLowerCase()
    return res.json({ status: true, result: { unread: await notifications.unreadCount(s.uid, { role }) } })
})

app.post('/notifications/:id/read', async (req, res) => {
    const s = req.webSession || null
    if (!s || !s.uid) return res.status(401).json({ status: false, code: 401, error: 'Unauthorized' })
    const role = String(s.role || 'user').toLowerCase()
    const updated = await notifications.markRead(s.uid, role, req.params.id)
    if (!updated) return res.status(404).json({ status: false, code: 404, error: 'Not Found' })
    return res.json({ status: true, result: updated })
})

app.post('/notifications/read-all', async (req, res) => {
    const s = req.webSession || null
    if (!s || !s.uid) return res.status(401).json({ status: false, code: 401, error: 'Unauthorized' })
    const role = String(s.role || 'user').toLowerCase()
    const count = await notifications.markAllRead(s.uid, role)
    return res.json({ status: true, result: { marked: count } })
})

app.post('/notifications/clear', async (req, res) => {
    const s = req.webSession || null
    if (!s || !s.uid) return res.status(401).json({ status: false, code: 401, error: 'Unauthorized' })

    try {
        const out = await notifications.clearAll(s.uid)
        return res.json({ status: true, result: out })
    } catch (e) {
        return res.status(500).json({
            status: false,
            code: 500,
            error: e && e.message ? e.message : 'Internal Error'
        })
    }
})

// Realtime notifications (SSE). Bound connections so a reconnect storm cannot
// create an unlimited number of polling intervals and PostgreSQL queries.
const sseConnectionsByUser = new Map()
let sseConnectionTotal = 0
const SSE_MAX_TOTAL = envInteger('SSE_MAX_CONNECTIONS', 100, 1, 100_000)
const SSE_MAX_PER_USER = envInteger('SSE_MAX_CONNECTIONS_PER_USER', 2, 1, 100)

app.get('/notifications/stream', async (req, res) => {
    const s = req.webSession || null
    if (!s || !s.uid) return res.status(401).end()

    const uid = String(s.uid)
    const currentForUser = Number(sseConnectionsByUser.get(uid) || 0)
    if (sseConnectionTotal >= SSE_MAX_TOTAL || currentForUser >= SSE_MAX_PER_USER) {
        res.setHeader('Retry-After', '5')
        return res.status(503).json({ status: false, code: 503, error: 'Demasiadas conexiones en tiempo real' })
    }

    sseConnectionTotal += 1
    sseConnectionsByUser.set(uid, currentForUser + 1)

    let closed = false
    let polling = false
    let interval = null
    const cleanup = () => {
        if (closed) return
        closed = true
        if (interval) clearInterval(interval)
        sseConnectionTotal = Math.max(0, sseConnectionTotal - 1)
        const count = Math.max(0, Number(sseConnectionsByUser.get(uid) || 0) - 1)
        if (count === 0) sseConnectionsByUser.delete(uid)
        else sseConnectionsByUser.set(uid, count)
    }
    req.once('aborted', cleanup)
    res.once('close', cleanup)

    res.status(200)
    res.setHeader('Content-Type', 'text/event-stream')
    res.setHeader('Cache-Control', 'no-cache, no-transform')
    res.setHeader('Connection', 'keep-alive')
    res.flushHeaders && res.flushHeaders()

    const role = String(s.role || 'user').toLowerCase()
    let lastUnread = await notifications.unreadCount(uid, { role }).catch(() => 0)
    if (closed) return

    const send = (event, data) => {
        if (closed || res.destroyed || res.writableEnded) return
        res.write(`event: ${event}\n`)
        res.write(`data: ${JSON.stringify(data)}\n\n`)
    }

    send('hello', { ok: true })
    send('unread', { unread: lastUnread })

    interval = setInterval(async () => {
        if (closed || polling) return
        polling = true
        try {
            const current = await notifications.unreadCount(uid, { role })
            if (current !== lastUnread) {
                lastUnread = current
                send('unread', { unread: current })
            }
        } catch {
            // ignore
        } finally {
            polling = false
        }
    }, 4000)

})

app.use(
  '/',
  express.static(path.join(__dirname, 'api-page'), {
    index: false,
    dotfiles: 'deny',
    // Avoid stale client caches during active development.
    maxAge: 0,
    setHeaders: (res, filePath) => {
      try {
        const p = String(filePath || '').toLowerCase()
        if (p.endsWith('.css') || p.endsWith('.js')) {
          // Cloudflare/browser can be aggressive with static caching.
          // Keep UI updates visible immediately.
          res.setHeader('Cache-Control', 'no-store')
        }
      } catch {
        // ignore
      }
    }
  })
);

// Expose only public assets under /src; block source folders.
app.use(
  '/src',
  (req, res, next) => {
    try {
      const p = decodeURIComponent(req.path || '')
      if (p === '/settings.json') {
        // Backwards-compat: serve a safe (sanitized) settings view.
        // Do NOT serve the raw file from /src.
        const safe = publicSettings(settings)
        res.setHeader('Cache-Control', 'no-store')
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        return res.end(JSON.stringify(safe, null, 2))
      }
      if (!/^\/[A-Za-z0-9][A-Za-z0-9._-]*\.(?:png|jpe?g|gif|webp|svg|ico|mp4|woff2?)$/i.test(p)) {
        return res.status(404).end()
      }
      return next()
    } catch {
      return res.status(400).end()
    }
  },
  express.static(path.join(__dirname, 'src'), { index: false, dotfiles: 'deny' })
);

const settingsPath = path.join(__dirname, './src/settings.json');
const settingsBackupDir = path.join(__dirname, 'data', 'settings-backups')

function normalizeSettings(input) {
    const s = (input && typeof input === 'object' && !Array.isArray(input)) ? input : {}

    if (!s.header || typeof s.header !== 'object' || Array.isArray(s.header)) s.header = {}
    if (!s.apiSettings || typeof s.apiSettings !== 'object' || Array.isArray(s.apiSettings)) s.apiSettings = {}

    if (typeof s.name !== 'string' || !s.name.trim()) s.name = 'MelodiaAPI'
    if (typeof s.version !== 'string') s.version = 'v1.0.0'
    if (typeof s.description !== 'string') s.description = ''
    if (typeof s.bannerImage !== 'string') s.bannerImage = '/src/banner-oguricap.jpg'

    if (typeof s.header.status !== 'string') s.header.status = 'Active!'

    if (typeof s.apiSettings.creator !== 'string' || !s.apiSettings.creator.trim()) s.apiSettings.creator = 'Melodia'
    if (!Array.isArray(s.apiSettings.apikey)) s.apiSettings.apikey = []

    if (!Array.isArray(s.links)) s.links = []
    if (!Array.isArray(s.snoopyImages)) s.snoopyImages = []
    if (!Array.isArray(s.categories)) s.categories = []

    return s
}

function safeTimestampForFilename() {
    return new Date().toISOString().replace(/[:.]/g, '-')
}

function loadSettingsFromDisk() {
    try {
        const raw = String(fs.readFileSync(settingsPath, 'utf8') || '')
        const json = JSON.parse(raw)
        return normalizeSettings(json)
    } catch (e) {
        console.error('[settings] load failed:', e && e.message ? e.message : e)
        return normalizeSettings({})
    }
}

function publicSettings(full) {
    try {
        const clone = JSON.parse(JSON.stringify(full || {}))
        if (clone && clone.apiSettings && typeof clone.apiSettings === 'object') {
            delete clone.apiSettings.apikey
            delete clone.apiSettings.apiKey
        }
        clone.categories = commercial.visibleCategories(clone.categories).map(category => ({ ...category, items: category.items.flatMap(item => {
            const record = catalogByPath.get(String(item.path).split('?')[0])
            return record ? [{ ...item, ...describeOperation(record, { weights: creditWeights }) }] : []
        }) })).filter(category => category.items.length)
        return clone
    } catch {
        return {}
    }
}

function writeSettingsToDisk(nextSettings) {
    const json = JSON.stringify(nextSettings, null, 2) + '\n'
    const tmp = settingsPath + '.tmp'

    try {
        if (fs.existsSync(settingsPath)) {
            fs.mkdirSync(settingsBackupDir, { recursive: true })
            const backupPath = path.join(settingsBackupDir, `settings-${safeTimestampForFilename()}.json`)
            const current = String(fs.readFileSync(settingsPath, 'utf8') || '')
            fs.writeFileSync(backupPath, current, 'utf8')
        }
    } catch (e) {
        console.error('[settings] backup failed:', e && e.message ? e.message : e)
    }

    try {
        fs.writeFileSync(tmp, json, 'utf8')
        fs.renameSync(tmp, settingsPath)
    } finally {
        try {
            if (fs.existsSync(tmp)) fs.unlinkSync(tmp)
        } catch {
            // ignore
        }
    }
}

let settings = loadSettingsFromDisk()
global.apikey = settings && settings.apiSettings ? settings.apiSettings.apikey : []

// UI settings (safe; hides api keys). Requires web auth.
app.get('/settings.json', (req, res) => {
    const safe = publicSettings(settings)
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    return res.send(JSON.stringify(safe, null, 2))
})

// Owner settings editor
const settingsSchema = z
    .object({
        name: z.string().min(1).max(120).optional(),
        version: z.string().min(1).max(40).optional(),
        description: z.string().max(600).optional(),
        bannerImage: z.string().max(1024).optional(),
        header: z.object({ status: z.string().max(120).optional() }).passthrough().optional(),
        apiSettings: z
            .object({
                creator: z.string().max(120).optional(),
                apikey: z.array(z.string().min(1).max(256)).optional()
            })
            .passthrough()
            .optional(),
        links: z
            .array(z.object({ name: z.string().min(1).max(64), url: z.string().min(1).max(1024) }).passthrough())
            .optional(),
        snoopyImages: z.array(z.string().min(1).max(1024)).optional(),
        categories: z.array(z.any()).optional()
    })
    .passthrough()

app.get('/owner/settings', requireRole('owner'), (req, res) => {
    return res.json({ status: true, result: { settings } })
})

app.post('/owner/settings', requireRole('owner'), (req, res) => {
    const body = req.body || {}

    let candidate = null
    if (body && typeof body.settings === 'object' && body.settings && !Array.isArray(body.settings)) {
        candidate = body.settings
    } else if (typeof body.settingsJson === 'string') {
        const raw = String(body.settingsJson)
        if (raw.length > 512_000) {
            return res.status(413).json({ status: false, code: 413, error: 'Settings demasiado grandes' })
        }
        try {
            candidate = JSON.parse(raw)
        } catch (e) {
            return res.status(400).json({
                status: false,
                code: 400,
                error: e && e.message ? e.message : 'JSON invalido'
            })
        }
    } else {
        return res.status(400).json({ status: false, code: 400, error: 'Bad Request' })
    }

    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
        return res.status(400).json({ status: false, code: 400, error: 'Settings deben ser un objeto JSON' })
    }

    const parsed = settingsSchema.safeParse(candidate)
    if (!parsed.success) {
        return res.status(400).json({
            status: false,
            code: 400,
            error: 'Bad Request',
            details: parsed.error.issues
        })
    }

    const nextSettings = normalizeSettings(parsed.data)

    try {
        writeSettingsToDisk(nextSettings)
    } catch (e) {
        return res.status(500).json({
            status: false,
            code: 500,
            error: e && e.message ? e.message : 'No se pudo guardar'
        })
    }

    settings = nextSettings
    global.apikey = settings && settings.apiSettings ? settings.apiSettings.apikey : []

    return res.json({ status: true, result: { settings } })
})

const apiPrefixes = [
  '/api/',
  '/ai/',
  '/anime/',
  '/nontonanime/',
  '/download/',
  '/imagecreator/',
  '/orderkuota/',
  '/search/',
  '/stalk/',
  '/tools/',
  '/random/'
];

function isApiPath(reqPath) {
  const normalized = String(reqPath || '').toLowerCase()
  if (normalized.startsWith('/v1/')) return true
  return apiPrefixes.some((prefix) => normalized.startsWith(prefix));
}

function isHttpUrl(value) {
    return /^https?:\/\//i.test(String(value || '').trim())
}

function normalizeBaseUrl(value, fallbackProtocol = 'https') {
    const raw = String(value || '').trim()
    if (!raw) return ''

    const candidate = isHttpUrl(raw) ? raw : `${fallbackProtocol}://${raw}`
    try {
        const u = new URL(candidate)
        if (u.protocol !== 'http:' && u.protocol !== 'https:') return ''
        u.pathname = ''
        u.search = ''
        u.hash = ''
        return u.toString().replace(/\/$/, '')
    } catch {
        return ''
    }
}

function getRequestBaseUrl(req) {
    if (!req || !req.headers) return ''

    const origin = normalizeBaseUrl(req.headers.origin, 'https')
    if (origin) return origin

    const referer = String(req.headers.referer || '').trim()
    if (referer) {
        try {
            const u = new URL(referer)
            const fromReferer = normalizeBaseUrl(`${u.protocol}//${u.host}`, 'https')
            if (fromReferer) return fromReferer
        } catch {
            // ignore invalid referer
        }
    }

    const xfProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim()
    const xfHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim()
    const host = xfHost || String(req.headers.host || '').trim()
    if (!host) return ''

    const hostOnly = host.replace(/:\d+$/, '')
    const isLocalHost = /^(localhost|127\.0\.0\.1|::1|\[::1\])$/i.test(hostOnly)

    let proto = String(xfProto || req.protocol || '').toLowerCase()
    if (proto !== 'http' && proto !== 'https') proto = ''
    if (!proto) proto = isLocalHost ? 'http' : 'https'
    if (!xfProto && proto === 'http' && !isLocalHost) proto = 'https'

    return normalizeBaseUrl(`${proto}://${host}`, isLocalHost ? 'http' : 'https')
}

function resolveMonitorBaseUrl() {
    return (
        normalizeBaseUrl(process.env.MONITOR_BASE_URL, 'https')
        || normalizeBaseUrl(process.env.PUBLIC_BASE_URL, 'https')
        || `http://127.0.0.1:${PORT}`
    )
}

function buildMonitorTargetUrl(baseUrl, target) {
    const t = String(target || '').trim()
    if (!t) return ''
    if (isHttpUrl(t)) return t
    if (!baseUrl) return t.startsWith('/') ? t : `/${t}`
    return t.startsWith('/') ? `${baseUrl}${t}` : `${baseUrl}/${t}`
}

function normalizeStatusServices(services, targets, opts = {}) {
    const src = services && typeof services === 'object' ? services : {}
    const list = Array.isArray(targets) ? targets : []
    const monitorBaseUrl = String(opts.monitorBaseUrl || '').trim()
    const publicBaseUrl = String(opts.publicBaseUrl || '').trim()
    const out = {}

    for (const target of list) {
        const t = String(target || '').trim()
        if (!t) continue

        const expected = buildMonitorTargetUrl(monitorBaseUrl, t)
        const lookup = [expected, t]

        if (!isHttpUrl(t)) {
            const pathTarget = t.startsWith('/') ? t : `/${t}`
            lookup.push(`http://127.0.0.1:${PORT}${pathTarget}`)
            lookup.push(`http://localhost:${PORT}${pathTarget}`)
            lookup.push(`https://127.0.0.1:${PORT}${pathTarget}`)
            lookup.push(`https://localhost:${PORT}${pathTarget}`)
        }

        let picked = null
        for (const key of lookup) {
            if (Object.prototype.hasOwnProperty.call(src, key)) {
                picked = src[key]
                break
            }
        }
        if (!picked) continue

        const displayKey = isHttpUrl(t)
            ? t
            : buildMonitorTargetUrl(publicBaseUrl || monitorBaseUrl, t)

        out[displayKey] = picked
    }

    if (Object.keys(out).length) return out

    const fallback = {}
    for (const [key, value] of Object.entries(src)) {
        let nextKey = String(key)
        if (publicBaseUrl && /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(nextKey)) {
            try {
                const u = new URL(nextKey)
                const p = new URL(publicBaseUrl)
                p.pathname = u.pathname
                p.search = u.search
                p.hash = u.hash
                nextKey = p.toString()
            } catch {
                nextKey = String(key)
            }
        }
        fallback[nextKey] = value
    }
    return fallback
}

// Rate limit only API routes by default.
const apiLimiter = rateLimit({
  store: redisServices.rateStore('api'),
  windowMs: envInteger('RATE_LIMIT_WINDOW_MS', 60_000, 1000, 24 * 60 * 60_000),
  max: envInteger('RATE_LIMIT_MAX', 600, 1, 1_000_000),
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => !isApiPath(req.path),
  handler: (req, res) => {
    return res.status(429).json({
      status: false,
      code: 429,
      error: 'Too Many Requests'
    })
  }
})

app.use(apiLimiter)

function missingParam(res, name) {
    return res.status(400).json({
        status: false,
        code: 400,
        errorCode: 'INVALID_PARAMETER', param: name,
        error: `Parametro "${name}" es requerido.`
    })
}

function invalidParam(res, name, message = 'invalido') {
    return res.status(400).json({
        status: false,
        code: 400,
        errorCode: 'INVALID_PARAMETER', param: name,
        error: `Parametro "${name}" ${message}.`
    })
}

function isValidExternalUrl(value) {
    try {
        const parsed = new URL(String(value || ''))
        return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && !parsed.username && !parsed.password
    } catch {
        return false
    }
}

app.use((req, res, next) => {
    if (String(process.env.REQUEST_LOGS || '') === '1') {
        console.log(chalk.bgHex('#FFFF99').hex('#333').bold(` Request Route: ${req.path} `));
    }

    if (isApiPath(req.path)) global.totalreq += 1

    const originalJson = res.json;
    const originalSend = res.send;
    const originalEnd = res.end;

    function buildApiErrorPayload(body, fallbackMessage) {
        const msg = Buffer.isBuffer(body)
            ? body.toString('utf8')
            : (typeof body === 'string' ? body : (body && body.message ? String(body.message) : String(fallbackMessage || 'Request failed')))
        const clean = String(msg || '').replace(/^Error:\s*/i, '').trim();
        return {
            status: false,
            code: typeof res.statusCode === 'number' ? res.statusCode : 500,
            error: clean || String(fallbackMessage || 'Request failed'),
            path: req.path,
            creator: settings.apiSettings.creator || 'Melodia'
        }
    }

    res.json = function (data) {
        if (data && typeof data === 'object') {
            let normalized = { ...data };

            if (typeof normalized.result === 'undefined' && typeof normalized.results !== 'undefined') {
                normalized.result = normalized.results;
                delete normalized.results;
            }
            if (typeof normalized.status === 'undefined') normalized.status = true;
            if (isApiPath(req.path) && normalized.status === false && this.statusCode < 400) this.status(502)
            if (normalized.status === false && typeof normalized.code === 'undefined') {
                normalized.code = typeof res.statusCode === 'number' ? res.statusCode : 500;
            }

            const responseData = {
                creator: settings.apiSettings.creator || 'Melodia',
                ...normalized
            };

            return originalJson.call(this, responseData);
        }
        return originalJson.call(this, data);
    };

    res.send = function (body) {
        const ct = this.getHeader('content-type') || this.getHeader('Content-Type') || '';
        const isJson = String(ct).toLowerCase().includes('application/json');

        // If response is already JSON (res.json uses res.send internally), do not wrap again.
        if (isJson) return originalSend.call(this, body);

        if (isApiPath(req.path) && typeof res.statusCode === 'number' && res.statusCode >= 400) {
            const payload = buildApiErrorPayload(body, 'Request failed')

            const json = JSON.stringify(payload, null, app.get('json spaces'));
            this.setHeader('Content-Type', 'application/json; charset=utf-8');
            return originalSend.call(this, json);
        }

        return originalSend.call(this, body);
    };

    res.end = function (chunk, encoding, cb) {
        const ct = this.getHeader('content-type') || this.getHeader('Content-Type') || '';
        const isJson = String(ct).toLowerCase().includes('application/json');

        let body = chunk
        let enc = encoding
        let done = cb
        if (typeof encoding === 'function') {
            done = encoding
            enc = undefined
        }

        if (!isJson && isApiPath(req.path) && typeof res.statusCode === 'number' && res.statusCode >= 400) {
            const payload = buildApiErrorPayload(body, 'Request failed')
            const json = JSON.stringify(payload, null, app.get('json spaces'))
            this.setHeader('Content-Type', 'application/json; charset=utf-8')
            return originalEnd.call(this, json, 'utf8', done)
        }

        return originalEnd.call(this, body, enc, done)
    }

    next();
});

// Admission control runs before API-key lookups, billing and every route handler.
// A bounded queue keeps bursts from exhausting PostgreSQL, RAM or child processes.
const apiAdmission = loadController.middleware()
app.use((req, res, next) => {
    if (!isApiPath(req.path)) return next()
    return apiAdmission(req, res, next)
})

const publicApiPaths = require('./src/lib/operationRegistry').freeDiscovery

// Throttle real-time usage updates (Socket.IO)
const usageEmitState = new Map()
const USAGE_EMIT_WINDOW_MS = envInteger('BILLING_USAGE_PUSH_MS', 800, 200, 5000)
const USAGE_STATE_TTL_MS = envInteger('BILLING_USAGE_STATE_TTL_MS', 5 * 60_000, 10_000, 60 * 60_000)

function scheduleUsageStateCleanup(uid, state) {
    if (!state) return
    if (state.gcTimer) clearTimeout(state.gcTimer)
    state.gcTimer = setTimeout(() => {
        const current = usageEmitState.get(uid)
        if (current !== state) return
        if (current.timer || current.pending) return scheduleUsageStateCleanup(uid, current)
        usageEmitState.delete(uid)
    }, USAGE_STATE_TTL_MS)
    if (typeof state.gcTimer.unref === 'function') state.gcTimer.unref()
}

function emitBillingUsage(io, userId, payload) {
    if (!io || !userId) return
    const uid = String(userId)
    const now = Date.now()
    const prev = usageEmitState.get(uid) || { last: 0, timer: null, gcTimer: null, pending: null }

    prev.pending = payload

    const since = now - Number(prev.last || 0)
    if (since >= USAGE_EMIT_WINDOW_MS) {
        prev.last = now
        prev.pending = null
        usageEmitState.set(uid, prev)
        scheduleUsageStateCleanup(uid, prev)
        io.to(`user:${uid}`).emit('billing:usage', payload)
        return
    }

    if (!prev.timer) {
        const wait = Math.max(20, USAGE_EMIT_WINDOW_MS - since)
        prev.timer = setTimeout(() => {
            try {
                const cur = usageEmitState.get(uid)
                if (!cur) return
                cur.timer = null
                const p = cur.pending
                cur.pending = null
                cur.last = Date.now()
                usageEmitState.set(uid, cur)
                scheduleUsageStateCleanup(uid, cur)
                if (p) io.to(`user:${uid}`).emit('billing:usage', p)
            } catch {
                // ignore
            }
        }, wait)
    }

    usageEmitState.set(uid, prev)
    scheduleUsageStateCleanup(uid, prev)
}

function extractApiKey(req) {
    // Prefer header-based keys.
    const x = req.headers['x-api-key'] || req.headers['x-apikey']
    if (typeof x === 'string' && x.trim()) return x.trim()

    const auth = req.headers['authorization']
    if (typeof auth === 'string' && auth.trim()) {
        const m = auth.trim().match(/^(Bearer|ApiKey)\s+(.+)$/i)
        if (m && m[2]) return String(m[2]).trim()
    }

    // Query param: necesario para clientes que no pueden enviar headers
    // (p. ej. WhatsApp/Baileys descargando URLs raw de medios).
    const q = req.query && (req.query.apikey || req.query.api_key || req.query.apiKey)
    if (typeof q === 'string' && q.trim()) return q.trim()

    return ''
}

function isSpecialUserId(uid) {
    return uid === 'admin' || uid === 'owner' || uid === 'developer'
}

// Basic request validation for query-based endpoints.
// Goal: make endpoints fail fast with 400 instead of crashing/returning null.
app.use((req, res, next) => {
    if (!isApiPath(req.path)) return next()

    const maxQueryChars = envInteger('API_QUERY_VALUE_MAX_CHARS', 8192, 128, 65_536)
    for (const [name, rawValue] of Object.entries(req.query || {})) {
        const values = Array.isArray(rawValue) ? rawValue : [rawValue]
        if (values.some((value) => String(value == null ? '' : value).length > maxQueryChars)) {
            return res.status(414).json({
                status: false,
                code: 414,
                error: `Parametro "${name}" demasiado largo.`
            })
        }
    }

    // Most endpoints are GET + query params.
    if (req.method !== 'GET') return next()

    const p = req.path

    // Downloaders
    if (p.startsWith('/download/')) {
        if (p === '/download/playspotify') {
            if (!req.query.q) return missingParam(res, 'q')
            if (String(req.query.q).length > 500) return invalidParam(res, 'q', 'demasiado largo')
            return next()
        }
        if (!req.query.url) return missingParam(res, 'url')
        if (!isValidExternalUrl(req.query.url)) return invalidParam(res, 'url')
        return next()
    }

    // AI
    if (p.startsWith('/ai/')) {
        if (p === '/ai/models') return next()
        if (p === '/ai/deepseek') {
            if (!req.query.prompt) return missingParam(res, 'prompt')
            if (String(req.query.prompt).length > 8000) return invalidParam(res, 'prompt', 'demasiado largo')
            return next()
        }
        if (p === '/ai/qwen-image' || p === '/ai/qwen-video') {
            if (!req.query.prompt) return missingParam(res, 'prompt')
            if (String(req.query.prompt).length > 8000) return invalidParam(res, 'prompt', 'demasiado largo')
            return next()
        }
        if (!req.query.text) return missingParam(res, 'text')
        if (String(req.query.text).length > 8000) return invalidParam(res, 'text', 'demasiado largo')
        if (p === '/ai/hydromind' && !req.query.model) return missingParam(res, 'model')
        return next()
    }

    // Anime
    if (p === '/anime/animedao/search') {
        if (!req.query.query) return missingParam(res, 'query')
        return next()
    }
    if (p === '/anime/reaction') {
        if (!req.query.type) return missingParam(res, 'type')
        return next()
    }
    if (p === '/anime/manga') {
        if (!req.query.q) return missingParam(res, 'q')
        return next()
    }
    if (p.startsWith('/nontonanime/')) {
        if (p === '/nontonanime/search' && !req.query.q) return missingParam(res, 'q')
        if (p === '/nontonanime/download' && !req.query.url) return missingParam(res, 'url')
        return next()
    }

    // Search
    if (p.startsWith('/search/')) {
        const configured = (settings.categories || []).flatMap(c => c.items || []).find(i => String(i.path).split('?')[0] === p)
        if (configured && !new URL(configured.path, 'https://example.invalid').searchParams.has('q')) return next()
        if (!req.query.q) return missingParam(res, 'q')
        if (String(req.query.q).length > 500) return invalidParam(res, 'q', 'demasiado largo')
        return next()
    }

    // Stalk
    if (p.startsWith('/stalk/')) {
        if (p === '/stalk/ffstalk') {
            if (!req.query.playerId) return missingParam(res, 'playerId')
            return next()
        }
        if (p === '/stalk/npm') {
            if (!req.query.q) return missingParam(res, 'q')
            return next()
        }
        if (!req.query.user) return missingParam(res, 'user')
        if (String(req.query.user).length > 200) return invalidParam(res, 'user', 'demasiado largo')
        return next()
    }

    // Tools
    if (p === '/tools/ocr' && !req.query.url) return missingParam(res, 'url')
    if (p === '/tools/ssweb' && !req.query.url) return missingParam(res, 'url')
    if (p === '/tools/text-to-speech' && !req.query.text) return missingParam(res, 'text')
    if (p === '/tools/txt2qr' && !req.query.text) return missingParam(res, 'text')
    if (p === '/tools/saveweb2zip' && !req.query.url) return missingParam(res, 'url')
    if (p === '/tools/stockgag' && !req.query.text) return missingParam(res, 'text')

    if (p.startsWith('/imagecreator/')) {
        if (!req.query.text) return missingParam(res, 'text')
        if (String(req.query.text).length > 1000) return invalidParam(res, 'text', 'demasiado largo')
    }

    return next()
})


// API auth + billing/quota enforcement
app.use(async (req, res, next) => {
    if (!isApiPath(req.path)) return next()
    if (req.method === 'OPTIONS') return next()
    if (publicApiPaths.has(req.path)) return next()

    const known = app._router.stack.some(layer => layer.route && layer.regexp.test(req.path) &&
        (layer.route.methods[req.method.toLowerCase()] || (req.method === 'HEAD' && layer.route.methods.get)))
    if (!known) return res.status(404).json({ status: false, code: 404, error: 'Not Found' })

    if (req.query.media_token) {
        const actor = await authorizeMedia(req, {
            findKey: apiKeys.findActiveKeyById,
            findUser: async id => (await query('SELECT role FROM users WHERE id = $1', [id])).rows[0]
        })
        if (!actor) return res.status(401).json({ status: false, code: 401, errorCode: 'INVALID_MEDIA_TOKEN', error: 'Enlace de archivo invalido o caducado' })
        if (!commercial.canServe(req.path)) return commercial.blockedResponse(res)
        req.apiActor = req.apiAuth = { userId: actor.userId, apiKeyId: actor.apiKeyId, projectId: actor.projectId || null, mediaVersion: actor.mediaVersion, via: 'signed_media' }
        res.setHeader('Cache-Control', 'private, no-store')
        res.setHeader('Referrer-Policy', 'no-referrer')
        return next()
    }

    const mode = String(process.env.API_AUTH_MODE || 'required').toLowerCase().trim()
    const authDisabled = (mode === 'off' || mode === 'disabled' || mode === '0' || mode === 'false')

    // Attach web session if present (API paths are not protected by webAuth).
    const session = req.webSession || getSessionFromCookieHeader(req.headers.cookie)
    if (session && !req.webSession) req.webSession = session

    const rawKey = extractApiKey(req)
    let apiKey = null
    if (rawKey) {
        apiKey = await apiKeys.findActiveKey(rawKey)
        if (!apiKey) {
            // If auth is disabled, ignore invalid keys instead of failing requests.
            if (!authDisabled) {
                return res.status(401).json({
                    status: false,
                    code: 401,
                    errorCode: 'INVALID_API_KEY', error: 'API key invalida'
                })
            }
            apiKey = null
        }
    }

    if (apiKey && !apiKeys.canAccess(apiKey.scopes || ['*'], req.path)) {
        return res.status(403).json({ status: false, code: 403, error: 'La clave no tiene permiso para esta operacion' })
    }

    const sessionUid = session && session.uid ? String(session.uid) : ''
    const actorUid = apiKey ? apiKey.userId : sessionUid
    if (!authDisabled) {
        if (mode === 'required_key') {
            // Clients without a web session still need a key, but the authenticated
            // web UI can use the existing session cookie when testing endpoints.
            if (!apiKey && !sessionUid) {
                return res.status(401).json({ status: false, code: 401, errorCode: 'API_KEY_REQUIRED', error: 'API key requerida' })
            }
        } else if (mode === 'required') {
            if (!actorUid) {
                return res.status(401).json({ status: false, code: 401, errorCode: 'API_KEY_REQUIRED', error: 'API key requerida' })
            }
        }
    }

    if (!commercial.canServe(req.path)) return commercial.blockedResponse(res)
    if (req.method === 'POST' && /^\/v1\/jobs\/?$/.test(req.path)) {
        const parsed = jobInput.safeParse(req.body)
        if (!parsed.success) return res.status(400).json({ status: false, code: 400, error: 'Trabajo o parametros invalidos' })
        if (!commercial.approved(taskRoutes[parsed.data.kind])) return commercial.blockedResponse(res)
    }

    // No actor (optional mode) => allow without billing.
    if (!actorUid) return next()

    // Resolve role for staff/unlimited detection.
    let actorRole = ''
    try {
        if (session && session.uid && String(session.uid) === actorUid && session.role) {
            actorRole = String(session.role).toLowerCase()
        } else if (apiKey && apiKey.userRole) {
            actorRole = String(apiKey.userRole).toLowerCase()
        } else {
            const rr = await query('SELECT role FROM users WHERE id = $1 LIMIT 1', [actorUid]).catch(() => null)
            actorRole = rr && rr.rowCount ? String(rr.rows[0].role || '').toLowerCase() : ''
        }
    } catch {
        actorRole = ''
    }

    const isStaff = isSpecialUserId(actorUid) || actorRole === 'owner' || actorRole === 'developer'
    req.apiActor = req.apiAuth = {
        userId: actorUid, apiKeyId: apiKey?.id || null, projectId: apiKey?.projectId || null,
        via: apiKey ? 'api_key' : 'session', scopes: apiKey?.scopes || ['*'], mediaVersion: apiKey?.mediaVersion
    }
    if (/^\/v1\/(projects|keys|usage)(\/|$)/.test(req.path) || /^\/v1\/(jobs|files)\/.+/.test(req.path)) {
        if (isStaff) await ensureInternalUserRow(actorUid, actorRole || 'owner')
        return next()
    }

    // Billing/quota (+ live usage push)
    try {
        let plan = null
        let limit = null

        if (isStaff) {
            const inferredRole = actorRole || (actorUid === 'developer' ? 'developer' : 'owner')
            await ensureInternalUserRow(actorUid, inferredRole).catch(() => {})
            plan = { id: 'internal', name: 'Internal', monthlyRequestLimit: null }
            limit = null
        } else {
            plan = await billing.getEffectivePlan(actorUid)
            limit = plan && typeof plan.monthlyRequestLimit === 'number' ? plan.monthlyRequestLimit : null
        }

        const reservation = await usageAccounting.reserve({
            userId: actorUid, apiKeyId: apiKey?.id || null, projectId: apiKey?.projectId || null,
            endpoint: req.path, credits: creditsFor(req.path, creditWeights),
            requestId: req.v1RequestId || null, method: ['GET','POST','PUT','PATCH','DELETE','HEAD'].includes(req.method) ? req.method : null,
            limit: !authDisabled && !isStaff ? limit : null
        })
        req.usageReservation = reservation
        const usage = { count: reservation.used, monthStart: reservation.monthStart }
        const startedAt = Date.now()
        let settled = false
        const settleUsage = completed => {
            if (settled || req.deferUsageSettlement) return
            settled = true
            const pending = usageAccounting.settle(reservation.id, {
                statusCode: res.statusCode, completed, durationMs: Date.now() - startedAt
            }).then(result => {
                if (result && req.app.locals.io) emitBillingUsage(req.app.locals.io, actorUid, {
                    userId: actorUid, monthStart: reservation.monthStart, count: result.count,
                    limit, planId: plan?.id || null, creditsUsed: result.credits
                })
            }).catch(error => req.log.error({ code: error.code || 'USAGE_SETTLEMENT_FAILED' }, 'usage settlement failed'))
            req.app.locals.pendingUsage.add(pending)
            pending.finally(() => req.app.locals.pendingUsage.delete(pending))
        }
        res.once('finish', () => settleUsage(true))
        res.once('close', () => settleUsage(res.writableFinished))
        const used = usage ? Number(usage.count || 0) : 0

        if (apiKey) void apiKeys.touchKey(apiKey.id)

        if (!authDisabled && !isStaff && typeof limit === 'number' && limit >= 0 && used > limit) {
            return res.status(429).json({
                status: false,
                code: 429,
                errorCode: 'CREDIT_LIMIT_REACHED', error: 'Quota mensual excedida',
                details: {
                    planId: plan ? plan.id : null,
                    limit,
                    used,
                    monthStart: usage ? usage.monthStart : null
                }
            })
        }

        req.apiAuth = {
            userId: actorUid,
            apiKeyId: apiKey ? apiKey.id : null,
            via: apiKey ? 'api_key' : 'session',
            plan: plan || null,
            used: used,
            projectId: apiKey?.projectId || null,
            credits: reservation.credits,
            mediaVersion: apiKey?.mediaVersion
        }
        req.apiActor = req.apiAuth

        try {
            const io = req.app && req.app.locals ? req.app.locals.io : null
            if (io) {
                emitBillingUsage(io, actorUid, {
                    userId: actorUid,
                    apiKeyId: apiKey ? apiKey.id : null,
                    monthStart: usage ? usage.monthStart : null,
                    count: used,
                    keyCount: usage && typeof usage.keyCount === 'number' ? usage.keyCount : null,
                    limit: (typeof limit === 'number' ? limit : null),
                    planId: plan ? plan.id : null,
                    via: apiKey ? 'api_key' : 'session'
                })
            }
        } catch {
            // ignore
        }

        return next()
    } catch (e) {
        const candidateStatus = Number(e && (e.statusCode || e.status))
        const status = Number.isInteger(candidateStatus) && candidateStatus >= 400 && candidateStatus <= 599
            ? candidateStatus
            : 500
        if (e && e.retryAfterMs) {
            res.setHeader('Retry-After', String(Math.max(1, Math.ceil(Number(e.retryAfterMs) / 1000))))
        }
        const msg = e && e.message ? e.message : 'Internal Error'
        return res.status(status).json({ status: false, code: status, ...(e?.code === 'CREDIT_LIMIT_REACHED' ? {errorCode:e.code} : {}), error: msg })
    }
})

// Api Route
require('./src/routes/developers')(app)
require('./src/routes/payments')(app, stripeBilling)
app.get('/owner/metrics', requireRole(['owner', 'developer']), (req, res) => res.json({ status: true, result: telemetry.metricsSnapshot() }))
const jobQueue = require('./src/lib/jobQueue').createJobQueue()
app.locals.jobQueue = jobQueue
const jobStorage = require('./src/lib/jobStorage').createJobStorage()
require('./src/routes/jobs')(app, { queue: jobQueue, storage: jobStorage })
let totalRoutes = 0;
const apiFolder = path.join(__dirname, './src/api');
fs.readdirSync(apiFolder).forEach((subfolder) => {
    const subfolderPath = path.join(apiFolder, subfolder);
    if (fs.statSync(subfolderPath).isDirectory()) {
        fs.readdirSync(subfolderPath).forEach((file) => {
            const filePath = path.join(subfolderPath, file);
            if (path.extname(file) === '.js') {
                require(filePath)(app);
                totalRoutes++;
                console.log(chalk.bgHex('#FFFF99').hex('#333').bold(` Loaded Route: ${path.basename(file)} `));
            }
        });
    }
});
console.log(chalk.bgHex('#90EE90').hex('#333').bold(' Load Complete! ✓ '));
console.log(chalk.bgHex('#90EE90').hex('#333').bold(` Total Routes Loaded: ${totalRoutes} `));

app.get('/', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.sendFile(path.join(__dirname, 'api-page', 'index.html'));
});

app.get('/apis', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.sendFile(path.join(__dirname, 'api-page', 'apis.html'));
});

app.get('/status', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.sendFile(path.join(__dirname, 'api-page', 'status.html'));
});

app.get('/docs', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.sendFile(path.join(__dirname, 'api-page', 'docs.html'));
});

app.get('/snoopy', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.sendFile(path.join(__dirname, 'api-page', 'snoopy.html'));
});

app.get('/owner', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.sendFile(path.join(__dirname, 'api-page', 'owner.html'));
});

app.get('/settings', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.sendFile(path.join(__dirname, 'api-page', 'settings.html'));
});

app.get('/account', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.sendFile(path.join(__dirname, 'api-page', 'account.html'));
});

app.get('/developers', (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store')
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'")
    res.sendFile(path.join(__dirname, 'api-page/developers.html'))
})

app.get('/users', requireRole(['owner', 'developer']), (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.sendFile(path.join(__dirname, 'api-page', 'users.html'));
});

app.use((req, res, next) => {
    if (isApiPath(req.path)) {
        return res.status(404).json({
            status: false,
            code: 404,
            error: 'Not Found',
            path: req.path
        });
    }
    res.status(404).sendFile(process.cwd() + "/api-page/404.html");
});

app.use((err, req, res, next) => {
    const expectedCapacityError = !!(err && err.statusCode === 503 && /^BULKHEAD_/.test(String(err.code || '')))
    const expectedAbort = !!(err && (err.name === 'AbortError' || err.code === 'ABORT_ERR'))
    if (!expectedCapacityError && !expectedAbort) {
        console.error(err && err.stack ? err.stack : err);
    }
    if (res.headersSent) return next(err)
    const candidateStatus = Number(err && (err.statusCode || err.status))
    const statusCode = Number.isInteger(candidateStatus) && candidateStatus >= 400 && candidateStatus <= 599
        ? candidateStatus
        : 500
    if (err && err.retryAfterMs) {
        res.setHeader('Retry-After', String(Math.max(1, Math.ceil(Number(err.retryAfterMs) / 1000))))
    }
    if (isApiPath(req.path)) {
        return res.status(statusCode).json({
            status: false,
            code: statusCode,
            error: err && err.message ? err.message : 'Internal Error',
            path: req.path
        });
    }
    res.status(statusCode).sendFile(process.cwd() + "/api-page/500.html");
});

function configureHttpServer(server) {
    server.requestTimeout = envInteger('HTTP_REQUEST_TIMEOUT_MS', 120_000, 1000, 30 * 60_000)
    server.headersTimeout = Math.min(
        server.requestTimeout,
        envInteger('HTTP_HEADERS_TIMEOUT_MS', 15_000, 1000, 120_000)
    )
    server.keepAliveTimeout = envInteger('HTTP_KEEP_ALIVE_TIMEOUT_MS', 5000, 1000, 120_000)
    if ('keepAliveTimeoutBuffer' in server) {
        server.keepAliveTimeoutBuffer = envInteger('HTTP_KEEP_ALIVE_BUFFER_MS', 1000, 0, 30_000)
    }
    server.maxRequestsPerSocket = envInteger('HTTP_MAX_REQUESTS_PER_SOCKET', 1000, 1, 1_000_000)
    server.maxHeadersCount = envInteger('HTTP_MAX_HEADERS_COUNT', 100, 10, 2000)
    server.setTimeout(envInteger('HTTP_SOCKET_IDLE_TIMEOUT_MS', 11 * 60_000, 10_000, 30 * 60_000))
    return server
}

let usageMaintenanceTimer
app.startMaintenance = () => {
    if (usageMaintenanceTimer) return
    const run = () => usageAccounting.releaseExpired().catch(() => console.error('[usage] reservation maintenance unavailable'))
    void run()
    usageMaintenanceTimer = setInterval(run, 60_000)
    usageMaintenanceTimer.unref()
}

if (require.main === module) {
    app.startMaintenance()
    const server = configureHttpServer(http.createServer(app))
    const socketMaxTotal = envInteger('SOCKET_MAX_CONNECTIONS', 1000, 1, 100_000)
    const socketMaxPerUser = envInteger('SOCKET_MAX_CONNECTIONS_PER_USER', 5, 1, 1000)
    const socketHandshakeWindowMs = envInteger('SOCKET_HANDSHAKE_WINDOW_MS', 10_000, 1000, 60 * 60_000)
    const socketHandshakeMax = envInteger('SOCKET_HANDSHAKE_MAX_PER_IP', 60, 1, 100_000)
    const socketHandshakeBucketMax = envInteger('SOCKET_HANDSHAKE_BUCKETS_MAX', 10_000, 100, 1_000_000)
    const socketHandshakeBuckets = new Map()

    function allowSocketRequest(req, callback) {
        try {
            const session = getSessionFromCookieHeader(req.headers.cookie || '')
            if (!session || !session.uid) return callback('Unauthorized', false)

            const forwarded = String(req.headers['x-real-ip'] || '').trim()
            const ip = forwarded || String((req.socket && req.socket.remoteAddress) || 'unknown')
            const now = Date.now()
            let bucket = socketHandshakeBuckets.get(ip)
            if (!bucket || now - bucket.startedAt >= socketHandshakeWindowMs) {
                if (!socketHandshakeBuckets.has(ip) && socketHandshakeBuckets.size >= socketHandshakeBucketMax) {
                    const oldest = socketHandshakeBuckets.keys().next().value
                    if (typeof oldest !== 'undefined') socketHandshakeBuckets.delete(oldest)
                }
                bucket = { startedAt: now, count: 0 }
                socketHandshakeBuckets.set(ip, bucket)
            }
            bucket.count += 1
            if (bucket.count > socketHandshakeMax) return callback('Too Many Requests', false)
            return callback(null, true)
        } catch {
            return callback('Unauthorized', false)
        }
    }

    const io = new SocketIOServer(server, {
        connectTimeout: envInteger('SOCKET_CONNECT_TIMEOUT_MS', 10_000, 1000, 120_000),
        maxHttpBufferSize: envInteger('SOCKET_MAX_BUFFER_BYTES', 1024 * 1024, 1024, 10 * 1024 * 1024),
        pingInterval: envInteger('SOCKET_PING_INTERVAL_MS', 25_000, 5000, 120_000),
        pingTimeout: envInteger('SOCKET_PING_TIMEOUT_MS', 20_000, 5000, 120_000),
        allowRequest: allowSocketRequest,
        cors: {
            origin: (origin, cb) => {
                if (!origin || _corsOrigins.includes(origin)) return cb(null, true)
                cb(new Error('CORS'))
            },
            credentials: true
        }
    })

    app.locals.io = io
    app.locals.httpServer = server

    const socketConnectionsByUser = new Map()
    let socketConnectionTotal = 0

    let monitorRuntime = null
    let shutdownPromise = null
    let shuttingDown = false

    async function closeOcrWorker() {
        const worker = global.__tesseractWorker
        global.__tesseractWorker = null
        global.__tesseractWorkerInit = null
        if (worker && typeof worker.terminate === 'function') {
            await worker.terminate().catch(() => {})
        }
    }

    function shutdown(reason, exitCode = 0) {
        if (shutdownPromise) return shutdownPromise
        shuttingDown = true

        shutdownPromise = (async () => {
            const graceMs = envInteger('SHUTDOWN_GRACE_MS', 30_000, 1000, 10 * 60_000)
            console.log(`[shutdown] ${reason}; draining for up to ${graceMs}ms`)
            loadController.stopAccepting()

            try { if (monitorRuntime && typeof monitorRuntime.stop === 'function') monitorRuntime.stop() } catch {}
            try { closeYtDlp({ killActive: false }) } catch {}
            try { closeUpstream({ killActive: false }) } catch {}
            try { closeSpotifyDirect({ killActive: false }) } catch {}
            try { server.closeIdleConnections && server.closeIdleConnections() } catch {}

            const forceTimer = setTimeout(() => {
                try { closeYtDlp({ killActive: true }) } catch {}
                try { closeUpstream({ killActive: true }) } catch {}
                try { closeSpotifyDirect({ killActive: true }) } catch {}
                try { server.closeAllConnections && server.closeAllConnections() } catch {}
            }, graceMs)
            if (typeof forceTimer.unref === 'function') forceTimer.unref()

            await Promise.allSettled([
                new Promise((resolve) => {
                    try { server.close(resolve) } catch { resolve() }
                }),
                new Promise((resolve) => {
                    try { io.close(resolve) } catch { resolve() }
                })
            ])
            clearTimeout(forceTimer)

            await Promise.allSettled([...app.locals.pendingUsage])
            await app.closeDependencies()
            await Promise.allSettled([closeOcrWorker(), closePool()])
            process.exitCode = exitCode
        })().catch((error) => {
            console.error('[shutdown] failed:', error && error.stack ? error.stack : error)
            process.exitCode = 1
        })

        return shutdownPromise
    }

    process.once('SIGTERM', () => { shutdown('SIGTERM', 0) })
    process.once('SIGINT', () => { shutdown('SIGINT', 0) })
    process.once('uncaughtException', (error) => {
        console.error('uncaughtException:', error && error.stack ? error.stack : error)
        shutdown('uncaughtException', 1)
    })
    process.once('unhandledRejection', (reason) => {
        console.error('unhandledRejection:', reason)
        shutdown('unhandledRejection', 1)
    })

    io.use((socket, next) => {
        try {
            const s = getSessionFromCookieHeader(socket.request.headers.cookie || '')
            if (!s || !s.uid) return next(new Error('Unauthorized'))
            socket.data.session = s
            return next()
        } catch {
            return next(new Error('Unauthorized'))
        }
    })

    io.on('connection', (socket) => {
        const s = socket.data && socket.data.session ? socket.data.session : null
        if (!s || !s.uid) return socket.disconnect(true)

        const uid = String(s.uid)
        const currentForUser = Number(socketConnectionsByUser.get(uid) || 0)
        if (socketConnectionTotal >= socketMaxTotal || currentForUser >= socketMaxPerUser) {
            return socket.disconnect(true)
        }

        socketConnectionTotal += 1
        socketConnectionsByUser.set(uid, currentForUser + 1)
        socket.once('disconnect', () => {
            socketConnectionTotal = Math.max(0, socketConnectionTotal - 1)
            const remaining = Math.max(0, Number(socketConnectionsByUser.get(uid) || 0) - 1)
            if (remaining === 0) socketConnectionsByUser.delete(uid)
            else socketConnectionsByUser.set(uid, remaining)
        })

        const role = String(s.role || 'user').toLowerCase()
        socket.join('global')
        socket.join(`user:${uid}`)
        socket.join(`role:${role}`)
    })

    server.listen(PORT, HOST, async () => {
        console.log(chalk.bgHex('#90EE90').hex('#333').bold(` Server is running on ${HOST}:${PORT} `));

        if (shuttingDown) return

        const baseUrl = resolveMonitorBaseUrl()
        const startedMonitor = await monitor
            .startMonitor({
                baseUrl,
                emitUpdate: (payload) => {
                    io.to('global').emit('monitor:update', payload)
                },
                notifyDown: async ({ url, status, err, latencyMs }) => {
                    const msg = status ? `HTTP ${status}` : (err || 'down')
                    const baseRecipients = ['owner', 'developer']
                    const extra = String(process.env.MONITOR_NOTIFY_USERS || '0') === '1' ? await userStore.listAllUserIds() : []
                    const created = await notifications.createMany([...baseRecipients, ...extra], {
                        type: 'error',
                        title: 'API caida',
                        body: `${url} (${msg})`,
                        href: null,
                        kind: 'monitor'
                    })
                    for (const n of created) io.to(`user:${n.userId}`).emit('notification:new', n)
                    io.to('global').emit('monitor:alert', { up: false, url, status, err, latencyMs })
                },
                notifyUp: async ({ url, status, latencyMs }) => {
                    const baseRecipients = ['owner', 'developer']
                    const extra = String(process.env.MONITOR_NOTIFY_USERS || '0') === '1' ? await userStore.listAllUserIds() : []
                    const created = await notifications.createMany([...baseRecipients, ...extra], {
                        type: 'success',
                        title: 'API recuperada',
                        body: `${url} (HTTP ${status})`,
                        href: null,
                        kind: 'monitor'
                    })
                    for (const n of created) io.to(`user:${n.userId}`).emit('notification:new', n)
                    io.to('global').emit('monitor:alert', { up: true, url, status, latencyMs })
                }
            })
            .catch((e) => {
                console.error('[monitor] start failed:', e && e.message ? e.message : e)
                return null
            })

        // A signal can arrive while startMonitor awaits its initial DB/fetch tick.
        // Do not install a new interval after shutdown has already begun.
        if (shuttingDown) {
            try {
                if (startedMonitor && typeof startedMonitor.stop === 'function') startedMonitor.stop()
            } catch {}
            return
        }
        monitorRuntime = startedMonitor
    });
}

module.exports = app;
module.exports.configureHttpServer = configureHttpServer
module.exports.loadController = loadController
app.closeDependencies = async () => {
    clearInterval(usageMaintenanceTimer)
    usageMaintenanceTimer = null
    if (jobQueue) await jobQueue.close()
    await redisServices.close()
    await telemetry.closeTelemetry()
}
