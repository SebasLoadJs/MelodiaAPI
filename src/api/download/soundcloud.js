const FormData = require("form-data")
const axios = require("axios")
const cheerio = require("cheerio")
const { getDirectUrl, getInfo } = require('../../lib/ytdlp');
 
const BASE_URL = "https://soundcloudmp3.co";
 
const souncloudDl = {
  process: async (url) => {
    try {
      const form = new FormData();
      form.append("url", url);
 
      const config = {
        headers: {
          ...form.getHeaders(),
        },
      };
 
      const { data: htmlPage } = await axios.post(`${BASE_URL}/result.php`, form, {
        ...config,
        timeout: 20000,
        maxContentLength: 1024 * 1024 * 5
      });
 
      const $ = cheerio.load(htmlPage);
 
      const audioLinkRaw = $(".chbtn").attr("href");
      if (!audioLinkRaw) throw new Error('No se encontro link de descarga.');
      const audioLink = `${BASE_URL}${audioLinkRaw.replace(/title=([^&]+)/, (match, title) => {
        return `title=${String(title || '').replace(/\s+/g, "+")}`;
      })}`;
 
      const artworkLinkRaw = $(".chbtn2").attr("href");
      const artworkLink = artworkLinkRaw ? `${BASE_URL}${artworkLinkRaw}` : null;
 
      const result = {
        title: $(".text-2xl").text().trim(),
        audioBase: $("audio source").attr("src"),
        image: artworkLink,
        download: audioLink,
      };

      if (!result.download) throw new Error('No se encontro URL final de descarga.');
  
      return result;
    } catch (error) {
      throw new Error(`Gagal dapetin data: ${error.message}`);
    }
  },
};

module.exports = function (app) {
app.get('/download/soundcloud', async (req, res) => {
       const { url } = req.query
        try {
            if (!url) {
              return res.status(400).json({ status: false, error: 'Parametro "url" es requerido.' });
            }

            // Prefer yt-dlp (direct audio), fallback to soundcloudmp3.co scraper.
            try {
              const info = await getInfo(url);
              const direct = await getDirectUrl(url, 'bestaudio/best');
              return res.status(200).json({
                status: true,
                result: {
                  title: info.title || null,
                  thumbnail: info.thumbnail || null,
                  url: direct,
                  extractor: info.extractor || info.ie_key || 'yt-dlp'
                }
              });
            } catch (e) {
              const results = await souncloudDl.process(url);
              return res.status(200).json({
                status: true,
                result: results
              });
            }
        } catch (error) {
            res.status(502).json({ status: false, code: 502, error: error.message });
        }
});
}
