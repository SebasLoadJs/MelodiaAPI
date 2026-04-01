const { getDirectUrl, getInfo } = require('../../lib/ytdlp');

module.exports = function (app) {
  app.get('/download/aio', async (req, res) => {
    const { url } = req.query;

    if (!url) {
      return res.status(400).json({ status: false, error: 'Parametro "url" es requerido.' });
    }

    try {
      const info = await getInfo(url);
      const extractor = (info && (info.extractor || info.ie_key)) ? (info.extractor || info.ie_key) : 'yt-dlp';

      let directVideo = null;
      let directAudio = null;

      try {
        directVideo = await getDirectUrl(url, 'best[acodec!=none][vcodec!=none]/best');
      } catch {
        directVideo = null;
      }

      try {
        directAudio = await getDirectUrl(url, 'bestaudio/best');
      } catch {
        directAudio = null;
      }

      if (!directVideo && !directAudio) {
        throw new Error('No se pudo extraer un URL directo.');
      }

      return res.status(200).json({
        status: true,
        result: {
          title: info && info.title ? info.title : null,
          thumbnail: info && info.thumbnail ? info.thumbnail : null,
          extractor,
          webpage: (info && info.webpage_url) ? info.webpage_url : String(url),
          video: directVideo,
          audio: directAudio
        }
      });
    } catch (e) {
      return res.status(502).json({
        status: false,
        code: 502,
        error: e && e.message ? e.message : 'Downloader fallo'
      });
    }
  });
};
