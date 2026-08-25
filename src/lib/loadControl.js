'use strict'

const crypto = require('crypto')
const { intOption } = require('./bulkhead')

function envInt(name, fallback, min = 0, max = Number.MAX_SAFE_INTEGER) {
  return intOption(process.env[name], fallback, min, max)
}

function pathOf(req) {
  const value = String((req && (req.path || req.url)) || '/')
  return value.split('?')[0]
}

function classifyRequest(req) {
  const path = pathOf(req)
  const raw = req && req.query && String(req.query.raw || '') === '1'

  if (path === '/api/status') return 'light'
  if (path.startsWith('/ai/')) return 'ai'

  if (
    path.startsWith('/imagecreator/') ||
    path === '/tools/ssweb' ||
    path === '/tools/ocr' ||
    path === '/tools/text-to-speech' ||
    path === '/tools/saveweb2zip' ||
    path === '/tools/emojimix' ||
    path === '/orderkuota/createpayment'
  ) return 'heavy'

  if (path === '/anime/download' || (path.startsWith('/random/') && path !== '/random/fact')) {
    return 'download'
  }

  if (path.startsWith('/download/')) {
    if (raw || path === '/download/spotify-direct' || path === '/download/spotify-preview') {
      return 'stream'
    }
    return 'download'
  }

  return 'standard'
}

function defaultConfig() {
  const queueWait = envInt('API_QUEUE_TIMEOUT_MS', 4000, 100, 60_000)
  return {
    maxActive: envInt('API_MAX_INFLIGHT', 64, 1, 10_000),
    maxQueue: envInt('API_MAX_QUEUE', 128, 0, 50_000),
    retryAfterMs: envInt('API_RETRY_AFTER_MS', 1000, 100, 60_000),
    groups: {
      light: {
        maxActive: envInt('API_LIGHT_MAX_INFLIGHT', 32, 1, 10_000),
        maxQueue: envInt('API_LIGHT_MAX_QUEUE', 64, 0, 50_000),
        queueTimeoutMs: envInt('API_LIGHT_QUEUE_TIMEOUT_MS', Math.min(queueWait, 1500), 100, 60_000),
        requestTimeoutMs: envInt('API_LIGHT_TIMEOUT_MS', 15_000, 1000, 30 * 60_000)
      },
      standard: {
        maxActive: envInt('API_STANDARD_MAX_INFLIGHT', 48, 1, 10_000),
        maxQueue: envInt('API_STANDARD_MAX_QUEUE', 96, 0, 50_000),
        queueTimeoutMs: envInt('API_STANDARD_QUEUE_TIMEOUT_MS', queueWait, 100, 60_000),
        requestTimeoutMs: envInt('API_STANDARD_TIMEOUT_MS', 30_000, 1000, 30 * 60_000)
      },
      ai: {
        maxActive: envInt('API_AI_MAX_INFLIGHT', 12, 1, 10_000),
        maxQueue: envInt('API_AI_MAX_QUEUE', 24, 0, 50_000),
        queueTimeoutMs: envInt('API_AI_QUEUE_TIMEOUT_MS', queueWait, 100, 60_000),
        requestTimeoutMs: envInt('API_AI_TIMEOUT_MS', 75_000, 1000, 30 * 60_000)
      },
      download: {
        maxActive: envInt('API_DOWNLOAD_MAX_INFLIGHT', 16, 1, 10_000),
        maxQueue: envInt('API_DOWNLOAD_MAX_QUEUE', 32, 0, 50_000),
        queueTimeoutMs: envInt('API_DOWNLOAD_QUEUE_TIMEOUT_MS', queueWait, 100, 60_000),
        requestTimeoutMs: envInt('API_DOWNLOAD_TIMEOUT_MS', 120_000, 1000, 30 * 60_000)
      },
      stream: {
        maxActive: envInt('API_STREAM_MAX_INFLIGHT', 16, 1, 10_000),
        maxQueue: envInt('API_STREAM_MAX_QUEUE', 24, 0, 50_000),
        queueTimeoutMs: envInt('API_STREAM_QUEUE_TIMEOUT_MS', queueWait, 100, 60_000),
        requestTimeoutMs: envInt('API_STREAM_TIMEOUT_MS', 10 * 60_000, 1000, 30 * 60_000)
      },
      heavy: {
        maxActive: envInt('API_HEAVY_MAX_INFLIGHT', 2, 1, 10_000),
        maxQueue: envInt('API_HEAVY_MAX_QUEUE', 6, 0, 50_000),
        queueTimeoutMs: envInt('API_HEAVY_QUEUE_TIMEOUT_MS', queueWait, 100, 60_000),
        requestTimeoutMs: envInt('API_HEAVY_TIMEOUT_MS', 120_000, 1000, 30 * 60_000)
      }
    }
  }
}

function normalizeConfig(input = {}) {
  const defaults = defaultConfig()
  const groups = {}
  const incomingGroups = input.groups && typeof input.groups === 'object' ? input.groups : {}

  for (const [name, base] of Object.entries(defaults.groups)) {
    const incoming = incomingGroups[name] || {}
    groups[name] = {
      maxActive: intOption(incoming.maxActive, base.maxActive, 1),
      maxQueue: intOption(incoming.maxQueue, base.maxQueue, 0),
      queueTimeoutMs: intOption(incoming.queueTimeoutMs, base.queueTimeoutMs, 1),
      requestTimeoutMs: intOption(incoming.requestTimeoutMs, base.requestTimeoutMs, 1)
    }
  }

  return {
    maxActive: intOption(input.maxActive, defaults.maxActive, 1),
    maxQueue: intOption(input.maxQueue, defaults.maxQueue, 0),
    retryAfterMs: intOption(input.retryAfterMs, defaults.retryAfterMs, 1),
    groups
  }
}

function safeRequestId(req) {
  const supplied = req && req.headers ? String(req.headers['x-request-id'] || '').trim() : ''
  if (/^[A-Za-z0-9._:-]{1,80}$/.test(supplied)) return supplied
  return crypto.randomUUID()
}

class LoadController {
  constructor(options = {}) {
    this.config = normalizeConfig(options)
    this.classify = typeof options.classify === 'function' ? options.classify : classifyRequest
    this.active = 0
    this.queue = []
    this.accepting = true
    this.groupState = {}
    for (const name of Object.keys(this.config.groups)) {
      this.groupState[name] = { active: 0, queued: 0 }
    }
    this.totals = {
      admitted: 0,
      completed: 0,
      rejected: 0,
      queueTimedOut: 0,
      requestTimedOut: 0,
      aborted: 0
    }
  }

  _group(name) {
    return this.config.groups[name] ? name : 'standard'
  }

  _canAdmit(group) {
    return this.accepting &&
      this.active < this.config.maxActive &&
      this.groupState[group].active < this.config.groups[group].maxActive
  }

  _retrySeconds() {
    return Math.max(1, Math.ceil(this.config.retryAfterMs / 1000))
  }

  _payload(entry, error, code = 'API_OVERLOADED') {
    return {
      status: false,
      code: 503,
      error,
      reason: code,
      requestId: entry.requestId,
      retryAfterMs: this.config.retryAfterMs
    }
  }

  _respondBusy(entry, message, code) {
    if (!entry || entry.settled) return
    entry.settled = true
    this._cleanupQueued(entry)
    this.totals.rejected += 1

    const { res } = entry
    if (!res || res.headersSent || res.writableEnded || res.destroyed) {
      try { if (res && !res.destroyed) res.destroy() } catch {}
      return
    }
    res.setHeader('Retry-After', String(this._retrySeconds()))
    res.setHeader('Cache-Control', 'no-store')
    return res.status(503).json(this._payload(entry, message, code))
  }

  _removeQueued(entry) {
    const index = this.queue.indexOf(entry)
    if (index >= 0) this.queue.splice(index, 1)
  }

  _cleanupQueued(entry) {
    if (!entry) return
    if (entry.queueTimer) clearTimeout(entry.queueTimer)
    entry.queueTimer = null
    if (entry.req && entry.onQueuedAbort) entry.req.removeListener('aborted', entry.onQueuedAbort)
    if (entry.res && entry.onQueuedClose) entry.res.removeListener('close', entry.onQueuedClose)
    entry.onQueuedAbort = null
    entry.onQueuedClose = null
    if (entry.countedQueued) {
      entry.countedQueued = false
      this.groupState[entry.group].queued = Math.max(0, this.groupState[entry.group].queued - 1)
    }
  }

  _cancelQueued(entry) {
    if (!entry || entry.settled) return
    entry.settled = true
    this._removeQueued(entry)
    this._cleanupQueued(entry)
    this.totals.aborted += 1
  }

  _admit(entry) {
    if (!entry || entry.settled || !this._canAdmit(entry.group)) return false
    this._cleanupQueued(entry)
    entry.settled = true
    entry.admitted = true

    const { req, res, next, group, requestId } = entry
    const groupConfig = this.config.groups[group]
    const abortController = new AbortController()
    const queueMs = Math.max(0, Date.now() - entry.enqueuedAt)

    this.active += 1
    this.groupState[group].active += 1
    this.totals.admitted += 1

    req.requestId = requestId
    req.abortSignal = abortController.signal
    req.deadlineAt = Date.now() + groupConfig.requestTimeoutMs
    req.loadClass = group
    res.setHeader('X-Request-Id', requestId)
    res.setHeader('X-Melodia-Load-Class', group)
    if (queueMs > 0) res.setHeader('X-Melodia-Queue-Ms', String(queueMs))

    let released = false
    const release = (reason) => {
      if (released) return
      released = true
      if (entry.requestTimer) clearTimeout(entry.requestTimer)
      entry.requestTimer = null
      res.removeListener('finish', onFinish)
      res.removeListener('close', onClose)
      req.removeListener('aborted', onAbort)

      if (!abortController.signal.aborted) {
        try { abortController.abort(reason instanceof Error ? reason : undefined) } catch {}
      }

      this.active = Math.max(0, this.active - 1)
      this.groupState[group].active = Math.max(0, this.groupState[group].active - 1)
      this.totals.completed += 1
      this._drain()
    }

    const onFinish = () => release()
    const onClose = () => release(new Error('Client connection closed'))
    const onAbort = () => {
      this.totals.aborted += 1
      release(new Error('Client aborted request'))
    }

    res.once('finish', onFinish)
    res.once('close', onClose)
    req.once('aborted', onAbort)

    entry.requestTimer = setTimeout(() => {
      if (released) return
      this.totals.requestTimedOut += 1
      const timeoutError = new Error(`Request deadline exceeded (${groupConfig.requestTimeoutMs}ms)`)
      timeoutError.code = 'REQUEST_TIMEOUT'
      try { abortController.abort(timeoutError) } catch {}

      if (!res.headersSent && !res.writableEnded && !res.destroyed) {
        res.setHeader('Connection', 'close')
        res.status(504).json({
          status: false,
          code: 504,
          error: 'Gateway Timeout',
          reason: 'REQUEST_TIMEOUT',
          requestId
        })
      } else {
        try { res.destroy(timeoutError) } catch {}
      }
    }, groupConfig.requestTimeoutMs)
    if (typeof entry.requestTimer.unref === 'function') entry.requestTimer.unref()

    try {
      next()
    } catch (error) {
      release(error)
      throw error
    }
    return true
  }

  _drain() {
    if (!this.accepting || this.queue.length === 0) return

    let progressed = true
    while (progressed && this.active < this.config.maxActive && this.queue.length > 0) {
      progressed = false
      for (let i = 0; i < this.queue.length; i += 1) {
        const entry = this.queue[i]
        if (!entry || entry.settled) {
          this.queue.splice(i, 1)
          i -= 1
          continue
        }
        if (!this._canAdmit(entry.group)) continue
        this.queue.splice(i, 1)
        this._admit(entry)
        progressed = true
        break
      }
    }
  }

  middleware() {
    return (req, res, next) => {
      const group = this._group(this.classify(req))
      const groupConfig = this.config.groups[group]
      const entry = {
        req,
        res,
        next,
        group,
        requestId: safeRequestId(req),
        enqueuedAt: Date.now(),
        settled: false,
        admitted: false,
        countedQueued: false,
        queueTimer: null,
        requestTimer: null,
        onQueuedAbort: null,
        onQueuedClose: null
      }

      res.setHeader('X-Request-Id', entry.requestId)

      if (!this.accepting) {
        return this._respondBusy(entry, 'API en proceso de reinicio', 'API_DRAINING')
      }
      if (this._canAdmit(group)) return this._admit(entry)

      if (this.queue.length >= this.config.maxQueue || this.groupState[group].queued >= groupConfig.maxQueue) {
        return this._respondBusy(entry, 'API temporalmente ocupada; intenta nuevamente', 'API_OVERLOADED')
      }

      entry.countedQueued = true
      this.groupState[group].queued += 1
      this.queue.push(entry)

      entry.onQueuedAbort = () => this._cancelQueued(entry)
      entry.onQueuedClose = () => {
        if (!entry.admitted) this._cancelQueued(entry)
      }
      req.once('aborted', entry.onQueuedAbort)
      res.once('close', entry.onQueuedClose)

      entry.queueTimer = setTimeout(() => {
        if (entry.settled) return
        this._removeQueued(entry)
        this.totals.queueTimedOut += 1
        this._respondBusy(entry, 'La cola de la API alcanzo su tiempo limite', 'API_QUEUE_TIMEOUT')
      }, groupConfig.queueTimeoutMs)
      if (typeof entry.queueTimer.unref === 'function') entry.queueTimer.unref()
    }
  }

  stopAccepting() {
    if (!this.accepting) return
    this.accepting = false
    const queued = this.queue.splice(0)
    for (const entry of queued) {
      this._respondBusy(entry, 'API en proceso de reinicio', 'API_DRAINING')
    }
  }

  isReady() {
    const queueReady = this.config.maxQueue === 0
      ? this.queue.length === 0
      : this.queue.length < this.config.maxQueue
    return this.accepting && this.active < this.config.maxActive && queueReady
  }

  snapshot() {
    const groups = {}
    for (const [name, config] of Object.entries(this.config.groups)) {
      groups[name] = {
        active: this.groupState[name].active,
        queued: this.groupState[name].queued,
        maxActive: config.maxActive,
        maxQueue: config.maxQueue
      }
    }
    return {
      accepting: this.accepting,
      ready: this.isReady(),
      active: this.active,
      queued: this.queue.length,
      maxActive: this.config.maxActive,
      maxQueue: this.config.maxQueue,
      groups,
      totals: { ...this.totals }
    }
  }
}

function createLoadController(options = {}) {
  return new LoadController(options)
}

module.exports = {
  LoadController,
  classifyRequest,
  createLoadController,
  defaultConfig,
  normalizeConfig
}
