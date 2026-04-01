const fs = require('fs')
const path = require('path')

require('dotenv').config({ path: path.join(__dirname, '..', '.env') })

const { tx, query } = require('../src/lib/db')

function listSqlFiles(dir) {
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort((a, b) => a.localeCompare(b))
}

async function ensureMigrationsTable() {
  await query(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`
  )
}

async function hasMigration(id) {
  const r = await query('SELECT 1 FROM schema_migrations WHERE id = $1', [id])
  return r.rowCount > 0
}

async function applyMigration(id, sql) {
  await tx(async (client) => {
    await client.query(sql)
    await client.query('INSERT INTO schema_migrations (id) VALUES ($1)', [id])
  })
}

;(async () => {
  const dir = path.join(__dirname, '..', 'db', 'migrations')
  if (!fs.existsSync(dir)) throw new Error(`Missing migrations dir: ${dir}`)

  await ensureMigrationsTable()
  const files = listSqlFiles(dir)

  let applied = 0
  for (const file of files) {
    const id = file
    if (await hasMigration(id)) continue
    const sql = fs.readFileSync(path.join(dir, file), 'utf8')
    await applyMigration(id, sql)
    applied += 1
    console.log(`[migrate] applied: ${id}`)
  }

  console.log(`[migrate] done. new=${applied} total=${files.length}`)
  process.exit(0)
})().catch((err) => {
  console.error('[migrate] failed:', err && err.message ? err.message : err)
  process.exit(1)
})
