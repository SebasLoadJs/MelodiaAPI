'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('http')

process.env.API_AUTH_MODE = 'off'
process.env.MONITOR_ENABLED = '0'
process.env.AUTH_SECRET = process.env.AUTH_SECRET || 'test-only-melodia-auth-secret-32-bytes'
process.env.REQUEST_LOGS = '0'

const app = require('../index')

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', reject)
      resolve(server.address())
    })
  })
}

function close(server) {
  return new Promise((resolve) => server.close(resolve))
}

test('full app survives a concurrent local burst on dependency-free routes', async (t) => {
  const server = app.configureHttpServer(http.createServer(app))
  let address
  try {
    address = await listen(server)
  } catch (error) {
    if (error && (error.code === 'EPERM' || error.code === 'EACCES')) {
      t.skip('local sockets are disabled by this sandbox')
      return
    }
    throw error
  }
  const base = `http://127.0.0.1:${address.port}`

  try {
    const paths = Array.from({ length: 240 }, (_, index) => {
      if (index % 3 === 0) return '/healthz'
      if (index % 3 === 1) return '/api/status'
      return '/tools/uuid'
    })

    const results = await Promise.all(paths.map(async (path) => {
      const response = await fetch(`${base}${path}`, {
        signal: AbortSignal.timeout(5000),
        headers: { Accept: 'application/json' }
      })
      const body = await response.text()
      return {
        path,
        status: response.status,
        requestId: response.headers.get('x-request-id'),
        body
      }
    }))

    const failures = results.filter((result) => result.status !== 200)
    assert.deepEqual(failures, [])
    assert.equal(results.filter((result) => result.path.startsWith('/api/') || result.path.startsWith('/tools/')).every((result) => !!result.requestId), true)

    const uuidSample = results.find((result) => result.path === '/tools/uuid')
    assert.equal(JSON.parse(uuidSample.body).status, true)

    const statusSample = results.find((result) => result.path === '/api/status')
    const statusJson = JSON.parse(statusSample.body)
    assert.equal(statusJson.status, true)
    assert.equal(typeof statusJson.result.load.capacity, 'number')

    const snapshot = app.loadController.snapshot()
    assert.equal(snapshot.active, 0)
    assert.equal(snapshot.queued, 0)
  } finally {
    await close(server)
  }
})
