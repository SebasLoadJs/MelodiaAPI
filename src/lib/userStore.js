const crypto = require('crypto')

const { query } = require('./db')

function normalizeEmail(email) {
  return String(email || '').trim().toLowerCase()
}

function randomId() {
  return crypto.randomBytes(16).toString('hex')
}

async function hashPassword(password) {
  const pass = String(password || '')
  if (pass.length < 8) throw new Error('La contrasena debe tener al menos 8 caracteres.')

  const salt = crypto.randomBytes(16)
  const key = await new Promise((resolve, reject) => {
    crypto.scrypt(pass, salt, 64, { N: 16384, r: 8, p: 1 }, (err, derivedKey) => {
      if (err) return reject(err)
      resolve(derivedKey)
    })
  })

  return {
    algo: 'scrypt',
    salt: salt.toString('hex'),
    hash: Buffer.from(key).toString('hex')
  }
}

async function verifyPassword(password, passwordHash) {
  if (!passwordHash || passwordHash.algo !== 'scrypt') return false
  const pass = String(password || '')
  const salt = Buffer.from(String(passwordHash.salt || ''), 'hex')
  const expected = Buffer.from(String(passwordHash.hash || ''), 'hex')
  if (!salt.length || !expected.length) return false

  const key = await new Promise((resolve, reject) => {
    crypto.scrypt(pass, salt, expected.length, { N: 16384, r: 8, p: 1 }, (err, derivedKey) => {
      if (err) return reject(err)
      resolve(derivedKey)
    })
  })

  if (Buffer.from(key).length !== expected.length) return false
  return crypto.timingSafeEqual(Buffer.from(key), expected)
}

async function findUserByEmail(email) {
  const e = normalizeEmail(email)
  if (!e) return null
  const r = await query(
    `SELECT id, email, name, avatar_url, role,
            password_algo, password_salt, password_hash,
            created_at, updated_at
       FROM users
      WHERE email = $1
      LIMIT 1`,
    [e]
  )
  if (!r.rowCount) return null
  const u = r.rows[0]
  return {
    id: u.id,
    email: u.email,
    name: u.name || null,
    avatarUrl: u.avatar_url || null,
    role: u.role || 'user',
    passwordHash: {
      algo: u.password_algo,
      salt: u.password_salt,
      hash: u.password_hash
    },
    createdAt: u.created_at ? new Date(u.created_at).toISOString() : null,
    updatedAt: u.updated_at ? new Date(u.updated_at).toISOString() : null
  }
}

async function createUser({ email, password, name }) {
  const e = normalizeEmail(email)
  if (!e || !e.includes('@')) throw new Error('Email invalido.')

  const existing = await query('SELECT 1 FROM users WHERE email = $1', [e])
  if (existing.rowCount) throw new Error('Este email ya esta registrado.')

  const passHash = await hashPassword(password)
  const now = new Date().toISOString()
  const user = {
    id: randomId(),
    email: e,
    name: String(name || '').trim() || null,
    avatarUrl: null,
    role: 'user',
    passwordHash: passHash,
    createdAt: now,
    updatedAt: now
  }

  await query(
    `INSERT INTO users (
      id, email, name, avatar_url, role,
      password_algo, password_salt, password_hash,
      created_at, updated_at
    ) VALUES (
      $1,$2,$3,$4,$5,$6,$7,$8,$9,$10
    )`,
    [
      user.id,
      user.email,
      user.name,
      null,
      user.role,
      user.passwordHash.algo,
      user.passwordHash.salt,
      user.passwordHash.hash,
      user.createdAt,
      user.updatedAt
    ]
  )

  return { id: user.id, email: user.email, name: user.name }
}

async function getUserById(userId) {
  const id = String(userId || '')
  if (!id) return null
  const r = await query(
    `SELECT id, email, name, avatar_url, role, created_at, updated_at
       FROM users
      WHERE id = $1
      LIMIT 1`,
    [id]
  )
  if (!r.rowCount) return null
  const u = r.rows[0]
  return {
    id: u.id,
    email: u.email,
    name: u.name || null,
    avatarUrl: u.avatar_url || null,
    role: u.role || 'user',
    createdAt: u.created_at ? new Date(u.created_at).toISOString() : null,
    updatedAt: u.updated_at ? new Date(u.updated_at).toISOString() : null
  }
}

async function updateUserProfileById(userId, { name, avatarUrl }) {
  const id = String(userId || '')
  if (!id) throw new Error('Invalid user')

  const current = await findUserByIdWithPassword(id)
  if (!current) throw new Error('Usuario no encontrado.')

  let nextName = current.name
  if (typeof name !== 'undefined') {
    const n = String(name || '').trim()
    nextName = n ? n : null
  }

  let nextAvatar = current.avatarUrl
  if (typeof avatarUrl !== 'undefined') {
    const a = String(avatarUrl || '').trim()
    nextAvatar = a ? a : null
  }

  const r = await query(
    `UPDATE users
        SET name = $2,
            avatar_url = $3,
            updated_at = now()
      WHERE id = $1
      RETURNING id, email, name, avatar_url, role, created_at, updated_at`,
    [id, nextName, nextAvatar]
  )
  if (!r.rowCount) throw new Error('Usuario no encontrado.')
  const u = r.rows[0]
  return {
    id: u.id,
    email: u.email,
    name: u.name || null,
    avatarUrl: u.avatar_url || null,
    role: u.role || 'user',
    createdAt: u.created_at ? new Date(u.created_at).toISOString() : null,
    updatedAt: u.updated_at ? new Date(u.updated_at).toISOString() : null
  }
}

async function listUsersByRole(roles) {
  const wanted = (Array.isArray(roles) ? roles : [roles])
    .map((r) => String(r || '').toLowerCase())
    .filter(Boolean)

  if (!wanted.length) return []

  const r = await query(
    `SELECT id, email, name, role, avatar_url
       FROM users
      WHERE lower(role) = ANY($1::text[])
      ORDER BY created_at ASC`,
    [wanted]
  )

  return r.rows.map((u) => ({
    id: u.id,
    email: u.email,
    name: u.name || null,
    role: u.role || 'user',
    avatarUrl: u.avatar_url || null
  }))
}

async function listAllUserIds() {
  const r = await query('SELECT id FROM users ORDER BY created_at ASC')
  return r.rows.map((x) => String(x.id))
}

async function authenticateUser({ email, password }) {
  const user = await findUserByEmail(email)
  if (!user) return null
  const ok = await verifyPassword(password, user.passwordHash)
  if (!ok) return null
  return { id: user.id, email: user.email, name: user.name }
}

function hashResetToken(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex')
}

async function cleanupExpiredResets() {
  await query('DELETE FROM password_resets WHERE expires_at <= now()')
}

async function createPasswordReset(email, ttlMs) {
  const e = normalizeEmail(email)
  const user = await findUserByEmail(e)
  if (!user) return null

  const token = crypto.randomBytes(32).toString('hex')
  const tokenHash = hashResetToken(token)
  const expiresAtMs = Date.now() + Number(ttlMs || 1000 * 60 * 30)

  await cleanupExpiredResets()

  await query(
    `INSERT INTO password_resets (id, user_id, email, token_hash, expires_at, used_at, created_at)
     VALUES ($1, $2, $3, $4, to_timestamp($5 / 1000.0), NULL, now())`,
    [randomId(), user.id, user.email, tokenHash, expiresAtMs]
  )

  return { email: user.email, token, expiresAt: expiresAtMs }
}

async function consumePasswordReset(token) {
  const t = String(token || '')
  if (!t) return null
  const tokenHash = hashResetToken(t)

  await cleanupExpiredResets()

  const r = await query(
    `SELECT id, user_id, email, expires_at
       FROM password_resets
      WHERE token_hash = $1
        AND used_at IS NULL
      ORDER BY created_at DESC
      LIMIT 1`,
    [tokenHash]
  )
  if (!r.rowCount) return null

  const rec = r.rows[0]
  const exp = rec.expires_at ? new Date(rec.expires_at).getTime() : 0
  if (exp && exp <= Date.now()) return null

  await query('UPDATE password_resets SET used_at = now() WHERE id = $1', [rec.id])
  return { userId: rec.user_id, email: rec.email }
}

async function setUserPasswordById(userId, newPassword) {
  const id = String(userId || '')
  if (!id) throw new Error('Invalid user')

  const passHash = await hashPassword(newPassword)
  const r = await query(
    `UPDATE users
        SET password_algo = $2,
            password_salt = $3,
            password_hash = $4,
            updated_at = now()
      WHERE id = $1
      RETURNING id, email`,
    [id, passHash.algo, passHash.salt, passHash.hash]
  )
  if (!r.rowCount) throw new Error('Usuario no encontrado.')
  return { id: r.rows[0].id, email: r.rows[0].email }
}

async function findUserByIdWithPassword(userId) {
  const id = String(userId || '')
  if (!id) return null
  const r = await query(
    `SELECT id, email, name, avatar_url, role,
            password_algo, password_salt, password_hash,
            created_at, updated_at
       FROM users
      WHERE id = $1
      LIMIT 1`,
    [id]
  )
  if (!r.rowCount) return null
  const u = r.rows[0]
  return {
    id: u.id,
    email: u.email,
    name: u.name || null,
    avatarUrl: u.avatar_url || null,
    role: u.role || 'user',
    passwordHash: {
      algo: u.password_algo,
      salt: u.password_salt,
      hash: u.password_hash
    },
    createdAt: u.created_at ? new Date(u.created_at).toISOString() : null,
    updatedAt: u.updated_at ? new Date(u.updated_at).toISOString() : null
  }
}

module.exports = {
  createUser,
  authenticateUser,
  findUserByEmail,
  getUserById,
  updateUserProfileById,
  listUsersByRole,
  listAllUserIds,
  createPasswordReset,
  consumePasswordReset,
  setUserPasswordById
}
