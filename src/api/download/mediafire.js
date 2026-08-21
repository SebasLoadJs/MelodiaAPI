'use strict'

const axios = require('axios')
const { normalizeMediafireUrl, parseMediafirePage } = require('../../lib/contentProviders')

module.exports = function (app) {
  app.get('/download/mediafire', async (req, res) => {
    const url = normalizeMediafireUrl(req.query.url)
    if (!url) return res.status(400).json({ status: false, code: 400, error: 'URL de MediaFire inválida.' })
    try {
      const response = await axios.get(url, { timeout: 12_000, maxRedirects: 4, responseType: 'text', headers: { 'user-agent': 'Mozilla/5.0 MelodiaAPI/1.0' } })
      return res.json({ status: true, result: parseMediafirePage(response.data) })
    } catch (error) {
      return res.status(502).json({ status: false, code: 502, error: error.message || 'MediaFire no disponible.' })
    }
  })
}
