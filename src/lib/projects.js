const crypto = require('node:crypto')
const { query, tx } = require('./db')
const apiKeys = require('./apiKeys')

function createProjects({ read = query, transaction = tx } = {}) {
  return {
    async list(userId) {
      return (await read('SELECT id,name,created_at FROM api_projects WHERE user_id=$1 AND archived_at IS NULL ORDER BY created_at DESC LIMIT 100', [userId])).rows
    },
    async create(userId, name) {
      const id = crypto.randomUUID()
      return transaction(async client => {
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['projects:' + userId])
        const current = (await client.query('SELECT count(*)::int AS n FROM api_projects WHERE user_id=$1 AND archived_at IS NULL', [userId])).rows[0].n
        if (current >= 100) throw Object.assign(new Error('Limite de 100 proyectos activos'), { statusCode: 409 })
        return (await client.query('INSERT INTO api_projects(id,user_id,name) VALUES ($1,$2,$3) RETURNING id,name,created_at', [id, userId, name])).rows[0]
      })
    },
    async archive(userId, id) {
      const archived = await transaction(async client => {
        const result = await client.query('UPDATE api_projects SET archived_at=now() WHERE id=$1 AND user_id=$2 AND archived_at IS NULL RETURNING id', [id, userId])
        if (result.rowCount) await client.query('UPDATE api_keys SET revoked_at=now() WHERE project_id=$1 AND user_id=$2', [id, userId])
        return result.rowCount > 0
      })
      apiKeys.invalidateAuthCaches()
      return archived
    }
  }
}

module.exports = { createProjects }
