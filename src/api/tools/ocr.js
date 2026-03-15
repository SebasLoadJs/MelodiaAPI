module.exports = function(app) {
app.get('/tools/ocr', async (req, res) => {
       const { url } = req.query
        try {
            if (!url) {
                return res.status(400).json({
                    status: false,
                    error: 'Parameter "url" wajib diisi.'
                })
            }
            const { createWorker } = require('tesseract.js')
            const { fileTypeFromBuffer } = require('file-type')

            global.__tesseractWorker = global.__tesseractWorker || null
            global.__tesseractWorkerInit = global.__tesseractWorkerInit || null

            if (!global.__tesseractWorkerInit) {
                global.__tesseractWorkerInit = (async () => {
                    const worker = await createWorker('eng')
                    global.__tesseractWorker = worker
                    return worker
                })()
            }

            const worker = await global.__tesseractWorkerInit

            // Use shared fetch util to apply timeouts/limits and SSRF protections.
            const data = await getBuffer(url, { timeout: 20000 })
            const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data)

            const ft = await fileTypeFromBuffer(buffer).catch(() => null)
            const ok = ft && ['image/png', 'image/jpeg', 'image/webp', 'image/bmp', 'image/gif'].includes(ft.mime)
            if (!ok) {
                return res.status(415).json({
                    status: false,
                    error: 'Format gambar tidak didukung. Gunakan PNG/JPG/WEBP/BMP/GIF.'
                })
            }

            const result = await worker.recognize(buffer)
            const text = result && result.data && result.data.text ? String(result.data.text).trim() : ''

            return res.status(200).json({
                status: true,
                result: text
            })
        } catch (error) {
            return res.status(500).json({
                status: false,
                error: error.message
            })
        }
});
}
