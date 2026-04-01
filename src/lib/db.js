const { Pool } = require('pg')

let pool = null

function getPool() {
  if (pool) return pool

  const cs = String(process.env.DATABASE_URL || '').trim()
  if (!cs) throw new Error('DATABASE_URL no configurado')

  pool = new Pool({
    connectionString: cs,
    max: Math.max(1, Number(process.env.PGPOOL_MAX || 10)),
    idleTimeoutMillis: Math.max(1000, Number(process.env.PGPOOL_IDLE_MS || 30_000)),
    connectionTimeoutMillis: Math.max(1000, Number(process.env.PGPOOL_CONN_MS || 10_000))
  })

  pool.on('error', (err) => {
    console.error('[pg] pool error:', err && err.message ? err.message : err)
  })

  return pool
}

async function query(text, params) {
  const p = getPool()
  return p.query(text, params)
}

async function tx(fn) {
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
}

module.exports = { getPool, query, tx }
