const axios = require('axios')
const moment = require('moment-timezone')
const net = require('net')
const dnsModule = require('dns')
const dns = dnsModule.promises
const { URL } = require('url')

const nonPublicIpv4 = new net.BlockList()
const nonPublicIpv6 = new net.BlockList()
for (const [network, prefix] of [
	['0.0.0.0', 8],
	['10.0.0.0', 8],
	['100.64.0.0', 10],
	['127.0.0.0', 8],
	['169.254.0.0', 16],
	['172.16.0.0', 12],
	['192.0.0.0', 24],
	['192.0.2.0', 24],
	['192.88.99.0', 24],
	['192.168.0.0', 16],
	['198.18.0.0', 15],
	['198.51.100.0', 24],
	['203.0.113.0', 24],
	['224.0.0.0', 4],
	['240.0.0.0', 4]
]) nonPublicIpv4.addSubnet(network, prefix, 'ipv4')

for (const [network, prefix] of [
	['::', 96],
	['::1', 128],
	['::ffff:0:0', 96],
	['64:ff9b::', 96],
	['64:ff9b:1::', 48],
	['100::', 64],
	['2001::', 23],
	['2001:db8::', 32],
	['2002::', 16],
	['3fff::', 20],
	['5f00::', 16],
	['fc00::', 7],
	['fe80::', 10],
	['fec0::', 10],
	['ff00::', 8]
]) nonPublicIpv6.addSubnet(network, prefix, 'ipv6')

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
	const address = String(ip).trim().replace(/^\[/, '').replace(/\]$/, '').split('%')[0]
	const family = net.isIP(address)
	if (!family) return true

	if (family === 6) {
		const mappedV4 = address.toLowerCase().match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/)
		if (mappedV4) return isPrivateIp(mappedV4[1])

		const mappedHex = address.toLowerCase().match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/)
		if (mappedHex) {
			const high = Number.parseInt(mappedHex[1], 16)
			const low = Number.parseInt(mappedHex[2], 16)
			return isPrivateIp(`${high >>> 8}.${high & 255}.${low >>> 8}.${low & 255}`)
		}
	}

	return family === 4
		? nonPublicIpv4.check(address, 'ipv4')
		: nonPublicIpv6.check(address, 'ipv6')
}

function validateSafeUrlSync(rawUrl) {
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

	const host = u.hostname.toLowerCase().replace(/^\[/, '').replace(/\]$/, '')
	if (host === 'localhost' || host.endsWith('.localhost')) {
		throw new Error('Host no permitido.')
	}

	if (net.isIP(host) && isPrivateIp(host)) {
		throw new Error('Host no permitido.')
	}

	return u
}

function ssrfDnsCheckEnabled() {
	const value = String(process.env.SSRF_DNS_CHECK ?? '1').trim().toLowerCase()
	return !['0', 'false', 'off', 'disabled'].includes(value)
}

function unsafeDnsAddressError(hostname, address) {
	const error = new Error('Host no permitido.')
	error.code = 'ERR_SSRF_PRIVATE_ADDRESS'
	error.hostname = String(hostname || '')
	error.address = String(address || '')
	return error
}

function createSafeLookup(resolver = dnsModule.lookup) {
	const baseLookup = typeof resolver === 'function' ? resolver : dnsModule.lookup
	return function safeLookup(hostname, options, callback) {
		let lookupOptions = options
		let done = callback
		if (typeof lookupOptions === 'function') {
			done = lookupOptions
			lookupOptions = undefined
		}
		if (typeof done !== 'function') throw new TypeError('lookup callback requerida')

		const onLookup = (error, address, family) => {
			if (error) return done(error)
			const results = Array.isArray(address) ? address : [{ address, family }]
			for (const item of results) {
				const resolved = typeof item === 'string' ? item : item && item.address
				if (!resolved || isPrivateIp(resolved)) {
					return done(unsafeDnsAddressError(hostname, resolved))
				}
			}
			if (Array.isArray(address)) return done(null, address)
			return done(null, address, family)
		}

		try {
			return typeof lookupOptions === 'undefined'
				? baseLookup(hostname, onLookup)
				: baseLookup(hostname, lookupOptions, onLookup)
		} catch (error) {
			process.nextTick(done, error)
			return undefined
		}
	}
}

async function assertSafeUrl(rawUrl) {
	const u = validateSafeUrlSync(rawUrl)
	const host = u.hostname.toLowerCase().replace(/^\[/, '').replace(/\]$/, '')

	// DNS validation is secure-by-default. It can be disabled explicitly only for
	// environments whose resolver cannot resolve public upstreams.
	if (ssrfDnsCheckEnabled()) {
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

function validateAxiosRedirect(options) {
	if (options && options.href) {
		validateSafeUrlSync(options.href)
		return
	}
	const protocol = String((options && options.protocol) || '').toLowerCase()
	const rawHostname = String((options && (options.hostname || options.host)) || '')
	let hostname = rawHostname.replace(/^\[/, '').replace(/\](:\d+)?$/, '')
	if (!net.isIP(hostname)) hostname = hostname.replace(/:\d+$/, '')

	if (protocol !== 'http:' && protocol !== 'https:') {
		throw new Error('Redirect a protocolo no permitido.')
	}
	if (!hostname) throw new Error('Redirect sin host.')
	validateSafeUrlSync(`${protocol}//${net.isIPv6(hostname) ? `[${hostname}]` : hostname}/`)
}

function withSafeAxiosRedirects(options = {}) {
	const original = typeof options.beforeRedirect === 'function' ? options.beforeRedirect : null
	const lookup = createSafeLookup(options.lookup)
	return {
		...options,
		lookup,
		beforeRedirect: (redirectOptions, responseDetails, requestDetails) => {
			validateAxiosRedirect(redirectOptions)
			if (original) return original(redirectOptions, responseDetails, requestDetails)
		}
	}
}

const DEFAULT_TIMEOUT_MS = Number(process.env.HTTP_TIMEOUT_MS || 15000)
const DEFAULT_MAX_MB = Number(process.env.HTTP_MAX_MB || 20)
const DEFAULT_MAX_BYTES = Math.max(1, DEFAULT_MAX_MB) * 1024 * 1024

// Every route receives safe defaults, including legacy modules that call Axios
// directly without specifying their own deadline or response-size limit.
axios.defaults.timeout = Number.isFinite(DEFAULT_TIMEOUT_MS) && DEFAULT_TIMEOUT_MS > 0
	? DEFAULT_TIMEOUT_MS
	: 15000
axios.defaults.maxContentLength = Number.isFinite(DEFAULT_MAX_BYTES) && DEFAULT_MAX_BYTES > 0
	? DEFAULT_MAX_BYTES
	: 20 * 1024 * 1024
axios.defaults.maxBodyLength = axios.defaults.maxContentLength

const getBuffer = async (url, options = {}) => {
	const safeUrl = await assertSafeUrl(url)
	const safeOptions = withSafeAxiosRedirects(options)
	try {
		const res = await axios({
			method: 'GET',
			url: safeUrl,
			headers: {
				'User-Agent':
					'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
				'DNT': 1,
				'Upgrade-Insecure-Request': 1,
				...(safeOptions.headers || {})
			},
			timeout: DEFAULT_TIMEOUT_MS,
			maxContentLength: DEFAULT_MAX_BYTES,
			maxBodyLength: DEFAULT_MAX_BYTES,
			...safeOptions,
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
	const safeOptions = withSafeAxiosRedirects(options)
	try {
		const res = await axios({
			method: 'GET',
			url: safeUrl,
			headers: {
				'User-Agent':
					'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/95.0.4638.69 Safari/537.36',
				...(safeOptions.headers || {})
			},
			timeout: DEFAULT_TIMEOUT_MS,
			maxContentLength: DEFAULT_MAX_BYTES,
			maxBodyLength: DEFAULT_MAX_BYTES,
			...safeOptions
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
	const safeOptions = withSafeAxiosRedirects(options)
	try {
		const res = await axios({
			method: 'GET',
			url: safeUrl,
			headers: {
				'User-Agent':
					'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/95.0.4638.69 Safari/537.36',
				...(safeOptions.headers || {})
			},
			timeout: DEFAULT_TIMEOUT_MS,
			maxContentLength: DEFAULT_MAX_BYTES,
			maxBodyLength: DEFAULT_MAX_BYTES,
			responseType: 'text',
			...safeOptions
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
global.createSafeLookup = createSafeLookup
global.cleanErrorMessage = cleanErrorMessage
global.inferErrorStatus = inferErrorStatus
global.sendApiError = sendApiError
global.runtime = runtime
global.totalreq = 0
