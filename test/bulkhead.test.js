'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { Bulkhead, BulkheadError } = require('../src/lib/bulkhead')

function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

test('Bulkhead enforces active and queue limits without leaking permits', async () => {
  const bulkhead = new Bulkhead({
    name: 'test',
    concurrency: 2,
    maxQueue: 2,
    queueTimeoutMs: 1000
  })

  const first = await bulkhead.acquire()
  const second = await bulkhead.acquire()
  const thirdPromise = bulkhead.acquire()
  const fourthPromise = bulkhead.acquire()
  const fifthPromise = bulkhead.acquire().catch((error) => error)
  const sixthPromise = bulkhead.acquire().catch((error) => error)

  assert.equal(bulkhead.stats().active, 2)
  assert.equal(bulkhead.stats().queued, 2)
  assert.ok((await fifthPromise) instanceof BulkheadError)
  assert.ok((await sixthPromise) instanceof BulkheadError)

  first()
  const third = await thirdPromise
  assert.equal(bulkhead.stats().active, 2)
  assert.equal(bulkhead.stats().queued, 1)

  second()
  const fourth = await fourthPromise
  third()
  fourth()

  assert.equal(bulkhead.stats().active, 0)
  assert.equal(bulkhead.stats().queued, 0)
  assert.equal(bulkhead.stats().totals.admitted, 4)
  assert.equal(bulkhead.stats().totals.completed, 4)
  assert.equal(bulkhead.stats().totals.rejected, 2)
})

test('Bulkhead releases a permit when work throws', async () => {
  const bulkhead = new Bulkhead({ concurrency: 1, maxQueue: 1 })
  await assert.rejects(
    bulkhead.run(async () => {
      throw new Error('boom')
    }),
    /boom/
  )
  assert.equal(bulkhead.stats().active, 0)

  const result = await bulkhead.run(async () => 'ok')
  assert.equal(result, 'ok')
  assert.equal(bulkhead.stats().active, 0)
})

test('Bulkhead removes aborted and timed-out queue entries', async () => {
  const bulkhead = new Bulkhead({ concurrency: 1, maxQueue: 3, queueTimeoutMs: 25 })
  const release = await bulkhead.acquire()

  const controller = new AbortController()
  const aborted = bulkhead.acquire({ signal: controller.signal }).catch((error) => error)
  controller.abort(new Error('client gone'))
  assert.equal((await aborted).name, 'AbortError')

  const timedOut = bulkhead.acquire().catch((error) => error)
  // Queue timers are unref'ed in production so they do not keep a shutting-down
  // process alive; this referenced timer keeps the isolated unit test running.
  const keepAlive = setTimeout(() => {}, 100)
  const error = await timedOut
  clearTimeout(keepAlive)
  assert.ok(error instanceof BulkheadError)
  assert.equal(error.code, 'BULKHEAD_QUEUE_TIMEOUT')
  assert.equal(bulkhead.stats().queued, 0)

  release()
  assert.equal(bulkhead.stats().active, 0)
})

test('Bulkhead deduplicates release calls', async () => {
  const bulkhead = new Bulkhead({ concurrency: 1, maxQueue: 0 })
  const release = await bulkhead.acquire()
  release()
  release()
  assert.equal(bulkhead.stats().active, 0)
  assert.equal(bulkhead.stats().totals.completed, 1)
})
