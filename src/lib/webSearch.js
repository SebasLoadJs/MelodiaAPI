'use strict'

const cheerio = require('cheerio')
const safeFetch = require('./safeFetch')

const USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/126 Safari/537.36'

function clean(value) {
  return String(value || '').replace(/\s+/g, ' ').trim()
}

function normalizeUrl(raw) {
  if (!raw) return null
  try {
    const url = new URL(String(raw), 'https://html.duckduckgo.com')
    const redirected = url.searchParams.get('uddg')
    return redirected ? decodeURIComponent(redirected) : url.toString()
  } catch {
    return null
  }
}

function parseDuckDuckGo(html, limit = 10) {
  const $ = cheerio.load(html)
  const results = []
  $('.result').each((_, element) => {
    if (results.length >= limit) return false
    const anchor = $(element).find('.result__a').first()
    const url = normalizeUrl(anchor.attr('href'))
    const title = clean(anchor.text())
    const description = clean($(element).find('.result__snippet').first().text())
    if (title && url && /^https?:\/\//i.test(url)) results.push({ title, description, url })
  })
  return results
}

function parseBing(html, limit = 10) {
  const $ = cheerio.load(html)
  const results = []
  $('#b_results > li.b_algo').each((_, element) => {
    if (results.length >= limit) return false
    const anchor = $(element).find('h2 a').first()
    const url = normalizeUrl(anchor.attr('href'))
    const title = clean(anchor.text())
    const description = clean($(element).find('.b_caption p').first().text())
    if (title && url && /^https?:\/\//i.test(url)) results.push({ title, description, url })
  })
  return results
}

async function fetchHtml(url) {
  const response = await safeFetch(url, {
    timeout: 12_000,
    size: 2 * 1024 * 1024,
    headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,application/xhtml+xml' }
  })
  if (!response.ok) throw new Error(`Buscador upstream HTTP ${response.status}`)
  return response.text()
}

async function searchWeb(query, options = {}) {
  const q = clean(query)
  const limit = Math.min(20, Math.max(1, Number(options.limit) || 10))
  if (!q) throw new Error('Consulta requerida')

  const providers = options.providers || [
    async () => parseDuckDuckGo(await fetchHtml(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`), limit),
    async () => parseBing(await fetchHtml(`https://www.bing.com/search?q=${encodeURIComponent(q)}`), limit)
  ]
  let lastError = null
  for (const provider of providers) {
    try {
      const results = await provider()
      if (Array.isArray(results) && results.length) return results.slice(0, limit)
    } catch (error) {
      lastError = error
    }
  }
  throw lastError || new Error('No se encontraron resultados')
}

module.exports = { searchWeb, parseDuckDuckGo, parseBing }
