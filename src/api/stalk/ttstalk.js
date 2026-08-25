const cheerio = require('cheerio');
const fetch = require('../../lib/safeFetch')

async function tiktokStalk(user) {
  if (!user) throw new Error('Parametro "user" es requerido.')

  const handle = String(user).replace(/^@+/, '').trim()
  if (!handle) throw new Error('Parametro "user" es requerido.')

  const url = `https://www.tiktok.com/@${encodeURIComponent(handle)}`
  const resp = await fetch(url, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'en-US,en;q=0.9'
    }
  })

  if (!resp.ok) {
    throw new Error(`HTTP ${resp.status}`)
  }

  const html = await resp.text();
  const $ = cheerio.load(html);
  const raw = $('#__UNIVERSAL_DATA_FOR_REHYDRATION__').text();
  if (!raw) {
    throw new Error('TikTok bloqueo el scrapeo (no se encontro data).')
  }

  let parsed
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error('No se pudo parsear la respuesta de TikTok.')
  }

  const scope = parsed && parsed.__DEFAULT_SCOPE__ ? parsed.__DEFAULT_SCOPE__['webapp.user-detail'] : null
  if (!scope || typeof scope !== 'object') {
    throw new Error('Respuesta inesperada de TikTok.')
  }

  if (typeof scope.statusCode === 'number' && scope.statusCode !== 0) {
    throw new Error('User not found')
  }

  const info = scope.userInfo
  const u = info && info.user ? info.user : null
  const s = info && info.stats ? info.stats : null
  if (!u || typeof u !== 'object') {
    throw new Error('No se encontro el perfil.')
  }

  return {
    ...u,
    heart: s && typeof s.heart !== 'undefined' ? s.heart : null,
    followerCount: s && typeof s.followerCount !== 'undefined' ? s.followerCount : null,
    followingCount: s && typeof s.followingCount !== 'undefined' ? s.followingCount : null
  }
}

module.exports = function(app) {
app.get('/stalk/tiktok', async (req, res) => {
       const { user } = req.query
        try {
            if (!user) return res.status(400).json({ status: false, error: 'Parametro "user" es requerido.' })

            const result = await tiktokStalk(user)
            return res.status(200).json({
                status: true,
                result
            })
        } catch (error) {
            return res.status(502).json({
              status: false,
              code: 502,
              error: error && error.message ? error.message : 'Failed to fetch TikTok profile'
            })
        }
});

};
