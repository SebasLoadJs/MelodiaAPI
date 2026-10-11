const fs = require('node:fs')
const path = require('node:path')

function executable(candidate) {
  try { fs.accessSync(candidate, fs.constants.X_OK); return candidate } catch { return null }
}

function resolveFfmpeg({ env = process.env } = {}) {
  if (env.FFMPEG_BIN) {
    const configured = executable(path.resolve(env.FFMPEG_BIN))
    if (!configured) throw new Error('FFMPEG_BIN no apunta a un ejecutable disponible')
    return configured
  }
  for (const directory of String(env.PATH || '').split(path.delimiter).filter(Boolean)) {
    const system = executable(path.join(directory, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'))
    if (system) return system
  }
  const bundled = executable(require('@ffmpeg-installer/ffmpeg').path)
  if (bundled) return bundled
  throw new Error('FFmpeg no disponible; instala ffmpeg o configura FFMPEG_BIN')
}

module.exports = { resolveFfmpeg }
