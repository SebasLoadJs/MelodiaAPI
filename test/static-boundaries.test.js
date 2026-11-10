'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')

process.env.API_AUTH_MODE = 'off'
process.env.WEB_REGISTRATION = '0'
process.env.WEB_ID = ''
process.env.WEB_USER = ''
process.env.WEB_PASS = ''
process.env.AUTH_SECRET = 'static-boundaries-test-only-auth-secret'
process.env.MONITOR_ENABLED = '0'
process.env.REQUEST_LOGS = '0'
process.env.REDIS_URL = ''
process.env.JOBS_ENABLED = '0'
process.env.API_INSTANCES = '1'

const app = require('../index')
let server

test.before(async () => {
  server = http.createServer(app)
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
})

test.after(async () => {
  await new Promise(resolve => server.close(resolve))
  await app.closeDependencies()
})

function requestRaw(path) {
  return new Promise((resolve, reject) => {
    // Keep encoded dot segments intact; fetch/URL normalizes them away.
    const request = http.get({
      host: '127.0.0.1', port: server.address().port,
      path, agent: false, headers: { Accept: 'application/json' }
    }, response => {
      response.resume()
      response.once('error', reject)
      response.once('end', () => resolve(response.statusCode))
    })
    request.once('error', reject)
    request.setTimeout(5000, () => request.destroy(new Error('Local test request timed out')))
  })
}

test('encoded dot segments cannot expose raw settings instead of the public settings view', async () => {
  assert.equal(await requestRaw('/src/%2e/settings.json'), 404)
})

test('encoded dot segments cannot expose server source files', async () => {
  assert.equal(await requestRaw('/src/%2e/lib/signedMedia.js'), 404)
})

test('mixed-case API routes cannot bypass API authorization and accounting', async () => {
  assert.equal(await requestRaw('/tools/uuid'), 200)
  assert.equal(await requestRaw('/TOOLS/uuid'), 404)
})
