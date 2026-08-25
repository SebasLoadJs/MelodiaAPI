const axios = require('axios')
const { setTimeout: delay } = require('node:timers/promises')
const { getDirectAudioUrl, getDirectVideoUrl } = require('../../lib/ytdlp')
const { buildSelfApiUrl } = require('../../lib/apiUrlAuth')
const { assertYouTubeUrl } = require('../../lib/youtubeUrl')

function apiError(res, err, opts = {}) {
	if (typeof sendApiError === 'function') return sendApiError(res, err, opts)
	const status = Number(opts && opts.status) || 500
	const msg = err && err.message ? String(err.message) : 'Internal Error'
	return res.status(status).json({ status: false, code: status, error: msg })
}

// Streaming con bypass del throttle de googlevideo + transcode mp3 real (lib compartida).
const { streamUpstream, streamTranscodeToMp3 } = require('../../lib/upstream')

async function transcodeToMp3(req, res, directUrl) {
		return streamTranscodeToMp3(req, res, directUrl, { bitrate: '128k' })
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

async function convertYmcdn(url, format, signal) {
	throwIfAborted(signal)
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

    const timeout = 12_000
	    const initial = await axios.get(`https://d.ymcdn.org/api/v1/init?p=y&23=1llum1n471&_=${Math.random()}`, { headers, timeout, signal })
    const init = initial.data

    const id = url.match(/(?:youtu\.be\/|youtube\.com\/(?:.*v=|.*\/|.*embed\/|shorts\/))([^&?/]+)/)?.[1]
    if (!id) throw new Error('No se pudo obtener el ID del video de YouTube.')

    const convertURL = `${init.convertURL}&v=${id}&f=${format}&_=${Math.random()}`
	    const converts = await axios.get(convertURL, { headers, timeout, signal })
    const convert = converts.data
    if (!convert || !convert.progressURL) throw new Error('El proveedor no inicio la conversion.')

	    let info = {}
	    for (let attempt = 0; attempt < 12; attempt += 1) {
	        throwIfAborted(signal)
	        const progress = await axios.get(convert.progressURL, { headers, timeout, signal })
	        info = progress.data
	        if (info.progress === 3) break
	        await delay(500, undefined, { signal })
    }
    if (info.progress !== 3) throw new Error('El proveedor no completo la conversion a tiempo.')
    if (!convert.downloadURL) throw new Error('El proveedor no devolvio downloadURL.')

	    return {
	        url: await resolveRedirectOnce(convert.downloadURL, signal),
	        title: info.title
	    }
}

const ytmp3 = (url, signal) => convertYmcdn(url, 'mp3', signal)
const ytmp4 = (url, signal) => convertYmcdn(url, 'mp4', signal)

module.exports = function (app) {
	app.get('/download/ytmp3', async (req, res) => {
	       const { url } = req.query
	        try {
				const signal = req.abortSignal
				throwIfAborted(signal)
				assertYouTubeUrl(url)
				const raw = String(req.query.raw || '') === '1'
			const format = String(req.query.format || 'mp3').toLowerCase()
	            try {
	                const directUrl = await getDirectAudioUrl(url, { signal })
					throwIfAborted(signal)

				if (raw) {
					if (format === 'mp3') return transcodeToMp3(req, res, directUrl)
					return streamUpstream(req, res, directUrl)
				}

                return res.status(200).json({
                    status: true,
					result: buildSelfApiUrl(req, '/download/ytmp3', { url: String(url || ''), raw: '1', format }),
                    source: 'yt-dlp'
                })
	            } catch (error) {
	                throwIfAborted(signal)
	                const results = await ytmp3(url, signal);
					throwIfAborted(signal)

				if (raw) {
					if (format === 'mp3') return transcodeToMp3(req, res, results.url)
					return streamUpstream(req, res, results.url)
				}

                return res.status(200).json({
                    status: true,
					result: buildSelfApiUrl(req, '/download/ytmp3', { url: String(url || ''), raw: '1', format }),
                    source: 'ymcdn'
                });
            }
	        } catch (error) {
				if (requestClosed(req, res)) return
				return apiError(res, error, { upstream: true, fallback: 'Upstream error' })
        }
});

	app.get('/download/ytmp4', async (req, res) => {
	       const { url } = req.query
	        try {
			const signal = req.abortSignal
			throwIfAborted(signal)
			assertYouTubeUrl(url)
	            const raw = String(req.query.raw || '') === '1'
	            try {
	                const directUrl = await getDirectVideoUrl(url, { signal })
					throwIfAborted(signal)

				if (raw) {
					return streamUpstream(req, res, directUrl)
				}

                return res.status(200).json({
                    status: true,
                    result: buildSelfApiUrl(req, '/download/ytmp4', { url: String(url || ''), raw: '1' }),
                    source: 'yt-dlp'
                })
	            } catch (error) {
	                throwIfAborted(signal)
	                const results = await ytmp4(url, signal);
					throwIfAborted(signal)

				if (raw) {
					return streamUpstream(req, res, results.url)
				}

                return res.status(200).json({
                    status: true,
                    result: buildSelfApiUrl(req, '/download/ytmp4', { url: String(url || ''), raw: '1' }),
                    source: 'ymcdn'
                });
            }
	        } catch (error) {
				if (requestClosed(req, res)) return
				return apiError(res, error, { upstream: true, fallback: 'Upstream error' })
        }
});
}
