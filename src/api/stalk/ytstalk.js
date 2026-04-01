const yts = require('yt-search')

function normalizeUser(input) {
  const raw = String(input || '').trim()
  if (!raw) return ''

  // Accept handle, channel id, or a YouTube URL.
  try {
    const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`)
    const host = String(u.hostname || '').toLowerCase()
    if (host.includes('youtube.com') || host === 'youtu.be') {
      const p = String(u.pathname || '')
      const mHandle = p.match(/\/@([^/?#]+)/)
      if (mHandle && mHandle[1]) return mHandle[1]
      const mChannel = p.match(/\/channel\/([^/?#]+)/)
      if (mChannel && mChannel[1]) return mChannel[1]
      const mCustom = p.match(/\/(?:c|user)\/([^/?#]+)/)
      if (mCustom && mCustom[1]) return mCustom[1]
    }
  } catch {
    // ignore
  }

  return raw.replace(/^@+/, '').trim()
}

function parseRssEntries(xml, limit = 12) {
  const out = []
  const src = String(xml || '')
  const re = /<entry>([\s\S]*?)<\/entry>/g
  let m

  while ((m = re.exec(src)) && out.length < limit) {
    const block = m[1] || ''
    const videoId = (block.match(/<yt:videoId>([^<]+)<\/yt:videoId>/) || [])[1] || null
    const title = (block.match(/<title>([^<]+)<\/title>/) || [])[1] || null
    const published = (block.match(/<published>([^<]+)<\/published>/) || [])[1] || null
    const updated = (block.match(/<updated>([^<]+)<\/updated>/) || [])[1] || null
    const url = (block.match(/<link[^>]+href="([^"]+)"/) || [])[1]
      || (videoId ? `https://www.youtube.com/watch?v=${videoId}` : null)
    const thumbnail = (block.match(/<media:thumbnail[^>]+url="([^"]+)"/) || [])[1] || null

    if (!videoId && !url) continue
    out.push({ videoId, title, url, thumbnail, published, updated })
  }

  return out
}

async function fetchRssLatest(channelId) {
  const id = String(channelId || '').trim()
  if (!id) return []
  const rssUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(id)}`
  const xml = await fetchText(rssUrl, { timeout: 20000 })
  return parseRssEntries(xml, 12)
}

module.exports = function (app) {
  app.get('/stalk/youtube', async (req, res) => {
    const { user } = req.query

    try {
      const q = normalizeUser(user)
      if (!q) {
        return res.status(400).json({ status: false, code: 400, error: 'Parametro "user" es requerido.' })
      }

      const query = q.startsWith('UC') ? q : `@${q}`
      const r = await yts(query)
      const channel = r && Array.isArray(r.channels) && r.channels[0] ? r.channels[0] : null
      if (!channel || !channel.id) {
        return res.status(404).json({ status: false, code: 404, error: 'Channel not found' })
      }

      let latestVideos = []
      try {
        latestVideos = await fetchRssLatest(channel.id)
      } catch {
        latestVideos = []
      }

      return res.status(200).json({
        status: true,
        result: {
          channel: {
            id: channel.id,
            name: channel.name || channel.title || null,
            url: channel.url || null,
            about: channel.about || null,
            thumbnail: channel.thumbnail || channel.image || null,
            subCount: typeof channel.subCount === 'number' ? channel.subCount : null,
            subCountLabel: channel.subCountLabel || null,
            verified: !!channel.verified
          },
          latestVideos
        }
      })
    } catch (error) {
      return res.status(502).json({
        status: false,
        code: 502,
        error: error && error.message ? error.message : 'YouTube stalk failed'
      })
    }
  })
}
