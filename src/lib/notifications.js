const crypto = require('crypto')

const { query, tx } = require('./db')

function id() {
  return crypto.randomBytes(16).toString('hex')
}

function nowIso() {
  return new Date().toISOString()
}

function clampLimit(n) {
  const limit = Number(n || 25)
  return Math.min(100, Math.max(1, limit))
}

function normalizeRole(role) {
  const r = String(role || 'user').toLowerCase().trim()
  return r || 'user'
}

async function createNotification(userId, input) {
  const uid = String(userId || '')
  if (!uid) throw new Error('Missing userId')

  const n = {
    id: id(),
    userId: uid,
    type: String(input && input.type ? input.type : 'info'),
    title: String(input && input.title ? input.title : 'Notificacion'),
    body: String(input && input.body ? input.body : ''),
    href: input && input.href ? String(input.href) : null,
    kind: String(input && input.kind ? input.kind : 'generic'),
    createdAt: nowIso(),
    readAt: null
  }

  await query(
    `INSERT INTO notifications (id, scope, user_id, role, type, title, body, href, kind, created_at, read_at)
     VALUES ($1, 'user', $2, NULL, $3, $4, $5, $6, $7, $8, NULL)`,
    [n.id, n.userId, n.type, n.title, n.body, n.href, n.kind, n.createdAt]
  )
  return n
}

async function createMany(userIds, input) {
  const ids = (Array.isArray(userIds) ? userIds : [])
    .map((x) => String(x || ''))
    .filter(Boolean)

  if (!ids.length) return []

  const type = String(input && input.type ? input.type : 'info')
  const title = String(input && input.title ? input.title : 'Notificacion')
  const body = String(input && input.body ? input.body : '')
  const href = input && input.href ? String(input.href) : null
  const kind = String(input && input.kind ? input.kind : 'generic')
  const createdAt = nowIso()

  const notifIds = ids.map(() => id())
  await tx(async (client) => {
    await client.query(
      `INSERT INTO notifications (id, scope, user_id, role, type, title, body, href, kind, created_at, read_at)
       SELECT t.nid, 'user', t.uid, NULL, $3, $4, $5, $6, $7, $8, NULL
       FROM UNNEST($1::text[], $2::text[]) AS t(nid, uid)`,
      [notifIds, ids, type, title, body, href, kind, createdAt]
    )
  })

  return ids.map((uid, i) => ({
    id: notifIds[i],
    userId: uid,
    type,
    title,
    body,
    href,
    kind,
    createdAt,
    readAt: null
  }))
}

async function createGlobal(input) {
  const n = {
    id: id(),
    type: String(input && input.type ? input.type : 'info'),
    title: String(input && input.title ? input.title : 'Notificacion'),
    body: String(input && input.body ? input.body : ''),
    href: input && input.href ? String(input.href) : null,
    kind: String(input && input.kind ? input.kind : 'broadcast'),
    createdAt: nowIso()
  }

  await query(
    `INSERT INTO notifications (id, scope, user_id, role, type, title, body, href, kind, created_at, read_at)
     VALUES ($1, 'global', NULL, NULL, $2, $3, $4, $5, $6, $7, NULL)`,
    [n.id, n.type, n.title, n.body, n.href, n.kind, n.createdAt]
  )

  return {
    id: n.id,
    userId: null,
    role: null,
    scope: 'global',
    type: n.type,
    title: n.title,
    body: n.body,
    href: n.href,
    kind: n.kind,
    createdAt: n.createdAt,
    readAt: null
  }
}

async function createRole(role, input) {
  const r = normalizeRole(role)
  const n = {
    id: id(),
    role: r,
    type: String(input && input.type ? input.type : 'info'),
    title: String(input && input.title ? input.title : 'Notificacion'),
    body: String(input && input.body ? input.body : ''),
    href: input && input.href ? String(input.href) : null,
    kind: String(input && input.kind ? input.kind : 'broadcast'),
    createdAt: nowIso()
  }

  await query(
    `INSERT INTO notifications (id, scope, user_id, role, type, title, body, href, kind, created_at, read_at)
     VALUES ($1, 'role', NULL, $2, $3, $4, $5, $6, $7, $8, NULL)`,
    [n.id, n.role, n.type, n.title, n.body, n.href, n.kind, n.createdAt]
  )

  return {
    id: n.id,
    userId: null,
    role: n.role,
    scope: 'role',
    type: n.type,
    title: n.title,
    body: n.body,
    href: n.href,
    kind: n.kind,
    createdAt: n.createdAt,
    readAt: null
  }
}

async function listNotifications(userId, opts = {}) {
  const uid = String(userId || '')
  const role = normalizeRole(opts.role)
  const limit = clampLimit(opts.limit)

  const r = await query(
    `WITH c AS (
       SELECT COALESCE(
         (SELECT cleared_at FROM notification_clears WHERE user_id = $1),
         '-infinity'::timestamptz
       ) AS cleared_at
     )
     (
       SELECT id, type, title, body, href, kind, created_at AS "createdAt", read_at AS "readAt"
         FROM notifications n
         CROSS JOIN c
        WHERE n.scope = 'user'
          AND n.user_id = $1
          AND n.created_at > c.cleared_at
     )
     UNION ALL
     (
       SELECT n.id, n.type, n.title, n.body, n.href, n.kind,
              n.created_at AS "createdAt",
              r.read_at AS "readAt"
         FROM notifications n
         CROSS JOIN c
         LEFT JOIN notification_reads r
           ON r.notification_id = n.id AND r.user_id = $1
        WHERE n.scope = 'global'
          AND n.created_at > c.cleared_at
     )
     UNION ALL
     (
       SELECT n.id, n.type, n.title, n.body, n.href, n.kind,
              n.created_at AS "createdAt",
              r.read_at AS "readAt"
         FROM notifications n
         CROSS JOIN c
         LEFT JOIN notification_reads r
           ON r.notification_id = n.id AND r.user_id = $1
        WHERE n.scope = 'role'
          AND n.role = $2
          AND n.created_at > c.cleared_at
     )
     ORDER BY "createdAt" DESC
     LIMIT $3`,
    [uid, role, limit]
  )

  return r.rows.map((n) => ({
    id: n.id,
    type: n.type,
    title: n.title,
    body: n.body,
    href: n.href,
    kind: n.kind,
    createdAt: n.createdAt ? new Date(n.createdAt).toISOString() : null,
    readAt: n.readAt ? new Date(n.readAt).toISOString() : null
  }))
}

async function unreadCount(userId, opts = {}) {
  const uid = String(userId || '')
  const role = normalizeRole(opts.role)

  const r = await query(
    `WITH c AS (
       SELECT COALESCE(
         (SELECT cleared_at FROM notification_clears WHERE user_id = $1),
         '-infinity'::timestamptz
       ) AS cleared_at
     ),
     u AS (
       SELECT COUNT(*)::int AS c
         FROM notifications n
         CROSS JOIN c
        WHERE n.scope = 'user'
          AND n.user_id = $1
          AND n.read_at IS NULL
          AND n.created_at > c.cleared_at
     ),
     g AS (
       SELECT COUNT(*)::int AS c
         FROM notifications n
         CROSS JOIN c
        WHERE n.scope = 'global'
          AND n.created_at > c.cleared_at
          AND NOT EXISTS (
            SELECT 1 FROM notification_reads rr
             WHERE rr.notification_id = n.id AND rr.user_id = $1
          )
     ),
     rr AS (
       SELECT COUNT(*)::int AS c
         FROM notifications n
         CROSS JOIN c
        WHERE n.scope = 'role'
          AND n.role = $2
          AND n.created_at > c.cleared_at
          AND NOT EXISTS (
            SELECT 1 FROM notification_reads rrr
             WHERE rrr.notification_id = n.id AND rrr.user_id = $1
          )
     )
     SELECT (SELECT c FROM u) + (SELECT c FROM g) + (SELECT c FROM rr) AS c`,
    [uid, role]
  )

  return Number((r.rows[0] && r.rows[0].c) || 0)
}

async function markRead(userId, role, notificationId) {
  const uid = String(userId || '')
  const rid = normalizeRole(role)
  const nid = String(notificationId || '')
  if (!uid || !nid) return null

  const meta = await query(
    `SELECT id, scope, user_id, role, created_at
       FROM notifications
      WHERE id = $1
      LIMIT 1`,
    [nid]
  )
  if (!meta.rowCount) return null
  const n = meta.rows[0]

  if (n.scope === 'user') {
    if (String(n.user_id) !== uid) return null
    const r = await query(
      `UPDATE notifications
          SET read_at = COALESCE(read_at, now())
        WHERE id = $1 AND user_id = $2
      RETURNING id, type, title, body, href, kind, created_at AS "createdAt", read_at AS "readAt"`,
      [nid, uid]
    )
    if (!r.rowCount) return null
    const row = r.rows[0]
    return {
      id: row.id,
      type: row.type,
      title: row.title,
      body: row.body,
      href: row.href,
      kind: row.kind,
      createdAt: row.createdAt ? new Date(row.createdAt).toISOString() : null,
      readAt: row.readAt ? new Date(row.readAt).toISOString() : null
    }
  }

  if (n.scope === 'role' && String(n.role || '') !== rid) return null

  // global/role: store read in notification_reads
  await query(
    `INSERT INTO notification_reads (notification_id, user_id, read_at)
     VALUES ($1, $2, now())
     ON CONFLICT (notification_id, user_id) DO NOTHING`,
    [nid, uid]
  )

  const rr = await query(
    `SELECT n.id, n.type, n.title, n.body, n.href, n.kind,
            n.created_at AS "createdAt",
            r.read_at AS "readAt"
       FROM notifications n
       JOIN notification_reads r
         ON r.notification_id = n.id AND r.user_id = $2
      WHERE n.id = $1
      LIMIT 1`,
    [nid, uid]
  )

  if (!rr.rowCount) return null
  const row = rr.rows[0]
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    body: row.body,
    href: row.href,
    kind: row.kind,
    createdAt: row.createdAt ? new Date(row.createdAt).toISOString() : null,
    readAt: row.readAt ? new Date(row.readAt).toISOString() : null
  }
}

async function markAllRead(userId, role) {
  const uid = String(userId || '')
  const rid = normalizeRole(role)
  if (!uid) return 0

  const t = nowIso()

  const userUpdate = await query(
    `UPDATE notifications
        SET read_at = COALESCE(read_at, $2::timestamptz)
      WHERE scope = 'user'
        AND user_id = $1
        AND read_at IS NULL
        AND created_at > COALESCE(
          (SELECT cleared_at FROM notification_clears WHERE user_id = $1),
          '-infinity'::timestamptz
        )`,
    [uid, t]
  )

  const readsInsert = await query(
    `INSERT INTO notification_reads (notification_id, user_id, read_at)
     SELECT n.id, $1, $3::timestamptz
       FROM notifications n
      WHERE (n.scope = 'global' OR (n.scope = 'role' AND n.role = $2))
        AND n.created_at > COALESCE(
          (SELECT cleared_at FROM notification_clears WHERE user_id = $1),
          '-infinity'::timestamptz
        )
        AND NOT EXISTS (
          SELECT 1 FROM notification_reads r
           WHERE r.notification_id = n.id AND r.user_id = $1
        )`,
    [uid, rid, t]
  )

  return Number(userUpdate.rowCount || 0) + Number(readsInsert.rowCount || 0)
}

async function clearAll(userId) {
  const uid = String(userId || '')
  if (!uid) throw new Error('Missing userId')

  const r = await query(
    `INSERT INTO notification_clears (user_id, cleared_at)
     VALUES ($1, now())
     ON CONFLICT (user_id)
     DO UPDATE SET cleared_at = EXCLUDED.cleared_at
     RETURNING cleared_at`,
    [uid]
  )

  const clearedAt = r.rows[0] && r.rows[0].cleared_at ? new Date(r.rows[0].cleared_at).toISOString() : nowIso()
  return { clearedAt }
}

module.exports = {
  createNotification,
  createMany,
  createGlobal,
  createRole,
  listNotifications,
  unreadCount,
  markRead,
  markAllRead,
  clearAll
}
