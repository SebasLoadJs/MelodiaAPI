const axios = require('axios')
const { spawn } = require('child_process')
const fs = require('fs')
const path = require('path')
const os = require('os')
const { getDirectAudioUrl, getDirectVideoUrl, getInfo } = require('../../lib/ytdlp')
const { buildSelfApiUrl } = require('../../lib/apiUrlAuth')
const { setAttachmentHeaders } = require('../../lib/downloadResponse')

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
	setAttachmentHeaders(req, res, {
		fallbackBase: 'media',
		fallbackExt: String(req.query.type || '').toLowerCase() === 'mp4' ? 'mp4' : 'm4a',
		contentType: h['content-type']
	})

	res.status(upstream.status || (range ? 206 : 200))

	upstream.data.on('error', () => {
		try { res.destroy() } catch { }
	})
	req.on('close', () => {
		try { upstream.data.destroy() } catch { }
	})

	return upstream.data.pipe(res)
}

async function downloadToBuffer(directUrl, timeoutMs = 120000) {
	let u
	try {
		u = new URL(String(directUrl))
	} catch {
		throw new Error('Bad upstream URL')
	}

	if (!isAllowedMediaHost(u.hostname)) {
		throw new Error('Upstream host not allowed')
	}

	const upstream = await axios({
		method: 'GET',
		url: u.toString(),
		headers: {
			'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
			Accept: '*/*'
		},
		responseType: 'arraybuffer',
		timeout: timeoutMs,
		maxRedirects: 5,
		validateStatus: (s) => s >= 200 && s < 400
	})

	return Buffer.from(upstream.data)
}

function transcodeBufferToMp3(inputBuffer, timeoutMs = 180000) {
	return new Promise((resolve, reject) => {
		const tmpDir = os.tmpdir()
		const inPath = path.join(tmpDir, `ytdl_in_${Date.now()}_${Math.random().toString(16).slice(2)}`)
		const outPath = path.join(tmpDir, `ytdl_out_${Date.now()}_${Math.random().toString(16).slice(2)}.mp3`)

		fs.writeFile(inPath, inputBuffer, (writeErr) => {
			if (writeErr) return reject(writeErr)

			const ff = spawn('ffmpeg', [
				'-hide_banner', '-loglevel', 'error',
				'-i', inPath,
				'-vn', '-ac', '2', '-ar', '44100', '-b:a', '128k',
				'-f', 'mp3', outPath
			])

			let stderr = ''
			ff.stderr.on('data', (d) => { stderr += d.toString() })

			const timer = setTimeout(() => {
				try { ff.kill('SIGKILL') } catch { }
				try { fs.unlinkSync(inPath) } catch { }
				reject(new Error('ffmpeg timeout'))
			}, timeoutMs)

			ff.on('error', (e) => {
				clearTimeout(timer)
				try { fs.unlinkSync(inPath) } catch { }
				reject(e)
			})

			ff.on('close', (code) => {
				clearTimeout(timer)
				try { fs.unlinkSync(inPath) } catch { }
				if (code !== 0) return reject(new Error(stderr || `ffmpeg exited ${code}`))
				fs.readFile(outPath, (readErr, data) => {
					try { fs.unlinkSync(outPath) } catch { }
					if (readErr) return reject(readErr)
					resolve(data)
				})
			})
		})
	})
}

async function transcodeToMp3(req, res, directUrl) {
	let u
	try { u = new URL(String(directUrl)) } catch {
		return apiError(res, new Error('Bad upstream URL'), { status: 502 })
	}
	if (!isAllowedMediaHost(u.hostname)) {
		return apiError(res, new Error('Upstream host not allowed'), { status: 502 })
	}

	let upstream
	try {
		upstream = await axios({
			method: 'GET', url: u.toString(),
			headers: { 'User-Agent': 'Mozilla/5.0', Accept: '*/*' },
			responseType: 'stream', timeout: 20000, maxRedirects: 5,
			validateStatus: (s) => s >= 200 && s < 400
		})
	} catch (e) {
		return apiError(res, e, { status: 502, upstream: true })
	}

	const ff = spawn('ffmpeg', [
		'-hide_banner', '-loglevel', 'error',
		'-i', 'pipe:0',
		'-vn', '-ac', '2', '-ar', '44100', '-b:a', '128k',
		'-f', 'mp3', 'pipe:1'
	])

	res.setHeader('Content-Type', 'audio/mpeg')
	res.setHeader('Cache-Control', 'no-store')
	setAttachmentHeaders(req, res, { fallbackBase: 'media', fallbackExt: 'mp3', contentType: 'audio/mpeg' })
	res.status(200)

	upstream.data.pipe(ff.stdin)
	ff.stdout.pipe(res)

	ff.stderr.on('data', () => {}) // suppress
	upstream.data.on('error', () => { try { ff.kill() } catch {} })
	req.on('close', () => { try { upstream.data.destroy(); ff.kill() } catch {} })
	ff.on('error', () => { try { res.destroy() } catch {} })

	return new Promise((resolve) => ff.on('close', resolve))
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
			const raw = String(req.query.raw || '') === '1'
			const type = String(req.query.type || '').toLowerCase()

			if (raw) {
				let direct = null
				try {
					console.log('[DEBUG] Intentando getDirectUrl para:', url, 'type:', type || 'audio')
					direct = type === 'mp4' ? await getDirectVideoUrl(url) : await getDirectAudioUrl(url)
					console.log('[DEBUG] URL directa obtenida:', direct ? 'OK' : 'NULL')
				} catch (e) {
					console.log('[DEBUG] Error getDirectUrl:', e.message)
					const results = await Ytdll(url)
					direct = type === 'mp4' ? results.mp4 : results.mp3
					if (direct) direct = await resolveRedirectOnce(direct)
				}
				if (!direct) return apiError(res, new Error('No direct url'), { status: 502, upstream: true })
				// Video: pipe raw stream. Audio: transcode to MP3 for WhatsApp compatibility.
				if (type === 'mp4') return streamUpstream(req, res, direct)
				return transcodeToMp3(req, res, direct)
			}

            try {
                const [mp3, mp4, info] = await Promise.all([
                    getDirectAudioUrl(url),
                    getDirectVideoUrl(url),
                    getInfo(url)
                ])

				const mp3Url = buildSelfApiUrl(req, '/download/ytdl', {
					url,
					type: 'mp3',
					raw: 1,
					download: 1,
					filename: info.title || null
				})
				const mp4Url = buildSelfApiUrl(req, '/download/ytdl', {
					url,
					type: 'mp4',
					raw: 1,
					download: 1,
					filename: info.title || null
				})

	                const result = {
	                    title: info.title || null,
	                    mp3: mp3Url,
	                    mp4: mp4Url,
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

	                if (results.mp3) results.mp3 = buildSelfApiUrl(req, '/download/ytdl', { url, type: 'mp3', raw: 1, download: 1, filename: results.title || null })
	                if (results.mp4) results.mp4 = buildSelfApiUrl(req, '/download/ytdl', { url, type: 'mp4', raw: 1, download: 1, filename: results.title || null })
                 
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
