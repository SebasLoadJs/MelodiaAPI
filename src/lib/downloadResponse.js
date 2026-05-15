function sanitizeBaseName(name, fallback = 'download') {
  const cleaned = String(name || '')
    .replace(/[\\/:*?"<>|\x00-\x1F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  return cleaned || fallback
}

function extensionFromContentType(contentType, fallbackExt = 'bin') {
  const type = String(contentType || '').toLowerCase()
  if (type.includes('audio/mpeg')) return 'mp3'
  if (type.includes('audio/mp4') || type.includes('audio/x-m4a')) return 'm4a'
  if (type.includes('audio/webm')) return 'webm'
  if (type.includes('video/mp4')) return 'mp4'
  if (type.includes('video/webm')) return 'webm'
  return String(fallbackExt || 'bin').replace(/^\.+/, '') || 'bin'
}

function setAttachmentHeaders(req, res, options = {}) {
  if (String(req && req.query && req.query.download || '') !== '1') return

  const contentType = options.contentType || (res.getHeader ? res.getHeader('Content-Type') : '')
  const ext = extensionFromContentType(contentType, options.fallbackExt)
  const baseName = sanitizeBaseName(
    req && req.query ? req.query.filename : '',
    options.fallbackBase || 'download'
  )

  const filename = baseName.toLowerCase().endsWith(`.${ext.toLowerCase()}`)
    ? baseName
    : `${baseName}.${ext}`

  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
}

module.exports = {
  setAttachmentHeaders,
  sanitizeBaseName,
  extensionFromContentType
}
