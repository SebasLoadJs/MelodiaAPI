const puppeteer = require('puppeteer-core')
const { Bulkhead, BulkheadError } = require('../../lib/bulkhead')

const chromiumBulkhead = new Bulkhead({
    name: 'chromium',
    concurrency: Number(process.env.CHROMIUM_MAX_CONCURRENT || 1),
    maxQueue: Number(process.env.CHROMIUM_MAX_QUEUE || 3),
    queueTimeoutMs: Number(process.env.CHROMIUM_QUEUE_TIMEOUT_MS || 5000),
    retryAfterMs: Number(process.env.CHROMIUM_RETRY_AFTER_MS || 2000)
})
const parsedScreenshotHeight = Number(process.env.SCREENSHOT_MAX_HEIGHT)
const SCREENSHOT_MAX_HEIGHT = Number.isFinite(parsedScreenshotHeight)
    ? Math.min(20_000, Math.max(720, Math.floor(parsedScreenshotHeight)))
    : 6000

function apiError(res, err, opts = {}) {
    if (typeof sendApiError === 'function') return sendApiError(res, err, opts)
    const status = Number(opts && opts.status) || 500
    const msg = err && err.message ? String(err.message) : 'Internal Error'
    return res.status(status).json({ status: false, code: status, error: msg })
}

function pickChromePath() {
    const candidates = [
        '/snap/bin/chromium',
        '/usr/bin/chromium-browser',
        '/usr/bin/chromium'
    ]
    for (const p of candidates) {
        try {
            require('fs').accessSync(p)
            return p
        } catch {
        }
    }
    return null
}

function isLocalBrowserUrl(rawUrl) {
    try {
        const protocol = new URL(String(rawUrl)).protocol
        return protocol === 'data:' || protocol === 'blob:' || protocol === 'about:'
    } catch {
        return false
    }
}

async function guardBrowserRequest(request) {
    try {
        if (!isLocalBrowserUrl(request.url())) {
            if (typeof assertSafeUrl !== 'function') throw new Error('URL validator unavailable')
            await assertSafeUrl(request.url())
        }
        if (!request.isInterceptResolutionHandled()) await request.continue()
    } catch {
        try {
            if (!request.isInterceptResolutionHandled()) await request.abort('blockedbyclient')
        } catch {}
    }
}

function detachPageRequest(page, listener) {
    if (!page || !listener) return
    if (typeof page.off === 'function') page.off('request', listener)
    else if (typeof page.removeListener === 'function') page.removeListener('request', listener)
}

function registerSsweb(app) {
app.get('/tools/ssweb', async (req, res) => {
       const { url } = req.query
        if (!url) {
            return apiError(res, new Error('Parametro "url" es requerido.'), { status: 400 })
        }

        let safeUrl = ''
        try {
            safeUrl = typeof assertSafeUrl === 'function' ? await assertSafeUrl(url) : String(url)
        } catch (e) {
            return apiError(res, e, { status: 400, fallback: 'URL invalida.' })
        }

        const executablePath = pickChromePath()
        if (!executablePath) {
            return apiError(res, new Error('Chromium no encontrado en el servidor.'), { status: 503 })
        }

        let browser = null
        let page = null
        let release = null
        let onAbort = null
        let onPageRequest = null
        try {
            release = await chromiumBulkhead.acquire({ signal: req.abortSignal })
            browser = await puppeteer.launch({
                executablePath,
                args: [
                    '--no-sandbox',
                    '--disable-setuid-sandbox',
                    '--disable-dev-shm-usage',
                    '--disable-gpu',
                    '--disable-background-networking'
                ],
                headless: 'new'
            })
            if (req.abortSignal && req.abortSignal.aborted) {
                const reason = req.abortSignal.reason instanceof Error
                    ? req.abortSignal.reason
                    : new Error('Operation aborted')
                try {
                    await browser.close()
                } finally {
                    browser = null
                }
                throw reason
            }
            onAbort = () => {
                try { if (browser) browser.close().catch(() => {}) } catch {}
            }
            if (req.abortSignal) req.abortSignal.addEventListener('abort', onAbort, { once: true })
            page = await browser.newPage()
            await page.setViewport({ width: 1280, height: 720 })
            page.setDefaultTimeout(20000)
            page.setDefaultNavigationTimeout(20000)
            await page.setRequestInterception(true)
            onPageRequest = (request) => { void guardBrowserRequest(request) }
            page.on('request', onPageRequest)
            await page.goto(String(safeUrl), { waitUntil: 'networkidle2', timeout: 20000 })
            const documentHeight = await page.evaluate(() => Math.max(
                document.body ? document.body.scrollHeight : 0,
                document.documentElement ? document.documentElement.scrollHeight : 0,
                720
            ))
            const captureHeight = Math.min(SCREENSHOT_MAX_HEIGHT, Math.max(720, Number(documentHeight) || 720))
            const buffer = await page.screenshot({
                type: 'png',
                clip: { x: 0, y: 0, width: 1280, height: captureHeight },
                captureBeyondViewport: true
            })
            res.writeHead(200, {
                'Content-Type': 'image/png',
                'Content-Length': buffer.length
            })
            return res.end(buffer)
        } catch (error) {
            if (req.abortSignal && req.abortSignal.aborted) return
            if (error instanceof BulkheadError && error.retryAfterMs) {
                res.setHeader('Retry-After', String(Math.max(1, Math.ceil(error.retryAfterMs / 1000))))
            }
            if (error instanceof BulkheadError) {
                return apiError(res, error, { status: 503, fallback: 'Capturas temporalmente ocupadas.' })
            }
            return apiError(res, error, { upstream: true, fallback: 'No se pudo capturar el sitio.' })
        } finally {
            detachPageRequest(page, onPageRequest)
            if (req.abortSignal && onAbort) req.abortSignal.removeEventListener('abort', onAbort)
            try { if (browser) await browser.close() } catch {}
            if (release) release()
        }
});
}

registerSsweb.detachPageRequest = detachPageRequest
module.exports = registerSsweb
