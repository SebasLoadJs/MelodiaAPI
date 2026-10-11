'use strict'

const cheerio = require('cheerio')
const safeFetch = require('./safeFetch')
const { createProviderChain } = require('./providerChain')

const webChain = createProviderChain({ name: 'web-search', timeoutMs: 13_000, cacheTtlMs: 5 * 60_000, validate: value => Array.isArray(value) && value.length > 0 })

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

async function fetchHtml(url, signal) {
  const response = await safeFetch(url, {
    timeout: 12_000, signal,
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

  const custom = options.providers
  const providers = custom ? custom.map((run, index) => ({ name: `custom-${index + 1}`, run })) : [
    { name: 'duckduckgo', run: async ({ signal }) => parseDuckDuckGo(await fetchHtml(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`, signal), limit) },
    { name: 'bing', run: async ({ signal }) => parseBing(await fetchHtml(`https://www.bing.com/search?q=${encodeURIComponent(q)}`, signal), limit) }
  ]
  const result = await webChain.run(providers, { cacheKey: `${q.toLowerCase()}:${limit}`, cache: !custom, signal: options.signal })
  if (result.value) return result.value.slice(0, limit)
  throw new Error(result.errors.at(-1)?.message || 'No se encontraron resultados')
}

module.exports = { searchWeb, parseDuckDuckGo, parseBing }
