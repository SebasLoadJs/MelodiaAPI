const axios = require('axios');
const cheerio = require('cheerio');

function cleanText(value) {
    return String(value || '')
        .replace(/[\uE000-\uF8FF]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
}

async function searchGoogleImages(query, limit) {
    const q = String(query || '').trim();
    if (!q) return [];

    const maxItems = Math.min(50, Math.max(1, Number(limit) || 20));
    const { data } = await axios.get('https://www.bing.com/images/search', {
        timeout: 15000,
        headers: {
            'User-Agent':
                'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
            'Accept-Language': 'en-US,en;q=0.9',
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
        },
        params: {
            q,
            form: 'HDRSC3',
            first: 1
        }
    });

    const $ = cheerio.load(String(data || ''));
    const results = [];
    const seen = new Set();

    $('.iusc').each((_, el) => {
        if (results.length >= maxItems) return false;

        const rawMeta = $(el).attr('m');
        if (!rawMeta) return undefined;

        try {
            const meta = JSON.parse(rawMeta);
            const image = String(meta.murl || '').trim();
            if (!image || seen.has(image)) return undefined;

            seen.add(image);
            results.push({
                title: cleanText(meta.t) || null,
                source: cleanText(meta.desc) || null,
                url: image,
                image,
                thumbnail: String(meta.turl || '').trim() || null,
                link: String(meta.purl || '').trim() || null
            });
        } catch {
            // Ignore malformed metadata blocks.
        }

        return undefined;
    });

    return results;
}

module.exports = function (app) {
app.get('/search/gimage', async (req, res) => {
       const { q, limit } = req.query
        try {
            const results = await searchGoogleImages(q, limit);
            return res.status(200).json({
                status: true,
                result: results
            });
        } catch (error) {
            const msg = error && error.message ? error.message : 'Upstream error'
            return res.status(502).json({ status: false, code: 502, error: msg })
        }
});
}
