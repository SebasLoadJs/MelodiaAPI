'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('node:http')
const { randomUUID } = require('node:crypto')
const { createFixture } = require('./fixture.cjs')

test('HTTP gateway enforces credits, scopes, project isolation and revoked signed media', async t => {
  let fixtureCleanup
  const fixture = await createFixture({ after: callback => { fixtureCleanup = callback } })
  let server
  let app
  let db
  const savedEnv = new Map()
  function configure(name, value) {
    savedEnv.set(name, process.env[name])
    process.env[name] = value
  }
  const scopedDatabase = new URL(fixture.connectionString)
  scopedDatabase.searchParams.set('options', `-c search_path=${fixture.schema}`)
  configure('DATABASE_URL', scopedDatabase.toString())
  configure('API_AUTH_MODE', 'required')
  configure('AUTH_SECRET', 'gateway-integration-test-only-auth-secret')
  configure('MEDIA_SIGNING_SECRET', 'gateway-integration-test-only-media-secret')
  configure('MONITOR_ENABLED', '0')
  configure('REQUEST_LOGS', '0')
  configure('API_CREDIT_WEIGHTS', '{}')
  configure('NODE_ENV', 'test')

  // Only provider boundaries are replaced. Real authentication, SQL,
  // middleware, quota enforcement and settlement execute unchanged.
  let providerCalls = 0
  const searchProvider = require('../src/lib/youtubeSearchProvider')
  const ytdlp = require('../src/lib/ytdlp')
  const axios = require('axios')
  const originalSearch = searchProvider.searchYouTube
  const originalAudio = ytdlp.getDirectAudioUrl
  const originalVideo = ytdlp.getDirectVideoUrl
  const originalAdapter = axios.defaults.adapter
  const failExternalProvider = async () => {
    providerCalls++
    throw new Error('Provider must not run in rejected gateway requests')
  }
  searchProvider.searchYouTube = failExternalProvider
  ytdlp.getDirectAudioUrl = failExternalProvider
  ytdlp.getDirectVideoUrl = failExternalProvider
  axios.defaults.adapter = failExternalProvider

  t.after(async () => {
    try {
      if (app) await Promise.allSettled([...app.locals.pendingUsage])
      if (server) {
        server.closeIdleConnections()
        await new Promise(resolve => server.close(resolve))
      }
      if (db) await db.closePool()
    } finally {
      searchProvider.searchYouTube = originalSearch
      ytdlp.getDirectAudioUrl = originalAudio
      ytdlp.getDirectVideoUrl = originalVideo
      axios.defaults.adapter = originalAdapter
      for (const [name, value] of savedEnv) {
        if (value === undefined) delete process.env[name]
        else process.env[name] = value
      }
      await fixtureCleanup()
    }
  })

  await fixture.pool.query("UPDATE api_plans SET monthly_request_limit=1 WHERE id='free'")
  // index prints every installed route; the test output remains about behavior.
  const originalLog = console.log
  try {
    console.log = () => {}
    app = require('../index')
  } finally {
    console.log = originalLog
  }
  db = require('../src/lib/db')
  const apiKeys = require('../src/lib/apiKeys')
  const { getMediaSigner } = require('../src/lib/signedMedia')
  const aliceProject = randomUUID()
  const bobProject = randomUUID()
  await fixture.pool.query(`INSERT INTO api_projects(id,user_id,name) VALUES
    ($1,'alice','Alice private project'),($2,'bob','Bob private project')`, [aliceProject, bobProject])
  const accountKey = await apiKeys.createKey('alice', { label: 'HTTP account', scopes: ['*'] })
  const projectKey = await apiKeys.createKey('alice', { label: 'HTTP project', projectId: aliceProject, scopes: ['*'] })
  const toolKey = await apiKeys.createKey('alice', { label: 'HTTP tools', scopes: ['tools'] })
  const bobKey = await apiKeys.createKey('bob', { label: 'HTTP Bob', scopes: ['*'] })
  server = app.configureHttpServer(http.createServer(app))
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const base = `http://127.0.0.1:${server.address().port}`

  async function get(path, key = accountKey) {
    const response = await fetch(base + path, {
      headers: { Authorization: `Bearer ${key.secret}` },
      signal: AbortSignal.timeout(5000)
    })
    const body = await response.json()
    await Promise.allSettled([...app.locals.pendingUsage])
    return { status: response.status, body, headers: response.headers }
  }
  async function totals() {
    return (await fixture.pool.query(`SELECT COALESCE(sum(count),0)::int AS count,
      COALESCE(sum(reserved),0)::int AS reserved FROM api_usage_monthly_user WHERE user_id='alice'`)).rows[0]
  }

  await t.test('unknown endpoints return 404 before consuming any credits', async () => {
    const response = await get('/v1/no-such')
    assert.equal(response.status, 404)
    assert.equal(response.body.success, false)
    assert.equal(response.body.meta.creditsUsed, 0)
    assert.deepEqual(await totals(), { count: 0, reserved: 0 })
  })

  await t.test('missing query returns 400 without calling providers or charging', async () => {
    const response = await get('/v1/search/youtube')
    assert.equal(response.status, 400)
    assert.equal(response.body.meta.creditsUsed, 0)
    assert.equal(providerCalls, 0)
    assert.deepEqual(await totals(), { count: 0, reserved: 0 })
  })

  await t.test('held routes and jobs do not invoke providers or reserve credits', async () => {
    const movie = await get('/v1/search/movie?id=1')
    assert.equal(movie.status, 503)
    assert.equal(movie.body.meta.creditsUsed, 0)
    const response = await fetch(base + '/v1/jobs', {
      method: 'POST', headers: { Authorization: 'Bearer ' + accountKey.secret, 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'youtube-audio', input: { url: 'https://youtu.be/abcdefghijk' } })
    })
    assert.equal(response.status, 503)
    assert.equal((await response.json()).meta.creditsUsed, 0)
    await Promise.allSettled([...app.locals.pendingUsage])
    assert.equal(providerCalls, 0)
    assert.deepEqual(await totals(), { count: 0, reserved: 0 })
  })

  await t.test('successful UUID request charges one credit and reports it in the v1 contract', async () => {
    const response = await get('/v1/tools/uuid')
    assert.equal(response.status, 200)
    assert.equal(response.body.success, true)
    assert.match(response.body.data, /^[a-f0-9-]{36}$/i)
    assert.equal(response.body.meta.creditsUsed, 1)
    assert.ok(response.body.meta.requestId)
    assert.deepEqual(await totals(), { count: 1, reserved: 0 })
  })

  await t.test('request history is free, correlated, scoped and contains no credential or payload', async()=>{
    const response=await get('/v1/usage/requests')
    assert.equal(response.status,200)
    assert.equal(response.body.meta.creditsUsed,0)
    const item=response.body.data.items[0]
    assert.match(item.requestId,/^[a-f0-9-]{36}$/i)
    assert.equal(item.endpoint,'/tools/uuid')
    assert.equal(item.method,'GET')
    assert.equal(item.creditsUsed,1)
    assert.equal(item.state,'charged')
    assert.equal(item.apiKeyId,undefined)
    assert.equal(item.body,undefined)
    const stored=(await fixture.pool.query('SELECT request_id FROM api_usage_reservations WHERE user_id=$1',['alice'])).rows[0]
    assert.equal(item.requestId,stored.request_id)
    assert.equal((await get('/v1/usage/requests',bobKey)).body.data.items.length,0)
    assert.equal((await get('/v1/usage/requests',projectKey)).body.data.items.length,0)
    assert.equal((await get('/v1/usage/requests?projectId='+bobProject)).status,404)
    assert.equal((await get('/v1/usage/requests?projectId='+bobProject,projectKey)).status,404)
    assert.equal((await get('/v1/usage/requests',toolKey)).status,403)
    assert.equal((await get('/v1/usage/requests?limit=51')).status,400)
    assert.deepEqual(await totals(),{count:1,reserved:0})
  })

  await t.test('a second UUID request returns 429 and never increments counters', async () => {
    const response = await get('/v1/tools/uuid')
    assert.equal(response.status, 429)
    assert.equal(response.body.meta.creditsUsed, 0)
    assert.deepEqual(await totals(), { count: 1, reserved: 0 })
  })

  await t.test('unknown endpoints remain 404 when the quota is exhausted', async () => {
    const response = await get('/v1/no-such')
    assert.equal(response.status, 404)
    assert.equal(response.body.meta.creditsUsed, 0)
    assert.deepEqual(await totals(), { count: 1, reserved: 0 })
  })

  await t.test('a tools-only API key cannot search and never invokes a provider', async () => {
    const response = await get('/v1/search/youtube?q=example', toolKey)
    assert.equal(response.status, 403)
    assert.equal(response.body.meta.creditsUsed, 0)
    assert.equal(providerCalls, 0)
    assert.deepEqual(await totals(), { count: 1, reserved: 0 })
  })

  await t.test('project listing and usage cannot reveal another user project', async () => {
    const aliceList = await get('/v1/projects')
    assert.equal(aliceList.status, 200)
    assert.deepEqual(aliceList.body.data.map(project => project.id), [aliceProject])
    const bobList = await get('/v1/projects', bobKey)
    assert.deepEqual(bobList.body.data.map(project => project.id), [bobProject])
    const projectList = await get('/v1/projects', projectKey)
    assert.deepEqual(projectList.body.data.map(project => project.id), [aliceProject])
    const foreignUsage = await get(`/v1/usage?projectId=${bobProject}`)
    assert.equal(foreignUsage.status, 404)
    await assert.rejects(apiKeys.createKey('alice', {
      label: 'Cannot attach foreign project', projectId: bobProject, scopes: ['*']
    }), { statusCode: 404 })
    assert.deepEqual(await totals(), { count: 1, reserved: 0 })
  })

  await t.test('revoking a key immediately invalidates its otherwise valid signed raw download', async () => {
    const key = await apiKeys.createKey('alice', { label: 'Signed raw file', scopes: ['download'] })
    const path = '/download/ytmp3'
    const query = { url: 'https://www.youtube.com/watch?v=example123', raw: '1', format: 'mp3' }
    const signer = getMediaSigner()
    const token = signer.sign({ path, query, userId: 'alice', apiKeyId: key.id })
    assert.ok(signer.verify(token, { path, query }))
    await apiKeys.findActiveKeyById(key.id)
    assert.equal(await apiKeys.revokeKey('alice', key.id), true)
    const response = await get(path + '?' + new URLSearchParams({ ...query, media_token: token }))
    assert.equal(response.status, 401)
    assert.equal(providerCalls, 0)
    assert.deepEqual(await totals(), { count: 1, reserved: 0 })
  })
})
