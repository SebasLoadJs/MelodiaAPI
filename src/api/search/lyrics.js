const cheerio = require('cheerio')

async function lirikLagu(query) {
	const searchHtml = await fetchText(
		`https://www.gitagram.com/?s=${encodeURIComponent(String(query || '')).replace(/%20/g, '+')}`
	)
	const $ = cheerio.load(searchHtml)

	const $url = $('table.table > tbody > tr').eq(0).find('td').eq(0).find('a').eq(0)
	if ($url.length === 0) return null

	const url = $url.attr('href')
	if (!url) return null

	const songHtml = await fetchText(url)
	const $song = cheerio.load(songHtml)
	const $hcontent = $song('div.hcontent')

	const artist = $hcontent.find('div > a > span.subtitle').text().trim()
	const artistUrl = $hcontent.find('div > a').attr('href') || null
	const title = $hcontent.find('h1.title').text().trim()
	const chord = $song('div.content > pre').text().trim()

	const lyrics = chord
		.replace(/\[(.+?)\]/g, '')
		.replace(/[A-G][#b]?[mM]?[7]?/g, '')
		.replace(/\n+/g, '\n')
		.trim()

	return {
		url,
		artist: artist || null,
		artistUrl,
		title: title || null,
		lyrics: lyrics || null
	}
}

module.exports = function (app) {
	app.get('/search/lyrics', async (req, res) => {
		const { q } = req.query
		try {
			if (!q) {
				return res.status(400).json({ status: false, code: 400, error: 'Parametro "q" es requerido.' })
			}

			const results = await lirikLagu(q)
			if (!results || !results.lyrics) {
				// Keep compatibility: 200 with a friendly message.
				return res.status(200).json({
					status: true,
					result: 'Letra no encontrada, intenta con otra canción.'
				})
			}

			return res.status(200).json({
				status: true,
				result: results.lyrics
			})
		} catch (error) {
			return res.status(502).json({ status: false, code: 502, error: error.message })
		}
	})
}
