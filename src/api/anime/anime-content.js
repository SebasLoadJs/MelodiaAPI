'use strict'

const axios = require('axios')
const { searchReactionGifs } = require('../../lib/reactionGifProvider')
const { searchManga } = require('../../lib/mangaSearchProvider')

module.exports = function (app) {
  app.get('/anime/reaction', async (req, res) => {
    const type = String(req.query.type || '').trim().toLowerCase().replace(/[^a-z0-9-]/g, '')
    if (!type) return res.status(400).json({ status: false, code: 400, error: 'La reacción es requerida.' })
    try {
      const items = await searchReactionGifs(type, { signal: req.abortSignal })
      if (!items.length) return res.status(404).json({ status: false, code: 404, error: 'No se encontraron reacciones.' })
      return res.json({ status: true, result: items })
    } catch (error) {
      return res.status(502).json({ status: false, code: 502, error: error.message || 'No se pudo buscar la reacción.' })
    }
  })

  app.get('/anime/manga', async (req, res) => {
    try {
      const result = await searchManga(req.query.q, { signal: req.abortSignal })
      if (!result.length) return res.status(404).json({ status: false, code: 404, error: 'No se encontraron mangas.' })
      return res.json({ status: true, result })
    } catch (error) {
      return res.status(502).json({ status: false, code: 502, error: error.message || 'No se pudo buscar el manga.' })
    }
  })

  app.get('/anime/waifu', async (req, res) => {
    try {
      const response = await axios.get('https://safebooru.org/index.php', { timeout: 12_000, params: { page: 'dapi', s: 'post', q: 'index', json: 1, limit: 50, tags: '1girl solo' }, headers: { 'user-agent': 'MelodiaAPI/1.0' } })
      const items = Array.isArray(response.data) ? response.data : []
      if (!items.length) return res.status(404).json({ status: false, code: 404, error: 'No se encontraron imágenes.' })
      const item = items[Math.floor(Math.random() * items.length)]
      return res.json({ status: true, result: { image: `https://safebooru.org/images/${item.directory}/${item.image}` } })
    } catch (error) {
      return res.status(502).json({ status: false, code: 502, error: error.message || 'No se pudo obtener la imagen.' })
    }
  })

  app.get('/anime/couple', async (req, res) => {
    try {
      const response = await axios.get('https://raw.githubusercontent.com/ShirokamiRyzen/WAbot-DB/main/fitur_db/ppcp.json', { timeout: 12_000 })
      const items = Array.isArray(response.data) ? response.data : []
      if (!items.length) return res.status(404).json({ status: false, code: 404, error: 'No se encontraron imágenes.' })
      const item = items[Math.floor(Math.random() * items.length)]
      return res.json({ status: true, result: { male: item.cowo, female: item.cewe } })
    } catch (error) {
      return res.status(502).json({ status: false, code: 502, error: error.message || 'No se pudo obtener la pareja.' })
    }
  })
}
