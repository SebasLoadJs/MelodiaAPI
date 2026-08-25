'use strict'

function assertYouTubeUrl(input) {
  let parsed
  try {
    parsed = new URL(String(input || ''))
  } catch {
    const error = new Error('URL de YouTube invalida.')
    error.statusCode = 400
    throw error
  }

  const host = parsed.hostname.toLowerCase()
  const allowed = host === 'youtu.be' ||
    host === 'youtube.com' ||
    host.endsWith('.youtube.com') ||
    host === 'youtube-nocookie.com' ||
    host.endsWith('.youtube-nocookie.com')

  if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.username || parsed.password || !allowed) {
    const error = new Error('URL de YouTube invalida.')
    error.statusCode = 400
    throw error
  }
  return parsed.toString()
}

module.exports = { assertYouTubeUrl }
