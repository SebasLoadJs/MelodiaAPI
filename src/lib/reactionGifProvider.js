'use strict'

const axios = require('axios')
const { searchGifs } = require('./gifSearchProvider')

const PURRBOT_ACTIONS = new Set([
  'angry', 'bite', 'blush', 'cuddle', 'dance', 'eat', 'feed', 'hug', 'kiss',
  'laugh', 'lick', 'pat', 'poke', 'pout', 'slap', 'sleep', 'smile', 'smug'
])

async function searchReactionGifs(type, options = {}) {
  const action = String(type || '').trim().toLowerCase()
  const http = options.http || axios
  if (PURRBOT_ACTIONS.has(action)) {
    try {
      const response = await http.get(`https://api.purrbot.site/v2/img/sfw/${action}/gif`, { timeout: 8000 })
      const url = String(response?.data?.link || '').trim()
      if (url) return [{ id: `purrbot-${action}`, title: action, mp4: null, gif: url }]
    } catch {}
  }
  const results = await searchGifs(`anime ${action}`, { ...options, http, limit: 20 })
  return results.filter(item => typeof item.gif === 'string' && /\.gif(?:\?|$)/i.test(item.gif))
}

module.exports = { PURRBOT_ACTIONS, searchReactionGifs }
