const axios = require('axios')
const { getDirectUrl, getInfo } = require('../../lib/ytdlp')

async function resolveFinalUrl(inputUrl) {
	let current = String(inputUrl || '').trim()
	if (!current) return null
	if (!/^https?:\/\//i.test(current)) current = 'https://' + current

	let u
	try {
		u = new URL(current)
	} catch {
		return null
	}
	const host = String(u.hostname || '').toLowerCase()
	const allowedStart = host.endsWith('pinterest.com') || host === 'pin.it'
	if (!allowedStart) return null

	// Follow redirects (pin.it short links).
	try {
		const res = await axios.get(current, {
			maxRedirects: 5,
			timeout: 15000,
			validateStatus: (s) => s >= 200 && s < 400,
			headers: {
				'User-Agent':
					'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
				Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
			}
		})
		// axios already follows redirects; return final URL.
		const finalUrl = (res && res.request && res.request.res && res.request.res.responseUrl) ? res.request.res.responseUrl : current
		try {
			const fu = new URL(finalUrl)
			const fh = String(fu.hostname || '').toLowerCase()
			if (!fh.endsWith('pinterest.com')) return current
		} catch {
			return current
		}
		return finalUrl
	} catch {
		return current
	}
}

function uniq(arr) {
	return Array.from(new Set((arr || []).filter(Boolean)))
}

function extractMediaFromPinterestHtml(html) {
	const text = String(html || '')

	const videos = uniq((text.match(/https:\/\/v\.pinimg\.com\/videos\/[^"]+?\.mp4[^"]*/g) || []))
	const images = uniq((text.match(/https:\/\/(?:i\.)?pinimg\.com\/(?:originals|736x|564x|474x|236x)\/[0-9a-f\/]+\.(?:jpg|jpeg|png|webp)/gi) || []))

	return { videos, images }
}

function extractOgMeta(html) {
	const s = String(html || '')
	const mTitle = s.match(/property=["']og:title["']\s+content=["']([^"']+)["']/i)
	const mImage = s.match(/property=["']og:image["']\s+content=["']([^"']+)["']/i)
	return {
		title: mTitle ? mTitle[1] : null,
		thumbnail: mImage ? mImage[1] : null
	}
}

async function scrapePinterest(url) {
	const finalUrl = await resolveFinalUrl(url)
	if (!finalUrl) throw new Error('URL de Pinterest invalida.')

	// Use shared safe fetch.
	const html = await fetchText(finalUrl, {
		headers: {
			'User-Agent':
				'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
			Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
		}
	})

	const { title, thumbnail } = extractOgMeta(html)
	const { videos, images } = extractMediaFromPinterestHtml(html)

	const media = []
	for (const v of videos) media.push({ type: 'video', url: v })
	for (const i of images) media.push({ type: 'image', url: i })

	return {
		sourceUrl: finalUrl,
		title,
		thumbnail,
		media
	}
}

async function pindlVideo(urls) {
	const payload = {
		endpoint: '/v1/scraper/pinterest/video-downloader',
		url: urls
	}

	try {
		const { data } = await axios.post('https://www.famety.com/v2/fallout-api', payload, {
			headers: {
				'User-Agent':
					'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36'
			},
			timeout: 20000
		})
		return data
	} catch {
		return null
	}
}

module.exports = function (app) {
app.get('/download/pinterest', async (req, res) => {
       const { url } = req.query
        try {
            if (!url) {
              return res.status(400).json({ status: false, error: 'Parametro "url" es requerido.' });
            }

			// Avoid SSRF: only allow pinterest.com or pin.it URLs.
			let parsed
			try {
				parsed = new URL(/^https?:\/\//i.test(String(url)) ? String(url) : `https://${String(url)}`)
			} catch {
				return res.status(400).json({ status: false, code: 400, error: 'URL invalida.' })
			}
			const host = String(parsed.hostname || '').toLowerCase()
			if (!(host.endsWith('pinterest.com') || host === 'pin.it')) {
				return res.status(400).json({ status: false, code: 400, error: 'Solo se permiten URLs de Pinterest.' })
			}

            // Prefer yt-dlp, fallback to HTML scrape, then famety.
            try {
              const info = await getInfo(url);
              // Pinterest can be image-only or video; pick best available.
              const direct = await getDirectUrl(url, 'best[acodec!=none][vcodec!=none]/best/best[ext=mp4]/best');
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
              try {
                const scraped = await scrapePinterest(url)
                if (scraped && Array.isArray(scraped.media) && scraped.media.length) {
                  return res.status(200).json({ status: true, result: scraped })
                }
              } catch (_) {}

              const results = await pindlVideo(url);
              const out = results && results.data;
              if (!out) throw new Error('No se pudo extraer el contenido de Pinterest.');
              return res.status(200).json({ status: true, result: out });
            }
        } catch (error) {
            res.status(502).json({ status: false, code: 502, error: error.message });
        }
});
}
