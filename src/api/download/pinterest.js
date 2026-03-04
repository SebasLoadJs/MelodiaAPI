const axios = require("axios")
const { getDirectUrl, getInfo } = require('../../lib/ytdlp');

async function pindlVideo(urls) {
  const payload = {
    "endpoint": "/v1/scraper/pinterest/video-downloader", 
    "url": urls
  };
 
  const config = {
    headers: {
      "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36"
    }
  };
 
  try {
    const { data } = await axios.post("https://www.famety.com/v2/fallout-api", payload, config);
    return data
  } catch (error) {
    console.error("Error during the request:", error);
  }
};

module.exports = function (app) {
app.get('/download/pinterest', async (req, res) => {
       const { url } = req.query
        try {
            if (!url) {
              return res.status(400).json({ status: false, error: 'Parametro "url" es requerido.' });
            }

            // Prefer yt-dlp, fallback to famety scraper.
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
              const results = await pindlVideo(url);
              const out = results && results.data;
              if (!out) throw new Error('No se pudo extraer el contenido de Pinterest.');
              return res.status(200).json({
                status: true,
                result: out
              });
            }
        } catch (error) {
            res.status(500).json({ status: false, error: error.message });
        }
});
}
