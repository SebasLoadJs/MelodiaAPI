const { query, tx } = require('./db')

function defaultTargets() {
  return ['/healthz', '/api/status']
}

function isHttpUrl(s) {
  return /^https?:\/\//i.test(String(s || ''))
}

function buildUrl(baseUrl, target) {
  const t = String(target || '').trim()
  if (!t) return null
  if (isHttpUrl(t)) return t
  if (!t.startsWith('/')) return `${baseUrl}/${t}`
  return `${baseUrl}${t}`
}

async function fetchWithTimeout(url, timeoutMs) {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), Math.max(1000, Number(timeoutMs || 8000)))
  const start = Date.now()
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { accept: 'application/json,text/plain,*/*' }
    })
    const ct = String(res.headers.get('content-type') || '')
    return { ok: res.ok, status: res.status, ct, latencyMs: Date.now() - start }
  } finally {
    clearTimeout(t)
  }
}

function nowIso() {
  return new Date().toISOString()
}

function shouldNotify(lastNotifiedAt, cooldownMs) {
  if (!lastNotifiedAt) return true
  const last = new Date(lastNotifiedAt).getTime()
  if (!Number.isFinite(last)) return true
  return Date.now() - last > Math.max(10_000, Number(cooldownMs || 10 * 60 * 1000))
}

async function loadTargets() {
  const db = await query('SELECT target FROM monitor_targets ORDER BY target ASC')
  if (db.rowCount) return db.rows.map((r) => String(r.target))

  // Seed from env once.
  const env = String(process.env.MONITOR_TARGETS || '').trim()
  if (env) {
    const list = env
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    await saveTargets(list).catch(() => {})
    return list
  }

  const defaults = defaultTargets()
  await saveTargets(defaults).catch(() => {})
  return defaults
}

async function saveTargets(targets) {
  const list = Array.isArray(targets) ? targets.map((s) => String(s || '').trim()).filter(Boolean) : []
  const uniq = Array.from(new Set(list))

  await tx(async (client) => {
    await client.query('DELETE FROM monitor_targets')
    for (const t of uniq) {
      await client.query('INSERT INTO monitor_targets (target, updated_at) VALUES ($1, now())', [t])
    }
  })
}

async function loadState() {
  const r = await query(
    `SELECT target, up, fails, last_change_at, last_notified_at, last_status, last_checked_at, last_latency_ms, last_error
       FROM monitor_state`
  )
  const services = {}
  for (const row of r.rows) {
    services[String(row.target)] = {
      up: typeof row.up === 'boolean' ? row.up : null,
      fails: Number(row.fails || 0),
      lastChangeAt: row.last_change_at ? new Date(row.last_change_at).toISOString() : null,
      lastNotifiedAt: row.last_notified_at ? new Date(row.last_notified_at).toISOString() : null,
      lastStatus: typeof row.last_status === 'number' ? row.last_status : (row.last_status === null ? null : Number(row.last_status)),
      lastCheckedAt: row.last_checked_at ? new Date(row.last_checked_at).toISOString() : null,
      lastLatencyMs: typeof row.last_latency_ms === 'number' ? row.last_latency_ms : (row.last_latency_ms === null ? null : Number(row.last_latency_ms)),
      lastError: row.last_error ? String(row.last_error) : null
    }
  }
  return { services }
}

async function upsertState(key, next) {
  await query(
    `INSERT INTO monitor_state (
      target, up, fails, last_change_at, last_notified_at, last_status, last_checked_at, last_latency_ms, last_error
    ) VALUES (
      $1,$2,$3,$4,$5,$6,$7,$8,$9
    )
    ON CONFLICT (target) DO UPDATE SET
      up = EXCLUDED.up,
      fails = EXCLUDED.fails,
      last_change_at = EXCLUDED.last_change_at,
      last_notified_at = EXCLUDED.last_notified_at,
      last_status = EXCLUDED.last_status,
      last_checked_at = EXCLUDED.last_checked_at,
      last_latency_ms = EXCLUDED.last_latency_ms,
      last_error = EXCLUDED.last_error`,
    [
      key,
      typeof next.up === 'boolean' ? next.up : null,
      Number(next.fails || 0),
      next.lastChangeAt ? new Date(next.lastChangeAt) : null,
      next.lastNotifiedAt ? new Date(next.lastNotifiedAt) : null,
      typeof next.lastStatus === 'number' ? next.lastStatus : (next.lastStatus === null ? null : null),
      next.lastCheckedAt ? new Date(next.lastCheckedAt) : null,
      typeof next.lastLatencyMs === 'number' ? next.lastLatencyMs : null,
      next.lastError ? String(next.lastError) : null
    ]
  )
}

async function ensureIncidentOpen({ target, startedAt, startStatus, startError }) {
  await query(
    `INSERT INTO monitor_incidents (target, started_at, ended_at, start_status, start_error, end_status)
     SELECT $1, $2, NULL, $3, $4, NULL
      WHERE NOT EXISTS (
        SELECT 1 FROM monitor_incidents WHERE target = $1 AND ended_at IS NULL
      )`,
    [target, new Date(startedAt), startStatus, startError]
  )
}

async function closeOpenIncident({ target, endedAt, endStatus }) {
  await query(
    `UPDATE monitor_incidents
        SET ended_at = $2,
            end_status = $3
      WHERE target = $1 AND ended_at IS NULL`,
    [target, new Date(endedAt), endStatus]
  )
}

async function listIncidents(opts = {}) {
  const limit = Math.min(50, Math.max(1, Number(opts.limit || 12)))
  const openOnly = !!opts.openOnly

  const r = await query(
    `SELECT id, target, started_at, ended_at, start_status, start_error, end_status
       FROM monitor_incidents
      WHERE ($1::bool IS FALSE) OR (ended_at IS NULL)
      ORDER BY started_at DESC
      LIMIT $2`,
    [openOnly, limit]
  )

  return r.rows.map((x) => ({
    id: Number(x.id),
    target: String(x.target),
    startedAt: x.started_at ? new Date(x.started_at).toISOString() : null,
    endedAt: x.ended_at ? new Date(x.ended_at).toISOString() : null,
    startStatus: typeof x.start_status === 'number' ? x.start_status : (x.start_status === null ? null : Number(x.start_status)),
    startError: x.start_error ? String(x.start_error) : null,
    endStatus: typeof x.end_status === 'number' ? x.end_status : (x.end_status === null ? null : Number(x.end_status))
  }))
}

async function runOnce({ baseUrl, notifyDown, notifyUp, emitUpdate }) {
  const targets = await loadTargets()
  const timeoutMs = Number(process.env.MONITOR_TIMEOUT_MS || 8000)
  const failThreshold = Math.max(1, Number(process.env.MONITOR_FAIL_THRESHOLD || 2))
  const cooldownMs = Number(process.env.MONITOR_COOLDOWN_MS || 10 * 60 * 1000)

  // Load current state into memory.
  const stateDoc = await loadState()
  const services = stateDoc.services || {}

  for (const target of targets) {
    const url = buildUrl(baseUrl, target)
    if (!url) continue

    const key = url
    const prev = services[key] || {
      up: null,
      fails: 0,
      lastChangeAt: null,
      lastNotifiedAt: null,
      lastStatus: null,
      lastCheckedAt: null,
      lastLatencyMs: null,
      lastError: null
    }

    let up = false
    let status = null
    let err = null
    let latencyMs = null

    try {
      const r = await fetchWithTimeout(url, timeoutMs)
      status = r.status
      up = r.ok
      latencyMs = r.latencyMs
    } catch (e) {
      up = false
      err = e && e.name === 'AbortError' ? 'timeout' : (e && e.message ? e.message : 'error')
    }

    const checkedAt = nowIso()
    prev.lastCheckedAt = checkedAt
    prev.lastStatus = status
    prev.lastError = err
    prev.lastLatencyMs = latencyMs

    if (up) prev.fails = 0
    else prev.fails = Number(prev.fails || 0) + 1

    const consideredUp = up
    const consideredDown = !up && prev.fails >= failThreshold
    const nextUp = consideredUp ? true : (consideredDown ? false : prev.up)
    const changed = typeof prev.up === 'boolean' && nextUp !== prev.up

    if (prev.up === null) {
      prev.up = nextUp === null ? consideredUp : nextUp
      prev.lastChangeAt = checkedAt
    } else if (changed) {
      const from = prev.up
      prev.up = nextUp
      prev.lastChangeAt = checkedAt

      if (from === true && prev.up === false) {
        await ensureIncidentOpen({
          target: key,
          startedAt: checkedAt,
          startStatus: status,
          startError: err
        }).catch(() => {})
      } else if (from === false && prev.up === true) {
        await closeOpenIncident({
          target: key,
          endedAt: checkedAt,
          endStatus: status
        }).catch(() => {})
      }
    }

    if (changed && shouldNotify(prev.lastNotifiedAt, cooldownMs)) {
      prev.lastNotifiedAt = checkedAt
      if (prev.up === false) {
        await notifyDown({ url: key, status, err, latencyMs }).catch(() => {})
      } else if (prev.up === true) {
        await notifyUp({ url: key, status, latencyMs }).catch(() => {})
      }
    }

    services[key] = prev
    await upsertState(key, prev)
    if (typeof emitUpdate === 'function') {
      try {
        emitUpdate({
          target: key,
          up: prev.up,
          fails: prev.fails,
          lastStatus: prev.lastStatus,
          lastCheckedAt: prev.lastCheckedAt,
          lastChangeAt: prev.lastChangeAt,
          lastLatencyMs: prev.lastLatencyMs,
          lastError: prev.lastError
        })
      } catch {}
    }
  }

  return { services }
}

async function tryAcquireLeaderLock() {
  // Stable key (32-bit signed int range is fine for advisory locks).
  const key = 129847123
  const r = await query('SELECT pg_try_advisory_lock($1) AS locked', [key])
  const locked = !!(r.rows[0] && r.rows[0].locked)
  return { locked, key }
}

async function releaseLeaderLock(key) {
  await query('SELECT pg_advisory_unlock($1)', [Number(key)])
}

async function startMonitor({ baseUrl, notifyDown, notifyUp, emitUpdate }) {
  const enabled = String(process.env.MONITOR_ENABLED || '0') === '1'
  if (!enabled) return { enabled: false }

  const intervalMs = Math.max(10_000, Number(process.env.MONITOR_INTERVAL_MS || 60_000))
  let running = false

  const lock = await tryAcquireLeaderLock().catch(() => ({ locked: true, key: null }))
  if (!lock.locked) {
    return { enabled: true, intervalMs, leader: false, stop: () => {} }
  }

  const tick = async () => {
    if (running) return
    running = true
    try {
      await runOnce({ baseUrl, notifyDown, notifyUp, emitUpdate })
    } catch (e) {
      console.error('[monitor] failed:', e && e.message ? e.message : e)
    } finally {
      running = false
    }
  }

  await tick()
  const timer = setInterval(tick, intervalMs)

  const stop = () => {
    clearInterval(timer)
    if (lock && lock.key) releaseLeaderLock(lock.key).catch(() => {})
  }

  return { enabled: true, intervalMs, leader: true, stop }
}

module.exports = {
  loadTargets,
  saveTargets,
  loadState,
  listIncidents,
  startMonitor,
  runOnce
}
