const axios = require('axios');

function apiError(res, err, opts = {}) {
    if (typeof sendApiError === 'function') return sendApiError(res, err, opts)
    const status = Number(opts && opts.status) || 500
    const msg = err && err.message ? String(err.message) : 'Internal Error'
    return res.status(status).json({ status: false, code: status, error: msg })
}

const POLL_INTERVAL_MS = 1500
const MAX_WAIT_MS = Number(process.env.SAVEWEB2ZIP_MAX_WAIT_MS || 60_000)

function normalizeHttpUrl(input) {
    const raw = String(input || '').trim()
    if (!raw) return ''
    if (/^https?:\/\//i.test(raw)) return raw
    return `https://${raw}`
}

async function saveweb2zip(url) {
    try {
        url = normalizeHttpUrl(url)
        if (!url) throw new Error('Url is required');

        // Validate URL shape early.
        try {
            const u = new URL(url)
            if (!/^https?:$/.test(u.protocol)) throw new Error('Invalid protocol')
        } catch {
            throw new Error('URL invalida')
        }

        const { data } = await axios.post(
            'https://copier.saveweb2zip.com/api/copySite',
            {
                url,
                renameAssets: false,
                saveStructure: false,
                alternativeAlgorithm: false,
                mobileVersion: false
            },
            {
                headers: {
                    accept: '*/*',
                    'content-type': 'application/json',
                    origin: 'https://saveweb2zip.com',
                    referer: 'https://saveweb2zip.com/',
                    'user-agent': 'Mozilla/5.0'
                },
                timeout: 20000,
                maxContentLength: 1024 * 1024 * 2,
                validateStatus: (s) => s >= 200 && s < 400
            }
        );

        const md5 = data.md5;
        if (!md5) throw new Error('Failed to get MD5');

        const startedAt = Date.now()
        while (true) {
            if (Date.now() - startedAt > Math.max(5000, MAX_WAIT_MS)) {
                throw new Error('Timeout esperando el ZIP. Intenta de nuevo.')
            }

            const { data: status } = await axios.get(
                `https://copier.saveweb2zip.com/api/getStatus/${md5}`,
                {
                    headers: {
                        accept: '*/*',
                        'content-type': 'application/json',
                        origin: 'https://saveweb2zip.com',
                        referer: 'https://saveweb2zip.com/',
                        'user-agent': 'Mozilla/5.0'
                    },
                    timeout: 15000,
                    maxContentLength: 1024 * 1024 * 2,
                    validateStatus: (s) => s >= 200 && s < 400
                }
            );

            if (status.isFinished) {
                return {
                    url,
                    copiedFilesAmount: status.copiedFilesAmount || 0,
                    downloadUrl: `https://copier.saveweb2zip.com/api/downloadArchive/${status.md5}`,
                    error: {
                        text: status.errorText || null,
                        code: status.errorCode || null,
                    }
                };
            }

            await new Promise(resolve => setTimeout(resolve, POLL_INTERVAL_MS));
        }
    } catch (error) {
        console.error('SaveWeb2Zip Error:', error.message);
        throw new Error(error && error.message ? error.message : 'No result found or service error');
    }
}

module.exports = function (app) {
    // Route: /saveweb2zip?url=https://example.com
    app.get('/tools/saveweb2zip', async (req, res) => {
        const { url } = req.query;
        if (!url) return apiError(res, new Error('Parametro "url" es requerido.'), { status: 400 });

        try {
            const result = await saveweb2zip(url);
            res.json({ status: true, result });
        } catch (err) {
            return apiError(res, err, { upstream: true, fallback: 'No se pudo generar el ZIP.' })
        }
    });
};
