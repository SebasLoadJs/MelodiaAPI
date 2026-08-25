const { getDirectUrl, getInfo } = require('../../lib/ytdlp')

function isFacebookUrl(input) {
  try {
    const parsed = new URL(String(input || ''))
    const host = parsed.hostname.toLowerCase()
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (host === 'facebook.com' || host.endsWith('.facebook.com') || host === 'fb.watch')
  } catch {
    return false
  }
}

module.exports = function (app) {
app.get('/download/facebook', async (req, res) => {
       const { url } = req.query
         if (!url) {
           return res.status(400).json({
             status: false,
             code: 400,
             error: 'Parametro "url" es requerido.'
           });
         }
         if (!isFacebookUrl(url)) {
           return res.status(400).json({ status: false, code: 400, error: 'URL de Facebook invalida.' })
         }
          try {
              const info = await getInfo(url, { signal: req.abortSignal })
              const direct = await getDirectUrl(
                url,
                'best[acodec!=none][vcodec!=none]/best',
                { signal: req.abortSignal }
              )
              if (req.abortSignal && req.abortSignal.aborted) return
              return res.status(200).json({
                status: true,
                result: {
                  title: info.title || null,
                  thumbnail: info.thumbnail || null,
                  url: direct,
                  extractor: info.extractor || info.ie_key || 'yt-dlp'
                }
              })
          } catch (error) {
              if (req.abortSignal && req.abortSignal.aborted) return
              res.status(502).json({
                  status: false,
                  code: 502,
                  error: error.message
              });
          }
 });
}
