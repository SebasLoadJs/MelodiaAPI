const axios = require('axios')

// Pinterest bloquea las peticiones directas a su endpoint interno (responde HTML/desafío
// en vez de JSON) desde IPs de datacenter. Se delega en la API pública de siputzx
// (api.siputzx.my.id/api/s/pinterest), que está viva y devuelve resultados estructurados.
async function pinterest2(query) {
	const url = 'https://api.siputzx.my.id/api/s/pinterest?query=' + encodeURIComponent(query)
	const { data } = await axios.get(url, {
		timeout: 20000,
		headers: { Accept: 'application/json' },
		validateStatus: (s) => s >= 200 && s < 500
	})

	if (!data || data.status !== true || !Array.isArray(data.data)) {
		throw new Error('Pinterest no devolvio resultados.')
	}

	return data.data.map(item => ({
		pin: item.pin || (item.id ? 'https://www.pinterest.com/pin/' + item.id : ''),
		link: item.link || '',
		created_at: item.created_at || '',
		id: item.id || '',
		images_url: item.image_url || item.images_url || '',
		video_url: item.video_url || null,
		grid_title: item.grid_title || item.description || ''
	}))
}

module.exports = function(app) {
app.get('/search/pinterest', async (req, res) => {
       const { q } = req.query
        try {
            if (!q) return res.status(400).json({ status: false, code: 400, error: 'Parametro "q" es requerido.' })

            const results = await pinterest2(q);
            return res.status(200).json({ status: true, result: results });
        } catch (error) {
            return res.status(502).json({ status: false, code: 502, error: error.message });
        }
});

};
