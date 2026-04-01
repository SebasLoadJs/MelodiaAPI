const puppeteer = require('puppeteer-core')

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

module.exports = function(app) {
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
        try {
            browser = await puppeteer.launch({
                executablePath,
                args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
                headless: 'new'
            })
            const page = await browser.newPage()
            await page.setViewport({ width: 1280, height: 720 })
            await page.goto(String(safeUrl), { waitUntil: 'networkidle2', timeout: 20000 })
            const buffer = await page.screenshot({ type: 'png', fullPage: true })

            res.writeHead(200, {
                'Content-Type': 'image/png',
                'Content-Length': buffer.length
            })
            return res.end(buffer)
        } catch (error) {
            return apiError(res, error, { upstream: true, fallback: 'No se pudo capturar el sitio.' })
        } finally {
            try { if (browser) await browser.close() } catch {}
        }
});
}
