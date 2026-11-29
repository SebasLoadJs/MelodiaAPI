'use strict'
const multer = require('multer')
const { Bulkhead } = require('../../lib/bulkhead')
const { createGateway } = require('../../lib/advancedGateway')
const { MAX_INPUT } = require('../../lib/mediaProcessing')
const client = createGateway()
const gate = new Bulkhead({ name: 'advanced-file-upload', concurrency: 2, maxQueue: 0 })
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_INPUT, files: 1, fields: 0, parts: 2 } }).single('file')
function sendError(req, res, error) {
  if (req.abortSignal?.aborted) return
  const status = error.code === 'LIMIT_FILE_SIZE' ? 413 : error instanceof multer.MulterError ? 400 : [400,413,415,429,502,503].includes(error.statusCode) ? error.statusCode : 502
  return res.status(status).json({ status: false, error: status === 502 ? 'Servicio no disponible' : error.message })
}
module.exports = function register(app, service = client) {
  const json = work => async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    try { return res.json({ status: true, result: await work(req) }) }
    catch (error) { return sendError(req, res, error) }
  }
  const file = (flag, work) => async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    if (process.env[flag] !== '1') return res.status(503).json({ status: false, error: 'Servicio no configurado' })
    let release
    try {
      release = await gate.acquire({ signal: req.abortSignal })
      await new Promise((resolve, reject) => upload(req, res, error => error ? reject(error) : resolve()))
      if (req.abortSignal?.aborted) return
      if (!req.file?.buffer) return res.status(400).json({ status: false, error: 'Archivo requerido' })
      const result = await work(req)
      if (req.abortSignal?.aborted) return
      if (result.buffer) { res.setHeader('Content-Type', result.mime); return res.send(result.buffer) }
      return res.json({ status: true, result })
    } catch (error) { return sendError(req, res, error) }
    finally { release?.() }
  }
  app.get('/ai/models', json(() => service.models()))
  app.post('/ai/chat', json(r => service.chat(r.body, r.abortSignal)))
  app.post('/ai/embeddings', json(r => service.embeddings(r.body, r.abortSignal)))
  app.post('/ai/transcribe', file('AI_GATEWAY_ENABLED', r => service.transcribe(r.file.buffer, r.query, r.abortSignal)))
  app.post('/tools/remove-background', file('REMBG_ENABLED', r => service.removeBackground(r.file.buffer, r.abortSignal)))
  app.post('/tools/office-pdf', file('GOTENBERG_ENABLED', r => service.officePdf(r.file.buffer, r.file.originalname, r.abortSignal)))
}
