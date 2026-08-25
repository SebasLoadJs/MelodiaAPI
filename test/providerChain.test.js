'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { createProviderChain } = require('../src/lib/providerChain')

test('returns the first valid provider result', async () => {
  const chain = createProviderChain({ name: 'first', validate: value => Array.isArray(value) && value.length > 0 })
  const result = await chain.run([
    { name: 'native', run: async () => ['ok'] },
    { name: 'fallback', run: async () => ['unused'] }
  ])
  assert.deepEqual(result.value, ['ok'])
  assert.equal(result.provider, 'native')
})

test('falls through errors and invalid empty responses', async () => {
  const chain = createProviderChain({ name: 'fallbacks', validate: value => Array.isArray(value) && value.length > 0 })
  const result = await chain.run([
    { name: 'broken', run: async () => { throw new Error('upstream failed') } },
    { name: 'empty', run: async () => [] },
    { name: 'working', run: async () => ['result'] }
  ])
  assert.deepEqual(result.value, ['result'])
  assert.equal(result.provider, 'working')
  assert.equal(result.errors.length, 2)
  assert.equal(chain.snapshot().providers.empty.circuit, 'closed')
})

test('times out a slow provider and continues', async () => {
  const chain = createProviderChain({ name: 'timeout', timeoutMs: 10, validate: Boolean })
  const result = await chain.run([
    { name: 'slow', run: () => new Promise(resolve => setTimeout(() => resolve('late'), 50)) },
    { name: 'fast', run: async () => 'ready' }
  ])
  assert.equal(result.value, 'ready')
  assert.equal(result.errors[0].code, 'PROVIDER_TIMEOUT')
})

test('opens a failing circuit and retries it after cooldown', async () => {
  let now = 1000
  let calls = 0
  const chain = createProviderChain({
    name: 'circuit', failureThreshold: 2, cooldownMs: 100, now: () => now, validate: Boolean
  })
  const providers = [
    { name: 'unstable', run: async () => { calls += 1; throw new Error('down') } },
    { name: 'backup', run: async () => 'backup' }
  ]
  await chain.run(providers, { cache: false })
  await chain.run(providers, { cache: false })
  await chain.run(providers, { cache: false })
  assert.equal(calls, 2)
  assert.equal(chain.snapshot().providers.unstable.circuit, 'open')
  now += 101
  await chain.run(providers, { cache: false })
  assert.equal(calls, 3)
})

test('caches successful values and avoids duplicate provider calls', async () => {
  let calls = 0
  const chain = createProviderChain({ name: 'cache', cacheTtlMs: 1000, validate: Boolean })
  const providers = [{ name: 'source', run: async () => { calls += 1; return 'value' } }]
  assert.equal((await chain.run(providers, { cacheKey: 'q' })).value, 'value')
  assert.equal((await chain.run(providers, { cacheKey: 'q' })).cached, true)
  assert.equal(calls, 1)
  assert.equal(chain.snapshot().cache.hits, 1)
})
