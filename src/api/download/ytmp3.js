const axios = require('axios')
const fetch = require('node-fetch')
const { getDirectAudioUrl, getDirectVideoUrl, getInfo } = require('../../lib/ytdlp')
const { spawn } = require('child_process')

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

async function transcodeToMp3(req, res, directUrl) {
	let u
	try {
		u = new URL(String(directUrl))
	} catch {
		return apiError(res, new Error('Bad upstream URL'), { status: 502, upstream: true })
	}

	if (!isAllowedMediaHost(u.hostname)) {
		return apiError(res, new Error('Upstream host not allowed'), { status: 502, upstream: true })
	}

	// MP3 transcoding is not seekable; ignore Range to avoid broken playback.
	let upstream
	try {
		upstream = await axios({
			method: 'GET',
			url: u.toString(),
			headers: {
				'User-Agent':
					'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
				Accept: '*/*'
			},
			responseType: 'stream',
			timeout: 20000,
			maxRedirects: 5,
			validateStatus: (s) => s >= 200 && s < 400
		})
	} catch (e) {
		const status = e && e.response ? e.response.status : 502
		const code = status === 404 ? 404 : 502
		return apiError(res, e, { status: code, upstream: true, fallback: 'Upstream error' })
	}

	res.status(200)
	res.setHeader('Content-Type', 'audio/mpeg')
	res.setHeader('Cache-Control', 'no-store')

	const ff = spawn('ffmpeg', [
		'-hide_banner',
		'-loglevel',
		'error',
		'-i',
		'pipe:0',
		'-vn',
		'-ac',
		'2',
		'-ar',
		'44100',
		'-b:a',
		'128k',
		'-f',
		'mp3',
		'pipe:1'
	])

	const cleanup = () => {
		try { upstream.data.destroy() } catch { }
		try { ff.stdin.destroy() } catch { }
		try { ff.stdout.destroy() } catch { }
		try { ff.kill('SIGKILL') } catch { }
		try { res.destroy() } catch { }
	}

	ff.on('error', cleanup)
	ff.stdin.on('error', cleanup)
	ff.stdout.on('error', cleanup)
	upstream.data.on('error', cleanup)
	req.on('close', cleanup)

	upstream.data.pipe(ff.stdin)
	ff.stdout.pipe(res)
}

async function streamUpstream(req, res, directUrl) {
	let u
	try {
		u = new URL(String(directUrl))
	} catch {
		return apiError(res, new Error('Bad upstream URL'), { status: 502, upstream: true })
	}

	if (!isAllowedMediaHost(u.hostname)) {
		return apiError(res, new Error('Upstream host not allowed'), { status: 502, upstream: true })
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
		return apiError(res, e, { status: code, upstream: true, fallback: 'Upstream error' })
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

async function ytmp3(url) {
    const headers = {
        "accept": "*/*",
        "accept-language": "id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7",
        "sec-ch-ua": "\"Not A(Brand\";v=\"8\", \"Chromium\";v=\"132\"",
        "sec-ch-ua-mobile": "?1",
        "sec-ch-ua-platform": "\"Android\"",
        "sec-fetch-dest": "empty",
        "sec-fetch-mode": "cors",
        "sec-fetch-site": "cross-site",
        "Referer": "https://id.ytmp3.mobi/",
        "Referrer-Policy": "strict-origin-when-cross-origin"
    };

    try {
        const initial = await fetch(`https://d.ymcdn.org/api/v1/init?p=y&23=1llum1n471&_=${Math.random()}`, { headers });
        const init = await initial.json();

        const id = url.match(/(?:youtu\.be\/|youtube\.com\/(?:.*v=|.*\/|.*embed\/))([^&?/]+)/)?.[1];
        if (!id) throw new Error("Gagal mengambil ID video.");

        let format = 'mp3';
        let convertURL = `${init.convertURL}&v=${id}&f=${format}&_=${Math.random()}`;

        const converts = await fetch(convertURL, { headers });
        const convert = await converts.json();

        let info = {};
        for (let i = 0; i < 5; i++) {
            const j = await fetch(convert.progressURL, { headers });
            info = await j.json();
            if (info.progress === 3) break;
        }

        if (!convert.downloadURL) throw new Error('Provider no devolvio downloadURL.')

        return {
            url: await resolveRedirectOnce(convert.downloadURL),
            title: info.title
        };
    } catch (error) {
        console.error('Terjadi kesalahan:', error);
        throw error;
    }
}


async function ytmp4(url) {
    const headers = {
        "accept": "*/*",
        "accept-language": "id-ID,id;q=0.9,en-US;q=0.8,en;q=0.7",
        "sec-ch-ua": "\"Not A(Brand\";v=\"8\", \"Chromium\";v=\"132\"",
        "sec-ch-ua-mobile": "?1",
        "sec-ch-ua-platform": "\"Android\"",
        "sec-fetch-dest": "empty",
        "sec-fetch-mode": "cors",
        "sec-fetch-site": "cross-site",
        "Referer": "https://id.ytmp3.mobi/",
        "Referrer-Policy": "strict-origin-when-cross-origin"
    };

    try {
        const initial = await fetch(`https://d.ymcdn.org/api/v1/init?p=y&23=1llum1n471&_=${Math.random()}`, { headers });
        const init = await initial.json();

        const id = url.match(/(?:youtu\.be\/|youtube\.com\/(?:.*v=|.*\/|.*embed\/))([^&?/]+)/)?.[1];
        if (!id) throw new Error("Gagal mengambil ID video.");

        let format = 'mp4';
        let convertURL = `${init.convertURL}&v=${id}&f=${format}&_=${Math.random()}`;

        const converts = await fetch(convertURL, { headers });
        const convert = await converts.json();

        let info = {};
        for (let i = 0; i < 5; i++) {
            const j = await fetch(convert.progressURL, { headers });
            info = await j.json();
            if (info.progress === 3) break;
        }

        if (!convert.downloadURL) throw new Error('Provider no devolvio downloadURL.')

        return {
            url: await resolveRedirectOnce(convert.downloadURL),
            title: info.title
        };
    } catch (error) {
        console.error('Terjadi kesalahan:', error);
        throw error;
    }
}

module.exports = function (app) {
app.get('/download/ytmp3', async (req, res) => {
       const { url } = req.query
        try {
			const raw = String(req.query.raw || '') === '1'
			const format = String(req.query.format || 'mp3').toLowerCase()
            try {
                const directUrl = await getDirectAudioUrl(url)

				if (raw) {
					if (format === 'mp3') return transcodeToMp3(req, res, directUrl)
					return streamUpstream(req, res, directUrl)
				}

                const base = `${req.protocol}://${req.get('host')}`
                return res.status(200).json({
                    status: true,
					result: `${base}/download/ytmp3?url=${encodeURIComponent(String(url || ''))}&raw=1&format=${encodeURIComponent(format)}`,
                    source: 'yt-dlp'
                })
            } catch (_) {
                const results = await ytmp3(url);

				if (raw) {
					if (format === 'mp3') return transcodeToMp3(req, res, results.url)
					return streamUpstream(req, res, results.url)
				}

                const base = `${req.protocol}://${req.get('host')}`
                return res.status(200).json({
                    status: true,
					result: `${base}/download/ytmp3?url=${encodeURIComponent(String(url || ''))}&raw=1&format=${encodeURIComponent(format)}`,
                    source: 'ymcdn'
                });
            }
        } catch (error) {
			return apiError(res, error, { upstream: true, fallback: 'Upstream error' })
        }
});

app.get('/download/ytmp4', async (req, res) => {
       const { url } = req.query
        try {
            const raw = String(req.query.raw || '') === '1'
            try {
                const directUrl = await getDirectVideoUrl(url)

				if (raw) {
					return streamUpstream(req, res, directUrl)
				}

                const base = `${req.protocol}://${req.get('host')}`
                return res.status(200).json({
                    status: true,
                    result: `${base}/download/ytmp4?url=${encodeURIComponent(String(url || ''))}&raw=1`,
                    source: 'yt-dlp'
                })
            } catch (_) {
                const results = await ytmp4(url);

				if (raw) {
					return streamUpstream(req, res, results.url)
				}

                const base = `${req.protocol}://${req.get('host')}`
                return res.status(200).json({
                    status: true,
                    result: `${base}/download/ytmp4?url=${encodeURIComponent(String(url || ''))}&raw=1`,
                    source: 'ymcdn'
                });
            }
        } catch (error) {
			return apiError(res, error, { upstream: true, fallback: 'Upstream error' })
        }
});
}
