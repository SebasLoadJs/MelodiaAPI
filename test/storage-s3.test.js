const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const { once } = require('node:events')
const { Readable } = require('node:stream')
const { createJobStorage } = require('../src/lib/jobStorage')

test('private S3 storage commits bytes, reads via gateway and deletes without exposing a bucket URL', async t => {
  const root = await fs.mkdtemp('/tmp/melodia-s3-test-')
  t.after(() => fs.rm(root, { recursive: true, force: true }))
  const objects = new Map()
  const client = { async send(command) {
    const { Key, Body, Bucket } = command.input
    assert.equal(Bucket, 'test-private-bucket')
    assert.match(Key, /^melodia-jobs\/[a-f0-9-]{36}$/)
    if (command.constructor.name === 'PutObjectCommand') {
      const chunks = []; for await (const chunk of Body) chunks.push(chunk)
      objects.set(Key, Buffer.concat(chunks)); return {}
    }
    if (command.constructor.name === 'GetObjectCommand') return { Body: Readable.from([objects.get(Key)]) }
    objects.delete(Key); return {}
  } }
  const storage = createJobStorage({ root, bucket: 'test-private-bucket', s3: client })
  const object = storage.create()
  object.stream.end(Buffer.from('private bytes'))
  await once(object.stream, 'close')
  await storage.commit(object.key, 'text/plain')
  assert.deepEqual(await fs.readdir(root), [])
  const chunks = []; for await (const chunk of await storage.read(object.key)) chunks.push(chunk)
  assert.equal(Buffer.concat(chunks).toString(), 'private bytes')
  await storage.remove(object.key)
  assert.equal(objects.size, 0)
  await assert.rejects(storage.read('../secret'), /object key/)
})
