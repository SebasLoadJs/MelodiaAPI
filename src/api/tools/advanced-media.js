'use strict'
const multer = require('multer')
const { Bulkhead } = require('../../lib/bulkhead')
const { MAX_INPUT } = require('../../lib/mediaProcessing')
const media = require('../../lib/advancedMedia')
const gate = new Bulkhead({ name: 'advanced-media', concurrency: 2, maxQueue: 0 })
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_INPUT, files: 1, fields: 0, parts: 2 } }).single('file')
module.exports = function (app) {
  const handle = (flag, work) => async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    if (process.env[flag] !== '1') return res.status(503).json({ status: false, error: 'Servicio no configurado' })
    let release
    try {
      release = await gate.acquire({ signal: req.abortSignal })
      await new Promise((resolve, reject) => upload(req, res, error => error ? reject(error) : resolve()))
      if (req.abortSignal?.aborted) return
      if (!req.file?.buffer) return res.status(400).json({ status: false, error: 'Archivo requerido' })
      const result = await work(req.file.buffer, req.query, req.abortSignal)
      if (req.abortSignal?.aborted) return
      if (result.buffer) { res.setHeader('Content-Type', result.mime); return res.send(result.buffer) }
      return res.json({ status: true, result })
    } catch (e) {
      if (req.abortSignal?.aborted) return
      const status = e.code === 'LIMIT_FILE_SIZE' ? 413 : e instanceof multer.MulterError ? 400 : [400,404,413,415,422,502,503].includes(e.statusCode) ? e.statusCode : 500
      return res.status(status).json({ status: false, error: status === 500 ? 'Error de procesamiento' : e.message })
    } finally { release?.() }
  }
  app.post('/tools/image-info', handle('SHARP_ENABLED', b => media.imageInfo(b)))
  app.post('/tools/image-transform', handle('SHARP_ENABLED', (b, q) => media.transformImage(b, q)))
  app.post('/tools/audio-metadata', handle('MUSIC_METADATA_ENABLED', b => media.audioInfo(b)))
  app.post('/tools/audio-cover', handle('MUSIC_METADATA_ENABLED', b => media.audioCover(b)))
  app.post('/tools/audio-fingerprint', handle('CHROMAPRINT_ENABLED', (b, q, signal) => media.audioFingerprint(b, { signal })))
}
