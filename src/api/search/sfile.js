const cheerio = require("cheerio")
 
const sfile = {
    search: async (query, page = 1) => {
        const q = String(query || '').trim()
        if (!q) return []

        const html = await fetchText(
          `https://sfile.mobi/search.php?q=${encodeURIComponent(q)}&page=${encodeURIComponent(String(page || 1))}`,
          { timeout: 15000 }
        )

        const $ = cheerio.load(String(html || ''))
        const arr = []
        $('div.list').each((idx, el) => {
            const a = $(el).find('a')
            const title = a.text().trim()
            const link = a.attr('href')

            const raw = $(el).text().trim()
            const m = raw.match(/\(([^)]+)\)\s*$/)
            const size = m ? String(m[1]).trim() : null

            if (link) arr.push({ title: title || null, size, link })
        })
        return arr
    }
}

module.exports = function (app) {
app.get('/search/sfile', async (req, res) => {
       const { q } = req.query
        try {
            if (!q) return res.status(400).json({ status: false, error: 'Parametro "q" es requerido.' })

            const results = await sfile.search(q)
            return res.status(200).json({ status: true, result: results })
        } catch (error) {
            return res.status(502).json({ status: false, code: 502, error: error && error.message ? error.message : 'Search failed' })
        }
});
}
