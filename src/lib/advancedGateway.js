'use strict'
const axios = require('axios')
const FormData = require('form-data')
const { Bulkhead } = require('./bulkhead')
const { inputType, MAX_INPUT } = require('./mediaProcessing')
const { queryText } = require('./metadataProviders')
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode })
const capabilities = { chat: 'AI_GATEWAY_CHAT_MODELS', embeddings: 'AI_GATEWAY_EMBEDDING_MODELS', transcribe: 'AI_GATEWAY_TRANSCRIPTION_MODELS' }
function modelList(env, kind) { return [...new Set(String(env[capabilities[kind]] || '').split(',').map(x => x.trim()).filter(Boolean))].slice(0, 50) }
function chooseModel(env, kind, requested) {
  const available = modelList(env, kind)
  if (!available.length) throw fail(503, 'Capacidad no configurada')
  if (requested === undefined) return available[0]
  if (typeof requested !== 'string' || !available.includes(requested)) throw fail(400, 'Modelo no permitido')
  return requested
}
function root(value) {
  try {
    const url = new URL(value)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error()
    return url.href.replace(/\/+$/, '')
  } catch { throw fail(503, 'Servicio no configurado') }
}
function validatedMessages(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 24) throw fail(400, 'Mensajes inválidos')
  let total = 0
  const result = value.map(x => {
    if (!x || !['system', 'user', 'assistant'].includes(x.role) || typeof x.content !== 'string' || !x.content.trim() || x.content.length > 8000) throw fail(400, 'Mensaje inválido')
    total += x.content.length
    return { role: x.role, content: x.content }
  })
  if (total > 24000 || !result.some(x => x.role === 'user')) throw fail(400, 'Mensajes inválidos')
  return result
}
function maxTokens(value) {
  if (value === undefined) return 512
  if (!Number.isInteger(value) || value < 1 || value > 2048) throw fail(400, 'Límite de tokens inválido')
  return value
}
function createGateway({ env = process.env, http = axios } = {}) {
  const aiGate = new Bulkhead({ name: 'ai-gateway', concurrency: 2, maxQueue: 0 })
  async function post(url, data, { signal, key, binary = false, timeout = 25000 } = {}) {
    try {
      const response = await http.post(url, data, { signal, timeout, proxy: false, maxRedirects: 0, maxBodyLength: MAX_INPUT + 65536, maxContentLength: binary ? 16 * 1024 * 1024 : 2 * 1024 * 1024, responseType: binary ? 'arraybuffer' : 'json', headers: { ...(typeof data.getHeaders === 'function' ? data.getHeaders() : { 'Content-Type': 'application/json' }), ...(key ? { Authorization: 'Bearer ' + key } : {}) } })
      return response.data
    } catch {
      if (signal?.aborted) throw signal.reason
      throw fail(502, 'Servicio externo no disponible')
    }
  }
  function aiRoot() {
    if (env.AI_GATEWAY_ENABLED !== '1') throw fail(503, 'Gateway de IA no configurado')
    return root(env.AI_GATEWAY_BASE_URL)
  }
  function models() {
    aiRoot()
    return Object.entries(capabilities).flatMap(([kind]) => modelList(env, kind).map(id => ({ id, capability: kind })))
  }
  async function chat(body, signal) {
    const url = aiRoot()
    const model = chooseModel(env, 'chat', body?.model)
    const messages = validatedMessages(body?.messages)
    const max_tokens = maxTokens(body?.maxTokens)
    const data = await aiGate.run(() => post(url + '/chat/completions', { model, messages, max_tokens, stream: false }, { key: env.AI_GATEWAY_API_KEY, signal }), { signal })
    const text = data?.choices?.[0]?.message?.content
    if (typeof text !== 'string' || !text.trim() || text.length > 64000) throw fail(502, 'Respuesta de IA inválida')
    return { model, text }
  }
  async function embeddings(body, signal) {
    const url = aiRoot()
    const model = chooseModel(env, 'embeddings', body?.model)
    const input = queryText(body?.text, 8000)
    const data = await aiGate.run(() => post(url + '/embeddings', { model, input, encoding_format: 'float' }, { key: env.AI_GATEWAY_API_KEY, signal }), { signal })
    const vector = data?.data?.[0]?.embedding
    if (!Array.isArray(vector) || vector.length < 1 || vector.length > 8192 || !vector.every(Number.isFinite)) throw fail(502, 'Vector inválido')
    return { model, dimensions: vector.length, embedding: vector }
  }
  async function transcribe(buffer, query, signal) {
    const url = aiRoot()
    const model = chooseModel(env, 'transcribe', query.model)
    const type = inputType(buffer)
    if (!['audio', 'video'].includes(type.kind)) throw fail(415, 'Archivo de audio o video requerido')
    const filename = { wav: 'audio.wav', mp3: 'audio.mp3', mov: 'video.mp4' }[type.demuxer]
    const form = new FormData()
    form.append('file', buffer, { filename })
    form.append('model', model)
    form.append('response_format', 'json')
    if (query.language !== undefined) {
      if (typeof query.language !== 'string' || !/^[a-z]{2}$/.test(query.language)) throw fail(400, 'Idioma inválido')
      form.append('language', query.language)
    }
    const data = await aiGate.run(() => post(url + '/audio/transcriptions', form, { key: env.AI_GATEWAY_API_KEY, signal, timeout: 45000 }), { signal })
    if (typeof data?.text !== 'string' || data.text.length > 100000) throw fail(502, 'Transcripción inválida')
    return { model, text: data.text }
  }
  async function removeBackground(buffer, signal) {
    if (env.REMBG_ENABLED !== '1') throw fail(503, 'Rembg no configurado')
    const type = inputType(buffer)
    if (type.kind !== 'image') throw fail(415, 'Imagen requerida')
    const form = new FormData()
    form.append('file', buffer, { filename: type.demuxer === 'png_pipe' ? 'image.png' : 'image.jpg' })
    const result = Buffer.from(await post(root(env.REMBG_BASE_URL) + '/api/remove', form, { signal, binary: true, timeout: 45000 }))
    if (!result.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) throw fail(502, 'Imagen de salida inválida')
    return { buffer: result, mime: 'image/png' }
  }
  async function officePdf(buffer, filename, signal) {
    if (env.GOTENBERG_ENABLED !== '1') throw fail(503, 'Gotenberg no configurado')
    const extension = typeof filename === 'string' ? filename.toLowerCase().match(/\.(docx|xlsx|pptx)$/)?.[1] : null
    if (!extension || !Buffer.isBuffer(buffer) || buffer.length > MAX_INPUT || !buffer.subarray(0,4).equals(Buffer.from([80,75,3,4]))) throw fail(415, 'Documento Office Open XML requerido')
    const form = new FormData()
    form.append('files', buffer, { filename: 'document.' + extension })
    const result = Buffer.from(await post(root(env.GOTENBERG_BASE_URL) + '/forms/libreoffice/convert', form, { signal, binary: true, timeout: 45000 }))
    if (result.subarray(0,5).toString('ascii') !== '%PDF-') throw fail(502, 'PDF de salida inválido')
    return { buffer: result, mime: 'application/pdf' }
  }
  return { models, chat, embeddings, transcribe, removeBackground, officePdf }
}
module.exports = { createGateway, chooseModel, validatedMessages, maxTokens }
