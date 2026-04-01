const axios = require('axios')
const { getDirectAudioUrl, getDirectVideoUrl, getInfo } = require('../../lib/ytdlp')

function apiError(res, err, opts = {}) {
	if (typeof sendApiError === 'function') return sendApiError(res, err, opts)
	const status = Number(opts && opts.status) || 500
	const msg = err && err.message ? String(err.message) : 'Internal Error'
	return res.status(status).json({ status: false, code: status, error: msg })
}

function isAllowedMediaHost(hostname) {
	const h = String(hostname || '').toLowerCase()
	return (
		h.endsWith('.googlevideo.com') ||
		h === 'googlevideo.com' ||
		h.endsWith('.ymcdn.org') ||
		h === 'ymcdn.org'
	)
}

async function streamUpstream(req, res, directUrl) {
	let u
	try {
		u = new URL(String(directUrl))
	} catch {
		return res.status(502).json({
			status: false,
			code: 502,
			error: 'Bad upstream URL'
		})
	}
	if (!isAllowedMediaHost(u.hostname)) {
		return res.status(502).json({
			status: false,
			code: 502,
			error: 'Upstream host not allowed'
		})
	}
	const range = req.headers.range
	let upstream
	try {
		upstream = await axios({
			method: 'GET',
			url: u.toString(),
			headers: {
				'User-Agent':
					'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
				Accept: '*/*',
				...(range ? { Range: range } : {})
			},
			responseType: 'stream',
			timeout: 20000,
			maxRedirects: 5,
			validateStatus: (s) => s >= 200 && s < 400
		})
	} catch (e) {
		const status = e && e.response ? e.response.status : 502
		const code = status === 404 ? 404 : 502
		return res.status(code).json({
			status: false,
			code,
			error: 'Upstream error'
		})
	}

	const h = upstream.headers || {}
	if (h['content-type']) res.setHeader('Content-Type', h['content-type'])
	if (h['content-length']) res.setHeader('Content-Length', h['content-length'])
	if (h['accept-ranges']) res.setHeader('Accept-Ranges', h['accept-ranges'])
	if (h['content-range']) res.setHeader('Content-Range', h['content-range'])
	if (h['etag']) res.setHeader('ETag', h['etag'])
	if (h['last-modified']) res.setHeader('Last-Modified', h['last-modified'])
	res.setHeader('Cache-Control', 'no-store')

	res.status(upstream.status || (range ? 206 : 200))

	upstream.data.on('error', () => {
		try { res.destroy() } catch { }
	})
	req.on('close', () => {
		try { upstream.data.destroy() } catch { }
	})

	return upstream.data.pipe(res)
}

async function resolveRedirectOnce(url) {
    try {
        const res = await axios.get(url, {
            maxRedirects: 0,
            timeout: 12000,
            validateStatus: (s) => s >= 200 && s < 400
        })
        const loc = res && res.headers ? (res.headers.location || res.headers.Location) : null
        return loc || url
    } catch {
        return url
    }
}

async function Ytdll(url, type) {
    const headers = {
        "accept": "*/*",
        "accept-language": "id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7",
        "sec-ch-ua": '"Not A(Brand";v="8", "Chromium";v="132"',
        "sec-ch-ua-mobile": "?1",
        "sec-ch-ua-platform": '"Android"',
        "sec-fetch-dest": "empty",
        "sec-fetch-mode": "cors",
        "sec-fetch-site": "cross-site",
        "Referer": "https://id.ytmp3.mobi/",
        "Referrer-Policy": "strict-origin-when-cross-origin"
    }

    const randomKarakter = async (length) => {
        const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
        let result = ''
        for (let i = 0; i < length; i++) {
            result += chars.charAt(Math.floor(Math.random() * chars.length))
        }
        return result
    }

    const initial = await axios.get(`https://d.ymcdn.org/api/v1/init?p=y&23=1llum1n471&_=${Math.random()}`, { headers })
    const init = initial.data

    const id = url.match(/(?:youtu\.be\/|youtube\.com\/(?:.*v=|.*\/|.*embed\/))([^&?/]+)/)?.[1]

    let mp4_ = init.convertURL+`&v=${id}&f=mp4&_=${Math.random()}`
    let mp3_ = init.convertURL+`&v=${id}&f=mp3&_=${Math.random()}`

    const mp4__ = await axios.get(mp4_, { headers })
    const mp3__ = await axios.get(mp3_, { headers })

    let info = {}
    while (true) {
        let j = await axios.get(mp3__.data.progressURL, { headers })
        info = j.data
        if (info.progress == 3) break
    }

    return {
        title: info.title,
        mp3: mp3__.data.downloadURL, 
        mp4: mp4__.data.downloadURL
    }
}

module.exports = function (app) {
app.get('/download/ytdl', async (req, res) => {
       const { url } = req.query
        try {
			const base = `${req.protocol}://${req.get('host')}`
			const raw = String(req.query.raw || '') === '1'
			const type = String(req.query.type || '').toLowerCase()

			if (raw) {
				let direct = null
				try {
					direct = type === 'mp4' ? await getDirectVideoUrl(url) : await getDirectAudioUrl(url)
				} catch {
					const results = await Ytdll(url)
					direct = type === 'mp4' ? results.mp4 : results.mp3
					if (direct) direct = await resolveRedirectOnce(direct)
				}
				if (!direct) return apiError(res, new Error('No direct url'), { status: 502, upstream: true })
				return streamUpstream(req, res, direct)
			}

            try {
                const [mp3, mp4, info] = await Promise.all([
                    getDirectAudioUrl(url),
                    getDirectVideoUrl(url),
                    getInfo(url)
                ])

                const result = {
                    title: info.title || null,
                    mp3: `${base}/download/ytdl?url=${encodeURIComponent(String(url || ''))}&type=mp3&raw=1`,
                    mp4: `${base}/download/ytdl?url=${encodeURIComponent(String(url || ''))}&type=mp4&raw=1`,
                    source: 'yt-dlp'
                }

                return res.status(200).json({
                    status: true,
                    result
                })
            } catch (_) {
                const results = await Ytdll(url);
                results.mp3 = await resolveRedirectOnce(results.mp3)
                results.mp4 = await resolveRedirectOnce(results.mp4)
                results.source = 'ymcdn'

                if (results.mp3) results.mp3 = `${base}/download/ytdl?url=${encodeURIComponent(String(url || ''))}&type=mp3&raw=1`
                if (results.mp4) results.mp4 = `${base}/download/ytdl?url=${encodeURIComponent(String(url || ''))}&type=mp4&raw=1`
                 
                return res.status(200).json({
                    status: true,
                    result: results
                });
            }

		} catch (error) {
			const msg = error && error.message ? error.message : 'Upstream error'
			return res.status(502).json({ status: false, code: 502, error: msg })
		}
	});
}
