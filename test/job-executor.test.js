const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const express = require('express')
const { executeTask } = require('../src/lib/jobExecutor')
const { createJobStorage } = require('../src/lib/jobStorage')

async function fixture(t, handler) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'melodia-executor-'))
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const storage = createJobStorage({ root, bucket: null })
  const app = express()
  app.get('/tools/ssweb', handler)
  const job = { kind: 'screenshot', input: { url: 'https://example.test/page' }, user_id: 'alice', api_key_id: 'alice-key' }
  return { root, storage, app, job }
}

test('job executor invokes the local screenshot route and stores its original buffer', async t => {
  const bytes = Buffer.from([137, 80, 78, 71, 13, 10, 0, 255])
  const f = await fixture(t, (req, res) => {
    assert.equal(req.query.url, 'https://example.test/page')
    assert.deepEqual(req.apiAuth, { userId: 'alice', apiKeyId: 'alice-key' })
    res.setHeader('Content-Type', 'image/png')
    res.send(bytes)
  })
  const output = await executeTask(f.app, f.job, { storage: f.storage, policy: () => true })
  assert.equal(output.mimeType, 'image/png')
  assert.equal(output.bytes, bytes.length)
  assert.deepEqual(await fs.readFile(path.join(f.root, output.objectKey)), bytes)
})

test('a successful JSON provider result returns JSON and removes its temporary object', async t => {
  const f = await fixture(t, (_req, res) => res.json({ result: { text: 'OCR text' } }))
  const output = await executeTask(f.app, f.job, { storage: f.storage, policy: () => true })
  assert.deepEqual(output, { result: { result: { text: 'OCR text' } }, bytes: 0 })
  assert.deepEqual(await fs.readdir(f.root), [])
})

test('provider HTTP errors never publish a job file', async t => {
  const f = await fixture(t, (_req, res) => res.status(503).json({ status: false, error: 'Provider unavailable' }))
  await assert.rejects(executeTask(f.app, f.job, { storage: f.storage, policy: () => true }), error => error.statusCode === 503)
  assert.deepEqual(await fs.readdir(f.root), [])
})

test('oversized streamed output is rejected and removed', async t => {
  const f = await fixture(t, (_req, res) => {
    res.setHeader('Content-Type', 'image/png')
    res.end(Buffer.alloc(17))
  })
  await assert.rejects(executeTask(f.app, f.job, { storage: f.storage, policy: () => true, maxBytes: 16 }), /maximum size/)
  assert.deepEqual(await fs.readdir(f.root), [])
})

test('a handler error propagated through next rejects and removes its object', async t => {
  const f = await fixture(t, (_req, _res, next) => next(new Error('Screenshot failed')))
  await assert.rejects(executeTask(f.app, f.job, { storage: f.storage, policy: () => true }), /Screenshot failed/)
  assert.deepEqual(await fs.readdir(f.root), [])
})

test('an already canceled job cannot invoke the provider route', async t => {
  let called = false
  const f = await fixture(t, (_req, res) => { called = true; res.end('unexpected') })
  const controller = new AbortController()
  controller.abort(new Error('Canceled before execution'))
  await assert.rejects(executeTask(f.app, f.job, { storage: f.storage, policy: () => true, signal: controller.signal }), /Canceled before execution/)
  assert.equal(called, false)
  assert.deepEqual(await fs.readdir(f.root), [])
})

test('a deadline abort rejects a pending provider promise and cleans up its object', { timeout: 2000 }, async t => {
  let entered
  const handlerEntered = new Promise(resolve => { entered = resolve })
  const f = await fixture(t, () => { entered(); return new Promise(() => {}) })
  const controller = new AbortController()
  const execution = executeTask(f.app, f.job, { storage: f.storage, policy: () => true, signal: controller.signal })
  const rejection = assert.rejects(execution, /Job deadline exceeded/)
  await handlerEntered
  controller.abort(new Error('Job deadline exceeded'))
  await rejection
  assert.deepEqual(await fs.readdir(f.root), [])
})

test('commercial policy blocks queued legacy jobs before invoking handlers', async t => {
  let called = false
  const f = await fixture(t, () => { called = true })
  await assert.rejects(executeTask(f.app, f.job, { storage: f.storage }), { code: 'COMMERCIAL_DISABLED' })
  assert.equal(called, false)
  assert.deepEqual(await fs.readdir(f.root), [])
})
