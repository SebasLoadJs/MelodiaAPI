const path = require('node:path')
require('dotenv').config({ path: path.resolve(__dirname, '../.env') })
const { Worker } = require('bullmq')
const Redis = require('ioredis')
const { query, closePool } = require('../src/lib/db')
const { createUsageAccounting } = require('../src/lib/usageAccounting')
const { createJobStorage } = require('../src/lib/jobStorage')
const { createJobProcessor } = require('../src/lib/jobProcessor')
const { cleanupJobs } = require('../src/lib/jobMaintenance')

async function main() {
  if (!process.env.REDIS_URL || process.env.JOBS_ENABLED !== '1') throw new Error('Worker requiere REDIS_URL y JOBS_ENABLED=1')
  const app = require('../index')
  const prefix = process.env.REDIS_PREFIX || 'melodia'
  const connection = new Redis(process.env.REDIS_URL, { maxRetriesPerRequest: null })
  connection.on('error', () => console.error('Worker Redis unavailable'))
  const storage = createJobStorage()
  const usage = createUsageAccounting()
  const worker = new Worker('heavy', createJobProcessor({ app, storage, usage }), {
    connection, prefix, concurrency: Math.min(4, Math.max(1, Number(process.env.WORKER_CONCURRENCY || 2)))
  })
  worker.on('error', error => console.error('Worker error:', error.code || 'UNAVAILABLE'))
  worker.on('failed', () => console.error('Job attempt failed'))
  const pulse = () => connection.set(prefix + ':worker:heartbeat', String(Date.now()), 'EX', 15).catch(() => {})
  const heartbeat = setInterval(pulse, 5000)
  await pulse()
  let cleaning = false
  const cleanup = async () => {
    if (cleaning) return
    cleaning = true
    try {
      await cleanupJobs({ read: query, storage, usage, queue: app.locals.jobQueue?.queue })
    } finally { cleaning = false }
  }
  const maintenance = setInterval(() => cleanup().catch(() => console.error('Job cleanup unavailable')), 60_000)
  let closing = false
  const shutdown = async () => {
    if (closing) return
    closing = true
    clearInterval(heartbeat); clearInterval(maintenance)
    await worker.close()
    require('../src/lib/ytdlp').closeYtDlp({ killActive: true })
    require('../src/lib/upstream').closeUpstream({ killActive: true })
    if (global.__tesseractWorker) await global.__tesseractWorker.terminate()
    await app.closeDependencies()
    await connection.quit()
    await closePool()
  }
  process.on('SIGTERM', () => shutdown().then(() => process.exit(0)))
  process.on('SIGINT', () => shutdown().then(() => process.exit(0)))
  console.log('MelodiaAPI worker ready')
}
main().catch(error => { console.error('Worker startup failed:', error.code || error.message); process.exit(1) })
