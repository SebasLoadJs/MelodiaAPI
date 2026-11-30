'use strict'

const axios = require('axios')
const { searchGifs, isValidHttpsGifUrl } = require('./gifSearchProvider')

const PURRBOT_ACTIONS = new Set([
  'angry', 'bite', 'blush', 'cuddle', 'dance', 'eat', 'feed', 'hug', 'kiss',
  'laugh', 'lick', 'pat', 'poke', 'pout', 'slap', 'sleep', 'smile', 'smug'
])

const NEKOS_BEST_ACTIONS = new Set([
  'baka', 'bite', 'blush', 'bored', 'cry', 'cuddle', 'dance', 'facepalm', 'feed',
  'handhold', 'handshake', 'happy', 'highfive', 'hug', 'kick', 'kiss', 'laugh',
  'lurk', 'nod', 'nom', 'nope', 'pat', 'peck', 'poke', 'pout', 'punch', 'shoot',
  'shrug', 'slap', 'sleep', 'smile', 'smug', 'stare', 'think', 'thumbsup',
  'tickle', 'wave', 'wink', 'yawn', 'yeet'
])

const OTAKUGIFS_ACTIONS = new Set([
  'airkiss', 'angrystare', 'bite', 'bleh', 'blush', 'brofist', 'celebrate', 'cheers',
  'clap', 'confused', 'cool', 'cry', 'cuddle', 'dance', 'drool', 'evillaugh',
  'facepalm', 'handhold', 'happy', 'headbang', 'hug', 'kiss', 'laugh', 'lick',
  'love', 'mad', 'nervous', 'no', 'nom', 'nosebleed', 'nuzzle', 'nyah', 'pat',
  'peek', 'pinch', 'poke', 'pout', 'punch', 'roll', 'run', 'sad', 'scared',
  'shrug', 'shy', 'sigh', 'sip', 'slap', 'sleep', 'slowclap', 'smack', 'smile',
  'smug', 'sneeze', 'sorry', 'stare', 'stop', 'surprised', 'sweat', 'thumbsup',
  'tickle', 'tired', 'wave', 'wink', 'woah', 'yawn', 'yay', 'yes'
])

async function tryFreeEndpoint(http, url, extract, signal) {
  try {
    const response = await http.get(url, {
      timeout: 8000,
      signal,
      headers: { Accept: 'application/json', 'User-Agent': 'MelodiaAPI/1.0' }
    })
    return extract(response?.data)
  } catch (error) {
    if (signal?.aborted || error?.name === 'AbortError' || error?.code === 'ERR_CANCELED') throw error
    return []
  }
}

async function searchReactionGifs(type, options = {}) {
  if (options.signal?.aborted) throw options.signal.reason || new Error('Aborted')
  const action = String(type || '').trim().toLowerCase()
  const http = options.http || axios
  const limit = Math.min(20, Math.max(1, Number(options.limit) || 10))
  if (PURRBOT_ACTIONS.has(action)) {
    const items = await tryFreeEndpoint(http, `https://api.purrbot.site/v2/img/sfw/${action}/gif`, data => {
      const url = String(data?.link || '').trim()
      return isValidHttpsGifUrl(url) ? [{ id: `purrbot-${action}`, title: action, mp4: null, gif: url }] : []
    }, options.signal)
    if (items.length) return items
  }
  if (NEKOS_BEST_ACTIONS.has(action)) {
    const items = await tryFreeEndpoint(http, `https://nekos.best/api/v2/${action}?amount=${Math.min(limit, 10)}`, data =>
      (Array.isArray(data?.results) ? data.results : [])
        .map((row, idx) => ({ id: `nekos-${action}-${idx}`, title: String(row?.anime_name || action), mp4: null, gif: String(row?.url || '').trim() }))
        .filter(item => isValidHttpsGifUrl(item.gif)),
      options.signal
    )
    if (items.length) return items.slice(0, limit)
  }
  if (OTAKUGIFS_ACTIONS.has(action)) {
    const items = await tryFreeEndpoint(http, `https://api.otakugifs.xyz/gif?reaction=${encodeURIComponent(action)}`, data => {
      const url = String(data?.url || '').trim()
      return isValidHttpsGifUrl(url) ? [{ id: `otakugifs-${action}`, title: action, mp4: null, gif: url }] : []
    }, options.signal)
    if (items.length) return items
  }
  const results = await searchGifs(`anime ${action}`, { ...options, http, limit })
  return results.filter(item => isValidHttpsGifUrl(item.gif)).slice(0, limit)
}

module.exports = { PURRBOT_ACTIONS, NEKOS_BEST_ACTIONS, OTAKUGIFS_ACTIONS, searchReactionGifs }
