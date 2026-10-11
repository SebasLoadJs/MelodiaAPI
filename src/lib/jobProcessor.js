const crypto = require('node:crypto')
const { query, tx } = require('./db')
const { executeTask } = require('./jobExecutor')
const { createUsageAccounting } = require('./usageAccounting')
const { jobInput } = require('./jobInputs')
const { DelayedError } = require('bullmq')

function createJobProcessor({ app, storage, read = query, transaction = tx, usage = createUsageAccounting(), executor = executeTask } = {}) {
  return async (queued, token) => {
    const id = queued.data.jobId
    if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error('Invalid job identity')
    const job = (await read('SELECT * FROM api_jobs WHERE id=$1', [id])).rows[0]
    if (!job || ['completed', 'canceled', 'failed'].includes(job.state)) return { state: job?.state || 'missing' }
    const reservation = (await read("SELECT state FROM api_usage_reservations WHERE id=$1 AND expires_at>now()", [job.reservation_id])).rows[0]
    if (reservation?.state !== 'reserved') {
      await read("UPDATE api_jobs SET state='failed',error_code='RESERVATION_EXPIRED',completed_at=now() WHERE id=$1 AND state IN ('queued','active') AND (lease_until IS NULL OR lease_until<now())", [id])
      await usage.settle(job.reservation_id)
      return { state: 'failed' }
    }
    const parsed = jobInput.safeParse({ kind: job.kind, input: job.input })
    if (!parsed.success) throw new Error('Invalid stored job input')
    const owner = crypto.randomUUID()
    const claimed = await read(`UPDATE api_jobs SET state='active',lease_owner=$2,lease_until=now()+interval '45 seconds'
      WHERE id=$1 AND (state='queued' OR (state='active' AND (lease_until IS NULL OR lease_until<now()))) RETURNING id`, [id, owner])
    if (!claimed.rowCount) {
      const current = (await read('SELECT state,lease_until FROM api_jobs WHERE id=$1', [id])).rows[0]
      if (!current || ['completed', 'failed', 'canceled'].includes(current.state)) return { state: current?.state || 'missing' }
      const retryAfterMs = Math.max(100, new Date(current.lease_until).getTime() - Date.now() + 100)
      if (token && typeof queued.moveToDelayed === 'function') {
        await queued.moveToDelayed(Date.now() + retryAfterMs, token)
        throw new DelayedError()
      }
      throw Object.assign(new Error('Job lease is busy'), { code: 'JOB_LEASE_BUSY', retryAfterMs })
    }
    const started = Date.now()
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(new Error('Job deadline exceeded')), 600_000)
    const cancellation = setInterval(() => {
      read(`UPDATE api_jobs SET lease_until=now()+interval '45 seconds'
        WHERE id=$1 AND lease_owner=$2 AND state='active' RETURNING id`, [id, owner]).then(result => {
        if (!result.rowCount) controller.abort(new Error('Job canceled or lease lost'))
        else return read("UPDATE api_usage_reservations SET expires_at=GREATEST(expires_at,now()+interval '15 minutes') WHERE id=$1 AND state='reserved'", [job.reservation_id])
      }).catch(() => controller.abort(new Error('Job database unavailable')))
    }, 1000)
    let output
    try {
      output = await executor(app, job, { storage, signal: controller.signal })
      await transaction(async client => {
        const row = (await client.query('SELECT state,lease_owner FROM api_jobs WHERE id=$1 FOR UPDATE', [id])).rows[0]
        if (row.state !== 'active' || row.lease_owner !== owner) throw new Error('Job canceled or lease lost')
        const fileId = output.objectKey ? crypto.randomUUID() : null
        if (fileId) await client.query(`INSERT INTO api_job_files(id,job_id,object_key,mime_type,bytes)
          VALUES($1,$2,$3,$4,$5)`, [fileId, id, output.objectKey, output.mimeType, output.bytes])
        await client.query("UPDATE api_jobs SET state='completed',result=$2,file_id=$3,completed_at=now() WHERE id=$1", [id, output.result || null, fileId])
        await usage.settle(job.reservation_id, { statusCode: 200, completed: true, durationMs: Date.now() - started }, client)
      })
      return { state: 'completed' }
    } catch (error) {
      const stored = (await read('SELECT state,lease_owner FROM api_jobs WHERE id=$1', [id])).rows[0]
      if (stored?.state === 'completed') return { state: 'completed' }
      // Cleanup is best effort; a storage outage must not prevent recording
      // the failure. Temporary orphan objects have independent retention.
      if (output?.objectKey) await storage.remove(output.objectKey).catch(() => {})
      const finalAttempt = queued.attemptsMade + 1 >= (queued.opts.attempts || 1)
      await transaction(async client => {
        const current = (await client.query('SELECT state,lease_owner FROM api_jobs WHERE id=$1 FOR UPDATE', [id])).rows[0]
        if (!current) return
        if (current.state === 'canceled') {
          await usage.settle(job.reservation_id, { durationMs: Date.now() - started }, client)
          return
        }
        if (current.state !== 'active' || current.lease_owner !== owner) return
        if (finalAttempt) {
          await client.query("UPDATE api_jobs SET state='failed',error_code='PROVIDER_UNAVAILABLE',completed_at=now() WHERE id=$1", [id])
          await usage.settle(job.reservation_id, { durationMs: Date.now() - started }, client)
        } else await client.query("UPDATE api_jobs SET state='queued',lease_owner=NULL,lease_until=NULL WHERE id=$1", [id])
      })
      throw error
    } finally { clearTimeout(timeout); clearInterval(cancellation) }
  }
}
module.exports = { createJobProcessor }
