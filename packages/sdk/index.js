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
    if (url.origin !== this.baseUrl.origin || !url.pathname.startsWith('/v1/')) throw new TypeError('Untrusted API origin or path')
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
  async get(path, query, options = {}) { return (await this.request(path, { ...options, method: 'GET', body: undefined, query })).data }
  async post(path, body, options = {}) { return (await this.request(path, { ...options, method: 'POST', body })).data }
  async catalog(options = {}) { return this.get('/v1/api/catalog', {category:options.category}, options) }
  async categories(options = {}) { return this.get('/v1/api/categories', {}, options) }
  async status(options = {}) { return this.get('/v1/api/status', {}, options) }
  async requestHistory(options = {}) { return this.get('/v1/usage/requests', {projectId:options.projectId,limit:options.limit}, options) }
  async models(options = {}) { return this.get('/v1/ai/models', {}, options) }
  async chat(body, options = {}) { return this.post('/v1/ai/chat', body, options) }
  async embeddings(body, options = {}) { return this.post('/v1/ai/embeddings', body, options) }
  async translate(body, options = {}) { return this.post('/v1/tools/translate', body, options) }
  async detectLanguage(text, options = {}) { return this.post('/v1/tools/detect-language', {text}, options) }
  async languages(options = {}) { return this.get('/v1/tools/languages', {}, options) }
  async scrapeSource(id, options = {}) { return this.get('/v1/tools/scrape-source', {id}, options) }
  async #file(path, file, options = {}, query = {}) {
    if (!(file instanceof Blob)) throw new TypeError('Expected a File or Blob')
    if (file.size > 8*1024*1024) throw new RangeError('File exceeds 8 MiB')
    const form = new FormData()
    form.append('file', file, options.filename || file.name || 'input.bin')
    return (await this.request(path, {...options,query,method:'POST',body:form})).data
  }
  async transcribe(file, options = {}) { return this.#file('/v1/ai/transcribe',file,options,{model:options.model,language:options.language}) }
  async removeBackground(file, options = {}) { return this.#file('/v1/tools/remove-background',file,options) }
  async officePdf(file, options = {}) { return this.#file('/v1/tools/office-pdf',file,options) }
  async compressPdf(file, options = {}) { return this.#file('/v1/tools/pdf-compress',file,options,{level:options.level}) }
  async extractPdfText(file, options = {}) { return this.#file('/v1/tools/pdf-text',file,options) }
  async searchTracks(q, options = {}) { return this.get('/v1/search/local-tracks', { q, limit: options.limit }, options) }
  async searchArtists(q, options = {}) { return this.get('/v1/search/local-artists', { q, limit: options.limit }, options) }
  async searchAlbums(q, options = {}) { return this.get('/v1/search/local-albums', { q, limit: options.limit }, options) }
  async searchLocalAnime(q, options = {}) { return this.get('/v1/anime/local-search', { q, limit: options.limit }, options) }
  async searchLocalManga(q, options = {}) { return this.get('/v1/anime/local-manga', { q, limit: options.limit }, options) }
  async searchFilms(q, options = {}) { return this.get('/v1/search/local-films', { q, limit: options.limit }, options) }
  async searchSeries(q, options = {}) { return this.get('/v1/search/local-series', { q, limit: options.limit }, options) }
  async searchBooks(q, options = {}) { return this.get('/v1/search/local-books', { q, limit: options.limit }, options) }
  async getLocalEntity(kind, id, options = {}) { return this.get('/v1/search/local-entity', { kind, id }, options) }
  async searchCities(q, options = {}) { return this.get('/v1/search/local-cities', { q, limit: options.limit }, options) }
  async getCity(id, options = {}) { return this.get('/v1/search/local-city', { id }, options) }
  async searchCountries(q, options = {}) { return this.get('/v1/search/local-countries', { q, limit: options.limit }, options) }
  async getCountry(id, options = {}) { return this.get('/v1/search/local-country', { id }, options) }
  async searchOfflineAnime(q, options = {}) { return this.get('/v1/anime/offline-search', { q, limit: options.limit }, options) }
  async getOfflineAnime(id, options = {}) { return this.get('/v1/anime/offline-detail', { id }, options) }
  async searchWikidata(q, options = {}) { return this.get('/v1/search/wikidata', { q, limit: options.limit, lang: options.lang }, options) }
  async getWikidata(id, options = {}) { return this.get('/v1/search/wikidata-entity', { id, lang: options.lang }, options) }
  async searchScientificWorks(q, options = {}) { return this.get('/v1/search/scientific-works', { q, limit: options.limit }, options) }
  async getDOI(id, options = {}) { return this.get('/v1/search/doi', { id }, options) }
  async searchRadioStations(q, options = {}) { return this.get('/v1/search/radio-stations', { q, limit: options.limit }, options) }
  async searchRadioCountry(country, options = {}) { return this.get('/v1/search/radio-country', { country, limit: options.limit }, options) }
  async getRadioStation(id, options = {}) { return this.get('/v1/search/radio-station', { id }, options) }
  async uuid(options = {}) { return this.get('/v1/tools/uuid', {}, options) }
  async base64(text, options = {}) { return this.get('/v1/tools/base64', {text, mode:options.mode}, options) }
  async hash(text, options = {}) { return this.get('/v1/tools/hash', {text, algo:options.algo}, options) }
  async slugify(text, options = {}) { return this.get('/v1/tools/slugify', {text}, options) }
  async urlCodec(text, options = {}) { return this.get('/v1/tools/urlcodec', {text, mode:options.mode}, options) }
  async textStats(text, options = {}) { return this.get('/v1/tools/text-stats', {text}, options) }
  async formatJson(text, options = {}) { return this.get('/v1/tools/json-format', {text}, options) }
  async parseUrl(url, options = {}) { return this.get('/v1/tools/url-parse', {url}, options) }
  async randomToken(options = {}) { return this.get('/v1/tools/random-token', {}, options) }
  async colorContrast(foreground, background, options = {}) { return this.get('/v1/tools/color-contrast', {foreground, background}, options) }
  async qrCode(text, options = {}) { return this.get('/v1/tools/txt2qr', {text}, options) }
  async htmlMetadata(body, options = {}) { return this.post('/v1/tools/html-metadata', body, options) }
  async htmlLinks(body, options = {}) { return this.post('/v1/tools/html-links', body, options) }
  async htmlTables(body, options = {}) { return this.post('/v1/tools/html-tables', body, options) }
  async parseFeed(body, options = {}) { return this.post('/v1/tools/feed-parse', body, options) }
  async convertImage(file, options = {}) { return this.#file('/v1/tools/image-convert', file, options, {format:options.format, width:options.width, height:options.height}) }
  async convertAudio(file, options = {}) { return this.#file('/v1/tools/audio-convert', file, options, {format:options.format, start:options.start, duration:options.duration}) }
  async videoThumbnail(file, options = {}) { return this.#file('/v1/tools/video-thumbnail', file, options, {format:options.format, width:options.width, height:options.height, at:options.at}) }
  async imageInfo(file, options = {}) { return this.#file('/v1/tools/image-info', file, options) }
  async transformImage(file, options = {}) { return this.#file('/v1/tools/image-transform', file, options, {format:options.format, width:options.width, height:options.height, fit:options.fit, rotate:options.rotate, quality:options.quality, grayscale:options.grayscale}) }
  async audioMetadata(file, options = {}) { return this.#file('/v1/tools/audio-metadata', file, options) }
  async audioCover(file, options = {}) { return this.#file('/v1/tools/audio-cover', file, options) }
  async audioFingerprint(file, options = {}) { return this.#file('/v1/tools/audio-fingerprint', file, options) }
  async pdfInfo(file, options = {}) { return this.#file('/v1/tools/pdf-info-local', file, options) }
  async pdfText(file, options = {}) { return this.#file('/v1/tools/pdf-text-local', file, options, {pages:options.pages}) }
  async ocr(file, options = {}) { return this.#file('/v1/tools/ocr-file', file, options, {lang:options.lang}) }
  async textCard(body, options = {}) { return this.post('/v1/imagecreator/text-card', body, options) }
  async gradient(body, options = {}) { return this.post('/v1/imagecreator/gradient', body, options) }
  async colorPalette(body, options = {}) { return this.post('/v1/imagecreator/color-palette', body, options) }
  async textToSpeech(body, options = {}) { return this.post('/v1/tools/tts-local', body, options) }
  async voices(options = {}) { return this.get('/v1/tools/tts-voices', {}, options) }
  async brat(text, options = {}) { return this.get('/v1/imagecreator/brat', {text}, options) }
  async sticker(file, options = {}) { return this.#file('/v1/imagecreator/sticker',file,options,{fit:options.fit}) }
  async animatedBrat(text, options = {}) { return this.get('/v1/imagecreator/brat-animated', {text}, options) }
  async animatedSticker(file, options = {}) { return this.#file('/v1/imagecreator/sticker-animated',file,options,{fit:options.fit}) }
  async searchYouTube(q, options = {}) { return this.get('/v1/search/youtube', { q }, options) }
  async searchAnime(query, options = {}) { return this.get('/v1/anime/animedao/search', { query }, options) }
  async searchManga(q, options = {}) { return this.get('/v1/anime/manga', { q }, options) }
  async animeReaction(type, options = {}) { return this.get('/v1/anime/reaction', { type }, options) }
  async animeWaifu(options = {}) { return this.get('/v1/anime/waifu', {}, options) }
  async searchGifs(q, options = {}) { return this.get('/v1/search/tenor', { q }, options) }
  async searchBooru(q, options = {}) { return this.get('/v1/search/booru', { q, adult: options.adult ? '1' : undefined }, options) }
  async searchPokemon(q, options = {}) { return this.get('/v1/search/pokemon', { q }, options) }
  async searchItunesSongs(q, options = {}) { return this.get('/v1/search/itunes-songs', { q, country: options.country, limit: options.limit }, options) }
  async searchItunesAlbums(q, options = {}) { return this.get('/v1/search/itunes-albums', { q, country: options.country, limit: options.limit }, options) }
  async searchItunesArtists(q, options = {}) { return this.get('/v1/search/itunes-artists', { q, country: options.country, limit: options.limit }, options) }
  async lookupItunes(id, options = {}) { return this.get('/v1/search/itunes-lookup', { id, country: options.country }, options) }
  async searchLyrics(q, options = {}) { return this.get('/v1/search/lyrics-catalog', { q, limit: options.limit }, options) }
  async getLyrics(id, options = {}) { return this.get('/v1/search/lyrics-synced', { id }, options) }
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
    const response = await this.fetch(url, { signal, redirect: 'error' })
    if (!response.ok) throw new MelodiaError('File download failed', { status: response.status })
    return response
  }
}
