'use strict'
const { createService, language, coordinate, queryText, integer } = require('../../lib/serviceAdapters')
const service = createService()
module.exports = function registerServices(app, client = service) {
  const handle = work => async (req, res) => {
    try { return res.json({ status: true, result: await work(req) }) }
    catch (error) {
      if (req.abortSignal?.aborted) return
      const code = [400, 503].includes(error.statusCode) ? error.statusCode : 502
      return res.status(code).json({ status: false, code, error: code === 502 ? 'Proveedor no disponible' : error.message })
    }
  }
  app.get('/search/metasearch', handle(r => client.search('general', queryText(r.query.q, 300), integer(r.query.limit, 10, 25), r.abortSignal)))
  app.get('/search/news', handle(r => client.search('news', queryText(r.query.q, 300), integer(r.query.limit, 10, 25), r.abortSignal)))
  app.get('/search/images', handle(r => client.search('images', queryText(r.query.q, 300), integer(r.query.limit, 10, 25), r.abortSignal)))
  app.post('/tools/translate', handle(r => {
    resPrivate(r)
    return client.translate(queryText(r.body?.text, 5000), language(r.body?.source ?? 'auto', true), language(r.body?.target), r.abortSignal)
  }))
  app.post('/tools/detect-language', handle(r => {
    resPrivate(r)
    return client.detect(queryText(r.body?.text, 5000), r.abortSignal)
  }))
  app.get('/tools/languages', handle(r => client.languages(r.abortSignal)))
  app.get('/tools/weather', handle(r => client.weather(coordinate(r.query.lat, 90), coordinate(r.query.lon, 180), integer(r.query.days, 3, 7), r.abortSignal)))
}
function resPrivate(req) { if (req.res) req.res.setHeader('Cache-Control', 'no-store') }
