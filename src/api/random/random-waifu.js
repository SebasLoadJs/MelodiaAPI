module.exports = function(app) {
    async function anim() {
        // waifu.pics cerró y nekos.best bloquea node desde este VPS (Cloudflare TLS).
        // safebooru responde sin problemas.
        try {
            const data = await fetchJson(`https://safebooru.org/index.php?page=dapi&s=post&q=index&json=1&limit=50&tags=1girl+solo`)
            if (!Array.isArray(data) || !data.length) throw new Error('safebooru sin resultados')
            const p = data[Math.floor(Math.random() * data.length)]
            const response = await getBuffer(`https://safebooru.org/images/${p.directory}/${p.image}`)
            return response
        } catch (error) {
            throw error;
        }
    }
    app.get('/random/waifu', async (req, res) => {
        try {
            const pedo = await anim();
            res.writeHead(200, {
                'Content-Type': 'image/png',
                'Content-Length': pedo.length,
            });
            res.end(pedo);
        } catch (error) {
            const msg = error && error.message ? error.message : 'Upstream error'
            return res.status(502).json({ status: false, code: 502, error: msg })
        }
    });
};
