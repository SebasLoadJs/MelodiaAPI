const axios = require("axios")
const cheerio = require("cheerio")
const { getDirectUrl, getInfo } = require('../../lib/ytdlp');

function isTwitterHost(hostname) {
    const h = String(hostname || '').toLowerCase()
    return h === 'twitter.com' || h.endsWith('.twitter.com') || h === 'x.com' || h.endsWith('.x.com')
}

async function downloadFromTwitter(id) {
    try {
        const url = 'https://ssstwitter.com';
        const response = await axios.get(url, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36'
            },
            timeout: 15000,
            maxContentLength: 1024 * 1024 * 5
        });

        const $ = cheerio.load(response.data);
        const form = $('form[include-vals]').first();
        const includeVals = String(form.attr('include-vals') || '');
        if (!includeVals) throw new Error('Cannot find include-vals values.');
        const ttMatch = includeVals.match(/tt:'([^']+)'/);
        const tsMatch = includeVals.match(/ts:(\d+)/);

        if (!ttMatch || !tsMatch) throw new Error('Cannot find tt or ts values.');

        const tt = ttMatch[1];
        const ts = tsMatch[1];

        const postData = new URLSearchParams({
            tt: tt,
            ts: ts,
            source: 'form',
            id: id,
            locale: 'en'
        });

        const postResponse = await axios.post(url, postData.toString(), {
            headers: {
                'HX-Request': 'true',
                'HX-Target': 'target',
                'HX-Current-URL': 'https://ssstwitter.com/en',
                'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
                'User-Agent': 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Mobile Safari/537.36',
                'Referer': 'https://ssstwitter.com/result_normal'
            },
            timeout: 20000,
            maxContentLength: 1024 * 1024 * 8
        });

        const $result = cheerio.load(postResponse.data);
        const downloads = [];
        $result('.result_overlay a.download_link').each((i, element) => {
            const text = $result(element).text().trim();
            const href = $result(element).attr('href');
            if (href) {
                downloads.push({ text, url: href });
            }
        });

        const data = {
            title: $result('.result_overlay h2').text().trim(),
            downloads: downloads
        };

        return data;
    } catch (error) {
        console.error('Error:', error);
        throw error;
    }
}

module.exports = function (app) {
app.get('/download/twitter', async (req, res) => {
       const { url } = req.query
         try {
            if (!url) {
                return res.status(400).json({ status: false, error: 'Parametro "url" es requerido.' });
            }

            // Basic URL validation
            let parsed
            try {
                parsed = new URL(String(url))
            } catch {
                return res.status(400).json({ status: false, code: 400, error: 'URL invalida.' })
            }
            if (!/^https?:$/.test(String(parsed.protocol || ''))) {
                return res.status(400).json({ status: false, code: 400, error: 'URL invalida.' })
            }
            if (!isTwitterHost(parsed.hostname)) {
                return res.status(400).json({ status: false, code: 400, error: 'Solo se permiten URLs de Twitter/X.' })
            }

            // Prefer yt-dlp (more stable across sites), fallback to ssstwitter scraper.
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
            } catch (e) {
                const results = await downloadFromTwitter(url);
                if (!results || !Array.isArray(results.downloads) || results.downloads.length === 0) {
                    throw e;
                }
                return res.status(200).json({
                    status: true,
                    result: results.downloads
                });
            }
            } catch (error) {
            const msg = error && error.message ? error.message : 'Downloader fallo'
            const low = String(msg).toLowerCase()
            if (low.includes('no video could be found') || low.includes('no video') || low.includes('no formats')) {
                return res.status(404).json({
                    status: false,
                    code: 404,
                    error: 'No se encontro video en ese tweet.'
                })
            }
            return res.status(502).json({
                status: false,
                code: 502,
                error: msg
            });
            }
});
}
