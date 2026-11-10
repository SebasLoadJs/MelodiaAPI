const { query, tx } = require('./db')
async function cleanupJobs({ read = query, transaction = tx, storage, usage, queue }) {
  if (queue) {
    const abandoned = (await read("SELECT id,reservation_id FROM api_jobs WHERE state='active' AND lease_until<now() LIMIT 100")).rows
    for (const job of abandoned) {
      const ticket = await queue.getJob(job.id)
      const state = ticket ? await ticket.getState() : 'missing'
      if (['active', 'waiting', 'delayed', 'prioritized', 'waiting-children'].includes(state)) continue
      await transaction(async client => {
        const current = (await client.query("SELECT id FROM api_jobs WHERE id=$1 AND state='active' AND lease_until<now() FOR UPDATE", [job.id])).rows[0]
        if (!current) return
        await client.query("UPDATE api_jobs SET state='failed',error_code='WORKER_RECOVERY_FAILED',completed_at=now() WHERE id=$1", [job.id])
        await usage.settle(job.reservation_id, {}, client)
      })
    }
  }
  await usage.releaseExpired()
  const live = (await read('SELECT object_key FROM api_job_files WHERE expires_at>now()')).rows
  await storage.cleanup(live.map(file => file.object_key))
  const expired = (await read('SELECT object_key FROM api_job_files WHERE expires_at<=now() LIMIT 1000')).rows
  for (const file of expired) await storage.remove(file.object_key)
  await read('DELETE FROM api_job_files WHERE object_key = ANY($1::text[])', [expired.map(file => file.object_key)])
  // A file can outlive its job's lookup TTL. Keep its DB reference until the
  // object has been removed; otherwise S3 objects become unreachable orphans.
  await read("DELETE FROM api_jobs j WHERE expires_at<=now() AND state NOT IN ('queued','active') AND NOT EXISTS(SELECT 1 FROM api_job_files f WHERE f.job_id=j.id)")
}
module.exports = { cleanupJobs }
