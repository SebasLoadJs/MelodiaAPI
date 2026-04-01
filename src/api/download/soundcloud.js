const { getDirectUrl, getInfo } = require('../../lib/ytdlp');

module.exports = function (app) {
  app.get('/download/soundcloud', async (req, res) => {
    const { url } = req.query;

    if (!url) {
      return res.status(400).json({ status: false, error: 'Parametro "url" es requerido.' });
    }

    try {
      const info = await getInfo(url);
      const direct = await getDirectUrl(url, 'bestaudio/best');

      return res.status(200).json({
        status: true,
        result: {
          title: info && info.title ? info.title : null,
          thumbnail: info && info.thumbnail ? info.thumbnail : null,
          url: direct,
          extractor: (info && (info.extractor || info.ie_key)) ? (info.extractor || info.ie_key) : 'yt-dlp'
        }
      });
    } catch (e) {
      return res.status(502).json({
        status: false,
        code: 502,
        error: e && e.message ? e.message : 'No se pudo descargar desde SoundCloud.'
      });
    }
  });
};
