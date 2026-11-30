'use strict'

const chains = new Map()

function timeoutError(provider, timeoutMs) {
  const error = new Error(`Provider ${provider} timed out after ${timeoutMs}ms`)
  error.code = 'PROVIDER_TIMEOUT'
  return error
}

function withTimeout(run, timeoutMs, provider, parentSignal) {
  const controller = new AbortController()
  const onAbort = () => controller.abort(parentSignal.reason)
  if (parentSignal?.aborted) throw parentSignal.reason
  parentSignal?.addEventListener('abort', onAbort, { once: true })
  let timer
  let rejectAbort
  const aborted = new Promise((_, reject) => { rejectAbort = reject })
  const onProviderAbort = () => rejectAbort(controller.signal.reason)
  controller.signal.addEventListener('abort', onProviderAbort, { once: true })
  timer = setTimeout(() => controller.abort(timeoutError(provider, timeoutMs)), timeoutMs)
  return Promise.race([
    Promise.resolve().then(() => run({ signal: controller.signal })),
    aborted
  ]).finally(() => {
    clearTimeout(timer)
    parentSignal?.removeEventListener('abort', onAbort)
    controller.signal.removeEventListener('abort', onProviderAbort)
  })
}

function redactSecrets(text) {
  return String(text || 'Provider failed')
    .replace(/([?&](?:key|apikey|api_key|token|access_token|secret)=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, '$1[REDACTED]')
}

function safeError(error, provider) {
  return {
    provider,
    code: String(error?.code || 'PROVIDER_FAILED'),
    message: redactSecrets(error?.message).slice(0, 180)
  }
}

function createProviderChain(options = {}) {
  const name = String(options.name || 'provider-chain')
  const validate = typeof options.validate === 'function' ? options.validate : value => value != null
  const normalize = typeof options.normalize === 'function' ? options.normalize : value => value
  const timeoutMs = Math.max(1, Number(options.timeoutMs) || 8_000)
  const cacheTtlMs = Math.max(0, Number(options.cacheTtlMs) || 0)
  const cacheMax = Math.max(1, Number(options.cacheMax) || 200)
  const failureThreshold = Math.max(1, Number(options.failureThreshold) || 3)
  const cooldownMs = Math.max(1, Number(options.cooldownMs) || 30_000)
  const now = typeof options.now === 'function' ? options.now : Date.now
  const logger = options.logger || console
  const cache = new Map()
  const inFlight = new Map()
  const providerStats = new Map()
  const totals = { runs: 0, successes: 0, failures: 0, fallbacks: 0, cacheHits: 0 }

  function statsFor(provider) {
    if (!providerStats.has(provider)) providerStats.set(provider, {
      calls: 0, successes: 0, failures: 0, timeouts: 0, invalid: 0,
      consecutiveFailures: 0, openedAt: 0, latencyMs: 0
    })
    return providerStats.get(provider)
  }

  function circuitState(stats, time) {
    if (!stats.openedAt) return 'closed'
    return time - stats.openedAt >= cooldownMs ? 'half-open' : 'open'
  }

  function readCache(key) {
    if (!key || !cache.has(key)) return null
    const entry = cache.get(key)
    if (entry.expiresAt <= now()) {
      cache.delete(key)
      return null
    }
    cache.delete(key)
    cache.set(key, entry)
    totals.cacheHits += 1
    return entry
  }

  function writeCache(key, value, provider, ttl) {
    if (!key || ttl <= 0) return
    cache.delete(key)
    cache.set(key, { value, provider, expiresAt: now() + ttl })
    while (cache.size > cacheMax) cache.delete(cache.keys().next().value)
  }

  async function execute(providers, runOptions) {
    totals.runs += 1
    const errors = []
    for (let index = 0; index < providers.length; index += 1) {
      const provider = providers[index]
      if (!provider || typeof provider.run !== 'function') continue
      const providerName = String(provider.name || `provider-${index + 1}`)
      const stats = statsFor(providerName)
      const time = now()
      if (circuitState(stats, time) === 'open') {
        errors.push({ provider: providerName, code: 'CIRCUIT_OPEN', message: 'Provider temporarily disabled' })
        continue
      }
      const startedAt = now()
      stats.calls += 1
      try {
        const raw = await withTimeout(provider.run, Number(provider.timeoutMs) || timeoutMs, providerName, runOptions.signal)
        const value = await normalize(raw, providerName)
        if (!await validate(value, providerName)) {
          const error = new Error('Provider returned an invalid or empty response')
          error.code = 'PROVIDER_INVALID'
          throw error
        }
        stats.successes += 1
        stats.consecutiveFailures = 0
        stats.openedAt = 0
        stats.latencyMs += Math.max(0, now() - startedAt)
        totals.successes += 1
        if (index > 0 || errors.length > 0) totals.fallbacks += 1
        writeCache(runOptions.cacheKey, value, providerName, runOptions.cache === false ? 0 : cacheTtlMs)
        return { value, provider: providerName, cached: false, errors }
      } catch (error) {
        if (runOptions.signal?.aborted) throw runOptions.signal.reason
        stats.failures += 1
        stats.latencyMs += Math.max(0, now() - startedAt)
        if (error?.code === 'PROVIDER_TIMEOUT') stats.timeouts += 1
        if (error?.code === 'PROVIDER_INVALID') stats.invalid += 1
        if (error?.code !== 'PROVIDER_INVALID' && error?.code !== 'PROVIDER_BUSY') {
          stats.consecutiveFailures += 1
          if (stats.consecutiveFailures >= failureThreshold) stats.openedAt = now()
        }
        const clean = safeError(error, providerName)
        errors.push(clean)
        if (typeof logger.warn === 'function') logger.warn({ event: 'provider_failed', chain: name, provider: providerName, code: clean.code })
      }
    }
    totals.failures += 1
    return { value: null, provider: null, cached: false, errors }
  }

  async function run(providers, runOptions = {}) {
    if (runOptions.signal?.aborted) throw runOptions.signal.reason
    const list = Array.isArray(providers) ? providers : []
    const key = runOptions.cacheKey == null ? '' : String(runOptions.cacheKey)
    if (runOptions.cache !== false) {
      const hit = readCache(key)
      if (hit) return { value: hit.value, provider: hit.provider, cached: true, errors: [] }
      if (!runOptions.signal && key && inFlight.has(key)) return inFlight.get(key)
    }
    const pending = execute(list, { ...runOptions, cacheKey: key })
    if (!runOptions.signal && key && runOptions.cache !== false) inFlight.set(key, pending)
    try { return await pending } finally { if (inFlight.get(key) === pending) inFlight.delete(key) }
  }

  function snapshot() {
    const providers = {}
    for (const [provider, stats] of providerStats) providers[provider] = {
      calls: stats.calls,
      successes: stats.successes,
      failures: stats.failures,
      timeouts: stats.timeouts,
      invalid: stats.invalid,
      averageLatencyMs: stats.calls ? Math.round(stats.latencyMs / stats.calls) : 0,
      circuit: circuitState(stats, now())
    }
    return { name, totals: { ...totals }, cache: { entries: cache.size, hits: totals.cacheHits }, providers }
  }

  const chain = { run, snapshot }
  chains.set(name, chain)
  return chain
}

function getProviderStats() {
  return Array.from(chains.values(), chain => chain.snapshot())
}

module.exports = { createProviderChain, getProviderStats }
