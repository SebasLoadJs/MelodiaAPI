'use strict'

const { searchWeb } = require('../../lib/webSearch')

module.exports = function (app) {
  const handler = async (req, res) => {
    const q = String(req.query.q || req.query.query || '').trim()
    if (!q) return res.status(400).json({ status: false, code: 400, error: 'Parametro "q" es requerido.' })
    if (q.length > 300) return res.status(400).json({ status: false, code: 400, error: 'Consulta demasiado larga.' })
    try {
      const result = await searchWeb(q, { limit: req.query.limit, signal: req.abortSignal })
      return res.status(200).json({ status: true, result })
    } catch (error) {
      return res.status(502).json({ status: false, code: 502, error: error.message || 'Busqueda no disponible.' })
    }
  }

  app.get('/search/web', handler)
  app.get('/search/google', handler)
}
