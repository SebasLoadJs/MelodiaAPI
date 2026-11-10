const fs = require('node:fs')
const path = require('node:path')
function exists(filename) { try { fs.accessSync(filename, fs.constants.X_OK); return true } catch { return false } }
function chromiumPath() {
  const candidates = process.env.CHROMIUM_BIN ? [process.env.CHROMIUM_BIN] : ['/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium']
  return candidates.find(exists) || null
}
function runtimeCapabilities() {
  let ffmpeg = false
  try { ffmpeg = !!require('./ffmpeg').resolveFfmpeg() } catch {}
  const ytdlp = process.env.YTDLP_BIN
    ? exists(process.env.YTDLP_BIN)
    : String(process.env.PATH || '').split(path.delimiter).some(directory => exists(path.join(directory, 'yt-dlp')))
  return { ffmpeg, ytdlp, chromium: !!chromiumPath(), spotifyDirect: require('./spotifyDirect').isSpotifyDirectConfigured() }
}
module.exports = { chromiumPath, runtimeCapabilities }
