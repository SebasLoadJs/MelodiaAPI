const axios = require('axios');
const cheerio = require('cheerio');
const { getDirectUrl, getInfo } = require('../../lib/ytdlp');

async function capcutdl(url) {
    try {
        const response = await axios.get(url);
        const html = response.data;
        const $ = cheerio.load(html);
        const videoElement = $('video.player-o3g3Ag');
        const videoSrc = videoElement.attr('src');
        const posterSrc = videoElement.attr('poster');
        const title = $('h1.template-title').text().trim();
        const actionsDetail = $('p.actions-detail').text().trim();
        const [date, uses, likes] = actionsDetail.split(',').map(item => item.trim());
        const authorAvatar = $('span.lv-avatar-image img').attr('src');
        const authorName = $('span.lv-avatar-image img').attr('alt');

        if (!videoSrc || !posterSrc || !title || !date || !uses || !likes || !authorAvatar || !authorName) {
            throw new Error('Beberapa elemen penting tidak ditemukan di halaman.');
        }

        return {            
            title: title,
            date: date,
            pengguna: uses,
            likes: likes,
            author: {
                name: authorName,
                avatarUrl: authorAvatar
            },
            videoUrl: videoSrc,
            posterUrl: posterSrc
        };
    } catch (error) {
        console.error('Error fetching video details:', error.message);
        return null;
    }
}

module.exports = function (app) {
app.get('/download/capcut', async (req, res) => {
       const { url } = req.query
        try {
            if (!url) {
              return res.status(400).json({ status: false, error: 'Parametro "url" es requerido.' });
            }

            // Prefer yt-dlp (generic), fallback to page scraping.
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
              const results = await capcutdl(url);
              if (!results) throw new Error('No se pudo extraer el contenido de CapCut.');
              return res.status(200).json({
                status: true,
                result: results
              });
            }
        } catch (error) {
            res.status(500).json({ status: false, error: error.message });
        }
});
}
