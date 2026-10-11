const Redis = require('ioredis')
const { RedisStore } = require('rate-limit-redis')

function createRedisServices({ url = process.env.REDIS_URL, prefix = process.env.REDIS_PREFIX || 'melodia', instances = Number(process.env.API_INSTANCES || 1) } = {}) {
  if (!url) {
    if (instances > 1 || process.env.JOBS_ENABLED === '1') throw new Error('REDIS_URL requerida para workers o varias instancias')
    return { rateStore: () => undefined, check: async () => ({ configured: false, ok: true }), close: async () => {}, client: null }
  }
  const client = new Redis(url, { lazyConnect: true, enableOfflineQueue: false, maxRetriesPerRequest: 1,
    connectTimeout: 2000, commandTimeout: 3000, retryStrategy: attempts => Math.min(1000, attempts * 200) })
  client.on('error', () => {})
  const ready = client.connect()
  ready.catch(() => {})
  async function requireReady() {
    if (client.status === 'ready') return
    await ready.catch(() => {})
    if (client.status !== 'ready') throw Object.assign(new Error('Redis unavailable'), { statusCode: 503 })
  }
  return {
    client,
    rateStore: name => {
      const store = new RedisStore({ prefix: `${prefix}:limits:${name}:`, sendCommand: async (...args) => {
        await requireReady()
        return client.call(...args)
      } })
      // RedisStore starts script loading in its constructor. Keep startup alive
      // during an outage; increment() reloads failed scripts and fails closed.
      store.incrementScriptSha.catch(() => {})
      store.getScriptSha.catch(() => {})
      return store
    },
    async check() {
      try { await requireReady(); return { configured: true, ok: await client.ping() === 'PONG' } }
      catch { return { configured: true, ok: false } }
    },
    async close() { if (client.status === 'ready') await client.quit(); else client.disconnect() }
  }
}

module.exports = { createRedisServices }
