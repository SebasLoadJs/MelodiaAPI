const crypto = require('crypto')

const { query } = require('./db')

function nowIso() {
  return new Date().toISOString()
}

function randomId() {
  return crypto.randomBytes(16).toString('hex')
}

function base64url(buf) {
  return Buffer.from(buf)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
}

function hashKey(secret) {
  return crypto.createHash('sha256').update(String(secret || '')).digest('hex')
}

function minKeyLen() {
  const v = Number(process.env.API_KEY_MIN_LEN || 12)
  return Math.min(64, Math.max(8, v))
}

function maxKeyLen() {
  const v = Number(process.env.API_KEY_MAX_LEN || 80)
  return Math.min(200, Math.max(minKeyLen(), v))
}

function defaultRandomLen() {
  const v = Number(process.env.API_KEY_RANDOM_LEN || 48)
  return Math.min(maxKeyLen(), Math.max(minKeyLen(), v))
}

function normalizeKeyString(raw) {
  return String(raw || '').trim()
}

function validateKeyString(raw) {
  const s = normalizeKeyString(raw)
  if (!s) throw new Error('API key requerida')

  if (s.length < minKeyLen()) throw new Error(`API key demasiado corta (min ${minKeyLen()})`)
  if (s.length > maxKeyLen()) throw new Error(`API key demasiado larga (max ${maxKeyLen()})`)

  // Keep header-safe characters only.
  if (!/^[A-Za-z0-9_-]+$/.test(s)) {
    throw new Error('API key invalida (solo A-Z a-z 0-9 _ -)')
  }
  return s
}

function generateSecret(totalLen) {
  const len = Math.min(maxKeyLen(), Math.max(minKeyLen(), Number(totalLen || defaultRandomLen())))

  // base64url yields ~4/3 chars per byte.
  const bytes = Math.max(16, Math.ceil((len * 3) / 4) + 2)
  const raw = crypto.randomBytes(bytes)
  const rand = base64url(raw)
  return rand.slice(0, len)
}

function clampLabel(label) {
  const s = String(label || '').trim()
  if (!s) return null
  return s.slice(0, 60)
}

function normalizeRotateInput(input) {
  if (input && typeof input === 'object' && !Array.isArray(input)) return input
  return {}
}

async function createKey(userId, input) {
  const uid = String(userId || '')
  if (!uid) throw new Error('Missing userId')

  const opts =
    input && typeof input === 'object' && !Array.isArray(input)
      ? input
      : { label: input }

  const label = clampLabel(opts.label)
  const customKey = opts.customKey ? normalizeKeyString(opts.customKey) : ''
  const secret = customKey
    ? validateKeyString(customKey)
    : generateSecret(opts.length)
  const h = hashKey(secret)
  const prefix = secret.slice(0, 12)
  const id = randomId()

  try {
    await query(
      `INSERT INTO api_keys (id, user_id, label, key_prefix, key_hash, created_at, last_used_at, revoked_at)
       VALUES ($1,$2,$3,$4,$5,$6,NULL,NULL)`,
      [id, uid, label, prefix, h, nowIso()]
    )
  } catch (e) {
    // Unique violation.
    if (e && String(e.code) === '23505') {
      throw new Error('API key ya existe')
    }
    throw e
  }

  return {
    id,
    label,
    prefix,
    secret,
    createdAt: nowIso()
  }
}

async function listKeys(userId) {
  const uid = String(userId || '')
  if (!uid) throw new Error('Missing userId')

  const opts = (arguments.length >= 2 && arguments[1] && typeof arguments[1] === 'object' && !Array.isArray(arguments[1]))
    ? arguments[1]
    : {}
  const ms = opts.monthStart ? String(opts.monthStart) : ''

  const r = ms
    ? await query(
        `SELECT k.id, k.label, k.key_prefix, k.created_at, k.last_used_at, k.revoked_at,
                COALESCE(umk.count, 0)::int AS month_used
           FROM api_keys k
           LEFT JOIN api_usage_monthly_key umk
             ON umk.api_key_id = k.id
            AND umk.user_id = k.user_id
            AND umk.month_start = $2::date
          WHERE k.user_id = $1
          ORDER BY k.created_at DESC`,
        [uid, ms]
      )
    : await query(
        `SELECT id, label, key_prefix, created_at, last_used_at, revoked_at
           FROM api_keys
          WHERE user_id = $1
          ORDER BY created_at DESC`,
        [uid]
      )

  return r.rows.map((k) => ({
    id: String(k.id),
    label: k.label ? String(k.label) : null,
    prefix: String(k.key_prefix),
    createdAt: k.created_at ? new Date(k.created_at).toISOString() : null,
    lastUsedAt: k.last_used_at ? new Date(k.last_used_at).toISOString() : null,
    revokedAt: k.revoked_at ? new Date(k.revoked_at).toISOString() : null,
    monthStart: ms || null,
    monthUsed: (typeof k.month_used === 'number' || typeof k.month_used === 'string') ? Number(k.month_used || 0) : null
  }))
}

async function revokeKey(userId, keyId) {
  const uid = String(userId || '')
  const id = String(keyId || '')
  if (!uid || !id) return false

  const r = await query(
    `UPDATE api_keys
        SET revoked_at = COALESCE(revoked_at, now())
      WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL`,
    [id, uid]
  )
  return r.rowCount > 0
}

async function rotateKey(userId, keyId) {
  const uid = String(userId || '')
  const id = String(keyId || '')
  if (!uid || !id) throw new Error('Missing key')

  const opts = normalizeRotateInput(arguments.length >= 3 ? arguments[2] : null)
  const customKey = opts.customKey ? normalizeKeyString(opts.customKey) : ''
  const secret = customKey ? validateKeyString(customKey) : generateSecret(opts.length || defaultRandomLen())
  const h = hashKey(secret)
  const prefix = secret.slice(0, 12)

  let r
  try {
    r = await query(
      `UPDATE api_keys
          SET key_prefix = $3,
              key_hash = $4,
              last_used_at = NULL,
              revoked_at = NULL
        WHERE id = $1 AND user_id = $2
        RETURNING id`,
      [id, uid, prefix, h]
    )
  } catch (e) {
    if (e && String(e.code) === '23505') {
      throw new Error('API key ya existe')
    }
    throw e
  }

  if (!r.rowCount) throw new Error('Not Found')
  return { id, prefix, secret }
}

async function revokeBySecret(userId, secret) {
  const uid = String(userId || '')
  const s = normalizeKeyString(secret)
  if (!uid || !s) return { found: false }
  if (s.length < minKeyLen() || s.length > maxKeyLen() || !/^[A-Za-z0-9_-]+$/.test(s)) {
    return { found: false }
  }

  const h = hashKey(s)
  const r = await query(
    `SELECT id, revoked_at
       FROM api_keys
      WHERE user_id = $1 AND key_hash = $2
      LIMIT 1`,
    [uid, h]
  )

  if (!r.rowCount) return { found: false }
  const row = r.rows[0]
  const already = !!row.revoked_at
  if (!already) {
    await query('UPDATE api_keys SET revoked_at = now() WHERE id = $1', [row.id]).catch(() => {})
  }
  return { found: true, revoked: true, already }
}

async function findActiveKey(secret) {
  const s = String(secret || '').trim()
  if (!s) return null
  if (s.length < minKeyLen()) return null
  if (s.length > maxKeyLen()) return null
  if (!/^[A-Za-z0-9_-]+$/.test(s)) return null
  const h = hashKey(s)

  const r = await query(
    `SELECT id, user_id, key_prefix, label, created_at, last_used_at
       FROM api_keys
      WHERE key_hash = $1 AND revoked_at IS NULL
      LIMIT 1`,
    [h]
  )

  if (!r.rowCount) return null
  const k = r.rows[0]
  return {
    id: String(k.id),
    userId: String(k.user_id),
    prefix: String(k.key_prefix),
    label: k.label ? String(k.label) : null,
    createdAt: k.created_at ? new Date(k.created_at).toISOString() : null,
    lastUsedAt: k.last_used_at ? new Date(k.last_used_at).toISOString() : null
  }
}

async function touchKey(keyId) {
  const id = String(keyId || '')
  if (!id) return
  await query('UPDATE api_keys SET last_used_at = now() WHERE id = $1', [id]).catch(() => {})
}

module.exports = {
  createKey,
  listKeys,
  revokeKey,
  rotateKey,
  findActiveKey,
  touchKey,
  revokeBySecret
}
