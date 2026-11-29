'use strict'
const crypto = require('node:crypto')
const { queryText } = require('../../lib/metadataProviders')
function requiredText(value, max = 8192) {
  if (typeof value !== 'string' || value.length > max) throw Object.assign(new Error('Texto inválido'), { statusCode: 400 })
  return value
}
function parseJson(value) {
  try { return JSON.parse(requiredText(value)) } catch { throw Object.assign(new Error('JSON inválido'), { statusCode: 400 }) }
}
module.exports = function (app) {
  const handle = work => (req, res) => {
    try { return res.json({ status: true, result: work(req.query) }) }
    catch (error) { return res.status(400).json({ status: false, code: 400, error: error.message }) }
  }
  app.get('/tools/text-stats', handle(q => {
    const text = requiredText(q.text)
    return { characters: Array.from(text).length, bytes: Buffer.byteLength(text), words: text.trim() ? text.trim().split(/\s+/u).length : 0, lines: text ? text.split(/\r\n|\n|\r/).length : 0 }
  }))
  app.get('/tools/json-format', handle(q => ({ text: JSON.stringify(parseJson(q.text), null, 2) })))
  app.get('/tools/url-parse', handle(q => {
    const url = new URL(queryText(q.url, 2048))
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('URL inválida')
    return { protocol: url.protocol, host: url.hostname, port: url.port || null, path: url.pathname, query: [...url.searchParams.entries()], fragment: url.hash }
  }))
  app.get('/tools/random-token', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    return res.json({ status: true, result: { token: crypto.randomBytes(32).toString('base64url'), bits: 256 } })
  })
}
