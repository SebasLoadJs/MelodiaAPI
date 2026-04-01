const axios = require('axios')
const moment = require('moment-timezone')
const net = require('net')
const dns = require('dns').promises
const { URL } = require('url')

function tanggal(numer) {
	const myMonths = [
		'January',
		'February',
		'March',
		'April',
		'May',
		'June',
		'July',
		'August',
		'September',
		'October',
		'November',
		'December'
	]
	const myDays = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jum’at', 'Sabtu']
	const tgl = new Date(numer)
	const day = tgl.getDate()
	const bulan = tgl.getMonth()
	const thisDay = myDays[tgl.getDay()]
	const yy = tgl.getYear()
	const year = yy < 1000 ? yy + 1900 : yy

	// Kept for backward compatibility; not currently used.
	moment.tz('Asia/Jakarta').format('DD/MM HH:mm:ss')

	return `${thisDay}, ${day}/${myMonths[bulan]}/${year}`
}

const capital = (string) => {
	return String(string || '').charAt(0).toUpperCase() + String(string || '').slice(1)
}

function isPrivateIp(ip) {
	if (!ip) return true
	if (!net.isIP(ip)) return true

	if (net.isIPv4(ip)) {
		const parts = ip.split('.').map((n) => Number(n))
		if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true
		const [a, b] = parts
		if (a === 10) return true
		if (a === 127) return true
		if (a === 0) return true
		if (a === 169 && b === 254) return true
		if (a === 172 && b >= 16 && b <= 31) return true
		if (a === 192 && b === 168) return true
		if (a >= 224) return true
		return false
	}

	const v6 = ip.toLowerCase()
	if (v6 === '::1') return true
	if (v6 === '::') return true
	if (v6.startsWith('fc') || v6.startsWith('fd')) return true
	if (v6.startsWith('fe80:')) return true
	return false
}

async function assertSafeUrl(rawUrl) {
	if (!rawUrl) throw new Error('Parametro "url" es requerido.')

	let u
	try {
		u = new URL(String(rawUrl))
	} catch {
		throw new Error('URL invalida.')
	}

	if (u.protocol !== 'http:' && u.protocol !== 'https:') {
		throw new Error('Solo se permiten URLs http/https.')
	}
	if (u.username || u.password) {
		throw new Error('URL con credenciales no permitida.')
	}
	if (!u.hostname) {
		throw new Error('URL invalida.')
	}

	const host = u.hostname.toLowerCase()
	if (host === 'localhost' || host.endsWith('.localhost')) {
		throw new Error('Host no permitido.')
	}

	if (net.isIP(host) && isPrivateIp(host)) {
		throw new Error('Host no permitido.')
	}

	if (String(process.env.SSRF_DNS_CHECK || '') === '1') {
		try {
			const addrs = await dns.lookup(host, { all: true })
			if (!Array.isArray(addrs) || addrs.length === 0) throw new Error('dns')
			for (const a of addrs) {
				if (a && a.address && isPrivateIp(a.address)) {
					throw new Error('Host no permitido.')
				}
			}
		} catch (e) {
			if (e && e.message === 'Host no permitido.') throw e
			throw new Error('No se pudo resolver el host.')
		}
	}

	return u.toString()
}

const DEFAULT_TIMEOUT_MS = Number(process.env.HTTP_TIMEOUT_MS || 15000)
const DEFAULT_MAX_MB = Number(process.env.HTTP_MAX_MB || 20)
const DEFAULT_MAX_BYTES = Math.max(1, DEFAULT_MAX_MB) * 1024 * 1024

const getBuffer = async (url, options = {}) => {
	const safeUrl = await assertSafeUrl(url)
	try {
		const res = await axios({
			method: 'GET',
			url: safeUrl,
			headers: {
				'User-Agent':
					'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
				'DNT': 1,
				'Upgrade-Insecure-Request': 1,
				...(options.headers || {})
			},
			timeout: DEFAULT_TIMEOUT_MS,
			maxContentLength: DEFAULT_MAX_BYTES,
			maxBodyLength: DEFAULT_MAX_BYTES,
			...options,
			responseType: 'arraybuffer'
		})
		return res.data
	} catch (err) {
		const status = err && err.response ? err.response.status : null
		const msg = err && err.message ? err.message : 'HTTP request failed'
		throw new Error(status ? `HTTP ${status}: ${msg}` : msg)
	}
}

const fetchJson = async (url, options = {}) => {
	const safeUrl = await assertSafeUrl(url)
	try {
		const res = await axios({
			method: 'GET',
			url: safeUrl,
			headers: {
				'User-Agent':
					'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/95.0.4638.69 Safari/537.36',
				...(options.headers || {})
			},
			timeout: DEFAULT_TIMEOUT_MS,
			maxContentLength: DEFAULT_MAX_BYTES,
			maxBodyLength: DEFAULT_MAX_BYTES,
			...options
		})
		return res.data
	} catch (err) {
		const status = err && err.response ? err.response.status : null
		const msg = err && err.message ? err.message : 'HTTP request failed'
		throw new Error(status ? `HTTP ${status}: ${msg}` : msg)
	}
}

const fetchText = async (url, options = {}) => {
	const safeUrl = await assertSafeUrl(url)
	try {
		const res = await axios({
			method: 'GET',
			url: safeUrl,
			headers: {
				'User-Agent':
					'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/95.0.4638.69 Safari/537.36',
				...(options.headers || {})
			},
			timeout: DEFAULT_TIMEOUT_MS,
			maxContentLength: DEFAULT_MAX_BYTES,
			maxBodyLength: DEFAULT_MAX_BYTES,
			responseType: 'text',
			...options
		})
		return String(res.data || '')
	} catch (err) {
		const status = err && err.response ? err.response.status : null
		const msg = err && err.message ? err.message : 'HTTP request failed'
		throw new Error(status ? `HTTP ${status}: ${msg}` : msg)
	}
}

function cleanErrorMessage(err, fallback = 'Internal Error') {
	const msg = err && err.message ? String(err.message) : String(fallback || 'Internal Error')
	return msg.replace(/^Error:\s*/i, '').trim() || String(fallback || 'Internal Error')
}

function inferErrorStatus(err, opts = {}) {
	const options = opts && typeof opts === 'object' ? opts : {}
	if (Number.isInteger(options.status) && options.status >= 400 && options.status <= 599) {
		return options.status
	}

	const direct = err && (err.statusCode || err.status)
	if (Number.isInteger(direct) && direct >= 400 && direct <= 599) return direct

	const responseStatus = err && err.response && err.response.status
	if (Number.isInteger(responseStatus) && responseStatus >= 400 && responseStatus <= 599) {
		if (options.upstream && responseStatus >= 500) return 502
		return responseStatus
	}

	const msg = cleanErrorMessage(err, '').toLowerCase()
	if (msg.includes('timeout') || msg.includes('timed out') || msg.includes('econnaborted') || msg.includes('etimedout')) {
		return options.upstream ? 504 : 408
	}
	if (msg.includes('unauthorized')) return 401
	if (msg.includes('forbidden')) return 403
	if (msg.includes('not found')) return 404
	if (msg.includes('required') || msg.includes('missing') || msg.includes('invalida') || msg.includes('invalid')) return 400

	return options.upstream ? 502 : 500
}

function sendApiError(res, err, opts = {}) {
	const options = opts && typeof opts === 'object' ? opts : {}
	const status = inferErrorStatus(err, options)
	const fallback = options.fallback || (options.upstream ? 'Upstream error' : 'Internal Error')
	const message = cleanErrorMessage(err, fallback)

	if (!res || typeof res.status !== 'function') {
		return { status: false, code: status, error: message }
	}
	if (res.headersSent) {
		try {
			res.end()
		} catch {
			// ignore
		}
		return null
	}

	return res.status(status).json({
		status: false,
		code: status,
		error: message
	})
}

const runtime = function (seconds = process.uptime()) {
	seconds = Number(seconds)
	const d = Math.floor(seconds / (3600 * 24))
	const h = Math.floor((seconds % (3600 * 24)) / 3600)
	const m = Math.floor((seconds % 3600) / 60)
	const s = Math.floor(seconds % 60)
	const dDisplay = d > 0 ? d + 'd ' : ''
	const hDisplay = h > 0 ? h + 'h ' : ''
	const mDisplay = m > 0 ? m + 'm ' : ''
	const sDisplay = s > 0 ? s + 's' : ''
	return dDisplay + hDisplay + mDisplay + sDisplay
}

global.getBuffer = getBuffer
global.fetchJson = fetchJson
global.fetchText = fetchText
global.assertSafeUrl = assertSafeUrl
global.cleanErrorMessage = cleanErrorMessage
global.inferErrorStatus = inferErrorStatus
global.sendApiError = sendApiError
global.runtime = runtime
global.totalreq = 0
