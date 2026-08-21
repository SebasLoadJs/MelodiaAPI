'use strict'

const axios = require('axios')
const { normalizeTenor } = require('../../lib/contentProviders')

module.exports = function (app) {
  app.get('/search/tenor', async (req, res) => {
    const key = String(process.env.TENOR_API_KEY || '').trim()
    if (!key) return res.status(503).json({ status: false, code: 503, error: 'TENOR_API_KEY no está configurada.' })
    try {
      const response = await axios.get('https://tenor.googleapis.com/v2/search', {
        timeout: 10_000,
        params: { q: req.query.q, key, client_key: 'melodia_api', limit: 10, media_filter: 'mp4,gif' }
      })
      return res.json({ status: true, result: normalizeTenor(response.data) })
    } catch (error) {
      return res.status(502).json({ status: false, code: 502, error: error.message || 'Tenor no disponible.' })
    }
  })
}
