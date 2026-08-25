const axios = require('axios');
const qs = require('qs');
const cheerio = require('cheerio');

function normalizeHttpUrl(input) {
  const raw = String(input || '').trim();
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  return 'https://' + raw;
}

// Fallback: scraper directo de getsnackvideo.com (a veces cambia/bloquea).
async function snackvideoScraper(url) {
  const inputUrl = normalizeHttpUrl(url);
  if (!inputUrl) throw new Error('Parametro "url" es requerido.');

  let data = qs.stringify({
    'ic-request': 'true',
    'id': inputUrl,
    'locale': 'id',
    'ic-element-id': 'main_page_form',
    'ic-id': '1',
    'ic-target-id': 'active_container',
    'ic-trigger-id': 'main_page_form',
    'ic-current-url': '/id/how-to-download-snack-video',
    'ic-select-from-response': '#id1',
    '_method': 'POST'
  });

  let config = {
    method: 'POST',
    url: 'https://getsnackvideo.com/results',
    headers: {
      'User-Agent': 'Mozilla/5.0 (Linux; Android 8.1.0; CPH1803; Build/OPM1.171019.026) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.4280.141 Mobile Safari/537.36 KiToBrowser/124.0',
      'Accept': 'text/html-partial, */*; q=0.9',
      'accept-language': 'id-ID',
      'referer': 'https://getsnackvideo.com/id/how-to-download-snack-video',
      'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'x-ic-request': 'true',
      'x-http-method-override': 'POST',
      'x-requested-with': 'XMLHttpRequest',
      'origin': 'https://getsnackvideo.com',
      'alt-used': 'getsnackvideo.com',
      'sec-fetch-dest': 'empty',
      'sec-fetch-mode': 'cors',
      'sec-fetch-site': 'same-origin',
      'priority': 'u=0',
      'te': 'trailers',
      'Cookie': '_ga_TBLWJYRGPZ=GS1.1.1736227224.1.1.1736227279.0.0.0; _ga=GA1.1.1194697262.1736227224'
    },
    data: data,
    timeout: 20000,
    maxRedirects: 5,
    maxContentLength: 1024 * 1024 * 5,
    validateStatus: (s) => s >= 200 && s < 400
  };

  const response = await axios.request(config);
  const $ = cheerio.load(String(response.data || ''));

  // Prefer without watermark, fallback to any download link.
  const downloadUrl =
    $('.download_link.without_watermark').attr('href')
    || $('.download_link').first().attr('href')
    || '';
  const thumbnail = $('.img_thumb img').attr('src') || null;

  if (!downloadUrl) {
    throw new Error('No se pudo extraer el link de descarga de SnackVideo.');
  }

  return {
    thumbnail,
    downloadUrl,
    url: downloadUrl
  };
}

// Primario: API pública de siputzx (más estable que el scraper directo).
async function snackvideoSiputzx(url) {
  const inputUrl = normalizeHttpUrl(url);
  if (!inputUrl) throw new Error('Parametro "url" es requerido.');

  const api = 'https://api.siputzx.my.id/api/d/snackvideo?url=' + encodeURIComponent(inputUrl);
  const { data } = await axios.get(api, {
    timeout: 25000,
    headers: { Accept: 'application/json' },
    validateStatus: (s) => s >= 200 && s < 500
  });

  if (!data || data.status !== true || !data.data) {
    throw new Error('siputzx snackvideo sin resultado.');
  }

  const d = data.data;
  const downloadUrl = d.videoUrl || d.url || d.download || d.hd || d.sd || '';
  if (!downloadUrl) throw new Error('siputzx snackvideo sin link.');

  return {
    thumbnail: d.thumbnail || d.cover || null,
    downloadUrl,
    url: downloadUrl,
    title: d.title || null
  };
}

// Intenta siputzx; si falla, cae al scraper directo de getsnackvideo.com.
async function snackvideo(url) {
  try {
    return await snackvideoSiputzx(url);
  } catch (primaryErr) {
    try {
      return await snackvideoScraper(url);
    } catch (fallbackErr) {
      throw new Error(
        'No se pudo extraer SnackVideo (siputzx: ' + primaryErr.message +
        ' | scraper: ' + fallbackErr.message + ')'
      );
    }
  }
}

module.exports = function (app) {
app.get('/download/snackvideo', async (req, res) => {
       const { url } = req.query
         try {
             const results = await snackvideo(url);
             res.status(200).json({
                 status: true,
                 result: results
             });
         } catch (error) {
            res.status(502).json({
              status: false,
              code: 502,
              error: error && error.message ? error.message : 'Downloader fallo'
            });
         }
});
}
