const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const { once } = require('node:events')
const { finished } = require('node:stream/promises')
const http = require('node:http')
const express = require('express')
const Redis = require('ioredis')
const { Queue, Worker, QueueEvents } = require('bullmq')
const { createFixture } = require('./fixture.cjs')
const { createUsageAccounting } = require('../src/lib/usageAccounting')
const { createJobProcessor } = require('../src/lib/jobProcessor')
const { createJobStorage } = require('../src/lib/jobStorage')
const registerJobs = require('../src/routes/jobs')

async function setup(t) {
  const f = await createFixture(t)
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'melodia-jobs-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const storage = createJobStorage({ root, bucket: null })
  const usage = createUsageAccounting({ transaction: f.transaction, read: f.read })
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

const queued = (f, attemptsMade = 0, attempts = 1) => ({ data: { jobId: f.id }, attemptsMade, opts: { attempts } })

async function workerFixture(t, processor) {
  const redisUrl = process.env.TEST_REDIS_URL || 'redis://127.0.0.1:6388'
  const url = new URL(redisUrl)
  if (!['127.0.0.1', 'localhost'].includes(url.hostname) || url.port !== '6388') throw new Error('Jobs tests require dedicated localhost Redis on 6388')
  const prefix = 'integration-jobs-' + crypto.randomUUID()
  const connection = new Redis(redisUrl, { maxRetriesPerRequest: null })
  const queue = new Queue('jobs', { connection, prefix })
  const events = new QueueEvents('jobs', { connection, prefix })
  const worker = new Worker('jobs', processor, { connection, prefix, concurrency: 2 })
  worker.on('error', () => {})
  t.after(async () => {
    await worker.close()
    await queue.obliterate({ force: true })
    await Promise.all([events.close(), queue.close()])
    await connection.quit()
  })
  await Promise.all([queue.waitUntilReady(), worker.waitUntilReady(), events.waitUntilReady()])
  return { queue, events, worker }
}

test('a real BullMQ worker completes and charges once, and a duplicate cannot execute again', async t => {
  const f = await setup(t)
  let executions = 0
  const processor = createJobProcessor({ app: express(), ...f, executor: async () => { executions++; return { result: { text: 'test' }, bytes: 0 } } })
  const bull = await workerFixture(t, processor)
  const first = await bull.queue.add('screenshot', { jobId: f.id }, { attempts: 2 })
  await first.waitUntilFinished(bull.events, 10000)
  const duplicate = await bull.queue.add('screenshot', { jobId: f.id })
  await duplicate.waitUntilFinished(bull.events, 10000)
  const actual = await state(f)
  assert.equal(executions, 1)
  assert.equal(actual.job.state, 'completed')
  assert.deepEqual(actual.job.result, { text: 'test' })
  assert.equal(actual.reservation.state, 'charged')
  assert.deepEqual(actual.quota, { count: 5, reserved: 0 })
})

test('a failed first attempt remains reserved and the final failed attempt releases credits', async t => {
  const f = await setup(t)
  const processor = createJobProcessor({ app: express(), ...f, executor: async () => { throw new Error('Provider outage') } })
  await assert.rejects(processor(queued(f, 0, 2)), /Provider outage/)
  const retry = await state(f)
  assert.equal(retry.job.state, 'queued')
  assert.equal(retry.reservation.state, 'reserved')
  assert.deepEqual(retry.quota, { count: 0, reserved: 5 })
  await assert.rejects(processor(queued(f, 1, 2)), /Provider outage/)
  const final = await state(f)
  assert.equal(final.job.state, 'failed')
  assert.equal(final.reservation.state, 'released')
  assert.deepEqual(final.quota, { count: 0, reserved: 0 })
})

test('a real BullMQ retry succeeds without double charging the reservation', async t => {
  const f = await setup(t)
  let calls = 0
  const processor = createJobProcessor({ app: express(), ...f, executor: async () => {
    calls++
    if (calls === 1) throw new Error('Retry me')
    const beforeSuccess = await state(f)
    assert.equal(beforeSuccess.reservation.state, 'reserved')
    return { result: { text: 'test' }, bytes: 0 }
  } })
  const bull = await workerFixture(t, processor)
  const job = await bull.queue.add('screenshot', { jobId: f.id }, { attempts: 2 })
  await job.waitUntilFinished(bull.events, 10000)
  assert.equal(calls, 2)
  assert.deepEqual((await state(f)).quota, { count: 5, reserved: 0 })
})

test('a canceled job never invokes its executor', async t => {
  const f = await setup(t)
  await f.read("UPDATE api_jobs SET state='canceled' WHERE id=$1", [f.id])
  await f.usage.settle(f.reservation.id)
  let called = false
  const processor = createJobProcessor({ app: express(), ...f, executor: async () => { called = true; throw new Error('Unexpected') } })
  assert.deepEqual(await processor(queued(f)), { state: 'canceled' })
  assert.equal(called, false)
  assert.deepEqual((await state(f)).quota, { count: 0, reserved: 0 })
})

test('file output is registered with its owner and duplicate execution cannot publish another file', async t => {
  const f = await setup(t)
  const text = 'stored screenshot'
  let calls = 0
  const processor = createJobProcessor({ app: express(), ...f, executor: async (_app, _job, { storage }) => {
    calls++
    return { objectKey: await writeObject(storage, text), mimeType: 'image/png', bytes: Buffer.byteLength(text) }
  } })
  await processor(queued(f))
  await processor(queued(f))
  const actual = await state(f)
  const files = (await f.read('SELECT * FROM api_job_files WHERE job_id=$1', [f.id])).rows
  assert.equal(calls, 1)
  assert.equal(files.length, 1)
  assert.equal(files[0].id, actual.job.file_id)
  assert.equal(files[0].mime_type, 'image/png')
  assert.equal(Number(files[0].bytes), Buffer.byteLength(text))
  assert.equal(await fs.readFile(path.join(f.root, files[0].object_key), 'utf8'), text)
  assert.deepEqual(actual.quota, { count: 5, reserved: 0 })
})

test('a transaction failure at completion cannot leave a completed job or a charge', async t => {
  const f = await setup(t)
  let crashed = false
  const failingTransaction = callback => f.transaction(async client => {
    const result = await callback(client)
    if (!crashed) { crashed = true; throw new Error('Completion transaction crash') }
    return result
  })
  const processor = createJobProcessor({ app: express(), ...f, transaction: failingTransaction, executor: async (_app, _job, { storage }) => ({ objectKey: await writeObject(storage, 'uncommitted'), mimeType: 'image/png', bytes: 11 }) })
  await assert.rejects(processor(queued(f)), /Completion transaction crash/)
  const actual = await state(f)
  assert.equal(actual.job.state, 'failed')
  assert.equal(actual.job.result, null)
  assert.equal(actual.reservation.state, 'released')
  assert.deepEqual(actual.quota, { count: 0, reserved: 0 })
  assert.equal((await f.read('SELECT count(*)::int AS n FROM api_job_files WHERE job_id=$1', [f.id])).rows[0].n, 0)
  assert.deepEqual(await fs.readdir(f.root), [])
})

test('simultaneous duplicate processors execute one provider operation', async t => {
  const f = await setup(t)
  let executions = 0
  let release
  let entered
  const gate = new Promise(resolve => { release = resolve })
  const firstEntered = new Promise(resolve => { entered = resolve })
  const processor = createJobProcessor({ app: express(), ...f, executor: async () => { executions++; entered(); await gate; return { result: { text: 'test' }, bytes: 0 } } })
  const first = processor(queued(f))
  await firstEntered
  const second = processor(queued(f))
  const timer = setTimeout(release, 150)
  try {
    await assert.rejects(second, error => error.code === 'JOB_LEASE_BUSY')
    await first
    assert.equal((await processor(queued(f))).state, 'completed')
  } finally { clearTimeout(timer); release() }
  assert.equal(executions, 1)
  assert.deepEqual((await state(f)).quota, { count: 5, reserved: 0 })
})

async function writeObject(storage, text) {
  const object = storage.create()
  object.stream.end(text)
  await finished(object.stream)
  return object.key
}

test('job files enforce ownership and expiry through the HTTP route', async t => {
  const f = await setup(t)
  const key = await writeObject(f.storage, 'private screenshot')
  const fileId = crypto.randomUUID()
  await f.read('INSERT INTO api_job_files(id,job_id,object_key,mime_type,bytes) VALUES($1,$2,$3,$4,$5)', [fileId, f.id, key, 'image/png', 18])
  const app = express()
  app.use((req, _res, next) => { req.apiAuth = { userId: req.headers['x-test-user'] || f.userId, apiKeyId: 'alice-key', projectId: null }; next() })
  registerJobs(app, { storage: f.storage, usage: f.usage, read: f.read, transaction: f.transaction, queue: null })
  const server = http.createServer(app)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  const url = `http://127.0.0.1:${server.address().port}/v1/files/${fileId}`
  const own = await fetch(url)
  assert.equal(own.status, 200)
  assert.equal(await own.text(), 'private screenshot')
  assert.equal((await fetch(url, { headers: { 'x-test-user': f.otherUserId } })).status, 404)
  await f.read("UPDATE api_job_files SET expires_at=now()-interval '1 second' WHERE id=$1", [fileId])
  assert.equal((await fetch(url)).status, 404)
})

test('storage cleanup retains recent pending objects and valid old files, deleting only old orphans', async t => {
  const f = await setup(t)
  const pending = await writeObject(f.storage, 'not yet registered')
  const oldOrphan = await writeObject(f.storage, 'expired orphan')
  const validOld = await writeObject(f.storage, 'registered')
  const old = new Date(Date.now() - 48 * 60 * 60 * 1000)
  await Promise.all([fs.utimes(path.join(f.root, oldOrphan), old, old), fs.utimes(path.join(f.root, validOld), old, old)])
  await f.storage.cleanup([validOld])
  assert.deepEqual((await fs.readdir(f.root)).sort(), [pending, validOld].sort())
})

test('a retry reclaims an expired execution lease and completes its reserved job', async t => {
  const f = await setup(t)
  const oldOwner = crypto.randomUUID()
  await f.read("UPDATE api_jobs SET state='active',lease_owner=$2,lease_until=now()-interval '1 second' WHERE id=$1", [f.id, oldOwner])
  let calls = 0
  const processor = createJobProcessor({ app: express(), ...f, executor: async () => { calls++; return { result: { text: 'reclaimed' }, bytes: 0 } } })
  assert.deepEqual(await processor(queued(f, 1, 2)), { state: 'completed' })
  const actual = await state(f)
  assert.equal(calls, 1)
  assert.equal(actual.job.state, 'completed')
  assert.notEqual(actual.job.lease_owner, oldOwner)
  assert.deepEqual(actual.job.result, { text: 'reclaimed' })
  assert.equal(actual.reservation.state, 'charged')
  assert.deepEqual(actual.quota, { count: 5, reserved: 0 })
})

test('a retry cannot steal an execution lease that is still valid', async t => {
  const f = await setup(t)
  const owner = crypto.randomUUID()
  await f.read("UPDATE api_jobs SET state='active',lease_owner=$2,lease_until=now()+interval '1 minute' WHERE id=$1", [f.id, owner])
  let called = false
  const processor = createJobProcessor({ app: express(), ...f, executor: async () => { called = true; throw new Error('Lease stolen') } })
  await assert.rejects(processor(queued(f, 1, 2)), error => error.code === 'JOB_LEASE_BUSY')
  const actual = await state(f)
  assert.equal(called, false)
  assert.equal(actual.job.lease_owner, owner)
  assert.equal(actual.reservation.state, 'reserved')
  assert.deepEqual(actual.quota, { count: 0, reserved: 5 })
})

test('an ambiguous successful COMMIT keeps the completed file and charge intact', async t => {
  const f = await setup(t)
  const acknowledgedLate = async callback => { await f.transaction(callback); throw new Error('Connection lost after COMMIT') }
  let calls = 0
  const text = 'committed screenshot'
  const processor = createJobProcessor({ app: express(), ...f, transaction: acknowledgedLate, executor: async (_app, _job, { storage }) => {
    calls++
    return { objectKey: await writeObject(storage, text), mimeType: 'image/png', bytes: Buffer.byteLength(text) }
  } })
  assert.deepEqual(await processor(queued(f)), { state: 'completed' })
  assert.deepEqual(await processor(queued(f)), { state: 'completed' })
  const actual = await state(f)
  const files = (await f.read('SELECT * FROM api_job_files WHERE job_id=$1', [f.id])).rows
  assert.equal(calls, 1)
  assert.equal(actual.job.state, 'completed')
  assert.equal(files.length, 1)
  assert.equal(actual.job.file_id, files[0].id)
  assert.equal(await fs.readFile(path.join(f.root, files[0].object_key), 'utf8'), text)
  assert.equal(actual.reservation.state, 'charged')
  assert.deepEqual(actual.quota, { count: 5, reserved: 0 })
})
