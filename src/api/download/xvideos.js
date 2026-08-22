'use strict'

const axios = require('axios')
const cheerio = require('cheerio')

function validXvideosUrl(value) {
  try {
    const url = new URL(String(value || ''))
    const host = url.hostname.toLowerCase()
    return url.protocol === 'https:' && (host === 'xvideos.com' || host.endsWith('.xvideos.com')) ? url.toString() : null
  } catch { return null }
}

module.exports = function (app) {
  app.get('/search/xvideos', async (req, res) => {
    try {
      const response = await axios.get('https://www.xvideos.com/', { timeout: 12_000, params: { k: req.query.q }, headers: { 'user-agent': 'Mozilla/5.0' } })
      const $ = cheerio.load(response.data)
      const result = []
      $('div.mozaique > div').each((_, element) => {
        const anchor = $(element).find('p.title a')
        const href = anchor.attr('href')
        if (href) result.push({ title: anchor.attr('title') || anchor.text().trim(), url: new URL(href, 'https://www.xvideos.com').toString(), quality: $(element).find('span.video-hd-mark').text().trim() || null })
      })
      if (!result.length) return res.status(404).json({ status: false, code: 404, error: 'No se encontraron videos.' })
      return res.json({ status: true, result: result.slice(0, 20) })
    } catch (error) {
      return res.status(502).json({ status: false, code: 502, error: error.message || 'No se pudo buscar.' })
    }
  })

  app.get('/download/xvideos', async (req, res) => {
    const url = validXvideosUrl(req.query.url)
    if (!url) return res.status(400).json({ status: false, code: 400, error: 'URL inválida.' })
    try {
      const response = await axios.get(url, { timeout: 12_000, headers: { 'user-agent': 'Mozilla/5.0' } })
      const $ = cheerio.load(response.data)
      const scripts = $('script').map((_, el) => $(el).html() || '').get().join('\n')
      const direct = (scripts.match(/html5player\.setVideoUrlHigh\(['"]([^'"]+)/) || scripts.match(/html5player\.setVideoUrlLow\(['"]([^'"]+)/) || [])[1]
      if (!direct) return res.status(404).json({ status: false, code: 404, error: 'No se encontró el video.' })
      return res.json({ status: true, result: { title: $("meta[property='og:title']").attr('content') || 'video', duration: Number($("meta[property='og:duration']").attr('content')) || 0, url: direct, thumbnail: $("meta[property='og:image']").attr('content') || null } })
    } catch (error) {
      return res.status(502).json({ status: false, code: 502, error: error.message || 'No se pudo descargar.' })
    }
  })
}

module.exports.validXvideosUrl = validXvideosUrl
