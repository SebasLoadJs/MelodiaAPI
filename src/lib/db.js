const { Pool } = require('pg')
const { Bulkhead } = require('./bulkhead')

let pool = null
let readinessState = {
  checkedAt: 0,
  ok: false,
  error: 'not checked',
  inflight: null
}

function envMs(name, fallback, min = 1000, max = 10 * 60 * 1000) {
  const value = Number(process.env[name])
  if (!Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.floor(value)))
}

function envCount(name, fallback, min = 1, max = 1000) {
  const value = Number(process.env[name])
  if (!Number.isFinite(value)) return fallback
  return Math.min(max, Math.max(min, Math.floor(value)))
}

const dbWork = new Bulkhead({
  name: 'postgres',
  concurrency: envCount('PG_WORK_MAX_CONCURRENT', envCount('PGPOOL_MAX', 10)),
  maxQueue: envCount('PG_WORK_MAX_QUEUE', 128, 0, 50_000),
  queueTimeoutMs: envMs('PG_WORK_QUEUE_TIMEOUT_MS', 4000, 100, 60_000),
  retryAfterMs: envMs('PG_WORK_RETRY_AFTER_MS', 1000, 100, 60_000)
})

function getPool() {
  if (pool) return pool

  const cs = String(process.env.DATABASE_URL || '').trim()
  if (!cs) throw new Error('DATABASE_URL no configurado')

  pool = new Pool({
    connectionString: cs,
    max: envCount('PGPOOL_MAX', 10),
    idleTimeoutMillis: envMs('PGPOOL_IDLE_MS', 30_000),
    connectionTimeoutMillis: envMs('PGPOOL_CONN_MS', 10_000),
    query_timeout: envMs('PG_QUERY_TIMEOUT_MS', 15_000),
    statement_timeout: envMs('PG_STATEMENT_TIMEOUT_MS', 15_000),
    idle_in_transaction_session_timeout: envMs('PG_IDLE_TX_TIMEOUT_MS', 20_000)
  })

  pool.on('error', (err) => {
    console.error('[pg] pool error:', err && err.message ? err.message : err)
  })

  return pool
}

async function query(text, params) {
  return dbWork.run(async () => {
    const p = getPool()
    return p.query(text, params)
  })
}

async function tx(fn) {
  return dbWork.run(async () => {
    const p = getPool()
    const client = await p.connect()
    try {
      await client.query('BEGIN')
      const res = await fn(client)
      await client.query('COMMIT')
      return res
    } catch (e) {
      try {
        await client.query('ROLLBACK')
      } catch {}
      throw e
    } finally {
      client.release()
    }
  })
}

function poolStats() {
  if (!pool) return { initialized: false, total: 0, idle: 0, waiting: 0, work: dbWork.stats() }
  return {
    initialized: true,
    total: Number(pool.totalCount || 0),
    idle: Number(pool.idleCount || 0),
    waiting: Number(pool.waitingCount || 0),
    work: dbWork.stats()
  }
}

async function checkReadiness(options = {}) {
  const rawTtlMs = Number(options.ttlMs || process.env.PG_HEALTHCHECK_TTL_MS || 5000)
  const ttlMs = Number.isFinite(rawTtlMs) ? Math.max(250, rawTtlMs) : 5000
  const timeoutMs = envMs('PG_HEALTHCHECK_TIMEOUT_MS', 2000, 250, 10_000)
  const now = Date.now()

  if (!options.force && readinessState.checkedAt > 0 && now - readinessState.checkedAt < ttlMs) {
    return {
      ok: readinessState.ok,
      checkedAt: readinessState.checkedAt,
      error: readinessState.error
    }
  }
  if (readinessState.inflight) return readinessState.inflight

  readinessState.inflight = (async () => {
    try {
      await getPool().query({ text: 'SELECT 1', query_timeout: timeoutMs })
      readinessState.ok = true
      readinessState.error = null
    } catch (error) {
      readinessState.ok = false
      readinessState.error = error && error.message ? String(error.message) : 'database unavailable'
    } finally {
      readinessState.checkedAt = Date.now()
      readinessState.inflight = null
    }

    return {
      ok: readinessState.ok,
      checkedAt: readinessState.checkedAt,
      error: readinessState.error
    }
  })()

  return readinessState.inflight
}

async function closePool() {
  dbWork.close('PostgreSQL is shutting down')
  const current = pool
  pool = null
  readinessState = {
    checkedAt: 0,
    ok: false,
    error: 'pool closed',
    inflight: null
  }
  if (current) await current.end()
}

module.exports = { getPool, query, tx, poolStats, checkReadiness, closePool }
