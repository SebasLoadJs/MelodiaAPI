const axios = require('axios')
const cheerio = require('cheerio')

const sfile = {
    search: async (query, page = 1) => {
        const q = String(query || '').trim()
        const currentPage = Math.max(1, Number(page) || 1)
        if (!q) return []

        const { data } = await axios.get('https://sfile.mobi/search.php', {
          timeout: 30000,
          maxRedirects: 5,
          validateStatus: (status) => status >= 200 && status < 400,
          headers: {
            'User-Agent':
              'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.9'
          },
          params: {
            q,
            page: currentPage
          }
        })

        const $ = cheerio.load(String(data || ''))
        const arr = []
        const seen = new Set()

        $('a.search-result-link.block').each((idx, el) => {
            const title = $(el).text().replace(/\s+/g, ' ').trim()
            const link = String($(el).attr('data-file-url') || $(el).attr('href') || '').trim()
            if (!link || seen.has(link)) return

            seen.add(link)

            const metaText = $(el).siblings('p').first().text().replace(/\s+/g, ' ').trim()
            const [sizePart, datePart] = metaText.split('•').map((part) => String(part || '').trim())

            arr.push({
                title: title || null,
                size: sizePart || null,
                date: datePart || null,
                link
            })
        })

        return arr
    }
}

module.exports = function (app) {
app.get('/search/sfile', async (req, res) => {
       const { q, page } = req.query
        try {
            if (!q) return res.status(400).json({ status: false, error: 'Parametro "q" es requerido.' })

            const results = await sfile.search(q, page)
            return res.status(200).json({ status: true, result: results })
        } catch (error) {
            return res.status(502).json({ status: false, code: 502, error: error && error.message ? error.message : 'Search failed' })
        }
});
}
