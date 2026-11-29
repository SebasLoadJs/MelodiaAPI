'use strict'

const axios = require('axios')
const { createProviderChain } = require('./providerChain')

function failure(statusCode, message) {
  return Object.assign(new Error(message), { statusCode })
}
function queryText(value, max = 200) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) throw failure(400, 'Consulta inválida')
  return value.trim()
}
function integer(value, fallback, max) {
  if (value === undefined && fallback !== undefined) return fallback
  if (typeof value !== 'string' || !/^[1-9][0-9]*$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) > max) throw failure(400, 'Número inválido')
  return Number(value)
}
function mbid(value) {
  if (typeof value !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value)) throw failure(400, 'MBID inválido')
  return value.toLowerCase()
}
function luceneLiteral(value) {
  return '"' + value.replace(/["\\]/g, '\\$&') + '"'
}
function artistCredit(row) {
  return (row['artist-credit'] || []).map(x => ({ id: x.artist?.id || null, name: x.name || x.artist?.name || '', joinPhrase: x.joinphrase || '' }))
}
function normalizeTrack(row) {
  return { id: row.id, title: row.title, durationMs: row.length ?? null, artists: artistCredit(row), isrcs: row.isrcs || [], releases: (row.releases || []).slice(0, 10).map(x => ({ id: x.id, title: x.title, date: x.date || null })), url: 'https://musicbrainz.org/recording/' + row.id }
}
function normalizeArtist(row) {
  return { id: row.id, name: row.name, type: row.type || null, country: row.country || null, disambiguation: row.disambiguation || '', url: 'https://musicbrainz.org/artist/' + row.id }
}
function normalizeAlbum(row) {
  return { id: row.id, title: row.title, type: row['primary-type'] || null, firstReleaseDate: row['first-release-date'] || null, artists: artistCredit(row), url: 'https://musicbrainz.org/release-group/' + row.id }
}
function normalizeAnime(row) {
  return { id: row.mal_id, title: row.title, titleEnglish: row.title_english || null, image: row.images?.jpg?.large_image_url || row.images?.jpg?.image_url || null, synopsis: row.synopsis || null, score: row.score ?? null, episodes: row.episodes ?? null, status: row.status || null, url: row.url || null }
}
function normalizeCharacter(row) {
  return { id: row.mal_id, name: row.name, nameJapanese: row.name_kanji || null, image: row.images?.jpg?.image_url || null, about: row.about || null, url: row.url || null }
}
// Admission is bounded and deliberately local to one API process.
// Configure a shared provider proxy before horizontally scaling these adapters.
function paced(intervalMs, now = Date.now) {
  let next = 0
  let active = false
  return async (work, signal) => {
    if (signal?.aborted) throw signal.reason
    if (active || now() < next) throw Object.assign(new Error('Provider capacity exhausted'), { code: 'PROVIDER_BUSY', statusCode: 429 })
    active = true
    next = now() + intervalMs
    try { return await work() } finally { active = false }
  }
}
function createMetadataService({ http = axios, env = process.env, now = Date.now } = {}) {
  const mbGate = paced(1100, now)
  const jikanGate = paced(1100, now)
  const music = createProviderChain({ name: 'metadata-musicbrainz', timeoutMs: 8000, cacheTtlMs: 300000, cacheMax: 100 })
  const anime = createProviderChain({ name: 'metadata-jikan', timeoutMs: 8000, cacheTtlMs: 300000, cacheMax: 100 })
  async function request(chain, name, gate, url, params, headers, signal, map) {
    const result = await chain.run([{ name, run: ({ signal: deadline }) => gate(async () => {
      try {
        const response = await http.get(url, { params, headers, signal: deadline, timeout: 7500, maxContentLength: 2 * 1024 * 1024, maxRedirects: 0 })
        return map(response.data)
      } catch (error) {
        if (error.response?.status === 404) return { missing: true }
        throw error
      }
    }, deadline) }], { cacheKey: JSON.stringify([url, params]), signal })
    if (result.value?.missing) throw failure(404, 'No encontrado')
    if (result.value == null) {
      if (result.errors.some(e => e.code === 'PROVIDER_BUSY')) throw failure(429, 'Proveedor ocupado; reintente más tarde')
      throw failure(502, 'Proveedor no disponible')
    }
    return { provider: name, ...result.value }
  }
  async function musicSearch(kind, q, limit, signal) {
    if (env.MUSICBRAINZ_ENABLED !== '1' || !env.MUSICBRAINZ_CONTACT?.trim()) throw failure(503, 'MusicBrainz no configurado')
    const definitions = { recording: ['recordings', normalizeTrack, 'recording'], artist: ['artists', normalizeArtist, 'artist'], 'release-group': ['release-groups', normalizeAlbum, 'releasegroup'] }
    const [field, normalize, searchField] = definitions[kind]
    return request(music, 'musicbrainz', mbGate, 'https://musicbrainz.org/ws/2/' + kind, { query: searchField + ':' + luceneLiteral(q), fmt: 'json', limit }, { 'User-Agent': 'MelodiaAPI/1.0 (' + env.MUSICBRAINZ_CONTACT + ')' }, signal, data => ({ total: data.count ?? 0, items: data[field].map(normalize) }))
  }
  async function musicTrack(id, signal) {
    if (env.MUSICBRAINZ_ENABLED !== '1' || !env.MUSICBRAINZ_CONTACT?.trim()) throw failure(503, 'MusicBrainz no configurado')
    return request(music, 'musicbrainz', mbGate, 'https://musicbrainz.org/ws/2/recording/' + id, { fmt: 'json', inc: 'artist-credits+isrcs+releases' }, { 'User-Agent': 'MelodiaAPI/1.0 (' + env.MUSICBRAINZ_CONTACT + ')' }, signal, data => ({ item: normalizeTrack(data) }))
  }
  async function musicLookup(kind, id, signal) {
    if (env.MUSICBRAINZ_ENABLED !== '1' || !env.MUSICBRAINZ_CONTACT?.trim()) throw failure(503, 'MusicBrainz no configurado')
    const config = { artist: ['url-rels', normalizeArtist], 'release-group': ['artist-credits+releases', normalizeAlbum] }[kind]
    return request(music, 'musicbrainz', mbGate, 'https://musicbrainz.org/ws/2/' + kind + '/' + id, { fmt: 'json', inc: config[0] }, { 'User-Agent': 'MelodiaAPI/1.0 (' + env.MUSICBRAINZ_CONTACT + ')' }, signal, data => ({ item: config[1](data) }))
  }
  async function musicIsrc(isrc, signal) {
    if (env.MUSICBRAINZ_ENABLED !== '1' || !env.MUSICBRAINZ_CONTACT?.trim()) throw failure(503, 'MusicBrainz no configurado')
    return request(music, 'musicbrainz', mbGate, 'https://musicbrainz.org/ws/2/isrc/' + isrc, { fmt: 'json', inc: 'artist-credits' }, { 'User-Agent': 'MelodiaAPI/1.0 (' + env.MUSICBRAINZ_CONTACT + ')' }, signal, data => ({ items: data.recordings.map(normalizeTrack) }))
  }
  async function jikan(path, params, normalize, signal) {
    if (env.JIKAN_METADATA_ENABLED !== '1') throw failure(503, 'Jikan no configurado')
    const root = (env.JIKAN_METADATA_BASE_URL || 'https://api.jikan.moe/v4').replace(/\/+$/, '')
    return request(anime, 'jikan', jikanGate, root + path, params, {}, signal, data => Array.isArray(data.data) ? { items: data.data.map(normalize), pagination: data.pagination || null } : { item: normalize(data.data) })
  }
  return { musicSearch, musicTrack, musicLookup, musicIsrc, jikan }
}
module.exports = { createMetadataService, queryText, integer, mbid, normalizeAnime, normalizeCharacter, normalizeTrack, normalizeArtist, normalizeAlbum, luceneLiteral, paced }
