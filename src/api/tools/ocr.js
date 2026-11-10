const { Bulkhead, BulkheadError } = require('../../lib/bulkhead')

const ocrBulkhead = new Bulkhead({
    name: 'ocr',
    concurrency: 1,
    maxQueue: Number(process.env.OCR_MAX_QUEUE || 4),
    queueTimeoutMs: Number(process.env.OCR_QUEUE_TIMEOUT_MS || 5000),
    retryAfterMs: Number(process.env.OCR_RETRY_AFTER_MS || 2000)
})
const parsedOcrMaxBytes = Number(process.env.OCR_MAX_BYTES)
const OCR_MAX_BYTES = Number.isFinite(parsedOcrMaxBytes)
    ? Math.min(64 * 1024 * 1024, Math.max(1024 * 1024, Math.floor(parsedOcrMaxBytes)))
    : 8 * 1024 * 1024

function detectSupportedImage(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null
    if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png'
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg'
    const firstSix = buffer.subarray(0, 6).toString('ascii')
    if (firstSix === 'GIF87a' || firstSix === 'GIF89a') return 'image/gif'
    if (buffer[0] === 0x42 && buffer[1] === 0x4d) return 'image/bmp'
    if (buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp'
    return null
}

module.exports = function(app) {
app.get('/tools/ocr', async (req, res) => {
       const { url } = req.query
        let release = null
        let onAbort = null
        try {
            if (!url) {
                return res.status(400).json({
                    status: false,
                    error: 'Parameter "url" wajib diisi.'
                })
            }
            const { createWorker } = require('tesseract.js')

            release = await ocrBulkhead.acquire({ signal: req.abortSignal })

            global.__tesseractWorker = global.__tesseractWorker || null
            global.__tesseractWorkerInit = global.__tesseractWorkerInit || null

            if (!global.__tesseractWorkerInit) {
                global.__tesseractWorkerInit = (async () => {
                    try {
                        const cachePath = process.env.OCR_CACHE_PATH || require('path').resolve(__dirname, '../../../data/tesseract')
                        require('fs').mkdirSync(cachePath, { recursive: true, mode: 0o700 })
                        const worker = await createWorker('eng', undefined, { cachePath })
                        global.__tesseractWorker = worker
                        return worker
                    } catch (error) {
                        global.__tesseractWorker = null
                        global.__tesseractWorkerInit = null
                        throw error
                    }
                })()
            }

            const worker = await global.__tesseractWorkerInit
            onAbort = () => {
                if (global.__tesseractWorker === worker) {
                    global.__tesseractWorker = null
                    global.__tesseractWorkerInit = null
                }
                void worker.terminate().catch(() => {})
            }
            if (req.abortSignal?.aborted) { onAbort(); throw req.abortSignal.reason }
            req.abortSignal?.addEventListener('abort', onAbort, { once: true })

            // Use shared fetch util to apply timeouts/limits and SSRF protections.
            const data = await getBuffer(url, {
                timeout: 20000,
                maxContentLength: OCR_MAX_BYTES,
                maxBodyLength: OCR_MAX_BYTES,
                signal: req.abortSignal
            })
            const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data)

            const mime = detectSupportedImage(buffer)
            if (!mime) {
                return res.status(415).json({
                    status: false,
                    error: 'Formato de imagen no soportado. Use PNG/JPG/WEBP/BMP/GIF.'
                })
            }

            const result = await worker.recognize(buffer)
            const text = result && result.data && result.data.text ? String(result.data.text).trim() : ''

            return res.status(200).json({
                status: true,
                result: text
            })
        } catch (error) {
            if (req.abortSignal && req.abortSignal.aborted) return
            if (error instanceof BulkheadError && error.retryAfterMs) {
                res.setHeader('Retry-After', String(Math.max(1, Math.ceil(error.retryAfterMs / 1000))))
            }
            const status = error instanceof BulkheadError ? 503 : 500
            return res.status(status).json({
                status: false,
                code: status,
                error: error.message
            })
        } finally {
            if (onAbort) req.abortSignal?.removeEventListener('abort', onAbort)
            if (release) release()
        }
});
}
