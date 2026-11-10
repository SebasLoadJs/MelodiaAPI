// Streaming de medios desde googlevideo/ymcdn hacia el cliente.
// CLAVE: googlevideo estrangula los GET sin Range a ~velocidad de reproducción
// (~14KB/s en audio). Con "Range: bytes=0-" sirve a velocidad completa (>1MB/s).
// Siempre enviamos Range al upstream; si el cliente no pidió rango, respondemos 200.

const axios = require('axios')
const net = require('net')
const { spawn } = require('child_process')
const { pipeline } = require('stream')
const { Bulkhead, BulkheadError } = require('./bulkhead')
const { setAttachmentHeaders } = require('./downloadResponse')

const BROWSER_UA =
	'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36'

function positiveNumber(value, fallback, min = 1, max = Number.MAX_SAFE_INTEGER) {
	const parsed = Number(value)
	if (!Number.isFinite(parsed)) return fallback
	return Math.min(max, Math.max(min, Math.floor(parsed)))
}

function estimateAudioBytes(durationSeconds, bitrate = '128k') {
	const duration = Number(durationSeconds)
	const kbps = Number.parseFloat(String(bitrate || '').replace(/k$/i, ''))
	if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(kbps) || kbps <= 0) return null
	return Math.ceil(duration * kbps * 1000 / 8)
}

const ffmpegBulkhead = new Bulkhead({
	name: 'ffmpeg',
	concurrency: Number(process.env.FFMPEG_MAX_CONCURRENT || 2),
	maxQueue: Number(process.env.FFMPEG_MAX_QUEUE || 6),
	queueTimeoutMs: Number(process.env.FFMPEG_QUEUE_TIMEOUT_MS || 8000),
	retryAfterMs: Number(process.env.FFMPEG_RETRY_AFTER_MS || 2000)
})
const activeFfmpeg = new Set()
const SUPPORTS_PROCESS_GROUPS = process.platform !== 'win32'

function killProcessTree(child) {
	if (!child) return
	if (SUPPORTS_PROCESS_GROUPS && Number.isInteger(child.pid)) {
		try { process.kill(-child.pid, 'SIGKILL') } catch { }
	}
	try { child.kill('SIGKILL') } catch { }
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

function validateMediaRedirect(options) {
	let protocol = String((options && options.protocol) || '').toLowerCase()
	let rawHostname = String((options && (options.hostname || options.host)) || '')
	if (options && options.href) {
		const redirectUrl = new URL(String(options.href))
		protocol = redirectUrl.protocol.toLowerCase()
		rawHostname = redirectUrl.hostname
	}
	let hostname = rawHostname.replace(/^\[/, '').replace(/\](:\d+)?$/, '')
	if (!net.isIP(hostname)) hostname = hostname.replace(/:\d+$/, '')
	if ((protocol !== 'http:' && protocol !== 'https:') || !isAllowedMediaHost(hostname)) {
		throw new Error('Upstream redirect host not allowed')
	}
}

function apiError(res, err, opts = {}) {
	const status = Number(opts && opts.status) || 500
	const msg = err && err.message ? String(err.message) : 'Internal Error'
	if (!res || res.headersSent || res.destroyed || res.writableEnded) {
		try { res.destroy() } catch { }
		return
	}
	if (err && err.retryAfterMs) {
		res.setHeader('Retry-After', String(Math.max(1, Math.ceil(err.retryAfterMs / 1000))))
	}
	return res.status(status).json({
		status: false,
		code: status,
		error: msg,
		reason: err && err.code ? String(err.code) : undefined
	})
}

async function openUpstream(directUrl, clientRange, timeoutMs = 20000, signal) {
	const u = new URL(String(directUrl))
	if (!isAllowedMediaHost(u.hostname)) throw new Error('Upstream host not allowed')

	return axios({
		method: 'GET',
		url: u.toString(),
		headers: {
			'User-Agent': BROWSER_UA,
			Accept: '*/*',
			// Range siempre presente: bypass del rate-limit de googlevideo.
			Range: clientRange || 'bytes=0-'
		},
		responseType: 'stream',
		// Axios >=1.18 enforces maxContentLength while streaming. Backpressure and
		// the bounded stream/ffmpeg slots provide the limit here; buffered callers
		// still enforce their own explicit byte cap.
		maxContentLength: -1,
		maxBodyLength: -1,
		timeout: timeoutMs,
		signal,
		maxRedirects: 5,
		beforeRedirect: validateMediaRedirect,
		validateStatus: (s) => s >= 200 && s < 400,
		// Forzar IPv4: googlevideo bloquea IPv6 desde el VPS
		family: 4
	})
}

async function retryForbidden(open, directUrl, refreshDirectUrl) {
	try {
		return await open(directUrl)
	} catch (error) {
		const status = error && error.response ? Number(error.response.status) : 0
		if (status !== 403 || typeof refreshDirectUrl !== 'function') throw error
		const refreshedUrl = await refreshDirectUrl()
		if (!refreshedUrl) throw error
		return await open(refreshedUrl)
	}
}

function openUpstreamWithRefresh(directUrl, clientRange, timeoutMs, signal, refreshDirectUrl) {
	return retryForbidden(
		(url) => openUpstream(url, clientRange, timeoutMs, signal),
		directUrl,
		refreshDirectUrl
	)
}

// Proxy directo del medio al cliente, a velocidad completa.
async function streamUpstream(req, res, directUrl, options = {}) {
	const clientRange = req.headers.range || null
	let upstream
	try {
		upstream = await openUpstreamWithRefresh(
			directUrl,
			clientRange,
			20000,
			req.abortSignal,
			options.refreshDirectUrl
		)
	} catch (e) {
		const status = e && e.response ? e.response.status : 502
		return apiError(res, e, { status: status === 404 ? 404 : 502 })
	}

	const h = upstream.headers || {}
	if (h['content-type']) res.setHeader('Content-Type', h['content-type'])
	if (h['etag']) res.setHeader('ETag', h['etag'])
	if (h['last-modified']) res.setHeader('Last-Modified', h['last-modified'])
	if (h['accept-ranges']) res.setHeader('Accept-Ranges', h['accept-ranges'])
	res.setHeader('Cache-Control', 'no-store')
	setAttachmentHeaders(req, res, {
		fallbackBase: 'media',
		fallbackExt: String((req.query && (req.query.type || req.query.format)) || '').toLowerCase() === 'mp4' ? 'mp4' : 'm4a',
		contentType: h['content-type']
	})

	if (clientRange) {
		// El cliente pidió rango: responder 206 tal cual.
		if (h['content-length']) res.setHeader('Content-Length', h['content-length'])
		if (h['content-range']) res.setHeader('Content-Range', h['content-range'])
		res.status(upstream.status || 206)
	} else {
		// Nosotros añadimos el Range; ante el cliente esto es una respuesta completa (200).
		const total = (h['content-range'] || '').split('/')[1]
		if (total && /^\d+$/.test(total)) res.setHeader('Content-Length', total)
		else if (h['content-length']) res.setHeader('Content-Length', h['content-length'])
		res.status(200)
	}

	return await new Promise((resolve) => {
		const onAbort = () => {
			try { upstream.data.destroy(new Error('Client aborted request')) } catch { }
		}
		req.once('aborted', onAbort)
		pipeline(upstream.data, res, (error) => {
			req.removeListener('aborted', onAbort)
			if (error && !res.destroyed) {
				try { res.destroy(error) } catch { }
			}
			resolve()
		})
	})
}

// Descarga a buffer (para rutas que lo necesiten), con bypass de throttle.
async function downloadToBuffer(directUrl, timeoutMs = 120000, options = {}) {
	const maxBytes = positiveNumber(
		options.maxBytes || process.env.UPSTREAM_BUFFER_MAX_BYTES,
		64 * 1024 * 1024,
		1024 * 1024,
		1024 * 1024 * 1024
	)
	const upstream = await openUpstream(directUrl, null, timeoutMs, options.signal)
	const declared = Number(upstream.headers && upstream.headers['content-length'])
	if (Number.isFinite(declared) && declared > maxBytes) {
		upstream.data.destroy()
		throw new Error(`Upstream response exceeds ${maxBytes} bytes`)
	}
	const chunks = []
	let total = 0
	for await (const chunk of upstream.data) {
		total += chunk.length
		if (total > maxBytes) {
			upstream.data.destroy()
			throw new Error(`Upstream response exceeds ${maxBytes} bytes`)
		}
		chunks.push(chunk)
	}
	return Buffer.concat(chunks)
}

// Transcodifica el upstream (m4a/webm DASH) a MP3 en streaming con ffmpeg.
// No usa disco: upstream → ffmpeg stdin → stdout → cliente.
async function streamTranscodeToMp3(req, res, directUrl, opts = {}) {
	let release
	try {
		release = await ffmpegBulkhead.acquire({ signal: req.abortSignal })
	} catch (error) {
		const status = error instanceof BulkheadError ? 503 : 499
		return apiError(res, error, { status })
	}

	let upstream
	try {
		upstream = await openUpstreamWithRefresh(
			directUrl,
			null,
			20000,
			req.abortSignal,
			opts.refreshDirectUrl
		)
	} catch (e) {
		release()
		const status = e && e.response ? e.response.status : 502
		return apiError(res, e, { status: status === 404 ? 404 : 502 })
	}

	const bitrate = String(opts.bitrate || '128k')
	const ff = spawn(require('./ffmpeg').resolveFfmpeg(), [
		'-hide_banner', '-loglevel', 'error',
		'-i', 'pipe:0',
		'-vn', '-ac', '2', '-ar', '44100', '-b:a', bitrate,
		'-f', 'mp3', 'pipe:1'
	], { detached: SUPPORTS_PROCESS_GROUPS })
	activeFfmpeg.add(ff)
	ff.once('close', () => activeFfmpeg.delete(ff))

	res.setHeader('Content-Type', 'audio/mpeg')
	res.setHeader('Cache-Control', 'no-store')
	const estimatedBytes = positiveNumber(opts.estimatedBytes, 0, 0)
	if (estimatedBytes > 0) res.setHeader('X-Estimated-Content-Length', String(estimatedBytes))
	setAttachmentHeaders(req, res, {
		fallbackBase: 'media',
		fallbackExt: 'mp3',
		contentType: 'audio/mpeg'
	})
	res.status(200)

	return await new Promise((resolve) => {
		let settled = false
		const timeoutMs = positiveNumber(opts.timeoutMs || process.env.FFMPEG_TIMEOUT_MS, 300_000, 1000, 30 * 60_000)

		const cleanup = (error) => {
			if (settled) return
			settled = true
			clearTimeout(timer)
			req.removeListener('aborted', onAbort)
			res.removeListener('close', onResponseClose)
			try { upstream.data.destroy() } catch { }
			try { ff.stdin.destroy() } catch { }
			try { ff.stdout.destroy() } catch { }
				if (ff.exitCode === null && ff.signalCode === null) {
					killProcessTree(ff)
			}
			release()

			if (error && !res.writableEnded) {
				if (!res.headersSent) apiError(res, error, { status: 502 })
				else if (!res.destroyed) {
					try { res.destroy(error) } catch { }
				}
			}
			resolve()
		}

		const onAbort = () => cleanup(new Error('Client aborted request'))
		const onResponseClose = () => {
			if (!res.writableFinished) cleanup(new Error('Client connection closed'))
		}
		const timer = setTimeout(() => {
			const error = new Error('ffmpeg timeout')
			error.code = 'FFMPEG_TIMEOUT'
			cleanup(error)
		}, timeoutMs)
		if (typeof timer.unref === 'function') timer.unref()

		req.once('aborted', onAbort)
		res.once('close', onResponseClose)
		ff.stderr.on('data', () => { })
		ff.once('error', cleanup)
		ff.once('close', (code, signal) => {
			if (code && !res.writableEnded) {
				const error = new Error(`ffmpeg exited ${code}${signal ? ` (${signal})` : ''}`)
				error.code = 'FFMPEG_FAILED'
				cleanup(error)
			}
		})

		pipeline(upstream.data, ff.stdin, (error) => {
			if (error && !settled && error.code !== 'EPIPE') cleanup(error)
		})
		pipeline(ff.stdout, res, (error) => cleanup(error || null))
	})
}

function closeUpstream(options = {}) {
	ffmpegBulkhead.close()
	if (options.killActive === false) return
	for (const ff of activeFfmpeg) {
		try { ff.stdin.destroy() } catch { }
		try { ff.stdout.destroy() } catch { }
		try { ff.stderr.destroy() } catch { }
		killProcessTree(ff)
	}
	activeFfmpeg.clear()
}

module.exports = {
	isAllowedMediaHost,
	estimateAudioBytes,
	retryForbidden,
	streamUpstream,
	downloadToBuffer,
	streamTranscodeToMp3,
	getUpstreamStats: () => ({ ffmpeg: { ...ffmpegBulkhead.stats(), processes: activeFfmpeg.size } }),
	closeUpstream
}
