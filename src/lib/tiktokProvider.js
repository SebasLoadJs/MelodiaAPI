'use strict'

const axios = require('axios')

function absoluteTikwmUrl(value) {
  const raw = String(value || '').trim()
  if (!raw) return null
  try { return new URL(raw, 'https://www.tikwm.com').toString() } catch { return null }
}

function normalizeTikwm(payload) {
  const data = payload?.data || payload?.result?.data || payload?.result || payload
  if (!data || typeof data !== 'object') return null
  const images = Array.isArray(data.images) ? data.images : []
  return {
    title: data.title || null,
    description: data.title || data.description || null,
    author: data.author || null,
    duration: Number(data.duration || 0) || null,
    created_at: Number(data.create_time || 0) || null,
    stats: {
      views: Number(data.play_count || 0) || 0,
      likes: Number(data.digg_count || 0) || 0,
      comments: Number(data.comment_count || 0) || 0,
      shares: Number(data.share_count || 0) || 0,
      downloads: Number(data.download_count || 0) || 0
    },
    music: data.music_info ? {
      title: data.music_info.title || null,
      author: data.music_info.author || data.music_info.author_name || null,
      duration: Number(data.music_info.duration || 0) || null
    } : null,
    thumbnail: absoluteTikwmUrl(data.cover || data.origin_cover),
    video_nowm: absoluteTikwmUrl(data.hdplay || data.play),
    video: absoluteTikwmUrl(data.play || data.hdplay),
    audio_url: absoluteTikwmUrl(data.music),
    slides: images.map((url, index) => ({ number: index + 1, url: absoluteTikwmUrl(url) })).filter(item => item.url),
    extractor: 'tikwm'
  }
}

async function fetchTikwm(url, options = {}) {
  const http = options.http || axios
  const response = await http.get('https://www.tikwm.com/api/', {
    params: { url, hd: 1 }, timeout: 20_000,
    headers: { Accept: 'application/json', 'User-Agent': 'MelodiaAPI/1.2' }
  })
  const result = normalizeTikwm(response.data)
  if (!result || (!result.video_nowm && !result.slides.length)) throw new Error('TikTok no devolvio contenido descargable')
  return result
}

module.exports = { absoluteTikwmUrl, normalizeTikwm, fetchTikwm }
