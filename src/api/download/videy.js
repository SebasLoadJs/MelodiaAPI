function normalizeHttpUrl(input) {
  const raw = String(input || '').trim()
  if (!raw) return ''
  if (/^https?:\/\//i.test(raw)) return raw
  return 'https://' + raw
}

function isVideyHost(hostname) {
  const h = String(hostname || '').toLowerCase()
  return h === 'videy.co' || h.endsWith('.videy.co')
}

function parseVideyId(url) {
  const u = String(url || '').trim()
  if (!u) return null

  let parsed
  try {
    parsed = new URL(normalizeHttpUrl(u))
  } catch {
    return null
  }

  if (!isVideyHost(parsed.hostname)) return null

  // Common pattern: ?id=xxxx
  const id = String(parsed.searchParams.get('id') || '').trim()
  if (!id) return null

  // Allow simple safe IDs only.
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) return null
  return id
}

function pickExtension(id) {
  const s = String(id || '')
  // Back-compat: old code returned .mov for some IDs.
  if (s.length === 9 && s.charAt(8) === '2') return 'mov'
  return 'mp4'
}

module.exports = function (app) {
  app.get('/download/videy', async (req, res) => {
    const { url } = req.query
    try {
      if (!url) {
        return res.status(400).json({ status: false, code: 400, error: 'Parametro "url" es requerido.' })
      }

      const id = parseVideyId(url)
      if (!id) {
        return res.status(400).json({
          status: false,
          code: 400,
          error: 'URL de videy invalida. Debe contener ?id=...'
        })
      }

      const ext = pickExtension(id)
      const direct = `https://cdn.videy.co/${id}.${ext}`
      return res.status(200).json({ status: true, result: direct })
    } catch (error) {
      return res.status(500).json({
        status: false,
        code: 500,
        error: error && error.message ? error.message : 'Internal Error'
      })
    }
  })
}
