'use strict'

const cheerio = require('cheerio')
const { lookup } = require('mime-types')

function normalizeMediafireUrl(value) {
  try {
    const url = new URL(String(value || ''))
    if (url.protocol !== 'https:' || !['mediafire.com', 'www.mediafire.com'].includes(url.hostname.toLowerCase())) return null
    return url.toString()
  } catch { return null }
}

function parseMediafirePage(html) {
  const $ = cheerio.load(String(html || ''))
  const button = $('#downloadButton').first()
  const link = button.attr('href')
  let downloadUrl
  try { downloadUrl = new URL(String(link || '')) } catch { downloadUrl = null }
  const downloadHost = downloadUrl?.hostname.toLowerCase() || ''
  if (downloadUrl?.protocol !== 'https:' || (downloadHost !== 'mediafire.com' && !downloadHost.endsWith('.mediafire.com'))) {
    throw new Error('MediaFire no entregó un enlace descargable')
  }
  const filename = $('.filename').first().text().trim() || decodeURIComponent(new URL(link).pathname.split('/').pop() || 'mediafire-file')
  const size = (button.text().match(/\(([^)]+)\)/) || [])[1] || null
  const extension = (filename.match(/\.([a-z0-9]{1,12})$/i) || [])[1]?.toLowerCase() || null
  return { filename, size, mime: lookup(extension || '') || 'application/octet-stream', extension, link: downloadUrl.toString() }
}

function normalizeWikipedia(data) {
  return { title: data.title, extract: data.extract || '', url: data.content_urls?.desktop?.page || null, thumbnail: data.thumbnail?.source || null }
}

function normalizePokemon(pokemon, species = {}) {
  const entries = species.flavor_text_entries || []
  const entry = entries.find(item => item.language?.name === 'es') || entries.find(item => item.language?.name === 'en')
  return {
    id: pokemon.id, name: pokemon.name,
    types: (pokemon.types || []).map(item => item.type?.name).filter(Boolean),
    abilities: (pokemon.abilities || []).map(item => item.ability?.name).filter(Boolean),
    heightMeters: pokemon.height / 10, weightKg: pokemon.weight / 10,
    description: String(entry?.flavor_text || '').replace(/\s+/g, ' ').trim(),
    image: pokemon.sprites?.other?.['official-artwork']?.front_default || pokemon.sprites?.front_default || null
  }
}

function normalizeTenor(data) {
  return (data.results || []).map(item => ({
    id: item.id, title: item.title || item.content_description || '',
    mp4: item.media_formats?.mp4?.url || item.media_formats?.tinymp4?.url || null,
    gif: item.media_formats?.gif?.url || item.media_formats?.tinygif?.url || null
  })).filter(item => item.mp4 || item.gif)
}

function normalizeGifResults(items) {
  return (Array.isArray(items) ? items : []).map((item, index) => ({
    id: String(item.id || index),
    title: String(item.title || item.name || item.content_description || ''),
    mp4: item.mp4 || item.media?.mp4 || item.media_formats?.mp4?.url || null,
    gif: item.gif || item.url || item.media?.gif || item.media_formats?.gif?.url || null
  })).filter(item => item.mp4 || item.gif)
}

module.exports = { normalizeMediafireUrl, parseMediafirePage, normalizeWikipedia, normalizePokemon, normalizeTenor, normalizeGifResults }
