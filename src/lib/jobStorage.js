const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

function createJobStorage({ root = process.env.JOB_FILES_PATH || path.resolve(__dirname, '../../data/job-files'),
  bucket = process.env.JOB_S3_BUCKET, s3 } = {}) {
  fs.mkdirSync(root, { recursive: true, mode: 0o700 })
  function filename(key) {
    if (!/^[a-f0-9-]{36}$/.test(key)) throw new Error('Invalid object key')
    return path.join(root, key)
  }
  const local = {
    create() { const key = crypto.randomUUID(); return { key, stream: fs.createWriteStream(filename(key), { flags: 'wx', mode: 0o600 }) } },
    read: key => fs.createReadStream(filename(key)),
    async remove(key) { await fs.promises.unlink(filename(key)).catch(error => { if (error.code !== 'ENOENT') throw error }) },
    async cleanup(validKeys, olderThanMs = Date.now() - 24 * 60 * 60_000) {
      const valid = new Set(validKeys)
      for (const key of await fs.promises.readdir(root)) {
        if (/^[a-f0-9-]{36}$/.test(key) && !valid.has(key)) {
          const info = await fs.promises.stat(filename(key)).catch(() => null)
          if (info && info.mtimeMs < olderThanMs) await this.remove(key)
        }
      }
    }
  }
  if (!bucket) return local
  const { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } = require('@aws-sdk/client-s3')
  const endpoint = process.env.JOB_S3_ENDPOINT
  if (endpoint) {
    const url = new URL(endpoint)
    if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) throw new Error('S3 endpoint requiere HTTPS')
  }
  const client = s3 || new S3Client({ region: process.env.AWS_REGION || 'us-east-1', endpoint,
    forcePathStyle: !!endpoint, maxAttempts: 2, requestHandler: { connectionTimeout: 3000, requestTimeout: 15000 } })
  const objectKey = key => { filename(key); return 'melodia-jobs/' + key }
  return {
    ...local,
    async commit(key, mimeType) {
      const info = await fs.promises.stat(filename(key))
      await client.send(new PutObjectCommand({ Bucket: bucket, Key: objectKey(key), Body: local.read(key),
        ContentLength: info.size, ContentType: mimeType, CacheControl: 'private, no-store' }))
      await local.remove(key)
    },
    async read(key) { return (await client.send(new GetObjectCommand({ Bucket: bucket, Key: objectKey(key) }))).Body },
    async remove(key) { await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: objectKey(key) })); await local.remove(key) },
    async cleanup(validKeys, olderThanMs) { await local.cleanup(validKeys, olderThanMs) }
  }
}
module.exports = { createJobStorage }
