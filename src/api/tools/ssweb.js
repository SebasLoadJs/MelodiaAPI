const puppeteer = require('puppeteer-core')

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
            return res.status(400).json({
                status: false,
                error: 'Parameter "url" wajib diisi.'
            })
        }

        const executablePath = pickChromePath()
        if (!executablePath) {
            return res.status(500).json({
                status: false,
                error: 'Chromium tidak ditemukan di server.'
            })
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
            await page.goto(String(url), { waitUntil: 'networkidle2', timeout: 20000 })
            const buffer = await page.screenshot({ type: 'png', fullPage: true })

            res.writeHead(200, {
                'Content-Type': 'image/png',
                'Content-Length': buffer.length
            })
            return res.end(buffer)
        } catch (error) {
            return res.status(500).json({
                status: false,
                error: error.message
            })
        } finally {
            try { if (browser) await browser.close() } catch {}
        }
});
}
