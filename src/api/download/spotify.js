const axios = require('axios')
const fetch = require('../../lib/safeFetch')
const fs = require('fs')
const path = require('path')
const { pipeline } = require('stream')
const yts = require('yt-search')
const { buildSelfApiUrl } = require('../../lib/apiUrlAuth')
const { setAttachmentHeaders } = require('../../lib/downloadResponse')
const { downloadSpotifyTrack, extractSpotifyTrackId, isSpotifyDirectConfigured } = require('../../lib/spotifyDirect')

function readMetaTag(html, key) {
  const src = String(html || '')
  const target = String(key || '').trim().toLowerCase()
  if (!target) return null

  const tags = src.match(/<meta\b[^>]*>/gi) || []
  for (const tag of tags) {
    const name = (tag.match(/(?:property|name)="([^"]+)"/i) || [])[1]
    if (!name || String(name).trim().toLowerCase() !== target) continue

    const content = (tag.match(/content="([^"]*)"/i) || [])[1]
    return content ? String(content).trim() : null
  }

  return null
}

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
  try {
    const parsed = new URL(String(input || ''))
    const host = parsed.hostname.toLowerCase()
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (host === 'spotify.com' || host.endsWith('.spotify.com'))
  } catch {
    return false
  }
}

function isAllowedSpotifyPreviewHost(hostname) {
  const host = String(hostname || '').toLowerCase()
  return host === 'p.scdn.co' || host.endsWith('.scdn.co')
}

function validateSpotifyPreviewRedirect(options) {
  let protocol = String((options && options.protocol) || '').toLowerCase()
  let hostname = String((options && options.hostname) || '').toLowerCase()
  if (options && options.href) {
    const redirect = new URL(String(options.href))
    protocol = redirect.protocol.toLowerCase()
    hostname = redirect.hostname.toLowerCase()
    if (redirect.username || redirect.password) throw new Error('Preview redirect no permitido')
  }
  if ((protocol !== 'http:' && protocol !== 'https:') || !isAllowedSpotifyPreviewHost(hostname)) {
    throw new Error('Preview redirect no permitido')
  }
}

function pipeResponse(req, res, stream) {
  return new Promise((resolve) => {
    const onAbort = () => {
      try { stream.destroy(new Error('Client aborted request')) } catch { }
    }
    req.once('aborted', onAbort)
    pipeline(stream, res, (error) => {
      req.removeListener('aborted', onAbort)
      if (error && !res.destroyed) {
        try { res.destroy(error) } catch { }
      }
      resolve()
    })
  })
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

async function spotifyPageMeta(spotifyUrl) {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  const t = controller ? setTimeout(() => controller.abort(), 15000) : null

  try {
    const resp = await fetch(String(spotifyUrl || ''), {
      method: 'GET',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
      },
      signal: controller ? controller.signal : undefined
    })

    if (!resp.ok) throw new Error(`Spotify page HTTP ${resp.status}`)
    const html = await resp.text()

    const title = readMetaTag(html, 'og:title')
    const thumbnail = readMetaTag(html, 'og:image')
    const preview = readMetaTag(html, 'og:audio')
    const description = readMetaTag(html, 'og:description') || readMetaTag(html, 'twitter:description') || readMetaTag(html, 'description')
    const author = readMetaTag(html, 'music:musician_description')

    return {
      title,
      author,
      thumbnail,
      preview,
      description
    }
  } finally {
    if (t) clearTimeout(t)
  }
}

async function getSpotifyMeta(spotifyUrl) {
  const [oembed, scraped] = await Promise.allSettled([
    spotifyOembed(spotifyUrl),
    spotifyPageMeta(spotifyUrl)
  ])

  const meta = {}
  if (scraped.status === 'fulfilled' && scraped.value) Object.assign(meta, scraped.value)
  if (oembed.status === 'fulfilled' && oembed.value) {
    Object.assign(meta, Object.fromEntries(Object.entries(oembed.value).filter(([, value]) => value)))
  }

  if (!meta.title && !meta.author && !meta.thumbnail) {
    const message = oembed.status === 'rejected'
      ? oembed.reason && oembed.reason.message
      : scraped.status === 'rejected'
        ? scraped.reason && scraped.reason.message
        : 'Spotify metadata unavailable'
    throw new Error(message || 'Spotify metadata unavailable')
  }

  return {
    title: meta.title || null,
    author: meta.author || null,
    thumbnail: meta.thumbnail || null,
    preview: meta.preview || null,
    description: meta.description || null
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

function ytmp3Mp3Link(req, youtubeUrl, title) {
  return buildSelfApiUrl(req, '/download/ytmp3', {
    url: youtubeUrl,
    raw: 1,
    format: 'mp3',
    download: 1,
    filename: title || null
  })
}

function spotifyPreviewLink(req, spotifyUrl, title) {
  return buildSelfApiUrl(req, '/download/spotify-preview', {
    url: spotifyUrl,
    raw: 1,
    download: 1,
    filename: title || null
  })
}

function spotifyDirectLink(req, spotifyUrl, title) {
  return buildSelfApiUrl(req, '/download/spotify-direct', {
    url: spotifyUrl,
    raw: 1,
    download: 1,
    filename: title || null
  })
}

async function streamSpotifyPreview(req, res, previewUrl, fallbackTitle) {
  let mediaUrl
  try {
    mediaUrl = new URL(String(previewUrl || ''))
  } catch {
    return res.status(502).json({ status: false, code: 502, error: 'Preview URL invalida' })
  }

  if (!isAllowedSpotifyPreviewHost(mediaUrl.hostname)) {
    return res.status(502).json({ status: false, code: 502, error: 'Preview host no permitido' })
  }

  let upstream
  try {
    upstream = await axios({
      method: 'GET',
      url: mediaUrl.toString(),
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36',
        Accept: '*/*'
      },
      responseType: 'stream',
      maxContentLength: -1,
      maxBodyLength: -1,
      timeout: 20000,
      signal: req.abortSignal,
      maxRedirects: 5,
      beforeRedirect: validateSpotifyPreviewRedirect,
      validateStatus: (status) => status >= 200 && status < 400
    })
  } catch (error) {
    const status = error && error.response ? error.response.status : 502
    return res.status(status === 404 ? 404 : 502).json({
      status: false,
      code: status === 404 ? 404 : 502,
      error: 'Spotify preview no disponible'
    })
  }

  const headers = upstream.headers || {}
  if (headers['content-type']) res.setHeader('Content-Type', headers['content-type'])
  if (headers['content-length']) res.setHeader('Content-Length', headers['content-length'])
  if (headers['accept-ranges']) res.setHeader('Accept-Ranges', headers['accept-ranges'])
  if (headers['content-range']) res.setHeader('Content-Range', headers['content-range'])
  res.setHeader('Cache-Control', 'no-store')
  setAttachmentHeaders(req, res, {
    fallbackBase: fallbackTitle || 'spotify-preview',
    fallbackExt: 'mp3',
    contentType: headers['content-type'] || 'audio/mpeg'
  })

  res.status(upstream.status || 200)

  return await pipeResponse(req, res, upstream.data)
}

function contentTypeForAudioExtension(ext) {
  const value = String(ext || '').toLowerCase()
  if (value === 'mp3') return 'audio/mpeg'
  if (value === 'm4a' || value === 'aac') return 'audio/mp4'
  if (value === 'ogg' || value === 'oga') return 'audio/ogg'
  if (value === 'opus') return 'audio/ogg'
  if (value === 'flac') return 'audio/flac'
  return 'application/octet-stream'
}

module.exports = function (app) {
app.get('/download/spotify-direct', async (req, res) => {
       const { url } = req.query
        try {
            if (!url) {
              return res.status(400).json({ status: false, error: 'Parametro "url" es requerido.' })
            }

            if (!isSpotifyUrl(url)) {
              return res.status(400).json({ status: false, code: 400, error: 'La URL debe ser de Spotify.' })
            }

            if (!extractSpotifyTrackId(url)) {
              return res.status(400).json({ status: false, code: 400, error: 'Solo se soportan tracks de Spotify para audio directo.' })
            }

            const download = await downloadSpotifyTrack(url, { format: 'mp3', signal: req.abortSignal })
            const stat = fs.statSync(download.filePath)
            const contentType = contentTypeForAudioExtension(download.format)

            res.status(200)
            res.setHeader('Content-Type', contentType)
            res.setHeader('Content-Length', stat.size)
            res.setHeader('Cache-Control', 'no-store')
            setAttachmentHeaders(req, res, {
              fallbackBase: req.query.filename || path.basename(download.filePath, path.extname(download.filePath)),
              fallbackExt: download.format || 'mp3',
              contentType
            })

            const stream = fs.createReadStream(download.filePath)
            return await pipeResponse(req, res, stream)
        } catch (error) {
            if (res.headersSent || res.destroyed || res.writableEnded) {
              try { res.destroy() } catch {}
              return
            }
            const status = error && error.statusCode === 503 ? 503 : 502
            if (status === 503 && error.retryAfterMs) {
              res.setHeader('Retry-After', String(Math.max(1, Math.ceil(error.retryAfterMs / 1000))))
            }
            return res.status(status).json({ status: false, code: status, error: error.message })
        }
});

app.get('/download/spotify-preview', async (req, res) => {
       const { url } = req.query
        try {
            if (!url) {
              return res.status(400).json({ status: false, error: 'Parametro "url" es requerido.' })
            }

            if (!isSpotifyUrl(url)) {
              return res.status(400).json({ status: false, code: 400, error: 'La URL debe ser de Spotify.' })
            }

            const meta = await getSpotifyMeta(url)
            if (!meta.preview) {
              return res.status(404).json({ status: false, code: 404, error: 'Spotify preview no disponible' })
            }

            return streamSpotifyPreview(req, res, meta.preview, meta.title)
        } catch (error) {
            return res.status(502).json({ status: false, code: 502, error: error.message })
        }
});

app.get('/download/spotify', async (req, res) => {
       const { url } = req.query
        try {
            if (!url) {
              return res.status(400).json({ status: false, error: 'Parametro "url" es requerido.' });
            }

            if (!isSpotifyUrl(url)) {
              return res.status(400).json({ status: false, code: 400, error: 'La URL debe ser de Spotify.' })
            }

            const meta = await getSpotifyMeta(url)
            const directUrl = isSpotifyDirectConfigured() && extractSpotifyTrackId(url)
              ? spotifyDirectLink(req, url, meta.title)
              : null
            const previewUrl = meta.preview ? spotifyPreviewLink(req, url, meta.title) : null

            if (directUrl) {
              return res.status(200).json({
                status: true,
                result: directUrl,
                details: {
                  spotify: meta,
                  source: 'zotify'
                }
              })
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
                return res.status(200).json({
                  status: true,
                  result: link,
                  details: {
                    spotify: meta,
                    preview: previewUrl,
                    source: 'spotifydown'
                  }
                })
              }
            } catch (_) {}

            // 2) Public Spotify preview, no client secret and no YouTube.
            if (previewUrl) {
              return res.status(200).json({
                status: true,
                result: previewUrl,
                details: {
                  spotify: meta,
                  source: 'spotify_preview'
                }
              })
            }

            // 3) Last fallback: YouTube audio.
            const q = [meta.title, meta.author].filter(Boolean).join(' ') || String(url)
            const yt = await youtubeFromQuery(q)
            const dl = ytmp3Mp3Link(req, yt.url, yt.title || meta.title)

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
              const scrapedMeta = await getSpotifyMeta(q)
              const directUrl = isSpotifyDirectConfigured() && extractSpotifyTrackId(q)
                ? spotifyDirectLink(req, q, scrapedMeta.title)
                : null
              const previewUrl = scrapedMeta.preview ? spotifyPreviewLink(req, q, scrapedMeta.title) : null

              if (directUrl) {
                return res.status(200).json({
                  status: true,
                  result: {
                    title: scrapedMeta.title,
                    thumbnail: scrapedMeta.thumbnail,
                    url: directUrl,
                    source: 'zotify'
                  }
                })
              }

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
                      result: {
                        metadata: meta.data || null,
                        download: dl.data,
                        preview: previewUrl
                      }
                    })
                  }
                }
              } catch (_) {}

              if (previewUrl) {
                return res.status(200).json({
                  status: true,
                  result: {
                    title: scrapedMeta.title,
                    thumbnail: scrapedMeta.thumbnail,
                    url: previewUrl,
                    source: 'spotify_preview'
                  }
                })
              }

              // Fallback: oEmbed -> YouTube
              const query = [scrapedMeta.title, scrapedMeta.author].filter(Boolean).join(' ') || String(q)
              const yt = await youtubeFromQuery(query)
              return res.status(200).json({
                status: true,
                result: {
                  title: scrapedMeta.title || yt.title,
                  thumbnail: scrapedMeta.thumbnail || yt.thumbnail,
                  url: ytmp3Mp3Link(req, yt.url, yt.title || scrapedMeta.title),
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
                  url: ytmp3Mp3Link(req, yt.url, yt.title),
                source: 'youtube'
              }
            })
        } catch (error) {
            res.status(502).json({ status: false, code: 502, error: error.message });
        }
});
}
