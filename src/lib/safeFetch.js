'use strict'

const rawFetch = require('node-fetch')
const http = require('http')
const https = require('https')

function positiveNumber(value, fallback, min = 1, max = Number.MAX_SAFE_INTEGER) {
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback
  return Math.min(max, Math.max(min, Math.floor(parsed)))
}

const DEFAULT_TIMEOUT_MS = positiveNumber(process.env.HTTP_TIMEOUT_MS, 15_000, 100, 10 * 60_000)
const DEFAULT_MAX_BYTES = positiveNumber(process.env.HTTP_MAX_MB, 20, 1, 1024) * 1024 * 1024
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])
let sharedAgents = null

function agents() {
  if (sharedAgents) return sharedAgents
  const lookup = typeof global.createSafeLookup === 'function' ? global.createSafeLookup() : undefined
  const common = { keepAlive: true, maxSockets: 64, maxFreeSockets: 16 }
  if (lookup) common.lookup = lookup
  sharedAgents = {
    http: new http.Agent(common),
    https: new https.Agent(common)
  }
  return sharedAgents
}

async function safeUrl(rawUrl) {
  if (typeof global.assertSafeUrl === 'function') return await global.assertSafeUrl(rawUrl)
  const parsed = new URL(String(rawUrl || ''))
  if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.username || parsed.password) {
    throw new Error('URL no permitida')
  }
  const host = parsed.hostname.toLowerCase()
  if (host === 'localhost' || host.endsWith('.localhost')) throw new Error('Host no permitido')
  return parsed.toString()
}

function stripCrossOriginSecrets(headers, previousUrl, nextUrl) {
  if (!headers || previousUrl.origin === nextUrl.origin) return headers
  const copy = new rawFetch.Headers(headers)
  for (const key of ['authorization', 'proxy-authorization', 'cookie', 'cookie2', 'host', 'x-api-key', 'x-auth-token']) {
    copy.delete(key)
  }
  return copy
}

async function safeFetch(url, options = {}) {
  const timeoutMs = positiveNumber(options.timeout, DEFAULT_TIMEOUT_MS, 100, 10 * 60_000)
  const maxBytes = positiveNumber(options.size, DEFAULT_MAX_BYTES, 1024, 1024 * 1024 * 1024)
  const externalSignal = options.signal || null
  const controller = new AbortController()

  let cleaned = false
  const cleanup = () => {
    if (cleaned) return
    cleaned = true
    clearTimeout(timer)
    if (externalSignal && onExternalAbort) {
      externalSignal.removeEventListener('abort', onExternalAbort)
    }
  }
  const onExternalAbort = externalSignal
    ? () => controller.abort(externalSignal.reason || new Error('Operation aborted'))
    : null

  if (externalSignal) {
    if (externalSignal.aborted) controller.abort(externalSignal.reason)
    else externalSignal.addEventListener('abort', onExternalAbort, { once: true })
  }

  const timer = setTimeout(() => {
    const error = new Error(`HTTP request timed out after ${timeoutMs}ms`)
    error.code = 'HTTP_TIMEOUT'
    controller.abort(error)
  }, timeoutMs)
  if (typeof timer.unref === 'function') timer.unref()

  const requestOptions = {
    ...options,
    signal: controller.signal,
    size: maxBytes,
    redirect: 'manual'
  }
  delete requestOptions.timeout
  delete requestOptions.follow

  const maxRedirects = positiveNumber(options.follow, 5, 1, 20)
  const configuredAgent = options.agent
  let currentUrl
  try {
    currentUrl = new URL(await safeUrl(url))
    for (let redirects = 0; ; redirects += 1) {
      const pair = agents()
      requestOptions.agent = configuredAgent || (currentUrl.protocol === 'http:' ? pair.http : pair.https)
      const response = await rawFetch(currentUrl.toString(), requestOptions)
      const location = response.headers && response.headers.get('location')
      if (!REDIRECT_STATUSES.has(response.status) || !location) {
        if (response.body && typeof response.body.once === 'function') {
          response.body.once('end', cleanup)
          response.body.once('close', cleanup)
          response.body.once('error', cleanup)
        } else {
          cleanup()
        }
        return response
      }

      if (redirects >= maxRedirects) {
        if (response.body && typeof response.body.destroy === 'function') response.body.destroy()
        throw new Error(`Too many redirects (max ${maxRedirects})`)
      }

      const nextUrl = new URL(location, currentUrl)
      const checkedUrl = new URL(await safeUrl(nextUrl.toString()))
      requestOptions.headers = stripCrossOriginSecrets(requestOptions.headers, currentUrl, checkedUrl)

      const method = String(requestOptions.method || 'GET').toUpperCase()
      if ((response.status === 303 && method !== 'HEAD') || ((response.status === 301 || response.status === 302) && method === 'POST')) {
        requestOptions.method = 'GET'
        delete requestOptions.body
        const headers = new rawFetch.Headers(requestOptions.headers)
        for (const key of ['content-length', 'content-type', 'content-encoding', 'transfer-encoding']) headers.delete(key)
        requestOptions.headers = headers
      }
      if (response.body && typeof response.body.destroy === 'function') response.body.destroy()
      currentUrl = checkedUrl
    }
  } catch (error) {
    cleanup()
    throw error
  }
}

module.exports = safeFetch
module.exports.default = safeFetch
