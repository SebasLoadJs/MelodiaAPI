'use strict'

const { randomUUID } = require('node:crypto')
const fs = require('node:fs/promises')
const path = require('node:path')
const { Pool } = require('pg')

const DEFAULT_DATABASE_URL = 'postgres://postgres:audit_local_test@127.0.0.1:5548/melodia_audit'

async function createFixture(t) {
  const connectionString = process.env.TEST_DATABASE_URL || DEFAULT_DATABASE_URL
  const target = new URL(connectionString)
  if (target.pathname !== '/melodia_audit') {
    throw new Error('Integration tests require the dedicated melodia_audit database')
  }
  const schema = `integration_${randomUUID().replace(/-/g, '')}`
  const admin = new Pool({ connectionString, max: 1 })
  const pool = new Pool({
    connectionString,
    options: `-c search_path=${schema}`,
    max: 30,
    connectionTimeoutMillis: 5000,
    statement_timeout: 15000,
    idle_in_transaction_session_timeout: 15000
  })
  let created = false
  async function cleanup() {
    await pool.end()
    try {
      if (created) await admin.query(`DROP SCHEMA "${schema}" CASCADE`)
    } finally {
      await admin.end()
    }
  }
  try {
    await admin.query(`CREATE SCHEMA "${schema}"`)
    created = true
    const migrationsDir = path.join(__dirname, '..', 'db', 'migrations')
    const migrations = (await fs.readdir(migrationsDir)).filter(file => file.endsWith('.sql')).sort()
    for (const file of migrations) {
      await pool.query(await fs.readFile(path.join(migrationsDir, file), 'utf8'))
    }
    await pool.query(`INSERT INTO users(id,email,name,password_algo,password_salt,password_hash)
      VALUES ('alice','alice@integration.test','Alice','fixture','fixture-salt','fixture-hash'),
      ('bob','bob@integration.test','Bob','fixture','fixture-salt','fixture-hash')`)
    await pool.query(`INSERT INTO api_keys(id,user_id,label,key_prefix,key_hash)
      VALUES ('alice-key','alice','Integration key','test','integration-key-hash-only')`)
  } catch (error) {
    await cleanup()
    throw error
  }
  t.after(cleanup)
  const read = (text, values) => pool.query(text, values)
  const transaction = async callback => {
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      const result = await callback(client)
      await client.query('COMMIT')
      return result
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }
  return { pool, transaction, read, userId: 'alice', otherUserId: 'bob', schema, connectionString }
}

module.exports = { createFixture }
