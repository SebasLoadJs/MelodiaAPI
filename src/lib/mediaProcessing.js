'use strict'
const { spawn } = require('node:child_process')
const { resolveFfmpeg } = require('./ffmpeg')
const MAX_INPUT = 8 * 1024 * 1024
const MAX_OUTPUT = 16 * 1024 * 1024
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode })
const formats = {
  png: { args: ['-c:v', 'png', '-f', 'image2pipe'], mime: 'image/png' },
  jpg: { args: ['-c:v', 'mjpeg', '-q:v', '3', '-f', 'image2pipe'], mime: 'image/jpeg' },
  mp3: { args: ['-c:a', 'libmp3lame', '-b:a', '128k', '-f', 'mp3'], mime: 'audio/mpeg' },
  wav: { args: ['-c:a', 'pcm_s16le', '-f', 'wav'], mime: 'audio/wav' }
}
function inputType(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12 || buffer.length > MAX_INPUT) throw fail(400, 'Archivo inválido')
  if (buffer.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return { kind: 'image', demuxer: 'png_pipe' }
  if (buffer[0] === 255 && buffer[1] === 216 && buffer[2] === 255) return { kind: 'image', demuxer: 'jpeg_pipe' }
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WAVE') return { kind: 'audio', demuxer: 'wav' }
  if (buffer.toString('ascii', 0, 3) === 'ID3' || (buffer[0] === 255 && (buffer[1] & 224) === 224)) return { kind: 'audio', demuxer: 'mp3' }
  if (buffer.toString('ascii', 4, 8) === 'ftyp') return { kind: 'video', demuxer: 'mov' }
  throw fail(415, 'Formato de entrada no soportado')
}
function number(value, fallback, max, min = 1) {
  if (value === undefined) return fallback
  if (typeof value !== 'string' || !/^(?:0|[1-9][0-9]*)$/.test(value) || Number(value) < min || Number(value) > max) throw fail(400, 'Parámetro numérico inválido')
  return Number(value)
}
function makeCommand(kind, buffer, q = {}) {
  const input = inputType(buffer)
  const format = q.format === undefined ? (kind === 'audio' ? 'mp3' : 'png') : q.format
  const allowed = kind === 'audio' ? ['mp3', 'wav'] : ['png', 'jpg']
  if (!allowed.includes(format)) throw fail(400, 'Formato de salida inválido')
  if (kind === 'audio' ? !['audio', 'video'].includes(input.kind) : kind === 'thumbnail' ? input.kind !== 'video' : input.kind !== 'image') throw fail(415, 'Tipo de archivo incorrecto')
  // No user-controlled paths, protocols, filters, codecs or arbitrary arguments.
  const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-max_alloc', '67108864', '-threads', '1', '-protocol_whitelist', 'pipe', '-f', input.demuxer, '-i', 'pipe:0', '-map_metadata', '-1', '-map_chapters', '-1']
  if (kind === 'audio') {
    const start = number(q.start, 0, 600, 0)
    const duration = number(q.duration, 60, 60)
    args.push('-map', '0:a:0', '-vn', '-sn', '-dn', '-ss', String(start), '-t', String(duration), '-ac', '2', '-ar', '44100')
  } else {
    const width = number(q.width, 1024, 2048)
    const height = number(q.height, 1024, 2048)
    if (kind === 'thumbnail') args.push('-ss', String(number(q.at, 0, 600, 0)))
    args.push('-map', '0:v:0', '-an', '-sn', '-dn', '-frames:v', '1', '-vf', 'scale=' + width + ':' + height + ':force_original_aspect_ratio=decrease')
  }
  args.push('-threads', '1', ...formats[format].args, 'pipe:1')
  return { args, mime: formats[format].mime }
}
function runFfmpeg(args, input, { signal, timeoutMs = 15000, maxOutput = MAX_OUTPUT, spawnProcess = spawn, resolveBinary = resolveFfmpeg } = {}) {
  if (signal?.aborted) return Promise.reject(signal.reason)
  return new Promise((resolve, reject) => {
    let child
    try { child = spawnProcess(resolveBinary(), args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }) }
    catch { reject(fail(503, 'FFmpeg no disponible')); return }
    let error = null, size = 0
    const chunks = []
    const stop = reason => { if (!error) error = reason; child.kill('SIGKILL') }
    const abort = () => stop(signal.reason || fail(503, 'Operación cancelada'))
    const timer = setTimeout(() => stop(fail(503, 'Tiempo de procesamiento agotado')), timeoutMs)
    signal?.addEventListener('abort', abort, { once: true })
    if (signal?.aborted) abort()
    child.stdout.on('data', chunk => {
      if (error) return
      size += chunk.length
      if (size > maxOutput) { stop(fail(413, 'Resultado demasiado grande')); return }
      chunks.push(chunk)
    })
    child.stderr.resume()
    child.stdin.on('error', () => {})
    child.on('error', () => { error = fail(503, 'FFmpeg no disponible') })
    child.on('close', code => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      if (error) reject(error)
      else if (code !== 0 || !size) reject(fail(422, 'No se pudo procesar el archivo'))
      else resolve(Buffer.concat(chunks, size))
    })
    child.stdin.end(input)
  })
}
async function processMedia(kind, buffer, query, options) {
  const { args, mime } = makeCommand(kind, buffer, query)
  return { buffer: await runFfmpeg(args, buffer, options), mime }
}
module.exports = { MAX_INPUT, MAX_OUTPUT, makeCommand, inputType, processMedia, runFfmpeg }
