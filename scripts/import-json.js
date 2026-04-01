const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

require('dotenv').config({ path: path.join(__dirname, '..', '.env') })

const { tx, query } = require('../src/lib/db')

const ROOT = path.join(__dirname, '..')
const DATA_DIR = path.join(ROOT, 'data')

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}

function nowIso() {
  return new Date().toISOString()
}

function backupDataDir() {
  if (!fs.existsSync(DATA_DIR)) return null
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const out = path.join(ROOT, 'data-backup-' + stamp)
  fs.cpSync(DATA_DIR, out, { recursive: true })
  return out
}

function sha256Hex(s) {
  return crypto.createHash('sha256').update(String(s || '')).digest('hex')
}

async function importUsers(client, doc) {
  const users = Array.isArray(doc && doc.users) ? doc.users : []
  for (const u of users) {
    if (!u || !u.id || !u.email || !u.passwordHash) continue
    const createdAt = u.createdAt ? new Date(u.createdAt) : new Date()
    const updatedAt = u.updatedAt ? new Date(u.updatedAt) : createdAt
    await client.query(
      `INSERT INTO users (
        id, email, name, avatar_url, role,
        password_algo, password_salt, password_hash,
        created_at, updated_at
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,$8,$9,$10
      )
      ON CONFLICT (id) DO UPDATE SET
        email = EXCLUDED.email,
        name = EXCLUDED.name,
        avatar_url = EXCLUDED.avatar_url,
        role = EXCLUDED.role,
        password_algo = EXCLUDED.password_algo,
        password_salt = EXCLUDED.password_salt,
        password_hash = EXCLUDED.password_hash,
        updated_at = EXCLUDED.updated_at`,
      [
        String(u.id),
        String(u.email).trim().toLowerCase(),
        u.name ? String(u.name) : null,
        u.avatarUrl ? String(u.avatarUrl) : null,
        u.role ? String(u.role) : 'user',
        String(u.passwordHash.algo || 'scrypt'),
        String(u.passwordHash.salt || ''),
        String(u.passwordHash.hash || ''),
        createdAt,
        updatedAt
      ]
    )
  }
  return users.length
}

async function importNotifications(client, doc) {
  const list = Array.isArray(doc && doc.notifications) ? doc.notifications : []
  for (const n of list) {
    if (!n || !n.id || !n.userId) continue
    const createdAt = n.createdAt ? new Date(n.createdAt) : new Date()
    const readAt = n.readAt ? new Date(n.readAt) : null
    await client.query(
      `INSERT INTO notifications (
        id, scope, user_id, role, type, title, body, href, kind, created_at, read_at
      ) VALUES (
        $1,'user',$2,NULL,$3,$4,$5,$6,'legacy',$7,$8
      )
      ON CONFLICT (id) DO NOTHING`,
      [
        String(n.id),
        String(n.userId),
        String(n.type || 'info'),
        String(n.title || 'Notificacion'),
        String(n.body || ''),
        n.href ? String(n.href) : null,
        createdAt,
        readAt
      ]
    )
  }
  return list.length
}

async function importMonitor(client, stateDoc, targetsDoc) {
  const envTargets = String(process.env.MONITOR_TARGETS || '').trim()
  let targets = []

  if (targetsDoc && Array.isArray(targetsDoc.targets)) targets = targetsDoc.targets
  else if (envTargets) targets = envTargets.split(',').map((s) => s.trim()).filter(Boolean)
  else targets = ['/healthz', '/api/status']

  for (const t of targets) {
    if (!t) continue
    await client.query(
      `INSERT INTO monitor_targets (target, updated_at) VALUES ($1, now())
       ON CONFLICT (target) DO UPDATE SET updated_at = now()`,
      [String(t)]
    )
  }

  const services = (stateDoc && stateDoc.services && typeof stateDoc.services === 'object') ? stateDoc.services : {}
  for (const [target, prev] of Object.entries(services)) {
    if (!target || !prev) continue
    const up = typeof prev.up === 'boolean' ? prev.up : null
    const fails = Number(prev.fails || 0)
    const lastChangeAt = prev.lastChangeAt ? new Date(prev.lastChangeAt) : null
    const lastNotifiedAt = prev.lastNotifiedAt ? new Date(prev.lastNotifiedAt) : null
    const lastStatus = typeof prev.lastStatus === 'number' ? prev.lastStatus : (prev.lastStatus ? Number(prev.lastStatus) : null)
    const lastCheckedAt = prev.lastCheckedAt ? new Date(prev.lastCheckedAt) : null
    const lastError = prev.lastError ? String(prev.lastError) : null

    await client.query(
      `INSERT INTO monitor_state (
        target, up, fails, last_change_at, last_notified_at, last_status, last_checked_at, last_latency_ms, last_error
      ) VALUES (
        $1,$2,$3,$4,$5,$6,$7,NULL,$8
      )
      ON CONFLICT (target) DO UPDATE SET
        up = EXCLUDED.up,
        fails = EXCLUDED.fails,
        last_change_at = EXCLUDED.last_change_at,
        last_notified_at = EXCLUDED.last_notified_at,
        last_status = EXCLUDED.last_status,
        last_checked_at = EXCLUDED.last_checked_at,
        last_error = EXCLUDED.last_error`,
      [String(target), up, fails, lastChangeAt, lastNotifiedAt, lastStatus, lastCheckedAt, lastError]
    )
  }
}

;(async () => {
  const backup = backupDataDir()
  if (backup) console.log('[import] data backup:', backup)

  const usersDoc = readJson(path.join(DATA_DIR, 'users.json'), { users: [] })
  const notifDoc = readJson(path.join(DATA_DIR, 'notifications.json'), { notifications: [] })
  const stateDoc = readJson(path.join(DATA_DIR, 'monitor_state.json'), { services: {} })
  const targetsDoc = readJson(path.join(DATA_DIR, 'monitor_targets.json'), null)

  await tx(async (client) => {
    await client.query('DELETE FROM password_resets')

    const uCount = await importUsers(client, usersDoc)
    const nCount = await importNotifications(client, notifDoc)
    await importMonitor(client, stateDoc, targetsDoc)
    console.log(`[import] users=${uCount} notifications=${nCount} at=${nowIso()}`)
  })

  process.exit(0)
})().catch((err) => {
  console.error('[import] failed:', err && err.message ? err.message : err)
  process.exit(1)
})
