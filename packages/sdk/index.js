export class MelodiaError extends Error {
  constructor(message, { status, code, requestId, reason, hint, retryable, param, retryAfterSeconds } = {}) {
    super(message)
    this.name = 'MelodiaError'
    this.status = status
    this.code = code
    this.requestId = requestId
    this.reason = reason
    this.hint = hint
    this.retryable = retryable
    this.param = param
    this.retryAfterSeconds = retryAfterSeconds
  }
}

export class MelodiaClient {
  #apiKey
  constructor({ apiKey, baseUrl = 'https://api.melodiaauris.qzz.io', timeoutMs = 30_000, fetch: fetcher = globalThis.fetch }) {
    this.#apiKey = apiKey
    this.baseUrl = new URL(baseUrl)
    this.timeoutMs = timeoutMs
    this.fetch = fetcher
  }
  async request(path, { query = {}, body, method = 'GET', signal, idempotencyKey } = {}) {
    if (!/^\/v1\//.test(path)) throw new TypeError('Expected a /v1/ API path')
    const url = new URL(path, this.baseUrl)
    if (url.origin !== this.baseUrl.origin) throw new TypeError('Untrusted API origin')
    for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== null) url.searchParams.set(key, String(value))
    const headers = { Accept: 'application/json, application/octet-stream, image/*, audio/*', Authorization: `Bearer ${this.#apiKey}` }
    const multipart = typeof FormData !== 'undefined' && body instanceof FormData
    if (body !== undefined && !multipart) headers['Content-Type'] = 'application/json'
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey
    const deadline = AbortSignal.timeout(this.timeoutMs)
    const response = await this.fetch(url, { method, headers, body: body === undefined ? undefined : multipart ? body : JSON.stringify(body),
      redirect: 'error', signal: signal ? AbortSignal.any([signal, deadline]) : deadline })
    if (!response.headers.get('content-type')?.includes('json')) {
      if (!response.ok) throw new MelodiaError('MelodiaAPI request failed', { status: response.status, code: `HTTP_${response.status}`, requestId: response.headers.get('x-request-id') })
      return { success: true, data: await response.arrayBuffer(), meta: {
        requestId: response.headers.get('x-request-id'), creditsUsed: Number(response.headers.get('x-credits-used') || 0)
      } }
    }
    const json = await response.json()
    if (!response.ok || !json.success) throw new MelodiaError(json.error?.message || 'MelodiaAPI request failed', {
      status: response.status, code: json.error?.code, requestId: json.meta?.requestId || response.headers.get('x-request-id'),
      reason: json.error?.reason, hint: json.error?.hint, retryable: json.error?.retryable, param: json.error?.param, retryAfterSeconds: json.error?.retryAfterSeconds
    })
    return json
  }
  async get(path, query, options = {}) { return (await this.request(path, { ...options, query })).data }
  async post(path, body, options = {}) { return (await this.request(path, { ...options, method: 'POST', body })).data }
  async catalog(options = {}) { return this.get('/v1/api/catalog', {}, options) }
  async createJob(kind, input, options = {}) { return (await this.request('/v1/jobs', { ...options, method: 'POST', body: { kind, input } })).data }
  async waitForJob(id, { signal, intervalMs = 1000, timeoutMs = 600_000 } = {}) {
    const deadline = AbortSignal.timeout(timeoutMs)
    const combined = signal ? AbortSignal.any([signal, deadline]) : deadline
    while (true) {
      const job = await this.get('/v1/jobs/' + encodeURIComponent(id), {}, { signal: combined })
      if (job.state === 'completed') return job
      if (['failed', 'canceled'].includes(job.state)) throw new MelodiaError(job.error || 'Job failed', { code: 'JOB_FAILED' })
      await new Promise((resolve, reject) => {
        const abort = () => { clearTimeout(timer); reject(combined.reason) }
        const timer = setTimeout(() => { combined.removeEventListener('abort', abort); resolve() }, intervalMs)
        combined.addEventListener('abort', abort, { once: true })
        if (combined.aborted) abort()
      })
    }
  }
  async download(signedUrl, { signal } = {}) {
    const url = new URL(signedUrl, this.baseUrl)
    if (url.origin !== this.baseUrl.origin || !url.searchParams.has('media_token')) throw new TypeError('Expected a signed MelodiaAPI file URL')
    const response = await this.fetch(url, { signal })
    if (!response.ok) throw new MelodiaError('File download failed', { status: response.status })
    return response
  }
}
