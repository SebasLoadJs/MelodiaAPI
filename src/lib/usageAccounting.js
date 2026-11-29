const crypto = require('node:crypto')
const { tx, query } = require('./db')
const { monthStartDate } = require('./billing')

function creditsFor(endpoint, weights = {}) {
  const credits = weights[endpoint] ?? 1
  if (!Number.isSafeInteger(credits) || credits < 1 || credits > 10_000) throw new Error('Invalid credit weight')
  return credits
}

function shouldCharge({ statusCode, completed }) {
  return completed === true && statusCode >= 200 && statusCode < 300
}

function createUsageAccounting({ transaction = tx, read = query } = {}) {
  async function reserve({ userId, apiKeyId = null, projectId = null, endpoint, credits = 1, limit = null, id = crypto.randomUUID() }) {
    creditsFor(endpoint, { [endpoint]: credits })
    const monthStart = monthStartDate()
    return transaction(async client => {
      const inserted = await client.query(`INSERT INTO api_usage_reservations
        (id,user_id,api_key_id,project_id,month_start,endpoint,credits)
        VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(id) DO NOTHING RETURNING id`,
      [id, userId, apiKeyId, projectId, monthStart, endpoint, credits])
      if (!inserted.rowCount) {
        const existing = (await client.query('SELECT * FROM api_usage_reservations WHERE id=$1', [id])).rows[0]
        if (existing.user_id !== userId || existing.endpoint !== endpoint || existing.credits !== credits || existing.api_key_id !== apiKeyId || existing.project_id !== projectId) throw new Error('Reservation identity mismatch')
        return { id, monthStart, credits, duplicate: true }
      }
      await client.query(`INSERT INTO api_usage_monthly_user(month_start,user_id,count,reserved)
        VALUES ($1,$2,0,0) ON CONFLICT DO NOTHING`, [monthStart, userId])
      const admitted = await client.query(`UPDATE api_usage_monthly_user SET reserved=reserved+$3, updated_at=now()
        WHERE month_start=$1 AND user_id=$2 AND ($4::int IS NULL OR count+reserved+$3 <= $4)
        RETURNING count,reserved`, [monthStart, userId, credits, limit])
      if (!admitted.rowCount) {
        const error = new Error('Quota mensual excedida')
        error.statusCode = 429
        error.code = 'CREDIT_LIMIT_REACHED'
        throw error
      }
      return { id, monthStart, credits, used: admitted.rows[0].count, reserved: admitted.rows[0].reserved }
    })
  }

  async function settle(id, { statusCode = 500, completed = false, durationMs = 0 } = {}, existingClient = null) {
    const run = existingClient ? fn => fn(existingClient) : transaction
    return run(async client => {
      const charge = shouldCharge({ statusCode, completed })
      const changed = await client.query(`UPDATE api_usage_reservations SET state=$2,
        settled_at=now(),status_code=$3,duration_ms=$4 WHERE id=$1 AND state='reserved' RETURNING *`,
      [id, charge ? 'charged' : 'released', statusCode, Math.min(2147483647, Math.max(0, Math.floor(durationMs)))])
      if (!changed.rowCount) return null
      const reservation = changed.rows[0]
      const usage = (await client.query(`UPDATE api_usage_monthly_user SET
        reserved=reserved-$3,count=count+$4,updated_at=now() WHERE month_start=$1 AND user_id=$2 RETURNING count,reserved`,
      [reservation.month_start, reservation.user_id, reservation.credits, charge ? reservation.credits : 0])).rows[0]
      if (charge && reservation.api_key_id) await client.query(`INSERT INTO api_usage_monthly_key(month_start,user_id,api_key_id,count)
        VALUES ($1,$2,$3,$4) ON CONFLICT(month_start,user_id,api_key_id) DO UPDATE SET
        count=api_usage_monthly_key.count+EXCLUDED.count,updated_at=now()`,
      [reservation.month_start, reservation.user_id, reservation.api_key_id, reservation.credits])
      return { ...usage, charged: charge, credits: charge ? reservation.credits : 0 }
    })
  }

  async function releaseExpired() {
    const expired = await read(`SELECT id FROM api_usage_reservations WHERE state='reserved' AND expires_at < now() LIMIT 1000`)
    for (const row of expired.rows) await settle(row.id)
    return expired.rowCount
  }

  async function summary(userId, projectId = null) {
    const result = await read(`SELECT endpoint,state,count(*)::int AS requests,
      COALESCE(sum(CASE WHEN state='charged' THEN credits ELSE 0 END),0)::int AS credits,
      COALESCE(round(avg(duration_ms)),0)::int AS average_ms,
      COALESCE(max(duration_ms),0)::int AS max_ms
      FROM api_usage_reservations WHERE user_id=$1 AND month_start=$2
      AND ($3::text IS NULL OR project_id=$3) GROUP BY endpoint,state ORDER BY endpoint,state`,
    [userId, monthStartDate(), projectId])
    return result.rows
  }
  return { reserve, settle, releaseExpired, summary }
}

module.exports = { createUsageAccounting, creditsFor, shouldCharge }
