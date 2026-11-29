'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const { randomUUID } = require('node:crypto')
const { createFixture } = require('./fixture.cjs')

test('signed media follows key rotation, project binding and current scopes through real HTTP authentication', async t => {
  let fixtureCleanup
  const f = await createFixture({ after: callback => { fixtureCleanup = callback } })
  const savedEnv = new Map()
  const configure = (name, value) => {
    savedEnv.set(name, process.env[name])
    process.env[name] = value
  }
  const scopedUrl = new URL(f.connectionString)
  scopedUrl.searchParams.set('options', `-c search_path=${f.schema}`)
  configure('DATABASE_URL', scopedUrl.toString())
  configure('API_AUTH_MODE', 'required')
  configure('AUTH_SECRET', 'media-key-integration-only-auth-secret-32-bytes')
  configure('MEDIA_SIGNING_SECRET', 'media-key-integration-only-media-secret-32-bytes')
  configure('MONITOR_ENABLED', '0')
  configure('REQUEST_LOGS', '0')
  configure('PUBLIC_BASE_URL', '')
  configure('API_CREDIT_WEIGHTS', '{}')
  configure('NODE_ENV', 'test')
  let app
  let db
  let server
  let originalHandler
  let downloadRoute
  let rawCalls = 0
  const commercial = require('../src/lib/commercialPolicy')
  const originalCanServe = commercial.canServe
  t.after(async () => {
    try {
      if (app) await Promise.allSettled([...app.locals.pendingUsage])
      if (server) {
        server.closeIdleConnections()
        await new Promise(resolve => server.close(resolve))
      }
      if (db) await db.closePool()
    } finally {
      if (downloadRoute) downloadRoute.stack[0].handle = originalHandler
      commercial.canServe = originalCanServe
      for (const [name, value] of savedEnv) {
        if (value === undefined) delete process.env[name]
        else process.env[name] = value
      }
      await fixtureCleanup()
    }
  })

  const originalLog = console.log
  try {
    console.log = () => {}
    app = require('../index')
  } finally {
    console.log = originalLog
  }
  db = require('../src/lib/db')
  const apiKeys = require('../src/lib/apiKeys')
  const { buildSelfApiUrl } = require('../src/lib/apiUrlAuth')
  const { getMediaSigner } = require('../src/lib/signedMedia')
  downloadRoute = app._router.stack.find(layer => layer.route?.path === '/download/ytmp3').route
  originalHandler = downloadRoute.stack[0].handle
  // Replace only the provider handler. All earlier middleware and the URL
  // signer remain real, so the test traverses the complete auth boundary.
  downloadRoute.stack[0].handle = (req, res) => {
    if (req.query.raw === '1') {
      rawCalls++
      return res.json({ result: { projectId: req.apiAuth.projectId, via: req.apiAuth.via } })
    }
    return res.json({ result: buildSelfApiUrl(req, '/download/ytmp3', { url: req.query.url, raw: '1' }) })
  }

  const projectId = randomUUID()
  await f.pool.query("INSERT INTO api_projects(id,user_id,name) VALUES ($1,'alice','Media project')", [projectId])
  let key = await apiKeys.createKey('alice', { label: 'Media rotation test', projectId, scopes: ['download'] })
  server = app.configureHttpServer(http.createServer(app))
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const base = `http://127.0.0.1:${server.address().port}`
  const mediaPath = '/download/ytmp3?url=' + encodeURIComponent('https://www.youtube.com/watch?v=example123')
  async function get(url, secret) {
    const response = await fetch(new URL(url, base), {
      headers: secret ? { 'x-api-key': secret } : {},
      signal: AbortSignal.timeout(5000)
    })
    const body = await response.json()
    await Promise.allSettled([...app.locals.pendingUsage])
    return { status: response.status, body }
  }
  async function count() {
    return (await f.pool.query(`SELECT COALESCE(sum(count),0)::int AS count,
      COALESCE(sum(reserved),0)::int AS reserved FROM api_usage_monthly_user WHERE user_id='alice'`)).rows[0]
  }
  async function issue(secret) {
    const response = await get(mediaPath, secret)
    assert.equal(response.status, 200)
    assert.equal(typeof response.body.result, 'string')
    assert.equal(response.body.result.includes(secret), false, 'permanent API key must not be disclosed')
    return response.body.result
  }
  let oldUrl
  let rotatedUrl

  // Real policy denies both regular and correctly signed access to the held route.
  await t.test('held media is blocked before billing or provider execution', async () => {
    const query = { url: 'https://www.youtube.com/watch?v=example123', raw: '1' }
    const keyRecord = await apiKeys.findActiveKey(key.secret)
    const token = getMediaSigner().sign({ path: '/download/ytmp3', query, userId: 'alice', apiKeyId: key.id, mediaVersion: keyRecord.mediaVersion })
    assert.equal((await get(mediaPath, key.secret)).status, 503)
    assert.equal((await get('/download/ytmp3?' + new URLSearchParams({ ...query, media_token: token }))).status, 503)
    assert.equal(rawCalls, 0)
    assert.deepEqual(await count(), { count: 0, reserved: 0 })
  })

  // The remaining tests exercise real auth and credits against a synthetic
  // provider. Override only this in-memory test module, never runtime config.
  commercial.canServe = path => path === '/download/ytmp3' || originalCanServe(path)

  await t.test('a fresh signed URL works without headers and preserves the bound project without charging again', async () => {
    oldUrl = await issue(key.secret)
    assert.deepEqual(await count(), { count: 1, reserved: 0 })
    const raw = await get(oldUrl)
    assert.equal(raw.status, 200)
    assert.deepEqual(raw.body.result, { projectId, via: 'signed_media' })
    assert.deepEqual(await count(), { count: 1, reserved: 0 })
  })

  await t.test('rotation invalidates previously signed URLs before the raw provider runs', async () => {
    key = await apiKeys.rotateKey('alice', key.id)
    const before = rawCalls
    const rejected = await get(oldUrl)
    assert.equal(rejected.status, 401)
    assert.equal(rawCalls, before)
    assert.deepEqual(await count(), { count: 1, reserved: 0 })
  })

  await t.test('a URL issued with the rotated key works without headers and uses the current media version', async () => {
    rotatedUrl = await issue(key.secret)
    assert.deepEqual(await count(), { count: 2, reserved: 0 })
    const raw = await get(rotatedUrl)
    assert.equal(raw.status, 200, 'new media URLs must remain valid after rotation')
    assert.deepEqual(raw.body.result, { projectId, via: 'signed_media' })
    assert.deepEqual(await count(), { count: 2, reserved: 0 })
    const url = new URL(rotatedUrl)
    const claims = getMediaSigner().verify(url.searchParams.get('media_token'), {
      path: url.pathname, query: Object.fromEntries(url.searchParams)
    })
    const stored = (await f.pool.query('SELECT media_version FROM api_keys WHERE id=$1', [key.id])).rows[0]
    assert.equal(claims.mediaVersion, stored.media_version)
    assert.equal((await apiKeys.findActiveKey(key.secret)).mediaVersion, stored.media_version)
  })

  await t.test('removing download scope invalidates an existing valid URL without invoking the raw provider', async () => {
    const scopeKey = await apiKeys.createKey('alice', { label: 'Scope revocation test', projectId, scopes: ['download'] })
    const signedUrl = await issue(scopeKey.secret)
    const valid = await get(signedUrl)
    assert.equal(valid.status, 200)
    const chargedBefore = await count()
    const callsBefore = rawCalls
    await f.pool.query("UPDATE api_keys SET scopes=ARRAY['tools']::text[] WHERE id=$1", [scopeKey.id])
    apiKeys.invalidateAuthCaches()
    const rejected = await get(signedUrl)
    assert.equal(rejected.status, 401)
    assert.equal(rawCalls, callsBefore)
    assert.deepEqual(await count(), chargedBefore)
  })
})
