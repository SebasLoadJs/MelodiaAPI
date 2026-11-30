'use strict'

const axios = require('axios')
const { searchGifs, isValidHttpsGifUrl } = require('./gifSearchProvider')

const PURRBOT_ACTIONS = new Set([
  'angry', 'bite', 'blush', 'cuddle', 'dance', 'eat', 'feed', 'hug', 'kiss',
  'laugh', 'lick', 'pat', 'poke', 'pout', 'slap', 'sleep', 'smile', 'smug'
])

async function searchReactionGifs(type, options = {}) {
  if (options.signal?.aborted) throw options.signal.reason || new Error('Aborted')
  const action = String(type || '').trim().toLowerCase()
  const http = options.http || axios
  const limit = Math.min(20, Math.max(1, Number(options.limit) || 10))
  if (PURRBOT_ACTIONS.has(action)) {
    try {
      const response = await http.get(`https://api.purrbot.site/v2/img/sfw/${action}/gif`, {
        timeout: 8000,
        signal: options.signal
      })
      const url = String(response?.data?.link || '').trim()
      if (isValidHttpsGifUrl(url)) return [{ id: `purrbot-${action}`, title: action, mp4: null, gif: url }]
    } catch (error) {
      if (options.signal?.aborted || error?.name === 'AbortError' || error?.code === 'ERR_CANCELED') throw error
    }
  }
  const results = await searchGifs(`anime ${action}`, { ...options, http, limit })
  return results.filter(item => isValidHttpsGifUrl(item.gif)).slice(0, limit)
}

module.exports = { PURRBOT_ACTIONS, searchReactionGifs }
