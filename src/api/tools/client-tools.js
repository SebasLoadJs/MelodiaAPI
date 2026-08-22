'use strict'

const axios = require('axios')
const multer = require('multer')
const FormData = require('form-data')
const crypto = require('crypto')

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 1 } })

async function identifyMusic(buffer, credentials) {
  const timestamp = Math.floor(Date.now() / 1000)
  const signature = crypto.createHmac('sha1', credentials.accessSecret)
    .update(['POST', '/v1/identify', credentials.accessKey, 'audio', '1', timestamp].join('\n'))
    .digest('base64')
  const form = new FormData()
  form.append('sample', buffer, { filename: 'sample.bin', contentType: 'application/octet-stream' })
  form.append('access_key', credentials.accessKey)
  form.append('data_type', 'audio')
  form.append('signature_version', '1')
  form.append('signature', signature)
  form.append('sample_bytes', String(buffer.length))
  form.append('timestamp', String(timestamp))
  const response = await axios.post(`https://${credentials.host}/v1/identify`, form, { timeout: 25_000, headers: form.getHeaders(), maxBodyLength: 20 * 1024 * 1024 })
  return response.data
}

function githubRepo(item) {
  return {
    owner: item.owner?.login || null, name: item.name || null, description: item.description || null,
    createdAt: item.created_at || null, updatedAt: item.updated_at || null,
    watchers: item.watchers_count ?? item.watchers ?? 0, forks: item.forks_count ?? item.forks ?? 0,
    stars: item.stargazers_count ?? 0, issues: item.open_issues_count ?? item.open_issues ?? 0,
    url: item.html_url || null, cloneUrl: item.clone_url || null, avatar: item.owner?.avatar_url || null,
    archive: item.full_name ? `https://api.github.com/repos/${item.full_name}/zipball` : null
  }
}

module.exports = function (app) {
  app.get('/imagecreator/brat-animated', async (req, res) => {
    try {
      const response = await axios.get('https://skyzxu-brat.hf.space/brat-animated', { timeout: 20_000, params: { text: req.query.text }, responseType: 'arraybuffer' })
      const data = Buffer.from(response.data)
      res.setHeader('Content-Type', response.headers['content-type'] || 'video/mp4')
      return res.send(data)
    } catch (error) {
      return res.status(502).json({ status: false, code: 502, error: error.message || 'No se pudo crear la animación.' })
    }
  })

  app.get('/tools/github', async (req, res) => {
    const value = String(req.query.q || '').trim()
    try {
      const match = value.match(/^(?:https:\/\/|git@)github\.com\/([^/]+)\/([^/]+?)(?:\.git)?$/i)
      const response = match
        ? await axios.get(`https://api.github.com/repos/${encodeURIComponent(match[1])}/${encodeURIComponent(match[2])}`, { timeout: 12_000, headers: { 'user-agent': 'MelodiaAPI/1.0' } })
        : await axios.get('https://api.github.com/search/repositories', { timeout: 12_000, params: { q: value, per_page: 10 }, headers: { 'user-agent': 'MelodiaAPI/1.0' } })
      const items = match ? [response.data] : response.data?.items || []
      const result = items.map(githubRepo)
      if (!result.length) return res.status(404).json({ status: false, code: 404, error: 'No se encontraron repositorios.' })
      return res.json({ status: true, result })
    } catch (error) {
      return res.status(502).json({ status: false, code: 502, error: error.message || 'No se pudo consultar GitHub.' })
    }
  })

  app.get('/tools/npm-package', async (req, res) => {
    const name = String(req.query.q || '').trim()
    const version = String(req.query.version || 'latest').trim()
    try {
      const response = await axios.get(`https://registry.npmjs.org/${encodeURIComponent(name)}`, { timeout: 12_000 })
      const selected = version === 'latest' ? response.data?.['dist-tags']?.latest : version
      const info = response.data?.versions?.[selected]
      if (!info?.dist?.tarball) return res.status(404).json({ status: false, code: 404, error: 'Paquete o versión no encontrados.' })
      return res.json({ status: true, result: { name: info.name, version: info.version, description: info.description || '', tarball: info.dist.tarball, homepage: `https://www.npmjs.com/package/${encodeURIComponent(name)}/v/${encodeURIComponent(info.version)}` } })
    } catch (error) {
      return res.status(502).json({ status: false, code: 502, error: error.message || 'No se pudo consultar NPM.' })
    }
  })

  app.post('/tools/upload', upload.single('file'), async (req, res) => {
    if (!req.file?.buffer) return res.status(400).json({ status: false, code: 400, error: 'Archivo requerido.' })
    try {
      const form = new FormData()
      form.append('reqtype', 'fileupload')
      form.append('fileToUpload', req.file.buffer, { filename: req.file.originalname || 'file.bin', contentType: req.file.mimetype || 'application/octet-stream' })
      const response = await axios.post('https://catbox.moe/user/api.php', form, { timeout: 30_000, headers: form.getHeaders(), maxBodyLength: 20 * 1024 * 1024 })
      const url = String(response.data || '').trim()
      if (!/^https:\/\//.test(url)) throw new Error('El almacenamiento no devolvió un enlace.')
      return res.json({ status: true, result: { url } })
    } catch (error) {
      return res.status(502).json({ status: false, code: 502, error: error.message || 'No se pudo subir el archivo.' })
    }
  })

  app.post('/tools/whatmusic', upload.single('file'), async (req, res) => {
    if (!req.file?.buffer) return res.status(400).json({ status: false, code: 400, error: 'Audio o video requerido.' })
    const host = String(process.env.ACRCLOUD_HOST || '').trim()
    const accessKey = String(process.env.ACRCLOUD_ACCESS_KEY || '').trim()
    const accessSecret = String(process.env.ACRCLOUD_ACCESS_SECRET || '').trim()
    if (!host || !accessKey || !accessSecret) return res.status(503).json({ status: false, code: 503, error: 'Reconocimiento musical no configurado.' })
    try {
      const response = await identifyMusic(req.file.buffer, { host, accessKey, accessSecret })
      const result = (response?.metadata?.music || []).map(item => ({
        title: item.title,
        artist: item.artists?.[0]?.name || 'Desconocido',
        durationMs: item.duration_ms || 0,
        links: Object.entries(item.external_metadata || {}).map(([name, value]) => {
          if (name === 'youtube' && value?.vid) return `https://youtu.be/${value.vid}`
          if (name === 'deezer' && value?.track?.id) return `https://www.deezer.com/track/${value.track.id}`
          if (name === 'spotify' && value?.track?.id) return `https://open.spotify.com/track/${value.track.id}`
          return null
        }).filter(Boolean)
      }))
      if (!result.length) return res.status(404).json({ status: false, code: 404, error: 'No se reconoció la canción.' })
      return res.json({ status: true, result })
    } catch (error) {
      return res.status(502).json({ status: false, code: 502, error: error.message || 'No se pudo reconocer la canción.' })
    }
  })

  app.post('/imagecreator/quote', async (req, res) => {
    try {
      const response = await axios.post('https://bot.lyo.su/quote/generate', req.body, { timeout: 20_000, headers: { 'content-type': 'application/json' } })
      const image = response.data?.result?.image
      if (!image) throw new Error('No se pudo crear la imagen.')
      return res.json({ status: true, result: { image } })
    } catch (error) {
      return res.status(502).json({ status: false, code: 502, error: error.message || 'No se pudo crear la imagen.' })
    }
  })
}

module.exports.githubRepo = githubRepo
