'use strict'
const axios = require('axios')
const { Bulkhead } = require('./bulkhead')
const { queryText, integer } = require('./metadataProviders')
const { createProviderChain } = require('./providerChain')

function fail(statusCode, message) { return Object.assign(new Error(message), { statusCode }) }
function baseUrl(raw) {
  try {
    const url = new URL(raw)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error()
    return url.href.replace(/\/+$/, '')
  } catch { throw fail(503, 'Proveedor no configurado') }
}
function language(value, allowAuto = false) {
  if (allowAuto && value === 'auto') return value
  if (typeof value !== 'string' || !/^[a-z]{2,3}(?:-[A-Za-z]{2,8})?$/.test(value)) throw fail(400, 'Idioma inválido')
  return value
}
function coordinate(value, max) {
  if (typeof value !== 'string' || !/^-?(?:\d+)(?:\.\d+)?$/.test(value) || Math.abs(Number(value)) > max) throw fail(400, 'Coordenada inválida')
  return Number(value)
}
function publicUrl(raw) {
  try { const url = new URL(raw); return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : null } catch { return null }
}
const SECRET_PARAM_KEYS = new Set(['key', 'apikey', 'api_key', 'token', 'access_token', 'secret'])

function safeCacheParams(params) {
  if (!params || typeof params !== 'object') return params
  return Object.fromEntries(Object.entries(params).filter(([k]) => !SECRET_PARAM_KEYS.has(k.toLowerCase())))
}

function createService({ http = axios, env = process.env } = {}) {
  const gates = Object.fromEntries(['searxng', 'libretranslate', 'open-meteo'].map(name => [name, new Bulkhead({ name, concurrency: 2, maxQueue: 4, queueTimeoutMs: 1500 })]))
  const chains = Object.fromEntries(Object.keys(gates).map(name => [name, createProviderChain({ name: 'service-' + name, timeoutMs: 9000, cacheTtlMs: 120000, cacheMax: 64 })]))
  async function request(name, root, path, { params, body, signal, cache = true, normalize }) {
    const url = baseUrl(root) + path
    const execute = async deadline => gates[name].run(async () => {
      const result = await http.request({ method: body ? 'POST' : 'GET', url, params, data: body, signal: deadline, timeout: 7500, proxy: false, maxRedirects: 0, maxContentLength: 2 * 1024 * 1024, maxBodyLength: 65536, headers: { Accept: 'application/json' } })
      return normalize(result.data)
    }, { signal: deadline })
    const result = await chains[name].run([{ name, run: ({ signal: deadline }) => execute(deadline) }], { signal, cache, cacheKey: cache ? JSON.stringify([url, safeCacheParams(params)]) : '' })
    if (result.value == null) {
      if (result.errors.some(x => /^BULKHEAD_/.test(x.code))) throw fail(503, 'Proveedor ocupado')
      throw fail(502, 'Proveedor no disponible')
    }
    return { provider: name, ...result.value }
  }
  async function search(category, q, limit, signal) {
    if (env.SEARXNG_ENABLED !== '1') throw fail(503, 'SearXNG no configurado')
    const result = await request('searxng', env.SEARXNG_BASE_URL, '/search', { signal, params: { q, format: 'json', categories: category, safesearch: 2 }, normalize(data) {
      if (!Array.isArray(data?.results)) throw new Error('Invalid search response')
      return { items: data.results.slice(0, 100).map(x => ({ title: String(x.title || ''), url: publicUrl(x.url), description: String(x.content || '').slice(0, 2000), image: publicUrl(x.img_src), engine: x.engine || null })).filter(x => x.url && x.title) }
    } })
    return { ...result, items: result.items.slice(0, limit) }
  }
  async function translate(text, source, target, signal) {
    if (env.LIBRETRANSLATE_ENABLED !== '1') throw fail(503, 'LibreTranslate no configurado')
    const body = { q: text, source, target, format: 'text', ...(env.LIBRETRANSLATE_API_KEY ? { api_key: env.LIBRETRANSLATE_API_KEY } : {}) }
    return request('libretranslate', env.LIBRETRANSLATE_BASE_URL, '/translate', { signal, body, cache: false, normalize(data) {
      if (typeof data?.translatedText !== 'string') throw new Error('Invalid translation')
      return { text: data.translatedText, detectedLanguage: data.detectedLanguage || null }
    } })
  }
  async function detect(text, signal) {
    if (env.LIBRETRANSLATE_ENABLED !== '1') throw fail(503, 'LibreTranslate no configurado')
    return request('libretranslate', env.LIBRETRANSLATE_BASE_URL, '/detect', { signal, body: { q: text, ...(env.LIBRETRANSLATE_API_KEY ? { api_key: env.LIBRETRANSLATE_API_KEY } : {}) }, cache: false, normalize(data) {
      if (!Array.isArray(data)) throw new Error('Invalid detection')
      return { languages: data.slice(0, 20).map(x => ({ language: x.language, confidence: x.confidence })) }
    } })
  }
  async function languages(signal) {
    if (env.LIBRETRANSLATE_ENABLED !== '1') throw fail(503, 'LibreTranslate no configurado')
    return request('libretranslate', env.LIBRETRANSLATE_BASE_URL, '/languages', { signal, normalize(data) {
      if (!Array.isArray(data)) throw new Error('Invalid languages')
      return { items: data.slice(0, 300).map(x => ({ code: x.code, name: x.name, targets: x.targets || [] })) }
    } })
  }
  async function weather(lat, lon, days, signal) {
    if (env.OPEN_METEO_ENABLED !== '1' || !env.OPEN_METEO_BASE_URL) throw fail(503, 'Open-Meteo no configurado')
    return request('open-meteo', env.OPEN_METEO_BASE_URL, '/v1/forecast', { signal, params: { latitude: lat, longitude: lon, timezone: 'auto', forecast_days: days, current: 'temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m', daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max', ...(env.OPEN_METEO_API_KEY ? { apikey: env.OPEN_METEO_API_KEY } : {}) }, normalize(data) {
      if (!data?.current || !data?.daily) throw new Error('Invalid weather data')
      return { attribution: 'Weather data by Open-Meteo.com (CC BY 4.0)', latitude: data.latitude, longitude: data.longitude, timezone: data.timezone, current: data.current, currentUnits: data.current_units, daily: data.daily, dailyUnits: data.daily_units }
    } })
  }
  return { search, translate, detect, languages, weather }
}
module.exports = { createService, language, coordinate, queryText, integer }
