const axios = require('axios');
const cheerio = require('cheerio');

const OTADOMAIN_CANDIDATES = [
	'https://otakudesu.cloud',
	'https://otakudesu.lol',
	'https://otakudesu.bid',
	'https://otakudesu.moe'
]

async function fetchHtml(pathname) {
	let lastErr = null
	for (const base of OTADOMAIN_CANDIDATES) {
		try {
			const url = base.replace(/\/+$/, '') + pathname
			const { data } = await axios.get(url, {
				headers: {
					'User-Agent':
						'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
					Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
				},
				timeout: 15000,
				maxRedirects: 5,
				validateStatus: (s) => s >= 200 && s < 400
			})
			return { base, html: data }
		} catch (e) {
			lastErr = e
		}
	}
	throw lastErr || new Error('Upstream fetch failed')
}

// ================= SCRAPE FUNCTIONS =================

// 1. Scrape Ongoing Anime
async function scrapeOngoingAnime() {
    const { html } = await fetchHtml('/');
    const $ = cheerio.load(html);
    const results = [];
    $('.venz ul li').each((_, element) => {
        const episode = $(element).find('.epz').text().trim();
        const type = $(element).find('.epztipe').text().trim();
        const date = $(element).find('.newnime').text().trim();
        const title = $(element).find('.jdlflm').text().trim();
        const link = $(element).find('a').attr('href');
        const image = $(element).find('img').attr('src');
        results.push({ episode, type, date, title, link, image });
    });
    return results;
}

// 2. Scrape Search Results
async function scrapeAnimeSearch(query) {
    const { html } = await fetchHtml(`/?s=${encodeURIComponent(String(query || ''))}&post_type=anime`);
    const $ = cheerio.load(html);
    const animeList = [];
    $('.chivsrc li').each((_, element) => {
        const title = $(element).find('h2 a').text().trim();
        const link = $(element).find('h2 a').attr('href');
        const imageUrl = $(element).find('img').attr('src');
        const genres = $(element).find('.set').first().text().replace('Genres : ', '').trim();
        const status = $(element).find('.set').eq(1).text().replace('Status : ', '').trim();
        const rating = $(element).find('.set').eq(2).text().replace('Rating : ', '').trim() || 'N/A';
        animeList.push({ title, link, imageUrl, genres, status, rating });
    });
    return animeList;
}

// 3. Scrape Detail Anime
async function scrapeAnimeDetail(url) {
    const { data } = await axios.get(url, { timeout: 15000, maxRedirects: 5 });
    const $ = cheerio.load(data);
    const animeInfo = {
        title: $('.fotoanime .infozingle p span b:contains("Judul")').parent().text().replace('Judul: ', '').trim(),
        japaneseTitle: $('.fotoanime .infozingle p span b:contains("Japanese")').parent().text().replace('Japanese: ', '').trim(),
        score: $('.fotoanime .infozingle p span b:contains("Skor")').parent().text().replace('Skor: ', '').trim(),
        producer: $('.fotoanime .infozingle p span b:contains("Produser")').parent().text().replace('Produser: ', '').trim(),
        type: $('.fotoanime .infozingle p span b:contains("Tipe")').parent().text().replace('Tipe: ', '').trim(),
        status: $('.fotoanime .infozingle p span b:contains("Status")').parent().text().replace('Status: ', '').trim(),
        totalEpisodes: $('.fotoanime .infozingle p span b:contains("Total Episode")').parent().text().replace('Total Episode: ', '').trim(),
        duration: $('.fotoanime .infozingle p span b:contains("Durasi")').parent().text().replace('Durasi: ', '').trim(),
        releaseDate: $('.fotoanime .infozingle p span b:contains("Tanggal Rilis")').parent().text().replace('Tanggal Rilis: ', '').trim(),
        studio: $('.fotoanime .infozingle p span b:contains("Studio")').parent().text().replace('Studio: ', '').trim(),
        genres: $('.fotoanime .infozingle p span b:contains("Genre")').parent().text().replace('Genre: ', '').trim(),
        imageUrl: $('.fotoanime img').attr('src')
    };

    const episodes = [];
    $('.episodelist ul li').each((_, element) => {
        const episodeTitle = $(element).find('span a').text();
        const episodeLink = $(element).find('span a').attr('href');
        const episodeDate = $(element).find('.zeebr').text();
        episodes.push({ title: episodeTitle, link: episodeLink, date: episodeDate });
    });

    return { animeInfo, episodes };
}

// 4. Scrape Download Links
async function scrapeDownloadLinks(url) {
    const { data } = await axios.get(url, { timeout: 15000, maxRedirects: 5 });
    const $ = cheerio.load(data);
    const episodeInfo = {
        title: $('.download h4').text().trim(),
        downloads: []
    };

    $('.download ul li').each((_, element) => {
        const quality = $(element).find('strong').text().trim();
        $(element).find('a').each((_, el) => {
            episodeInfo.downloads.push({
                quality,
                link: $(el).attr('href'),
                host: $(el).text().trim()
            });
        });
    });

    return episodeInfo;
}

// ================= ROUTES =================

module.exports = function(app) {
    // Ongoing
    app.get('/anime/ongoing', async (req, res) => {
        try {
            const results = await scrapeOngoingAnime();
            res.json({ status: true, results });
        } catch (err) {
            console.error(err);
            res.status(502).json({ status: false, code: 502, error: 'Upstream error fetching ongoing anime' });
        }
    });

    // Search
    app.get('/anime/search', async (req, res) => {
        const query = req.query.q;
        if (!query) return res.status(400).json({ status: false, error: 'Query (q) is required' });

        try {
            const results = await scrapeAnimeSearch(query);
            res.json({ status: true, results });
        } catch (err) {
            console.error(err);
            res.status(500).json({ status: false, error: 'Error searching anime' });
        }
    });

    // Detail
    app.get('/anime/detail', async (req, res) => {
        const { url } = req.query;
        if (!url) return res.status(400).json({ status: false, error: 'Anime URL is required' });

        try {
            const { animeInfo, episodes } = await scrapeAnimeDetail(url);
            res.json({ status: true, animeInfo, episodes });
        } catch (err) {
            console.error(err);
            res.status(500).json({ status: false, error: 'Error fetching anime details' });
        }
    });

    // Download
    app.get('/anime/download', async (req, res) => {
        const { url } = req.query;
        if (!url) return res.status(400).json({ status: false, error: 'Episode URL is required' });

        try {
            const episodeInfo = await scrapeDownloadLinks(url);
            res.json({ status: true, episodeInfo });
        } catch (err) {
            console.error(err);
            res.status(500).json({ status: false, error: 'Error fetching download links' });
        }
    });
};
