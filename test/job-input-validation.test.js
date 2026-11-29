const test = require('node:test')
const assert = require('node:assert/strict')
const { jobInput } = require('../src/lib/jobInputs')
const registerJobs = require('../src/routes/jobs')

test('malformed URLs never escape safeParse as exceptions', () => {
  for (const kind of ['ocr', 'screenshot', 'youtube-audio']) {
    for (const url of ['not a URL', '', 'http://', 'ftp://example.test/a', 'https://user:pass@example.test/a']) {
      assert.equal(jobInput.safeParse({ kind, input: { url } }).success, false, kind + ': ' + url)
    }
  }
  assert.equal(jobInput.safeParse({ kind: 'youtube-audio', input: { url: 'https://example.test/a' } }).success, false)
  assert.equal(jobInput.safeParse({ kind: 'youtube-audio', input: { url: 'https://youtu.be/example' } }).success, true)
  assert.equal(jobInput.safeParse({ kind: 'ocr', input: { url: 'https://example.test/image.png' } }).success, true)
})

test('job and file routes reject malformed UUIDs without querying PostgreSQL', async () => {
  const handlers = {}
  const app = Object.fromEntries(['get', 'post', 'delete'].map(method => [method, (path, fn) => { handlers[method + ' ' + path] = fn }]))
  registerJobs(app, { read: async () => { assert.fail('Malformed UUID reached database') }, usage: {} })
  for (const key of ['get /v1/jobs/:id', 'delete /v1/jobs/:id', 'get /v1/files/:id']) {
    for (const id of ['-'.repeat(36), 'a'.repeat(36), '12345678-1234-1234-1234-12345678901z']) {
      let status
      const res = { status(code) { status = code; return this }, json(body) { return body } }
      const body = await handlers[key]({ params: { id } }, res)
      assert.equal(status, 404, key)
      assert.equal(body.status, false)
    }
  }
})
