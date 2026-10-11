'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { createFixture } = require('./fixture.cjs')
const { createUsageAccounting } = require('../src/lib/usageAccounting')

async function setup(t) {
  const fixture = await createFixture(t)
  return { ...fixture, usage: createUsageAccounting(fixture) }
}

async function totals(f, userId = f.userId) {
  const result = await f.pool.query(`SELECT COALESCE(sum(count),0)::int AS count,
    COALESCE(sum(reserved),0)::int AS reserved FROM api_usage_monthly_user WHERE user_id=$1`, [userId])
  return result.rows[0]
}

function request(f, options = {}) {
  return { userId: f.userId, apiKeyId: 'alice-key', endpoint: '/api/download/ytmp3', ...options }
}

test('30 concurrent requests with limit 5 admit exactly 5 and quota rejections consume no credits', async t => {
  const f = await setup(t)
  const results = await Promise.allSettled(Array.from({ length: 30 }, () =>
    f.usage.reserve(request(f, { limit: 5 }))))
  const admitted = results.filter(result => result.status === 'fulfilled')
  const denied = results.filter(result => result.status === 'rejected')
  assert.equal(admitted.length, 5)
  assert.equal(denied.length, 25)
  for (const denial of denied) assert.equal(denial.reason.statusCode, 429)
  assert.deepEqual(await totals(f), { count: 0, reserved: 5 })
  const rows = await f.pool.query('SELECT count(*)::int AS n FROM api_usage_reservations')
  assert.equal(rows.rows[0].n, 5, 'rejected reservations must roll back')
  await Promise.all(admitted.map(({ value }) =>
    f.usage.settle(value.id, { statusCode: 200, completed: true })))
  assert.deepEqual(await totals(f), { count: 5, reserved: 0 })
  await assert.rejects(f.usage.reserve(request(f, { limit: 5 })), { statusCode: 429 })
  assert.deepEqual(await totals(f), { count: 5, reserved: 0 })
})

test('failed, rejected and unfinished requests release reservations without charging', async t => {
  const f = await setup(t)
  for (const completion of [
    { statusCode: 500, completed: true },
    { statusCode: 429, completed: true },
    { statusCode: 400, completed: true },
    { statusCode: 200, completed: false }
  ]) {
    const reservation = await f.usage.reserve(request(f, { credits: 3, limit: 3 }))
    assert.deepEqual(await totals(f), { count: 0, reserved: 3 })
    await f.usage.settle(reservation.id, completion)
    assert.deepEqual(await totals(f), { count: 0, reserved: 0 })
    await f.usage.settle(reservation.id, { statusCode: 200, completed: true })
    assert.deepEqual(await totals(f), { count: 0, reserved: 0 }, 'released reservations cannot later be charged')
  }
  const chargedKeys = await f.pool.query('SELECT count(*)::int AS n FROM api_usage_monthly_key')
  assert.equal(chargedKeys.rows[0].n, 0)
})

test('successful settlement charges weighted credits once under concurrent repeated settlement', async t => {
  const f = await setup(t)
  const reservation = await f.usage.reserve(request(f, { credits: 4, limit: 4 }))
  const results = await Promise.all(Array.from({ length: 20 }, () =>
    f.usage.settle(reservation.id, { statusCode: 206, completed: true, durationMs: 42 })))
  assert.equal(results.filter(Boolean).length, 1)
  assert.deepEqual(await totals(f), { count: 4, reserved: 0 })
  assert.equal((await f.pool.query("SELECT count FROM api_usage_monthly_key WHERE api_key_id='alice-key'")).rows[0].count, 4)
  const row = (await f.pool.query('SELECT * FROM api_usage_reservations WHERE id=$1', [reservation.id])).rows[0]
  assert.equal(row.state, 'charged')
  assert.equal(row.duration_ms, 42)
})

test('reservation ids are idempotent under concurrency and after settlement', async t => {
  const f = await setup(t)
  const id = randomUUID()
  const input = request(f, { id, credits: 2, limit: 2 })
  const results = await Promise.all(Array.from({ length: 10 }, () => f.usage.reserve(input)))
  assert.equal(results.filter(result => result.duplicate).length, 9)
  assert.deepEqual(await totals(f), { count: 0, reserved: 2 })
  assert.equal((await f.pool.query('SELECT count(*)::int AS n FROM api_usage_reservations')).rows[0].n, 1)
  await f.usage.settle(id, { statusCode: 200, completed: true })
  const duplicate = await f.usage.reserve(input)
  assert.equal(duplicate.duplicate, true)
  assert.deepEqual(await totals(f), { count: 2, reserved: 0 })
})

test('an idempotency id cannot be reused for a different user, endpoint or credit weight', async t => {
  const f = await setup(t)
  const id = randomUUID()
  const original = request(f, { id, credits: 2 })
  await f.usage.reserve(original)
  for (const change of [
    { userId: f.otherUserId, apiKeyId: null },
    { endpoint: '/api/other' },
    { credits: 3 }
  ]) {
    await assert.rejects(f.usage.reserve({ ...original, ...change }), /identity mismatch/i)
  }
  assert.deepEqual(await totals(f), { count: 0, reserved: 2 })
  assert.deepEqual(await totals(f, f.otherUserId), { count: 0, reserved: 0 })
})

test('an idempotency id cannot be reused to change the billed API key or project', async t => {
  const f = await setup(t)
  await f.pool.query(`INSERT INTO api_projects(id,user_id,name) VALUES
    ('alice-project-a','alice','Project A'),('alice-project-b','alice','Project B')`)
  await f.pool.query(`INSERT INTO api_keys(id,user_id,key_prefix,key_hash)
    VALUES ('alice-second-key','alice','test','second-integration-key-hash')`)
  const input = request(f, { id: randomUUID(), projectId: 'alice-project-a' })
  await f.usage.reserve(input)
  await assert.rejects(f.usage.reserve({ ...input, apiKeyId: 'alice-second-key' }), /identity mismatch/i)
  await assert.rejects(f.usage.reserve({ ...input, projectId: 'alice-project-b' }), /identity mismatch/i)
  assert.deepEqual(await totals(f), { count: 0, reserved: 1 })
})

test('expired reservations release credits and permit new requests without touching live reservations', async t => {
  const f = await setup(t)
  const expired = await f.usage.reserve(request(f, { credits: 3, limit: 5 }))
  const live = await f.usage.reserve(request(f, { credits: 2, limit: 5 }))
  await f.pool.query("UPDATE api_usage_reservations SET expires_at=now()-interval '1 second' WHERE id=$1", [expired.id])
  assert.equal(await f.usage.releaseExpired(), 1)
  assert.deepEqual(await totals(f), { count: 0, reserved: 2 })
  assert.equal(await f.usage.releaseExpired(), 0)
  assert.equal((await f.pool.query('SELECT state FROM api_usage_reservations WHERE id=$1', [live.id])).rows[0].state, 'reserved')
  assert.equal((await f.pool.query('SELECT state FROM api_usage_reservations WHERE id=$1', [expired.id])).rows[0].state, 'released')
  await f.usage.reserve(request(f, { credits: 3, limit: 5 }))
  assert.deepEqual(await totals(f), { count: 0, reserved: 5 })
})

test('key counters and project summaries aggregate charged credits within the selected user and project', async t => {
  const f = await setup(t)
  await f.pool.query(`INSERT INTO api_projects(id,user_id,name) VALUES
    ('alice-project-a','alice','Project A'),('alice-project-b','alice','Project B'),
    ('bob-project','bob','Other user project')`)
  const chargedA = await f.usage.reserve(request(f, { projectId: 'alice-project-a', credits: 3 }))
  const failedA = await f.usage.reserve(request(f, { projectId: 'alice-project-a', credits: 2 }))
  const pendingA = await f.usage.reserve(request(f, { projectId: 'alice-project-a', credits: 1 }))
  const chargedB = await f.usage.reserve(request(f, { projectId: 'alice-project-b', credits: 4 }))
  const other = await f.usage.reserve(request(f, { userId: f.otherUserId, apiKeyId: null, projectId: 'bob-project', credits: 9 }))
  await f.usage.settle(chargedA.id, { statusCode: 200, completed: true, durationMs: 10 })
  await f.usage.settle(failedA.id, { statusCode: 502, completed: true, durationMs: 30 })
  await f.usage.settle(chargedB.id, { statusCode: 200, completed: true, durationMs: 20 })
  await f.usage.settle(other.id, { statusCode: 200, completed: true, durationMs: 100 })
  assert.ok(pendingA.id)
  assert.deepEqual(await totals(f), { count: 7, reserved: 1 })
  assert.equal((await f.pool.query("SELECT count FROM api_usage_monthly_key WHERE api_key_id='alice-key'")).rows[0].count, 7)
  const a = await f.usage.summary(f.userId, 'alice-project-a')
  assert.deepEqual(a.map(({ state, requests, credits, average_ms, max_ms }) =>
    ({ state, requests, credits, average_ms, max_ms })), [
    { state: 'charged', requests: 1, credits: 3, average_ms: 10, max_ms: 10 },
    { state: 'released', requests: 1, credits: 0, average_ms: 30, max_ms: 30 },
    { state: 'reserved', requests: 1, credits: 0, average_ms: 0, max_ms: 0 }
  ])
  const all = await f.usage.summary(f.userId)
  assert.equal(all.reduce((sum, row) => sum + row.credits, 0), 7)
  assert.deepEqual(await f.usage.summary(f.userId, 'bob-project'), [])
})
