'use strict'
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { inputType, MAX_INPUT, MAX_OUTPUT, runFfmpeg } = require('./mediaProcessing')
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode })
const clean = x => typeof x === 'string' ? x.slice(0, 1024) : null
const finite = x => Number.isFinite(x) ? x : null
function imageType(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12 || buffer.length > MAX_INPUT) throw fail(400, 'Archivo inválido')
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return
  if (inputType(buffer).kind !== 'image') throw fail(415, 'Imagen requerida')
}
function number(value, fallback, min, max) {
  if (value === undefined) return fallback
  if (typeof value !== 'string' || !/^[0-9]{1,5}$/.test(value) || Number(value) < min || Number(value) > max) throw fail(400, 'Parámetro numérico inválido')
  return Number(value)
}
function loadSharp() {
  try { return require('sharp') } catch { throw fail(503, 'Sharp no instalado') }
}
async function loadMetadata() {
  try { return await import('music-metadata') } catch { throw fail(503, 'Music Metadata no instalado') }
}
function sharpImage(buffer, sharp) {
  imageType(buffer)
  return sharp(buffer, { limitInputPixels: 16_000_000, animated: false, failOn: 'error' }).timeout({ seconds: 12 })
}
async function imageInfo(buffer, { sharp = loadSharp() } = {}) {
  try {
    const m = await sharpImage(buffer, sharp).metadata()
    if (!m.width || !m.height || m.width * m.height > 16_000_000) throw fail(413, 'Imagen demasiado grande')
    return { format: m.format, width: m.width, height: m.height, channels: m.channels, hasAlpha: !!m.hasAlpha, orientation: m.orientation || null, bytes: buffer.length }
  } catch (e) { if (e.statusCode) throw e; throw fail(422, 'Imagen inválida') }
}
async function transformImage(buffer, q = {}, { sharp = loadSharp() } = {}) {
  const format = q.format ?? 'webp'
  if (!['png', 'jpeg', 'webp', 'avif'].includes(format)) throw fail(400, 'Formato inválido')
  const fit = q.fit ?? 'inside'
  if (!['inside', 'cover', 'contain', 'fill'].includes(fit)) throw fail(400, 'Ajuste inválido')
  const rotate = number(q.rotate, 0, 0, 270)
  if (![0,90,180,270].includes(rotate)) throw fail(400, 'Rotación inválida')
  const width = number(q.width, 1024, 1, 2048), height = number(q.height, 1024, 1, 2048)
  const quality = number(q.quality, 80, 1, 100)
  if (q.grayscale !== undefined && !['0','1'].includes(q.grayscale)) throw fail(400, 'Escala de grises inválida')
  try {
    let image = sharpImage(buffer, sharp).rotate(rotate).resize({ width, height, fit, withoutEnlargement: fit === 'inside', background: { r:255,g:255,b:255,alpha:0 } })
    if (q.grayscale === '1') image = image.grayscale()
    if (format === 'jpeg') image = image.flatten({ background: '#ffffff' }).jpeg({ quality })
    else if (format === 'png') image = image.png({ compressionLevel: 6 })
    else if (format === 'webp') image = image.webp({ quality })
    else image = image.avif({ quality, effort: 2 })
    const out = await image.toBuffer()
    if (out.length > MAX_OUTPUT) throw fail(413, 'Resultado demasiado grande')
    return { buffer: out, mime: 'image/' + format }
  } catch (e) { if (e.statusCode) throw e; throw fail(422, 'No se pudo procesar la imagen') }
}
async function parseAudio(buffer, skipCovers, parser) {
  const type = inputType(buffer)
  if (!['audio','video'].includes(type.kind)) throw fail(415, 'Audio requerido')
  const { parseBuffer } = parser || await loadMetadata()
  const mimeType = { wav:'audio/wav', mp3:'audio/mpeg', mov:'video/mp4' }[type.demuxer]
  try { return await parseBuffer(buffer, { mimeType, size: buffer.length }, { duration: true, skipCovers }) }
  catch { throw fail(422, 'Audio inválido') }
}
async function audioInfo(buffer, { parser } = {}) {
  const { common = {}, format = {} } = await parseAudio(buffer, true, parser)
  return { title: clean(common.title), artist: clean(common.artist), artists: (common.artists || []).slice(0,25).map(clean), album: clean(common.album), albumArtist: clean(common.albumartist), year: finite(common.year), genres: (common.genre || []).slice(0,25).map(clean), track: { number: finite(common.track?.no), total: finite(common.track?.of) }, duration: finite(format.duration), bitrate: finite(format.bitrate), sampleRate: finite(format.sampleRate), channels: finite(format.numberOfChannels), codec: clean(format.codec), container: clean(format.container) }
}
async function audioCover(buffer, { parser, sharp } = {}) {
  const { common = {} } = await parseAudio(buffer, false, parser)
  const picture = common.picture?.[0]
  if (!picture?.data?.length) throw fail(404, 'Sin portada')
  if (picture.data.length > MAX_INPUT) throw fail(413, 'Portada demasiado grande')
  // Re-encode rather than serving embedded, untrusted image bytes.
  return transformImage(Buffer.from(picture.data), { format: 'png', width: '1024', height: '1024' }, { sharp })
}
async function audioFingerprint(buffer, { signal, runner = runFfmpeg, fpcalc = process.env.FPCALC_BIN || 'fpcalc' } = {}) {
  const type = inputType(buffer)
  if (!['audio','video'].includes(type.kind)) throw fail(415, 'Audio requerido')
  const pcm = await runner(['-hide_banner','-loglevel','error','-nostdin','-max_alloc','67108864','-threads','1','-protocol_whitelist','pipe','-f',type.demuxer,'-i','pipe:0','-map','0:a:0','-vn','-sn','-dn','-t','60','-ac','1','-ar','11025','-f','s16le','pipe:1'], buffer, { signal, maxOutput: 2 * 1024 * 1024 })
  if (pcm.length < 11025 * 2 * 5) throw fail(422, 'Se necesitan al menos cinco segundos de audio')
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'melodia-fp-'))
  try {
    const filename = path.join(dir, 'audio.pcm')
    await fs.writeFile(filename, pcm, { mode: 0o600 })
    const raw = await runner(['-format','s16le','-rate','11025','-channels','1','-length','60','-json', filename], Buffer.alloc(0), { signal, maxOutput: 65536, resolveBinary: () => fpcalc })
    let result
    try { result = JSON.parse(raw.toString('utf8')) } catch { throw fail(502, 'Huella inválida') }
    if (typeof result.fingerprint !== 'string' || !result.fingerprint || result.fingerprint.length > 60000) throw fail(502, 'Huella inválida')
    return { algorithm: 'chromaprint', duration: pcm.length / 22050, fingerprint: result.fingerprint }
  } finally { await fs.rm(dir, { recursive: true, force: true }) }
}
module.exports = { imageInfo, transformImage, audioInfo, audioCover, audioFingerprint }
