const axios = require('axios')
const { spawn } = require('child_process')
const fs = require('fs')
const path = require('path')
const os = require('os')
const { setTimeout: delay } = require('node:timers/promises')
const { getDirectAudioUrl, getDirectVideoUrl, getInfo } = require('../../lib/ytdlp')
const { buildSelfApiUrl } = require('../../lib/apiUrlAuth')
const { setAttachmentHeaders } = require('../../lib/downloadResponse')
const { assertYouTubeUrl } = require('../../lib/youtubeUrl')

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

// Streaming con bypass del throttle de googlevideo (Range: bytes=0-): lib compartida.
const { estimateAudioBytes, streamUpstream, streamTranscodeToMp3 } = require('../../lib/upstream')

// Probar si una URL de upstream es accesible antes de intentar streaming completo.
async function probeUpstream(directUrl, signal) {
	if (!directUrl) return false
	try {
		const u = new URL(directUrl)
		const res = await axios({
			method: 'GET',
			url: u.toString(),
			headers: { 'User-Agent': 'Mozilla/5.0', Accept: '*/*', Range: 'bytes=0-0' },
			timeout: 8000,
			signal,
			validateStatus: (s) => s >= 200 && s < 400,
			family: 4
		})
		if (res && res.data && typeof res.data.destroy === 'function') res.data.destroy()
		return true
	} catch {
		return false
	}
}

function throwIfAborted(signal) {
	if (!signal || !signal.aborted) return
	if (typeof signal.throwIfAborted === 'function') signal.throwIfAborted()
	throw signal.reason instanceof Error ? signal.reason : new Error('Request aborted')
}

function requestClosed(req, res) {
	return !!(
		(req && req.abortSignal && req.abortSignal.aborted) ||
		(res && (res.writableEnded || res.destroyed))
	)
}

async function allAbortOnError(tasks, signal) {
	throwIfAborted(signal)
	const controller = new AbortController()
	const onAbort = () => controller.abort(signal.reason)
	if (signal) signal.addEventListener('abort', onAbort, { once: true })

	try {
		return await Promise.all(tasks.map((task) => task(controller.signal)))
	} catch (error) {
		if (!controller.signal.aborted) controller.abort(error)
		throw error
	} finally {
		if (signal) signal.removeEventListener('abort', onAbort)
	}
}

async function downloadToBuffer(directUrl, timeoutMs = 120000, signal) {
	throwIfAborted(signal)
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
		signal,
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

			const ff = spawn(require('../../lib/ffmpeg').resolveFfmpeg(), [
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

async function transcodeToMp3(req, res, directUrl, options = {}) {
	return streamTranscodeToMp3(req, res, directUrl, {
		bitrate: '128k',
		estimatedBytes: options.estimatedBytes,
		refreshDirectUrl: options.refreshDirectUrl
	})
}

async function resolveRedirectOnce(url, signal) {
	throwIfAborted(signal)
	    try {
	        const res = await axios.get(url, {
	            maxRedirects: 0,
	            timeout: 12000,
	            signal,
	            responseType: 'stream',
            validateStatus: (s) => s >= 200 && s < 400
        })
        const loc = res && res.headers ? (res.headers.location || res.headers.Location) : null
        if (res && res.data && typeof res.data.destroy === 'function') res.data.destroy()
        return loc || url
	    } catch (error) {
	        throwIfAborted(signal)
	        return url
	    }
}

async function Ytdll(url, type, signal) {
	throwIfAborted(signal)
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

    const timeout = 12_000
	    const initial = await axios.get(`https://d.ymcdn.org/api/v1/init?p=y&23=1llum1n471&_=${Math.random()}`, { headers, timeout, signal })
    const init = initial.data

    const id = url.match(/(?:youtu\.be\/|youtube\.com\/(?:.*v=|.*\/|.*embed\/))([^&?/]+)/)?.[1]
    if (!id) throw new Error('No se pudo obtener el ID del video de YouTube.')

    const requestedType = String(type || '').toLowerCase()
    const formats = requestedType === 'mp4'
        ? ['mp4']
        : (requestedType === 'mp3' ? ['mp3'] : ['mp3', 'mp4'])
	    const conversions = []
	    for (const format of formats) {
	        throwIfAborted(signal)
	        const convertUrl = `${init.convertURL}&v=${id}&f=${format}&_=${Math.random()}`
	        const response = await axios.get(convertUrl, { headers, timeout, signal })
	        conversions.push([format, response.data])
	    }
    const byFormat = Object.fromEntries(conversions)
    const progressSource = byFormat.mp3 || byFormat.mp4
    if (!progressSource || !progressSource.progressURL) {
        throw new Error('El proveedor no inicio la conversion.')
    }

	    let info = {}
	    for (let attempt = 0; attempt < 12; attempt += 1) {
	        throwIfAborted(signal)
	        const j = await axios.get(progressSource.progressURL, { headers, timeout, signal })
	        info = j.data
	        if (info.progress == 3) break
	        await delay(500, undefined, { signal })
    }
    if (info.progress != 3) throw new Error('El proveedor no completo la conversion a tiempo.')

    return {
        title: info.title,
        mp3: byFormat.mp3 ? byFormat.mp3.downloadURL : null,
        mp4: byFormat.mp4 ? byFormat.mp4.downloadURL : null
    }
}

module.exports = function (app) {
	app.get('/download/ytdl', async (req, res) => {
	       const { url } = req.query
	        try {
				const signal = req.abortSignal
				throwIfAborted(signal)
				assertYouTubeUrl(url)
				const raw = String(req.query.raw || '') === '1'
			const type = String(req.query.type || '').toLowerCase()

			if (raw) {
					let direct = null
					try {
						direct = type === 'mp4'
							? await getDirectVideoUrl(url, { signal })
							: await getDirectAudioUrl(url, { signal })
					} catch (e) {
						throwIfAborted(signal)
						if (String(process.env.REQUEST_LOGS || '') === '1') {
						console.warn('[ytdl] primary extractor failed:', e && e.message ? e.message : e)
					}
						const results = await Ytdll(url, type === 'mp4' ? 'mp4' : 'mp3', signal)
						direct = type === 'mp4' ? results.mp4 : results.mp3
						if (direct) direct = await resolveRedirectOnce(direct, signal)
					}
					throwIfAborted(signal)

					// Si la URL directa no es accesible (googlevideo bloqueado), fallback a ymcdn
					if (direct && !(await probeUpstream(direct, signal))) {
						if (String(process.env.REQUEST_LOGS || '') === '1') {
							console.warn('[ytdl] upstream probe failed, falling back to ymcdn')
						}
						try {
							const results = await Ytdll(url, type === 'mp4' ? 'mp4' : 'mp3', signal)
							const ymcdnUrl = type === 'mp4' ? results.mp4 : results.mp3
							if (ymcdnUrl) {
								direct = await resolveRedirectOnce(ymcdnUrl, signal)
							}
						} catch { }
					}

				if (!direct) return apiError(res, new Error('No direct url'), { status: 502, upstream: true })
				const refreshDirectUrl = () => type === 'mp4'
					? getDirectVideoUrl(url, { signal, refresh: true })
					: getDirectAudioUrl(url, { signal, refresh: true })
				// Video: pipe raw stream. Audio: transcode to MP3 for WhatsApp compatibility.
				if (type === 'mp4') return streamUpstream(req, res, direct, { refreshDirectUrl })
				let estimatedBytes = null
				try {
					const info = await getInfo(url, { signal })
					estimatedBytes = estimateAudioBytes(info && info.duration, '128k')
				} catch { }
				return transcodeToMp3(req, res, direct, { estimatedBytes, refreshDirectUrl })
			}

            try {
	                const [mp3, mp4, info] = await allAbortOnError([
	                    (primarySignal) => getDirectAudioUrl(url, { signal: primarySignal }),
	                    (primarySignal) => getDirectVideoUrl(url, { signal: primarySignal }),
	                    (primarySignal) => getInfo(url, { signal: primarySignal })
	                ], signal)
					throwIfAborted(signal)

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
	            } catch (error) {
	                throwIfAborted(signal)
	                const results = await Ytdll(url, undefined, signal);
	                results.mp3 = await resolveRedirectOnce(results.mp3, signal)
	                results.mp4 = await resolveRedirectOnce(results.mp4, signal)
	                results.source = 'ymcdn'
					throwIfAborted(signal)

	                if (results.mp3) results.mp3 = buildSelfApiUrl(req, '/download/ytdl', { url, type: 'mp3', raw: 1, download: 1, filename: results.title || null })
	                if (results.mp4) results.mp4 = buildSelfApiUrl(req, '/download/ytdl', { url, type: 'mp4', raw: 1, download: 1, filename: results.title || null })
                 
                return res.status(200).json({
                    status: true,
                    result: results
                });
            }

			} catch (error) {
				if (requestClosed(req, res)) return
				const msg = error && error.message ? error.message : 'Upstream error'
			return res.status(502).json({ status: false, code: 502, error: msg })
		}
	});
}
