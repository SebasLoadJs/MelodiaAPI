const fs = require('fs')
const path = require('path')
const { execFile } = require('child_process')
const { Bulkhead, abortError } = require('./bulkhead')

const DEFAULT_ZOTIFY_BIN = path.resolve(__dirname, '../../.venv-zotify/bin/zotify')
const DEFAULT_ROOT_PATH = path.resolve(__dirname, '../../data/zotify-cache')
const DEFAULT_TMP_PATH = path.join(DEFAULT_ROOT_PATH, '.tmp')
const DEFAULT_TIMEOUT_MS = Number(process.env.ZOTIFY_TIMEOUT_MS || 10 * 60 * 1000)
const inflightDownloads = new Map()
const activeZotifyProcesses = new Set()
const SUPPORTS_PROCESS_GROUPS = process.platform !== 'win32'

function killProcessTree(child) {
  if (!child) return
  if (SUPPORTS_PROCESS_GROUPS && Number.isInteger(child.pid)) {
    try { process.kill(-child.pid, 'SIGKILL') } catch {}
  }
  try { child.kill('SIGKILL') } catch {}
}
const zotifyBulkhead = new Bulkhead({
  name: 'zotify',
  concurrency: Number(process.env.ZOTIFY_MAX_CONCURRENT || 1),
  maxQueue: Number(process.env.ZOTIFY_MAX_QUEUE || 4),
  queueTimeoutMs: Number(process.env.ZOTIFY_QUEUE_TIMEOUT_MS || 10_000),
  retryAfterMs: Number(process.env.ZOTIFY_RETRY_AFTER_MS || 3000)
})

function extractSpotifyTrackId(input) {
  const raw = String(input || '').trim()
  if (!raw) return null

  const uriMatch = raw.match(/^spotify:track:([A-Za-z0-9]+)$/i)
  if (uriMatch && uriMatch[1]) return uriMatch[1]

  try {
    const url = new URL(raw)
    const host = url.hostname.toLowerCase()
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') || (host !== 'spotify.com' && !host.endsWith('.spotify.com'))) {
      return null
    }
    const match = String(url.pathname || '').match(/^\/track\/([A-Za-z0-9]+)/i)
    return match && match[1] ? match[1] : null
  } catch {
    return null
  }
}

function resolveZotifyBin() {
  return String(process.env.ZOTIFY_BIN || DEFAULT_ZOTIFY_BIN).trim()
}

function resolveCredentialsPath() {
  const explicit = String(process.env.ZOTIFY_CREDENTIALS_PATH || '').trim()
  if (explicit) return explicit

  const home = String(process.env.HOME || '').trim()
  if (!home) return ''
  return path.join(home, '.config', 'zotify', 'credentials.json')
}

function resolveRootPath() {
  return String(process.env.ZOTIFY_ROOT_PATH || DEFAULT_ROOT_PATH).trim() || DEFAULT_ROOT_PATH
}

function ensureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true })
}

function execZotify(args, timeoutMs = DEFAULT_TIMEOUT_MS, options = {}) {
  return new Promise((resolve, reject) => {
    const child = execFile(resolveZotifyBin(), args, {
      timeout: timeoutMs,
      maxBuffer: 1024 * 1024 * 16,
      killSignal: 'SIGKILL',
      windowsHide: true,
      detached: SUPPORTS_PROCESS_GROUPS,
      signal: options.signal
    }, (error, stdout, stderr) => {
      activeZotifyProcesses.delete(child)
      if (error) {
        return reject(new Error(String(stderr || stdout || error.message || 'zotify failed').trim()))
      }
      return resolve(String(stdout || '').trim())
    })
    activeZotifyProcesses.add(child)
    child.once('exit', (code, exitSignal) => {
      if (exitSignal || (code !== null && code !== 0)) killProcessTree(child)
    })
    child.once('close', () => activeZotifyProcesses.delete(child))
  })
}

function waitForInflight(entry, signal) {
  if (signal && signal.aborted) return Promise.reject(abortError(signal.reason))

  entry.waiters += 1
  return new Promise((resolve, reject) => {
    let done = false
    const finish = (callback, value) => {
      if (done) return
      done = true
      if (signal) signal.removeEventListener('abort', onAbort)
      entry.waiters = Math.max(0, entry.waiters - 1)
      if (entry.waiters === 0 && !entry.settled && !entry.controller.signal.aborted) {
        entry.controller.abort(new Error('Spotify download has no active waiters'))
      }
      callback(value)
    }
    const onAbort = () => finish(reject, abortError(signal && signal.reason))
    if (signal) signal.addEventListener('abort', onAbort, { once: true })
    entry.promise.then(
      (value) => finish(resolve, value),
      (error) => finish(reject, error)
    )
  })
}

function detectExistingFile(rootPath, trackId) {
  const safeRoot = String(rootPath || '').trim()
  const safeId = String(trackId || '').trim()
  if (!safeRoot || !safeId || !fs.existsSync(safeRoot)) return null

  const entries = fs.readdirSync(safeRoot)
  const match = entries.find((entry) => entry.startsWith(`${safeId}.`))
  return match ? path.join(safeRoot, match) : null
}

function isSpotifyDirectConfigured() {
  if (process.env.SPOTIFY_DIRECT_ENABLED !== '1') return false
  const bin = resolveZotifyBin()
  const credentialsPath = resolveCredentialsPath()
  return !!(bin && credentialsPath && fs.existsSync(bin) && fs.existsSync(credentialsPath))
}

async function downloadSpotifyTrack(url, options = {}) {
  if (!isSpotifyDirectConfigured()) {
    const error = new Error('Spotify Direct deshabilitado o dependencia no configurada')
    error.statusCode = 503
    throw error
  }
  if (options.signal && options.signal.aborted) throw abortError(options.signal.reason)
  const trackId = extractSpotifyTrackId(url)
  if (!trackId) throw new Error('Solo se soportan URLs de track de Spotify para descarga directa.')

  const bin = resolveZotifyBin()
  if (!bin || !fs.existsSync(bin)) {
    throw new Error('Zotify no esta instalado o ZOTIFY_BIN es invalido.')
  }

  const credentialsPath = resolveCredentialsPath()
  if (!credentialsPath || !fs.existsSync(credentialsPath)) {
    throw new Error('No se encontro credentials.json. Configura ZOTIFY_CREDENTIALS_PATH.')
  }

  const rootPath = resolveRootPath()
  const tmpPath = path.join(rootPath, '.tmp')
  const format = String(options.format || process.env.ZOTIFY_DOWNLOAD_FORMAT || 'mp3').trim().toLowerCase() || 'mp3'
  ensureDir(rootPath)
  ensureDir(tmpPath)

  const cachedFile = detectExistingFile(rootPath, trackId)
  if (cachedFile) {
    return {
      filePath: cachedFile,
      trackId,
      format: path.extname(cachedFile).replace(/^\./, '') || format,
      fromCache: true
    }
  }

  const key = `${trackId}|${format}`
  const pending = inflightDownloads.get(key)
  if (pending) return await waitForInflight(pending, options.signal)

  const controller = new AbortController()
  const entry = { controller, promise: null, waiters: 0, settled: false }
  entry.promise = zotifyBulkhead.run(async () => {
    // Another queued request may have completed this track while we waited.
    const queuedCache = detectExistingFile(rootPath, trackId)
    if (queuedCache) {
      return {
        filePath: queuedCache,
        trackId,
        format: path.extname(queuedCache).replace(/^\./, '') || format,
        fromCache: true
      }
    }

    await execZotify([
      '-ns',
      '--credentials-location', credentialsPath,
      '--root-path', rootPath,
      '--temp-download-dir', tmpPath,
      '--output', '{track_id}.{ext}',
      '--download-format', format,
      '--print-download-progress', 'False',
      '--print-errors', 'True',
      '--print-warnings', 'True',
      '--print-downloads', 'False',
      '--skip-existing', 'True',
      String(url || '')
    ], DEFAULT_TIMEOUT_MS, { signal: controller.signal })

    const finalFile = detectExistingFile(rootPath, trackId)
    if (!finalFile) throw new Error('Zotify termino pero no genero archivo descargado.')

    return {
      filePath: finalFile,
      trackId,
      format: path.extname(finalFile).replace(/^\./, '') || format,
      fromCache: false
    }
  }, { signal: controller.signal }).finally(() => {
    entry.settled = true
    if (inflightDownloads.get(key) === entry) inflightDownloads.delete(key)
  })

  inflightDownloads.set(key, entry)
  return await waitForInflight(entry, options.signal)
}

function closeSpotifyDirect(options = {}) {
  zotifyBulkhead.close()
  if (options.killActive === false) return
  for (const entry of inflightDownloads.values()) {
    if (entry && entry.controller && !entry.controller.signal.aborted) {
      entry.controller.abort(new Error('Spotify downloader is shutting down'))
    }
  }
  for (const child of activeZotifyProcesses) {
    killProcessTree(child)
  }
  activeZotifyProcesses.clear()
}

module.exports = {
  extractSpotifyTrackId,
  isSpotifyDirectConfigured,
  downloadSpotifyTrack,
  resolveZotifyBin,
  resolveCredentialsPath,
  resolveRootPath,
  getSpotifyDirectStats: () => ({
    ...zotifyBulkhead.stats(),
    inflight: inflightDownloads.size,
    processes: activeZotifyProcesses.size
  }),
  closeSpotifyDirect
}
