#!/usr/bin/env node
'use strict'

const http = require('http')
const https = require('https')

function positiveInt(value, fallback, max = 1_000_000) {
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback
  return Math.min(max, Math.floor(parsed))
}

const target = new URL(process.env.LOAD_URL || process.argv[2] || 'http://127.0.0.1:4000/api/status')
const total = positiveInt(process.env.LOAD_TOTAL || process.argv[3], 1000)
const concurrency = positiveInt(process.env.LOAD_CONCURRENCY || process.argv[4], 50, total)
const timeoutMs = positiveInt(process.env.LOAD_TIMEOUT_MS, 15_000)
const client = target.protocol === 'https:' ? https : http
const agent = new client.Agent({ keepAlive: true, maxSockets: concurrency, maxFreeSockets: concurrency })

const latencies = []
const statuses = new Map()
const errorTypes = new Map()
let cursor = 0
let completed = 0
let errors = 0
const startedAt = process.hrtime.bigint()

function percentile(values, p) {
  if (!values.length) return 0
  const index = Math.min(values.length - 1, Math.max(0, Math.ceil((p / 100) * values.length) - 1))
  return values[index]
}

function oneRequest() {
  return new Promise((resolve) => {
    const start = process.hrtime.bigint()
    const req = client.request(target, {
      method: 'GET',
      agent,
      headers: { Accept: 'application/json', 'User-Agent': 'melodia-load-burst/1.0' }
    }, (res) => {
      res.resume()
      res.once('end', () => {
        const elapsed = Number(process.hrtime.bigint() - start) / 1e6
        latencies.push(elapsed)
        statuses.set(res.statusCode, Number(statuses.get(res.statusCode) || 0) + 1)
        resolve()
      })
    })
    req.setTimeout(timeoutMs, () => req.destroy(new Error('client timeout')))
    req.once('error', (error) => {
      const elapsed = Number(process.hrtime.bigint() - start) / 1e6
      latencies.push(elapsed)
      const errorType = error && (error.code || error.name) ? (error.code || error.name) : 'unknown'
      errorTypes.set(errorType, Number(errorTypes.get(errorType) || 0) + 1)
      errors += 1
      resolve()
    })
    req.end()
  })
}

async function worker() {
  while (true) {
    const index = cursor
    cursor += 1
    if (index >= total) return
    await oneRequest()
    completed += 1
  }
}

async function main() {
  await Promise.all(Array.from({ length: concurrency }, worker))
  agent.destroy()
  latencies.sort((a, b) => a - b)
  const seconds = Number(process.hrtime.bigint() - startedAt) / 1e9
  const summary = {
    url: target.toString(),
    requested: total,
    completed,
    concurrency,
    seconds: Number(seconds.toFixed(3)),
    requestsPerSecond: Number((completed / Math.max(seconds, 0.001)).toFixed(2)),
    latencyMs: {
      p50: Number(percentile(latencies, 50).toFixed(2)),
      p95: Number(percentile(latencies, 95).toFixed(2)),
      p99: Number(percentile(latencies, 99).toFixed(2)),
      max: Number((latencies[latencies.length - 1] || 0).toFixed(2))
    },
    statuses: Object.fromEntries([...statuses.entries()].sort((a, b) => a[0] - b[0])),
    errors,
    errorTypes: Object.fromEntries([...errorTypes.entries()].sort((a, b) => a[0].localeCompare(b[0])))
  }
  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`)
  if (errors > 0) process.exitCode = 1
}

main().catch((error) => {
  process.stderr.write(`${error && error.stack ? error.stack : error}\n`)
  process.exitCode = 1
})
