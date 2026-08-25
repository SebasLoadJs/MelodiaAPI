'use strict'

function intOption(value, fallback, min = 0, max = Number.MAX_SAFE_INTEGER) {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(max, Math.max(min, Math.floor(parsed)))
}

function abortError(reason) {
  const error = reason instanceof Error ? reason : new Error('Operation aborted')
  if (!error.name || error.name === 'Error') error.name = 'AbortError'
  if (!error.code) error.code = 'ABORT_ERR'
  return error
}

class BulkheadError extends Error {
  constructor(message, options = {}) {
    super(String(message || 'Resource temporarily busy'))
    this.name = 'BulkheadError'
    this.code = String(options.code || 'BULKHEAD_OVERLOADED')
    this.statusCode = 503
    this.retryAfterMs = intOption(options.retryAfterMs, 1000, 1)
    this.bulkhead = options.bulkhead ? String(options.bulkhead) : null
  }
}

class Bulkhead {
  constructor(options = {}) {
    this.name = String(options.name || 'default')
    this.concurrency = intOption(options.concurrency, 1, 1)
    this.maxQueue = intOption(options.maxQueue, this.concurrency * 2, 0)
    this.queueTimeoutMs = intOption(options.queueTimeoutMs, 5000, 1)
    this.retryAfterMs = intOption(options.retryAfterMs, 1000, 1)

    this.active = 0
    this.queue = []
    this.closed = false
    this.totals = {
      admitted: 0,
      completed: 0,
      rejected: 0,
      queueTimedOut: 0,
      aborted: 0
    }
  }

  _overloaded(message, code) {
    return new BulkheadError(message, {
      code,
      retryAfterMs: this.retryAfterMs,
      bulkhead: this.name
    })
  }

  _remove(entry) {
    const index = this.queue.indexOf(entry)
    if (index >= 0) this.queue.splice(index, 1)
  }

  _cleanupWait(entry) {
    if (entry.timer) clearTimeout(entry.timer)
    entry.timer = null
    if (entry.signal && entry.onAbort) {
      entry.signal.removeEventListener('abort', entry.onAbort)
    }
    entry.onAbort = null
  }

  _grant(entry) {
    if (!entry || entry.settled) return
    entry.settled = true
    this._cleanupWait(entry)
    this.active += 1
    this.totals.admitted += 1

    let released = false
    entry.resolve(() => {
      if (released) return
      released = true
      this.active = Math.max(0, this.active - 1)
      this.totals.completed += 1
      this._drain()
    })
  }

  _drain() {
    while (!this.closed && this.active < this.concurrency && this.queue.length > 0) {
      const entry = this.queue.shift()
      if (!entry || entry.settled) continue
      if (entry.signal && entry.signal.aborted) {
        entry.settled = true
        this._cleanupWait(entry)
        this.totals.aborted += 1
        entry.reject(abortError(entry.signal.reason))
        continue
      }
      this._grant(entry)
    }
  }

  acquire(options = {}) {
    const signal = options && options.signal ? options.signal : null

    if (signal && signal.aborted) {
      this.totals.aborted += 1
      return Promise.reject(abortError(signal.reason))
    }
    if (this.closed) {
      this.totals.rejected += 1
      return Promise.reject(this._overloaded(`${this.name} is shutting down`, 'BULKHEAD_CLOSED'))
    }

    return new Promise((resolve, reject) => {
      const entry = {
        resolve,
        reject,
        signal,
        timer: null,
        onAbort: null,
        settled: false,
        enqueuedAt: Date.now()
      }

      if (this.active < this.concurrency) {
        this._grant(entry)
        return
      }

      if (this.queue.length >= this.maxQueue) {
        entry.settled = true
        this.totals.rejected += 1
        reject(this._overloaded(`${this.name} capacity exhausted`, 'BULKHEAD_OVERLOADED'))
        return
      }

      entry.timer = setTimeout(() => {
        if (entry.settled) return
        entry.settled = true
        this._remove(entry)
        this._cleanupWait(entry)
        this.totals.queueTimedOut += 1
        reject(this._overloaded(`${this.name} queue timeout`, 'BULKHEAD_QUEUE_TIMEOUT'))
      }, this.queueTimeoutMs)
      if (typeof entry.timer.unref === 'function') entry.timer.unref()

      if (signal) {
        entry.onAbort = () => {
          if (entry.settled) return
          entry.settled = true
          this._remove(entry)
          this._cleanupWait(entry)
          this.totals.aborted += 1
          reject(abortError(signal.reason))
        }
        signal.addEventListener('abort', entry.onAbort, { once: true })
      }

      this.queue.push(entry)
    })
  }

  async run(fn, options = {}) {
    if (typeof fn !== 'function') throw new TypeError('Bulkhead.run requires a function')
    const release = await this.acquire(options)
    try {
      return await fn()
    } finally {
      release()
    }
  }

  stats() {
    return {
      name: this.name,
      active: this.active,
      queued: this.queue.length,
      concurrency: this.concurrency,
      maxQueue: this.maxQueue,
      closed: this.closed,
      totals: { ...this.totals }
    }
  }

  close(reason = 'Resource is shutting down') {
    if (this.closed) return
    this.closed = true
    const queued = this.queue.splice(0)
    for (const entry of queued) {
      if (!entry || entry.settled) continue
      entry.settled = true
      this._cleanupWait(entry)
      this.totals.rejected += 1
      entry.reject(this._overloaded(reason, 'BULKHEAD_CLOSED'))
    }
  }
}

module.exports = {
  Bulkhead,
  BulkheadError,
  abortError,
  intOption
}
