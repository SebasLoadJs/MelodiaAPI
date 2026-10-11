const axios = require('axios')
const { execFile } = require('node:child_process')
const { promisify } = require('node:util')
const path = require('node:path')
const execute = promisify(execFile)
const { createProviderChain } = require('./providerChain')

const youtubeChain = createProviderChain({
  name: 'youtube-search', timeoutMs: 8_000, cacheTtlMs: 3 * 60_000, cacheMax: 200,
  validate: value => Array.isArray(value) && value.length > 0
})

function normalizeVideo(video) {
  const id = String(video?.videoId || video?.id || '').trim()
  const link = String(video?.link || video?.url || (id ? `https://www.youtube.com/watch?v=${id}` : '')).trim()
  const match = link.match(/[?&]v=([A-Za-z0-9_-]{11})/) || link.match(/youtu\.be\/([A-Za-z0-9_-]{11})/)
  const videoId = /^[A-Za-z0-9_-]{11}$/.test(id) ? id : match?.[1]
  if (!videoId) return null
  return {
    videoId,
    title: String(video?.title || '').trim(),
    channel: String(video?.channel || video?.author?.name || video?.uploaderName || '').trim(),
    duration: String(video?.duration?.timestamp || video?.duration || video?.lengthSeconds || '').trim(),
    seconds: Number(video?.seconds || video?.lengthSeconds || 0) || 0,
    imageUrl: String(video?.imageUrl || video?.thumbnail || video?.videoThumbnails?.at?.(-1)?.url || '').trim(),
    link: `https://www.youtube.com/watch?v=${videoId}`,
    views: Number(video?.views || video?.viewCount || 0) || 0,
    ago: String(video?.ago || video?.publishedText || '').trim()
  }
}

async function localSearch(query, signal) {
  const { stdout } = await execute(process.execPath, [path.resolve(__dirname, '../../scripts/youtube-search-worker.js'), String(query)], {
    signal, timeout: 8000, maxBuffer: 8 * 1024 * 1024, windowsHide: true
  })
  const result = JSON.parse(stdout)
  return (result?.videos || []).map(normalizeVideo).filter(Boolean)
}

async function invidiousSearch(base, query, signal) {
  const { data } = await axios.get(`${base.replace(/\/$/, '')}/api/v1/search`, {
    params: { q: query, type: 'video', sort_by: 'relevance' },
    timeout: 6000, signal,
    headers: { Accept: 'application/json', 'User-Agent': 'MelodiaAPI/1.0' }
  })
  return (Array.isArray(data) ? data : []).map(normalizeVideo).filter(Boolean)
}

async function searchYouTube(query, options = {}) {
  const configured = options.providers
  const providers = configured ? configured.map((run, index) => ({ name: `custom-${index + 1}`, run })) : [
    { name: 'yt-search', run: ({ signal }) => localSearch(query, signal) },
    ...String(process.env.INVIDIOUS_API_URLS || 'https://invidious.nerdvpn.de,https://yt.chocolatemoo53.com')
      .split(',').map(v => v.trim()).filter(Boolean).map((base, index) => ({
        name: `invidious-${index + 1}`,
        run: ({ signal }) => invidiousSearch(base, query, signal)
      }))
  ]
  const result = await youtubeChain.run(providers, {
    cacheKey: String(query).trim().toLowerCase(),
    signal: options.signal,
    cache: !configured
  })
  return {
    videos: result.value || [],
    available: Boolean(result.value),
    errors: result.errors.map(error => error.message)
  }
}

module.exports = { normalizeVideo, searchYouTube, youtubeChain }
