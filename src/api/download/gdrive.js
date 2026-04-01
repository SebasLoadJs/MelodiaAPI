const api = require("@fongsidev/scraper")

function parseDriveId(url) {
  const s = String(url || '');
  let m = s.match(/\/d\/([a-zA-Z0-9_-]+)/);
  if (m && m[1]) return m[1];
  m = s.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (m && m[1]) return m[1];
  return null;
}

function withTimeout(promise, ms = 10000) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), ms))
  ]);
}

module.exports = function (app) {
app.get('/download/gdrive', async (req, res) => {
       const { url } = req.query
        try {          
            if (!url) {
              return res.status(400).json({ status: false, code: 400, error: 'Parametro "url" es requerido.' });
            }

            const results = await withTimeout(api.Drive(url), 10000);
            const data = results && results.data ? results.data : null;
            if (!data) throw new Error('No se pudo obtener metadata de Google Drive.');

            // Ensure we always return at least one usable link.
            const id = parseDriveId(url);
            const direct = id ? `https://drive.google.com/uc?export=download&id=${id}` : null;

            res.status(200).json({
              status: true,
              result: {
                ...data,
                direct
              }
            });
        } catch (error) {
            const id = parseDriveId(url);
            const direct = id ? `https://drive.google.com/uc?export=download&id=${id}` : null;
            if (direct) {
              return res.status(200).json({
                status: true,
                result: {
                  direct,
                  metadata: null,
                  warning: 'Metadata unavailable, returning direct download link.'
                }
              });
            }
            res.status(502).json({
              status: false,
              code: 502,
              error: error.message
            });
        }
    })
}
