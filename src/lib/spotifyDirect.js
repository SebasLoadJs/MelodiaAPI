const fs = require('fs')
const path = require('path')
const { execFile } = require('child_process')

const DEFAULT_ZOTIFY_BIN = path.resolve(__dirname, '../../.venv-zotify/bin/zotify')
const DEFAULT_ROOT_PATH = path.resolve(__dirname, '../../data/zotify-cache')
const DEFAULT_TMP_PATH = path.join(DEFAULT_ROOT_PATH, '.tmp')
const DEFAULT_TIMEOUT_MS = Number(process.env.ZOTIFY_TIMEOUT_MS || 10 * 60 * 1000)

function extractSpotifyTrackId(input) {
  const raw = String(input || '').trim()
  if (!raw) return null

  const uriMatch = raw.match(/^spotify:track:([A-Za-z0-9]+)$/i)
  if (uriMatch && uriMatch[1]) return uriMatch[1]

  try {
    const url = new URL(raw)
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

function execZotify(args, timeoutMs = DEFAULT_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    execFile(resolveZotifyBin(), args, { timeout: timeoutMs, maxBuffer: 1024 * 1024 * 16 }, (error, stdout, stderr) => {
      if (error) {
        return reject(new Error(String(stderr || stdout || error.message || 'zotify failed').trim()))
      }
      return resolve(String(stdout || '').trim())
    })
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
  const bin = resolveZotifyBin()
  const credentialsPath = resolveCredentialsPath()
  return !!(bin && credentialsPath && fs.existsSync(bin) && fs.existsSync(credentialsPath))
}

async function downloadSpotifyTrack(url, options = {}) {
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
  ])

  const finalFile = detectExistingFile(rootPath, trackId)
  if (!finalFile) {
    throw new Error('Zotify termino pero no genero archivo descargado.')
  }

  return {
    filePath: finalFile,
    trackId,
    format: path.extname(finalFile).replace(/^\./, '') || format,
    fromCache: false
  }
}

module.exports = {
  extractSpotifyTrackId,
  isSpotifyDirectConfigured,
  downloadSpotifyTrack,
  resolveZotifyBin,
  resolveCredentialsPath,
  resolveRootPath
}
