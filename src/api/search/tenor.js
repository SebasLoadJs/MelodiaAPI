'use strict'

const { searchGifs: searchGifProvider } = require('../../lib/gifSearchProvider')

module.exports = function (app) {
  async function handleGifSearch(req, res) {
    try {
      const result = await searchGifProvider(req.query.q)
      if (!result.length) return res.status(404).json({ status: false, code: 404, error: 'No se encontraron GIFs.' })
      return res.json({ status: true, result })
    } catch (error) {
      return res.status(502).json({ status: false, code: 502, error: error.message || 'Proveedor GIF no disponible.' })
    }
  }

  app.get('/search/tenor', handleGifSearch)
}
