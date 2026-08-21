'use strict'
const { createAiProvider } = require('../../lib/aiProvider')
module.exports = function (app) {
  app.get('/ai/qwen-max', async (req, res) => {
    const text = String(req.query.text || '').trim()
    if (!text) return res.status(400).json({ status: false, code: 400, error: 'Parametro "text" es requerido.' })
    try {
      const result = await createAiProvider().chat({ provider: 'qwen', text, system: req.query.prompt || 'Responde en español, claro y conciso.', model: req.query.model })
      return res.status(200).json({ status: true, result: result.text, provider: result.provider, model: result.model })
    } catch (error) {
      const code = Number(error.statusCode) || 502
      return res.status(code).json({ status: false, code, error: error.message, reason: error.code })
    }
  })
}
