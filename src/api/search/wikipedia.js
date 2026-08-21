'use strict'

const axios = require('axios')
const { normalizeWikipedia } = require('../../lib/contentProviders')

module.exports = function (app) {
  app.get('/search/wikipedia', async (req, res) => {
    const query = String(req.query.q || '').trim()
    try {
      const url = `https://es.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(query)}`
      const response = await axios.get(url, { timeout: 10_000, headers: { 'user-agent': 'MelodiaAPI/1.0 (contacto API)' } })
      return res.json({ status: true, result: normalizeWikipedia(response.data) })
    } catch (error) {
      const code = error.response?.status === 404 ? 404 : 502
      return res.status(code).json({ status: false, code, error: code === 404 ? 'Artículo no encontrado.' : (error.message || 'Wikipedia no disponible.') })
    }
  })
}
