module.exports = function app(app) {
  app.get('/imagecreator/brat', async (req, res) => {
    try {
      const text = String(req.query.text || '').trim()
      if (!text) {
        return res.status(400).json({
          status: false,
          code: 400,
          error: 'Parametro "text" es requerido.'
        })
      }

      const url = `https://aqul-brat.hf.space/?text=${encodeURIComponent(text)}`
      const buf = await getBuffer(url, { timeout: 20000 })
      const out = Buffer.isBuffer(buf) ? buf : Buffer.from(buf)

      res.writeHead(200, {
        'Content-Type': 'image/png',
        'Content-Length': out.length
      })
      return res.end(out)
    } catch (error) {
      return res.status(502).json({
        status: false,
        code: 502,
        error: error && error.message ? error.message : 'Upstream error'
      })
    }
  })
}
