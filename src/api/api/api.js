module.exports = function (app) {

const { poolStats } = require('../../lib/db')
const { getYtDlpStats } = require('../../lib/ytdlp')
const { getUpstreamStats } = require('../../lib/upstream')
const { getProviderStats } = require('../../lib/providerChain')

function normalizeBaseUrl(value, fallbackProtocol = 'https') {
    const raw = String(value || '').trim()
    if (!raw) return ''
    const candidate = /^https?:\/\//i.test(raw) ? raw : `${fallbackProtocol}://${raw}`
    try {
        const u = new URL(candidate)
        if (u.protocol !== 'http:' && u.protocol !== 'https:') return ''
        u.pathname = ''
        u.search = ''
        u.hash = ''
        return u.toString().replace(/\/$/, '')
    } catch {
        return ''
    }
}

function resolvePublicBaseUrl(req) {
    const fromEnv = normalizeBaseUrl(process.env.PUBLIC_BASE_URL, 'https')
    if (fromEnv) return fromEnv

    const fromOrigin = normalizeBaseUrl(req && req.headers ? req.headers.origin : '', 'https')
    if (fromOrigin) return fromOrigin

    const referer = String((req && req.headers && req.headers.referer) || '').trim()
    if (referer) {
        try {
            const u = new URL(referer)
            const fromReferer = normalizeBaseUrl(`${u.protocol}//${u.host}`, 'https')
            if (fromReferer) return fromReferer
        } catch {
            // ignore invalid referer
        }
    }

    const xfProto = String((req && req.headers && req.headers['x-forwarded-proto']) || '').split(',')[0].trim()
    const xfHost = String((req && req.headers && req.headers['x-forwarded-host']) || '').split(',')[0].trim()
    const host = xfHost || String((req && req.headers && req.headers.host) || '').trim()
    if (!host) return ''

    const hostOnly = host.replace(/:\d+$/, '')
    const isLocalHost = /^(localhost|127\.0\.0\.1|::1|\[::1\])$/i.test(hostOnly)

    let proto = String(xfProto || (req && req.protocol) || '').toLowerCase()
    if (proto !== 'http' && proto !== 'https') proto = ''
    if (!proto) proto = isLocalHost ? 'http' : 'https'
    if (!xfProto && proto === 'http' && !isLocalHost) proto = 'https'

    return normalizeBaseUrl(`${proto}://${host}`, isLocalHost ? 'http' : 'https')
}

function listRoutes() {
    let anuan = app._router.stack
        .filter(layer => layer.route)
        .map(layer => ({
            method: Object.keys(layer.route.methods).join(', ').toUpperCase(),
            path: layer.route.path
        }));        
     return anuan.length - 1
}

app.get('/api/status', async (req, res) => {
        try {
            const baseUrl = resolvePublicBaseUrl(req)
            const controller = req.app && req.app.locals ? req.app.locals.loadController : null
            const load = controller && typeof controller.snapshot === 'function'
                ? controller.snapshot()
                : null
            const memory = process.memoryUsage()
            res.status(200).json({
                status: true,
                result: {
                status: "Ready", 
                totalrequest: global.totalreq.toString(), 
                totalfitur: `${listRoutes()}`, 
                runtime: runtime(process.uptime()), 
                domain: req.hostname,
                baseUrl,
                load: load ? {
                    ready: load.ready,
                    accepting: load.accepting,
                    active: load.active,
                    queued: load.queued,
                    capacity: load.maxActive,
                    groups: load.groups,
                    totals: load.totals
                } : null,
                resources: {
                    runtime: require('../../lib/runtimeCapabilities').runtimeCapabilities(),
                    database: poolStats(),
                    ytdlp: getYtDlpStats(),
                    media: getUpstreamStats(),
                    providers: getProviderStats(),
                    memoryMb: {
                        rss: Math.round(memory.rss / 1024 / 1024),
                        heapUsed: Math.round(memory.heapUsed / 1024 / 1024)
                    }
                }
                }
            });
        } catch (error) {
            const msg = error && error.message ? error.message : 'Internal Error'
            return res.status(500).json({ status: false, code: 500, error: msg })
        }
});
}
