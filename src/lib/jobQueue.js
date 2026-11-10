const { Queue } = require('bullmq')
const Redis = require('ioredis')

function createJobQueue({ url = process.env.REDIS_URL, prefix = process.env.REDIS_PREFIX || 'melodia' } = {}) {
  if (!url || process.env.JOBS_ENABLED !== '1') return null
  const connection = new Redis(url, { maxRetriesPerRequest: 1, enableOfflineQueue: false, connectTimeout: 2000 })
  connection.on('error', () => {})
  const queue = new Queue('heavy', { connection, prefix, defaultJobOptions: {
    attempts: 2, backoff: { type: 'exponential', delay: 2000 }, removeOnComplete: { age: 86400, count: 1000 }, removeOnFail: { age: 7 * 86400, count: 1000 }
  } })
  return { queue, connection,
    async available() { try { return !!(await connection.get(prefix + ':worker:heartbeat')) } catch { return false } },
    async enqueue(id) { await queue.add('process', { jobId: id }, { jobId: id }); return id },
    async cancel(id) { const job = await queue.getJob(id); if (job && await job.getState() !== 'active') await job.remove() },
    async close() { await queue.close(); await connection.quit() }
  }
}
module.exports = { createJobQueue }
