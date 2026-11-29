const { Writable } = require('node:stream')
const { EventEmitter } = require('node:events')
const { taskRoutes } = require('./jobInputs')
const commercial = require('./commercialPolicy')

async function executeTask(app, job, { storage, signal, maxBytes = 64 * 1024 * 1024, policy = commercial.approved } = {}) {
  if (signal?.aborted) throw signal.reason
  if (!policy(taskRoutes[job.kind])) throw Object.assign(new Error('Job endpoint not commercially enabled'), { statusCode: 503, code: 'COMMERCIAL_DISABLED' })
  const route = app._router.stack.find(layer => layer.route?.path === taskRoutes[job.kind])?.route
  if (!route) throw new Error('Job route unavailable')
  const object = storage.create()
  let bytes = 0
  let result = null
  const headers = new Map()
  const response = new Writable({
    write(chunk, encoding, callback) {
      bytes += chunk.length
      if (bytes > maxBytes) return callback(new Error('Job output exceeds maximum size'))
      object.stream.write(chunk, encoding, callback)
    },
    final(callback) { object.stream.end(callback) }
  })
  response.statusCode = 200
  response.headersSent = false
  response.status = code => { response.statusCode = code; return response }
  response.setHeader = (name, value) => headers.set(name.toLowerCase(), value)
  response.getHeader = name => headers.get(name.toLowerCase())
  response.writeHead = (code, values = {}) => { response.statusCode = code; for (const [name, value] of Object.entries(values)) response.setHeader(name, value); response.headersSent = true; return response }
  response.send = data => { response.headersSent = true; response.end(data); return response }
  response.json = data => { result = data; response.end(); return response }
  const req = Object.assign(new EventEmitter(), { method: 'GET', path: taskRoutes[job.kind],
    query: { ...job.input, ...(job.kind === 'youtube-audio' ? { type: 'mp3', raw: '1' } : {}) },
    abortSignal: signal, headers: {}, app, protocol: 'https', get: name => name === 'host' ? 'localhost' : undefined,
    apiAuth: { userId: job.user_id, apiKeyId: job.api_key_id }, apiActor: { userId: job.user_id, apiKeyId: job.api_key_id } })
  const aborted = () => { req.emit('aborted'); response.destroy(signal.reason) }
  signal?.addEventListener('abort', aborted, { once: true })
  let rejectFinished
  const finished = new Promise((resolve, reject) => {
    rejectFinished = reject
    response.once('finish', resolve)
    response.on('error', reject)
    object.stream.on('error', reject)
  })
  // Always observe rejection even if a handler throws before it is awaited.
  finished.catch(() => {})
  try {
    if (signal?.aborted) throw signal.reason
    const handler = route.stack.at(-1).handle
    await Promise.all([handler(req, response, error => { if (error) rejectFinished(error) }), finished])
    if (response.statusCode >= 400 || result?.status === false) throw Object.assign(new Error('Job provider unavailable'), { statusCode: response.statusCode })
    if (result) { await storage.remove(object.key); return { result, bytes: 0 } }
    if (storage.commit) await storage.commit(object.key, String(response.getHeader('content-type') || 'application/octet-stream'))
    return { objectKey: object.key, mimeType: String(response.getHeader('content-type') || 'application/octet-stream'), bytes }
  } catch (error) {
    const closed = new Promise(resolve => object.stream.closed ? resolve() : object.stream.once('close', resolve))
    object.stream.destroy()
    response.destroy()
    await closed
    await storage.remove(object.key)
    throw error
  } finally { signal?.removeEventListener('abort', aborted) }
}
module.exports = { executeTask }
