const axios = require('axios');

// El host original (api.waifu.pics) dejó de resolver. Se usa purrbot.site, que está vivo
// y devuelve { link } con la URL del CDN; luego se descarga el buffer de imagen.
module.exports = function(app) {
    const CATEGORIES = ['neko', 'blowjob', 'anal', 'yuri', 'solo', 'cum'];

    async function fetchLink(category) {
        const r = await axios.get(`https://purrbot.site/api/img/nsfw/${category}/img`, {
            timeout: 12000,
            headers: { Accept: 'application/json' },
            validateStatus: (s) => s >= 200 && s < 500
        });
        if (r.status === 200 && r.data && r.data.link) return r.data.link;
        throw new Error(`purrbot ${category} status ${r.status}`);
    }

    async function anim() {
        const pick = CATEGORIES[Math.floor(Math.random() * CATEGORIES.length)];
        let link;
        try {
            link = await fetchLink(pick);
        } catch {
            // Fallback a la categoría más estable.
            link = await fetchLink('neko');
        }
        const img = await axios.get(link, {
            responseType: 'arraybuffer',
            timeout: 15000,
            validateStatus: (s) => s >= 200 && s < 400
        });
        return Buffer.from(img.data);
    }

    app.get('/random/nsfw', async (req, res) => {
        try {
            const buf = await anim();
            res.writeHead(200, {
                'Content-Type': 'image/jpeg',
                'Content-Length': buf.length,
            });
            res.end(buf);
        } catch (error) {
            const msg = error && error.message ? error.message : 'Upstream error'
            return res.status(502).json({ status: false, code: 502, error: msg })
        }
    });
};
