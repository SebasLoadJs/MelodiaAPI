const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const { finished } = require('node:stream/promises')
const Redis = require('ioredis')
const { Queue, Worker, QueueEvents } = require('bullmq')
const { createFixture } = require('./fixture.cjs')
const { createJobProcessor } = require('../src/lib/jobProcessor')
const { createJobStorage } = require('../src/lib/jobStorage')
const { createUsageAccounting } = require('../src/lib/usageAccounting')
const { cleanupJobs } = require('../src/lib/jobMaintenance')

async function setup(t) {
  const f = await createFixture(t)
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'melodia-jobs-recovery-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const storage = createJobStorage({ root, bucket: null })
  const usage = createUsageAccounting({ read: f.read, transaction: f.transaction })
  const reservation = await usage.reserve({ userId: f.userId, apiKeyId: 'alice-key', endpoint: '/v1/jobs', credits: 5, limit: 20 })
  const id = crypto.randomUUID()
  await f.read(`INSERT INTO api_jobs(id,user_id,api_key_id,reservation_id,kind,input)
    VALUES($1,$2,'alice-key',$3,'screenshot',$4)`, [id, f.userId, reservation.id, { url: 'https://example.test' }])
  return { ...f, root, storage, usage, reservation, id }
}

async function state(f) {
  const job = (await f.read('SELECT * FROM api_jobs WHERE id=$1', [f.id])).rows[0]
  const reservation = (await f.read('SELECT * FROM api_usage_reservations WHERE id=$1', [f.reservation.id])).rows[0]
  const quota = (await f.read('SELECT count,reserved FROM api_usage_monthly_user WHERE user_id=$1', [f.userId])).rows[0]
  return { job, reservation, quota }
}

test('maintenance releases a failed queue ticket after its abandoned execution lease expires', async t => {
  const f = await setup(t)
  await f.read("UPDATE api_jobs SET state='active',lease_owner='abandoned',lease_until=now()-interval '1 second' WHERE id=$1", [f.id])
  const queue = { getJob: async () => ({ getState: async () => 'failed' }) }
  await cleanupJobs({ ...f, queue })
  const actual = await state(f)
  assert.equal(actual.job.state, 'failed')
  assert.equal(actual.reservation.state, 'released')
  assert.deepEqual(actual.quota, { count: 0, reserved: 0 })
})

async function workerFixture(t, processor) {
  const redisUrl = process.env.TEST_REDIS_URL || 'redis://127.0.0.1:6388'
  const url = new URL(redisUrl)
  if (!['127.0.0.1', 'localhost'].includes(url.hostname) || url.port !== '6388') throw new Error('Recovery tests require dedicated localhost Redis on 6388')
  const connection = new Redis(redisUrl, { maxRetriesPerRequest: null })
  const prefix = 'integration-jobs-recovery-' + crypto.randomUUID()
  const queue = new Queue('jobs', { connection, prefix })
  const events = new QueueEvents('jobs', { connection, prefix })
  const worker = new Worker('jobs', processor, { connection, prefix, concurrency: 1 })
  worker.on('error', () => {})
  t.after(async () => {
    await worker.close()
    await queue.obliterate({ force: true })
    await Promise.all([events.close(), queue.close()])
    await connection.quit()
  })
  await Promise.all([queue.waitUntilReady(), events.waitUntilReady(), worker.waitUntilReady()])
  return { queue, events }
}

test('a transient failure reading recovery state does not let BullMQ complete an unexecuted retry behind a live lease', async t => {
  const f = await setup(t)
  let executions = 0
  let recoveryReadFailed = false
  const read = async (sql, args) => {
    if (!recoveryReadFailed && sql.startsWith('SELECT state,lease_owner FROM api_jobs')) {
      recoveryReadFailed = true
      // Keep the lease live across the immediate BullMQ retry, then let it expire.
      await f.read("UPDATE api_jobs SET lease_until=now()+interval '3 seconds' WHERE id=$1", [f.id])
      throw new Error('Transient PostgreSQL recovery read failure')
    }
    return f.read(sql, args)
  }
  const processor = createJobProcessor({ ...f, read, executor: async () => {
    executions++
    if (executions === 1) throw new Error('First provider attempt failed')
    return { result: { text: 'recovered result' }, bytes: 0 }
  } })
  const bull = await workerFixture(t, processor)
  const queued = await bull.queue.add('screenshot', { jobId: f.id }, { attempts: 2, backoff: { type: 'fixed', delay: 100 } })
  await queued.waitUntilFinished(bull.events, 15000)
  const actual = await state(f)
  assert.equal(recoveryReadFailed, true)
  assert.equal(actual.job.state, 'completed', 'BullMQ must not acknowledge success while PostgreSQL remains active')
  assert.deepEqual(actual.job.result, { text: 'recovered result' })
  assert.equal(executions, 2)
  assert.equal(actual.reservation.state, 'charged')
  assert.deepEqual(actual.quota, { count: 5, reserved: 0 })
})

test('a failed owner cannot refund a reservation after another worker reclaims the lease during object cleanup', async t => {
  const f = await setup(t)
  const replacementOwner = crypto.randomUUID()
  let takeover = false
  const remove = f.storage.remove.bind(f.storage)
  const storage = { ...f.storage, async remove(key) {
    // The old owner has read recovery state; expire and reclaim its lease before
    // its subsequent failure transition, while its real output is being removed.
    await f.read("UPDATE api_jobs SET lease_until=now()-interval '1 second' WHERE id=$1", [f.id])
    const claimed = await f.read(`UPDATE api_jobs SET lease_owner=$2,lease_until=now()+interval '45 seconds'
      WHERE id=$1 AND state='active' AND lease_until<now() RETURNING id`, [f.id, replacementOwner])
    assert.equal(claimed.rowCount, 1)
    takeover = true
    await remove(key)
  } }
  const rollback = callback => f.transaction(async client => {
    await callback(client)
    throw new Error('Completion transaction rolled back')
  })
  const processor = createJobProcessor({ ...f, storage, transaction: rollback, executor: async () => {
    const object = f.storage.create()
    object.stream.end('uncommitted image')
    await finished(object.stream)
    return { objectKey: object.key, mimeType: 'image/png', bytes: 17 }
  } })
  await assert.rejects(processor({ data: { jobId: f.id }, attemptsMade: 1, opts: { attempts: 2 } }), /Completion transaction rolled back/)
  const actual = await state(f)
  assert.equal(takeover, true)
  assert.equal(actual.job.state, 'active')
  assert.equal(actual.job.lease_owner, replacementOwner)
  assert.equal(actual.reservation.state, 'reserved', 'a different active owner still owns the reserved credits')
  assert.deepEqual(actual.quota, { count: 0, reserved: 5 })
  assert.equal((await f.read('SELECT count(*)::int AS n FROM api_job_files WHERE job_id=$1', [f.id])).rows[0].n, 0)
  assert.deepEqual(await fs.readdir(f.root), [])
})
