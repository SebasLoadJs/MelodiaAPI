function parseDriveId(url) {
  let parsed
  try {
    parsed = new URL(String(url || ''))
  } catch {
    return null
  }
  const host = parsed.hostname.toLowerCase()
  if (parsed.protocol !== 'https:' || (host !== 'drive.google.com' && host !== 'docs.google.com')) return null

  const s = parsed.toString();
  let m = s.match(/\/d\/([a-zA-Z0-9_-]+)/);
  if (m && m[1]) return m[1];
  m = s.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (m && m[1]) return m[1];
  return null;
}

module.exports = function (app) {
app.get('/download/gdrive', async (req, res) => {
       const { url } = req.query
        try {          
            if (!url) {
              return res.status(400).json({ status: false, code: 400, error: 'Parametro "url" es requerido.' });
            }

            const id = parseDriveId(url);
            if (!id) {
              return res.status(400).json({ status: false, code: 400, error: 'URL de Google Drive invalida.' })
            }
            const direct = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(id)}`;

            res.status(200).json({
              status: true,
              result: {
                id,
                direct,
                metadata: null
              }
            });
        } catch (error) {
            res.status(502).json({
              status: false,
              code: 502,
              error: error.message
            });
        }
    })
}
