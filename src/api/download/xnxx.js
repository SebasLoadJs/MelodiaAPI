const fetch = require("../../lib/safeFetch")
const cheerio = require("cheerio")
const { getDirectUrl, getInfo } = require('../../lib/ytdlp');

function xnxxdl(URL, signal) {
	return new Promise((resolve, reject) => {
		fetch(`${URL}`, {method: 'get', signal})
		.then(res => res.text())
		.then(res => {
			let $ = cheerio.load(res, {
				xmlMode: false
			});
			const title = $('meta[property="og:title"]').attr('content');
			const duration = $('meta[property="og:duration"]').attr('content');
			const image = $('meta[property="og:image"]').attr('content');
			const videoType = $('meta[property="og:video:type"]').attr('content');
			const videoWidth = $('meta[property="og:video:width"]').attr('content');
			const videoHeight = $('meta[property="og:video:height"]').attr('content');
			const info = $('span.metadata').text();
			const videoScript = $('#video-player-bg > script:nth-child(6)').html();
			const files = {
				low: (videoScript.match('html5player.setVideoUrlLow\\(\'(.*?)\'\\);') || [])[1],
				high: videoScript.match('html5player.setVideoUrlHigh\\(\'(.*?)\'\\);' || [])[1],
				HLS: videoScript.match('html5player.setVideoHLS\\(\'(.*?)\'\\);' || [])[1],
				thumb: videoScript.match('html5player.setThumbUrl\\(\'(.*?)\'\\);' || [])[1],
				thumb69: videoScript.match('html5player.setThumbUrl169\\(\'(.*?)\'\\);' || [])[1],
				thumbSlide: videoScript.match('html5player.setThumbSlide\\(\'(.*?)\'\\);' || [])[1],
				thumbSlideBig: videoScript.match('html5player.setThumbSlideBig\\(\'(.*?)\'\\);' || [])[1],
			};
			resolve({
				status: 200,
				result: {
					title,
					URL,
					duration,
					image,
					videoType,
					videoWidth,
					videoHeight,
					info,
					files
				}
			})
		})
		.catch(err => reject({code: 503, status: false, result: err }))
	})
}

function xnxxsearch(query) {
	return new Promise((resolve, reject) => {
		const baseurl = 'https://www.xnxx.com'
		fetch(`${baseurl}/search/${encodeURIComponent(String(query || ''))}/${Math.floor(Math.random() * 3) + 1}`, {method: 'get'})
		.then(ress => ress.text())
		.then(ress1 => {
			let $ = cheerio.load(ress1, {
				xmlMode: false
			});
			let title = [];
			let url = [];
			let desc = [];
			let results = [];

			$('div.mozaique').each(function(a, b) {
				$(b).find('div.thumb').each(function(c, d) {
					url.push(baseurl+$(d).find('a').attr('href').replace("/THUMBNUM/", "/"))
				})
			})
			$('div.mozaique').each(function(a, b) {
				$(b).find('div.thumb-under').each(function(c, d) {
					desc.push($(d).find('p.metadata').text())
					$(d).find('a').each(function(e,f) {
					    title.push($(f).attr('title'))
					})
				})
			})
			for (let i = 0; i < title.length; i++) {
				results.push({
					title: title[i],
					info: desc[i],
					link: url[i]
				})
			}
			resolve({
				code: 200,
				status: true,
				result: results
			})
		})
		.catch(err => reject({code: 503, status: false, result: err }))
	})
}

module.exports = function (app) {
app.get('/search/xnxx', async (req, res) => {
       const { q } = req.query
        try {
            const results = await xnxxsearch(q);
            res.status(200).json({
                status: true,
                result: results.result
            });
        } catch (error) {
            const msg = (error && (error.message || error.msg)) ? (error.message || error.msg) : 'Upstream error'
            return res.status(502).json({ status: false, code: 502, error: msg })
        }
})

app.get('/download/xnxx', async (req, res) => {
       const { url } = req.query
        try {
            if (!url) {
              return res.status(400).json({ status: false, error: 'Parametro "url" es requerido.' });
            }

            // Basic URL validation: only xnxx.com
            let parsed
            try {
              parsed = new URL(String(url))
            } catch {
              return res.status(400).json({ status: false, code: 400, error: 'URL invalida.' })
            }
            const host = String(parsed.hostname || '').toLowerCase()
            if (host !== 'xnxx.com' && !host.endsWith('.xnxx.com')) {
              return res.status(400).json({ status: false, code: 400, error: 'Solo se permiten URLs de XNXX.' })
            }

            // Prefer yt-dlp (generic), fallback to xnxx scraper.
            try {
              const info = await getInfo(url, { signal: req.abortSignal });
              const direct = await getDirectUrl(url, 'best[acodec!=none][vcodec!=none]/best', { signal: req.abortSignal });
              return res.status(200).json({
                status: true,
                result: {
                  title: info.title || null,
                  thumbnail: info.thumbnail || null,
                  url: direct,
                  extractor: info.extractor || info.ie_key || 'yt-dlp'
                }
              });
            } catch {
              if (req.abortSignal && req.abortSignal.aborted) return
              const results = await xnxxdl(url, req.abortSignal);
              return res.status(200).json({
                status: true,
                result: results.result
              });
            }
        } catch (error) {
            if (req.abortSignal && req.abortSignal.aborted) return
            const msg = error && error.message ? error.message : 'Downloader fallo'
            return res.status(502).json({ status: false, code: 502, error: msg });
        }
})
}
