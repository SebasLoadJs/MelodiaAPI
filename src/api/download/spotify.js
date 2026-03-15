const fetch = require('node-fetch')
const yts = require('yt-search')

function fetchJsonWithTimeout(url, options = {}, timeoutMs = 15000) {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  const t = controller ? setTimeout(() => controller.abort(), timeoutMs) : null

  return fetch(url, {
    ...options,
    signal: controller ? controller.signal : undefined
  })
    .then(async (resp) => {
      if (!resp || !resp.ok) {
        const code = resp ? resp.status : 0
        throw new Error(`SpotifyDown HTTP ${code || 'error'}`)
      }
      return resp.json()
    })
    .finally(() => {
      if (t) clearTimeout(t)
    })
}

function isSpotifyUrl(input) {
  const s = String(input || '')
  return /^https?:\/\//i.test(s) && /spotify\.com\//i.test(s)
}

async function spotifyOembed(spotifyUrl) {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  const t = controller ? setTimeout(() => controller.abort(), 15000) : null

  try {
    const resp = await fetch(
      'https://open.spotify.com/oembed?url=' + encodeURIComponent(String(spotifyUrl || '')),
      {
        method: 'GET',
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
          Accept: 'application/json'
        },
        signal: controller ? controller.signal : undefined
      }
    )

    if (!resp.ok) throw new Error(`Spotify oEmbed HTTP ${resp.status}`)
    const j = await resp.json()
    return {
      title: j && j.title ? String(j.title) : null,
      author: j && j.author_name ? String(j.author_name) : null,
      thumbnail: j && j.thumbnail_url ? String(j.thumbnail_url) : null
    }
  } finally {
    if (t) clearTimeout(t)
  }
}

async function youtubeFromQuery(query) {
  const search = await yts(String(query || ''))
  const first = (search && search.videos && search.videos[0]) || null
  if (!first || !first.url) throw new Error('No se encontro resultado en YouTube.')
  return {
    title: first.title || null,
    thumbnail: first.thumbnail || null,
    url: first.url
  }
}

function ytmp3Mp3Link(req, youtubeUrl) {
  const base = `${req.protocol}://${req.get('host')}`
  return `${base}/download/ytmp3?url=${encodeURIComponent(String(youtubeUrl || ''))}&raw=1&format=mp3`
}

module.exports = function (app) {
app.get('/download/spotify', async (req, res) => {
       const { url } = req.query
        try {
            if (!url) {
              return res.status(400).json({ status: false, error: 'Parametro "url" es requerido.' });
            }

            if (!isSpotifyUrl(url)) {
              return res.status(400).json({ status: false, code: 400, error: 'La URL debe ser de Spotify.' })
            }

            // 1) Try SpotifyDown if reachable.
            try {
              const links = await fetchJsonWithTimeout(
                'https://spotifydown.app/api/download?link=' + encodeURIComponent(url),
                { headers: { Referer: 'https://spotifydown.app/' } },
                20000
              )
              const link = links && links.data && links.data.link;
              if (link) {
                return res.status(200).json({ status: true, result: link })
              }
            } catch (_) {}

            // 2) Fallback: use Spotify oEmbed -> YouTube audio (mp3 stream via our API).
            const meta = await spotifyOembed(url)
            const q = [meta.title, meta.author].filter(Boolean).join(' ') || String(url)
            const yt = await youtubeFromQuery(q)
            const dl = ytmp3Mp3Link(req, yt.url)

            return res.status(200).json({
              status: true,
              result: dl,
              details: {
                spotify: meta,
                youtube: { title: yt.title, thumbnail: yt.thumbnail, url: yt.url },
                source: 'youtube'
              }
            })
        } catch (error) {
            res.status(502).json({ status: false, code: 502, error: error.message });
        }
});

app.get('/download/playspotify', async (req, res) => {
       const { q } = req.query
        try {
            if (!q) {
              return res.status(400).json({ status: false, error: 'Parametro "q" es requerido.' });
            }

            if (isSpotifyUrl(q)) {
              // Try SpotifyDown (optional)
              try {
                const meta = await fetchJsonWithTimeout(
                  'https://spotifydown.app/api/metadata?link=' + encodeURIComponent(q),
                  { method: 'POST' },
                  20000
                )
                const linkForDl = meta && meta.data && (meta.data.link || (meta.data.tracks && meta.data.tracks[0] && meta.data.tracks[0].link));
                if (linkForDl) {
                  const dl = await fetchJsonWithTimeout(
                    'https://spotifydown.app/api/download?link=' + encodeURIComponent(linkForDl),
                    { headers: { Referer: 'https://spotifydown.app/' } },
                    20000
                  )
                  if (dl && dl.data) {
                    return res.status(200).json({
                      status: true,
                      result: { metadata: meta.data || null, download: dl.data }
                    })
                  }
                }
              } catch (_) {}

              // Fallback: oEmbed -> YouTube
              const meta = await spotifyOembed(q)
              const query = [meta.title, meta.author].filter(Boolean).join(' ') || String(q)
              const yt = await youtubeFromQuery(query)
              return res.status(200).json({
                status: true,
                result: {
                  title: meta.title || yt.title,
                  thumbnail: meta.thumbnail || yt.thumbnail,
                  url: ytmp3Mp3Link(req, yt.url),
                  source: 'youtube'
                }
              })
            }

            // Normal query -> YouTube mp3 stream via our API.
            const yt = await youtubeFromQuery(q)
            return res.status(200).json({
              status: true,
              result: {
                title: yt.title,
                thumbnail: yt.thumbnail,
                url: ytmp3Mp3Link(req, yt.url),
                source: 'youtube'
              }
            })
        } catch (error) {
            res.status(502).json({ status: false, code: 502, error: error.message });
        }
});
}
