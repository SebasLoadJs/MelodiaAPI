const axios = require('axios')
const { getDirectUrl, getInfo } = require('../../lib/ytdlp');

function extractId(url) {
  const match = url.match(/(?:\/s\/|surl=)([\w-]+)/);
  return match ? match[1] : null;
}

async function terabox(url) {
  const id = extractId(url);
  if (!id) return null;

  let config = {
    method: 'GET',
    url: `https://api.sylica.eu.org/terabox/?id=${id}`,
    timeout: 20000,
    headers: {
      'User-Agent': 'Mozilla/5.0 (Android 10; Mobile; rv:131.0) Gecko/131.0 Firefox/131.0',
      'accept-language': 'id-ID',
      'referer': 'https://www.kauruka.com/',
      'origin': 'https://www.kauruka.com',
      'sec-fetch-dest': 'empty',
      'sec-fetch-mode': 'cors',
      'sec-fetch-site': 'cross-site',
      'priority': 'u=0',
      'te': 'trailers'
    }
  };

  try {
    const api = await axios.request(config);

    if (api.data?.data?.message) {
      delete api.data.data.message;
    }

    return { download: `https://api.sylica.eu.org/terabox/v2/?s=${id}` };
  } catch (error) {
    throw new Error(`Error al obtener datos: ${error.message}`);
  }
}

module.exports = function (app) {
app.get('/download/terabox', async (req, res) => {
       const { url } = req.query
        try {
            if (!url) {
              return res.status(400).json({ status: false, error: 'Parametro "url" es requerido.' });
            }

            // Prefer yt-dlp for direct URL, fallback to terabox-id flow.
            try {
              const info = await getInfo(url);
              const direct = await getDirectUrl(url, 'best[acodec!=none][vcodec!=none]/best');
              return res.status(200).json({
                status: true,
                result: {
                  title: info.title || null,
                  thumbnail: info.thumbnail || null,
                  url: direct,
                  extractor: info.extractor || info.ie_key || 'yt-dlp'
                }
              });
            } catch {
              const results = await terabox(url);
              if (!results) {
                throw new Error('URL terabox invalida o no soportada.');
              }
              return res.status(200).json({
                status: true,
                result: results.download
              });
            }
        } catch (error) {
            res.status(500).json({ status: false, error: error.message });
        }
});
}
