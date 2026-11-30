'use strict'

const { searchBooru } = require('../../lib/booruProvider')

module.exports = function (app) {
  app.get('/search/booru', async (req, res) => {
    const query = String(req.query.q || '').trim()
    if (!query) return res.status(400).json({ status: false, code: 400, error: 'La consulta es requerida.' })
    try {
      const result = await searchBooru(query, { adult: String(req.query.adult || '') === '1', signal: req.abortSignal })
      if (!result.length) return res.status(404).json({ status: false, code: 404, error: 'No se encontraron imágenes.' })
      return res.json({ status: true, result })
    } catch (error) {
      return res.status(502).json({ status: false, code: 502, error: error.message || 'No se pudo buscar imágenes.' })
    }
  })
}
