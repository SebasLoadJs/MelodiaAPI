'use strict'
const multer = require('multer')
const { Bulkhead } = require('../../lib/bulkhead')
const { MAX_INPUT, processMedia } = require('../../lib/mediaProcessing')
const gate = new Bulkhead({ name: 'media-upload', concurrency: 2, maxQueue: 0 })
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_INPUT, files: 1, fields: 0, parts: 1 } }).single('file')

module.exports = function (app) {
  const handle = kind => async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    if (process.env.MEDIA_PROCESSING_ENABLED !== '1') return res.status(503).json({ status: false, error: 'Procesamiento multimedia no configurado' })
    let release
    try {
      release = await gate.acquire({ signal: req.abortSignal })
      await new Promise((resolve, reject) => upload(req, res, error => error ? reject(error) : resolve()))
      if (req.abortSignal?.aborted) return
      if (!req.file?.buffer) return res.status(400).json({ status: false, error: 'Archivo requerido' })
      const result = await processMedia(kind, req.file.buffer, req.query, { signal: req.abortSignal })
      if (req.abortSignal?.aborted) return
      res.setHeader('Content-Type', result.mime)
      return res.send(result.buffer)
    } catch (error) {
      if (req.abortSignal?.aborted) return
      const status = error.code === 'LIMIT_FILE_SIZE' ? 413 : error instanceof multer.MulterError ? 400 : [400,413,415,422,503].includes(error.statusCode) ? error.statusCode : 500
      return res.status(status).json({ status: false, error: status === 500 ? 'Error de procesamiento' : error.message })
    } finally { if (release) release() }
  }
  app.post('/tools/image-convert', handle('image'))
  app.post('/tools/audio-convert', handle('audio'))
  app.post('/tools/video-thumbnail', handle('thumbnail'))
}
