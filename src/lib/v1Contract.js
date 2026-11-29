const crypto = require('node:crypto')
const settings = require('../settings.json')
const commercial = require('./commercialPolicy')
const { taskRoutes } = require('./jobInputs')

const catalog = (settings.categories || []).flatMap(category => (category.items || []).map(item => ({
  ...item, category: category.name, legacyPath: item.path.split('?')[0]
})))
const aliases = new Map(catalog.map(item => ['/v1' + item.legacyPath, item.legacyPath]))
aliases.set('/v1/tools/qr', '/tools/txt2qr')
for (const path of ['/download/spotify-direct', '/download/spotify-preview']) aliases.set('/v1' + path, path)

function contractMiddleware(req, res, next) {
  if (!req.path.startsWith('/v1/')) return next()
  req.v1Path = req.path
  const requestId = crypto.randomUUID()
  req.v1RequestId = requestId
  req.headers['x-request-id'] = requestId
  res.setHeader('X-Request-ID', requestId)
  const originalJson = res.json.bind(res)
  const originalWriteHead = res.writeHead
  res.writeHead = function (statusCode, ...args) {
    this.setHeader('X-Credits-Used', String(statusCode >= 200 && statusCode < 300 && !req.deferUsageSettlement ? req.apiAuth?.credits || 0 : 0))
    return originalWriteHead.call(this, statusCode, ...args)
  }
  res.json = data => {
    const success = res.statusCode < 400 && data?.status !== false && data?.success !== false
    const meta = { requestId, creditsUsed: success ? (req.apiAuth?.credits || 0) : 0 }
    if (data?.meta) Object.assign(meta, data.meta)
    if (success) return originalJson({ success: true, data: data?.data ?? data?.result ?? data, meta })
    const message = typeof data?.error === 'string' ? data.error : data?.error?.message || 'Request failed'
    return originalJson({ success: false, error: {
      code: res.statusCode >= 500 ? 'SERVICE_UNAVAILABLE' : `HTTP_${res.statusCode}`,
      message: res.statusCode >= 500 ? 'Servicio no disponible temporalmente' : message
    }, meta })
  }
  const legacyPath = aliases.get(req.path)
  if (legacyPath) req.url = legacyPath + req.url.slice(req.url.indexOf('?') === -1 ? req.url.length : req.url.indexOf('?'))
  return next()
}

function openapiDocument(baseUrl = '', { commercialOnly = false, env = process.env } = {}) {
  const response = { description: 'JSON response or the documented binary content', content: {
    'application/json': { schema: { $ref: '#/components/schemas/Response' } },
    'application/octet-stream': { schema: { type: 'string', format: 'binary' } }
  } }
  const paths = {}
  const multipartPaths = new Set(['/tools/upload', '/tools/whatmusic'])
  for (const item of catalog) {
    if (commercialOnly && !commercial.approved(item.legacyPath, env)) continue
    const parameters = [...new URL(item.path, 'https://example.invalid').searchParams.keys()].filter(key => !['apikey', 'api_key', 'apiKey'].includes(key))
    paths['/v1' + item.legacyPath] = { get: {
      operationId: item.legacyPath.slice(1).replace(/[^a-zA-Z0-9]+/g, '_'),
      tags: [item.category], summary: item.name, description: item.desc,
      parameters: parameters.map(name => ({ name, in: 'query', required: !!item.params?.[name], schema: { type: 'string', maxLength: 8192 }, description: item.params?.[name] || name })),
      responses: { 200: response, 400: response, 401: response, 403: response, 429: response, 502: response, 503: response }
    } }
    if (item.method === 'POST' && ['/tools/translate', '/tools/detect-language'].includes(item.legacyPath)) {
      const operation = paths['/v1' + item.legacyPath].get
      operation.parameters = []
      const translating = item.legacyPath === '/tools/translate'
      operation.requestBody = { required: true, content: { 'application/json': { schema: {
        type: 'object', required: translating ? ['text', 'target'] : ['text'],
        properties: { text: { type: 'string', minLength: 1, maxLength: 5000 }, ...(translating ? { source: { type: 'string', default: 'auto' }, target: { type: 'string' } } : {}) }
      } } } }
      paths['/v1' + item.legacyPath] = { post: operation }
    }
    if (['/tools/image-convert', '/tools/audio-convert', '/tools/video-thumbnail'].includes(item.legacyPath)) {
      const operation = paths['/v1' + item.legacyPath].get
      operation.requestBody = { required: true, content: { 'multipart/form-data': { schema: { type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary' } } } } } }
      operation.responses[200] = { description: 'Processed media', content: Object.fromEntries((item.legacyPath === '/tools/audio-convert' ? ['audio/mpeg', 'audio/wav'] : ['image/png', 'image/jpeg']).map(mime => [mime, { schema: { type: 'string', format: 'binary' } }])) }
      paths['/v1' + item.legacyPath] = { post: operation }
    }
    if (['/ai/chat', '/ai/embeddings'].includes(item.legacyPath)) {
      const operation = paths['/v1' + item.legacyPath].get
      const chat = item.legacyPath === '/ai/chat'
      const model = { type: 'string' }
      operation.requestBody = { required: true, content: { 'application/json': { schema: {
        type: 'object', required: chat ? ['messages'] : ['text'],
        properties: chat ? { model, maxTokens: { type: 'integer', minimum: 1, maximum: 2048 }, messages: { type: 'array', minItems: 1, maxItems: 24, items: { type: 'object', required: ['role', 'content'], properties: { role: { enum: ['system', 'user', 'assistant'] }, content: { type: 'string', maxLength: 8000 } } } } } : { model, text: { type: 'string', maxLength: 8000 } }
      } } } }
      paths['/v1' + item.legacyPath] = { post: operation }
    }
    if (['/ai/transcribe', '/tools/remove-background', '/tools/office-pdf'].includes(item.legacyPath)) {
      const operation = paths['/v1' + item.legacyPath].get
      operation.requestBody = { required: true, content: { 'multipart/form-data': { schema: { type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary' } } } } } }
      const mime = { '/tools/remove-background': 'image/png', '/tools/office-pdf': 'application/pdf' }[item.legacyPath]
      if (mime) operation.responses[200] = { description: 'Processed file', content: { [mime]: { schema: { type: 'string', format: 'binary' } } } }
      paths['/v1' + item.legacyPath] = { post: operation }
    }
    if (['/tools/image-info', '/tools/image-transform', '/tools/audio-metadata', '/tools/audio-cover', '/tools/audio-fingerprint'].includes(item.legacyPath)) {
      const operation = paths['/v1' + item.legacyPath].get
      operation.requestBody = { required: true, content: { 'multipart/form-data': { schema: { type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary' } } } } } }
      const mimes = item.legacyPath === '/tools/image-transform' ? ['image/png','image/jpeg','image/webp','image/avif'] : item.legacyPath === '/tools/audio-cover' ? ['image/png'] : []
      if (mimes.length) operation.responses[200] = { description: 'Processed image', content: Object.fromEntries(mimes.map(mime => [mime, { schema: { type: 'string', format: 'binary' } }])) }
      paths['/v1' + item.legacyPath] = { post: operation }
    }
    if (['/tools/pdf-compress','/tools/pdf-text','/search/music-identify','/download/media-resolve'].includes(item.legacyPath)) {
      const operation = paths['/v1' + item.legacyPath].get
      const pdf = item.legacyPath.startsWith('/tools/')
      const identify = item.legacyPath === '/search/music-identify'
      operation.requestBody = { required: true, content: pdf ? { 'multipart/form-data': { schema: { type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary' } } } } } : { 'application/json': { schema: { type: 'object', required: identify ? ['fingerprint','duration'] : ['url'], properties: identify ? { fingerprint: { type:'string', maxLength:60000 }, duration: { type:'integer', minimum:5, maximum:86400 } } : { url: { type:'string', format:'uri', maxLength:2048 }, mode: { enum:['auto','audio','mute'] } } } } } }
      if (item.legacyPath === '/tools/pdf-compress') operation.responses[200] = { description:'Compressed PDF',content:{'application/pdf':{schema:{type:'string',format:'binary'}}} }
      paths['/v1' + item.legacyPath] = { post: operation }
    }
    if (['/tools/pdf-info-local','/tools/pdf-text-local','/tools/ocr-file'].includes(item.legacyPath)) {
      const operation = paths['/v1' + item.legacyPath].get
      operation.requestBody = { required: true, content: { 'multipart/form-data': { schema: { type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary' } } } } } }
      paths['/v1' + item.legacyPath] = { post: operation }
    }
    if (['/imagecreator/text-card','/imagecreator/gradient','/imagecreator/color-palette','/tools/tts-local'].includes(item.legacyPath)) {
      const operation = paths['/v1' + item.legacyPath].get
      const type = item.legacyPath.split('/').at(-1)
      const c = { type:'string', pattern:'^#?[0-9A-Fa-f]{6}
      const operation = paths['/v1' + item.legacyPath].get
      operation.parameters = []
      operation.requestBody = { required: true, content: multipartPaths.has(item.legacyPath)
        ? { 'multipart/form-data': { schema: { type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary' } } } } }
        : { 'application/json': { schema: { type: 'object' } } } }
      paths['/v1' + item.legacyPath] = { post: operation }
    }
  }
  if (paths['/v1/tools/txt2qr']) paths['/v1/tools/qr'] = { get: { ...paths['/v1/tools/txt2qr'].get, operationId: 'tools_qr' } }
  const operation = (operationId, summary, extras = {}) => ({ operationId, summary, tags: ['Developer platform'], responses: { 200: response, 201: response, 202: response, 400: response, 401: response, 403: response, 404: response, 429: response, 503: response }, ...extras })
  const body = schema => ({ required: true, content: { 'application/json': { schema } } })
  const id = { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }
  paths['/v1/projects'] = {
    get: operation('projects_list', 'Lista hasta 100 proyectos propios'),
    post: operation('projects_create', 'Crea proyecto', { requestBody: body({ type: 'object', required: ['name'], additionalProperties: false, properties: { name: { type: 'string', minLength: 1, maxLength: 80 } } }) })
  }
  paths['/v1/projects/{id}'] = { delete: operation('projects_archive', 'Archiva proyecto y revoca claves; requiere sesión', { parameters: [id] }) }
  paths['/v1/keys'] = {
    get: operation('keys_list', 'Lista claves; requiere sesión'),
    post: operation('keys_create', 'Crea clave y entrega secret una sola vez; requiere sesión', { requestBody: body({ type: 'object', additionalProperties: false, properties: { label: { type: 'string', maxLength: 60 }, projectId: { type: 'string', format: 'uuid' }, scopes: { type: 'array', minItems: 1, maxItems: 20, items: { type: 'string' } } } }) })
  }
  paths['/v1/keys/{id}'] = { delete: operation('keys_revoke', 'Revoca clave; requiere sesión', { parameters: [{ ...id, schema: { type: 'string' } }] }) }
  paths['/v1/usage'] = { get: operation('usage_summary', 'Consumo y resultados del mes UTC; no cobra créditos', { parameters: [{ name: 'projectId', in: 'query', required: false, schema: { type: 'string', format: 'uuid' } }] }) }
  const urlInput = { type: 'object', required: ['url'], additionalProperties: false, properties: { url: { type: 'string', format: 'uri', maxLength: 2048 } } }
  const textInput = { type: 'object', required: ['text'], additionalProperties: false, properties: { text: { type: 'string', minLength: 1, maxLength: 500 }, lang: { type: 'string', pattern: '^[a-z]{2}(-[A-Z]{2})?$' } } }
  const jobSchemas = ['ocr', 'screenshot', 'youtube-audio', 'tts'].filter(kind => !commercialOnly || commercial.approved(taskRoutes[kind], env)).map(kind => ({ type: 'object', required: ['kind', 'input'], additionalProperties: false, properties: { kind: { const: kind }, input: kind === 'tts' ? textInput : urlInput } }))
  if (jobSchemas.length) paths['/v1/jobs'] = { post: operation('jobs_create', 'Reserva créditos y programa trabajo; necesita workers', { requestBody: body({ oneOf: jobSchemas }) }) }
  paths['/v1/jobs/{id}'] = { get: operation('jobs_get', 'Estado y resultado propio', { parameters: [id] }), delete: operation('jobs_cancel', 'Cancela y libera créditos', { parameters: [id] }) }
  paths['/v1/files/{id}'] = { get: operation('files_download', 'Archivo privado temporal', { parameters: [id], security: [{ bearerAuth: [] }, { signedMedia: [] }] }) }
  return { openapi: '3.1.0', info: { title: 'MelodiaAPI', version: '1.0.0', description: 'APIs para bots. Créditos solo por respuestas completadas con éxito. Los archivos usan enlaces temporales firmados.' },
    servers: baseUrl ? [{ url: baseUrl }] : [{ url: '/' }], security: [{ bearerAuth: [] }], paths,
    components: { securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer' }, signedMedia: { type: 'apiKey', in: 'query', name: 'media_token', description: 'Enlace temporal para este archivo' } }, schemas: {
      Response: { type: 'object', required: ['success', 'meta'], properties: {
        success: { type: 'boolean' }, data: {}, error: { type: 'object', properties: { code: { type: 'string' }, message: { type: 'string' } } },
        meta: { type: 'object', required: ['requestId', 'creditsUsed'], properties: { requestId: { type: 'string' }, creditsUsed: { type: 'integer', minimum: 0 } } }
      } }
    } }
  }
}

module.exports = { aliases, catalog, contractMiddleware, openapiDocument }
 }
      const dimensions = { width:{type:'integer',minimum:64,maximum:1600}, height:{type:'integer',minimum:64,maximum:1600} }
      const properties = type === 'tts-local' ? {text:{type:'string',maxLength:300},voice:{enum:['es','en-us','pt-br']},speed:{type:'integer',minimum:100,maximum:220},pitch:{type:'integer',minimum:0,maximum:99}} : type === 'text-card' ? {...dimensions,text:{type:'string',maxLength:160},background:c,foreground:c} : type === 'gradient' ? {...dimensions,from:c,to:c,direction:{enum:['horizontal','vertical','diagonal']}} : {...dimensions,colors:{type:'array',minItems:1,maxItems:8,items:c}}
      const required = type === 'text-card' || type === 'tts-local' ? ['text'] : type === 'color-palette' ? ['colors'] : []
      operation.requestBody = {required:true,content:{'application/json':{schema:{type:'object',properties,required}}}}
      operation.responses[200] = {description:'Local generated file',content:{[type==='tts-local'?'audio/wav':'image/png']:{schema:{type:'string',format:'binary'}}}}
      paths['/v1'+item.legacyPath] = {post:operation}
    }
    if (multipartPaths.has(item.legacyPath) || item.legacyPath === '/imagecreator/quote') {
      const operation = paths['/v1' + item.legacyPath].get
      operation.parameters = []
      operation.requestBody = { required: true, content: multipartPaths.has(item.legacyPath)
        ? { 'multipart/form-data': { schema: { type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary' } } } } }
        : { 'application/json': { schema: { type: 'object' } } } }
      paths['/v1' + item.legacyPath] = { post: operation }
    }
  }
  if (paths['/v1/tools/txt2qr']) paths['/v1/tools/qr'] = { get: { ...paths['/v1/tools/txt2qr'].get, operationId: 'tools_qr' } }
  const operation = (operationId, summary, extras = {}) => ({ operationId, summary, tags: ['Developer platform'], responses: { 200: response, 201: response, 202: response, 400: response, 401: response, 403: response, 404: response, 429: response, 503: response }, ...extras })
  const body = schema => ({ required: true, content: { 'application/json': { schema } } })
  const id = { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }
  paths['/v1/projects'] = {
    get: operation('projects_list', 'Lista hasta 100 proyectos propios'),
    post: operation('projects_create', 'Crea proyecto', { requestBody: body({ type: 'object', required: ['name'], additionalProperties: false, properties: { name: { type: 'string', minLength: 1, maxLength: 80 } } }) })
  }
  paths['/v1/projects/{id}'] = { delete: operation('projects_archive', 'Archiva proyecto y revoca claves; requiere sesión', { parameters: [id] }) }
  paths['/v1/keys'] = {
    get: operation('keys_list', 'Lista claves; requiere sesión'),
    post: operation('keys_create', 'Crea clave y entrega secret una sola vez; requiere sesión', { requestBody: body({ type: 'object', additionalProperties: false, properties: { label: { type: 'string', maxLength: 60 }, projectId: { type: 'string', format: 'uuid' }, scopes: { type: 'array', minItems: 1, maxItems: 20, items: { type: 'string' } } } }) })
  }
  paths['/v1/keys/{id}'] = { delete: operation('keys_revoke', 'Revoca clave; requiere sesión', { parameters: [{ ...id, schema: { type: 'string' } }] }) }
  paths['/v1/usage'] = { get: operation('usage_summary', 'Consumo y resultados del mes UTC; no cobra créditos', { parameters: [{ name: 'projectId', in: 'query', required: false, schema: { type: 'string', format: 'uuid' } }] }) }
  const urlInput = { type: 'object', required: ['url'], additionalProperties: false, properties: { url: { type: 'string', format: 'uri', maxLength: 2048 } } }
  const textInput = { type: 'object', required: ['text'], additionalProperties: false, properties: { text: { type: 'string', minLength: 1, maxLength: 500 }, lang: { type: 'string', pattern: '^[a-z]{2}(-[A-Z]{2})?$' } } }
  const jobSchemas = ['ocr', 'screenshot', 'youtube-audio', 'tts'].filter(kind => !commercialOnly || commercial.approved(taskRoutes[kind], env)).map(kind => ({ type: 'object', required: ['kind', 'input'], additionalProperties: false, properties: { kind: { const: kind }, input: kind === 'tts' ? textInput : urlInput } }))
  if (jobSchemas.length) paths['/v1/jobs'] = { post: operation('jobs_create', 'Reserva créditos y programa trabajo; necesita workers', { requestBody: body({ oneOf: jobSchemas }) }) }
  paths['/v1/jobs/{id}'] = { get: operation('jobs_get', 'Estado y resultado propio', { parameters: [id] }), delete: operation('jobs_cancel', 'Cancela y libera créditos', { parameters: [id] }) }
  paths['/v1/files/{id}'] = { get: operation('files_download', 'Archivo privado temporal', { parameters: [id], security: [{ bearerAuth: [] }, { signedMedia: [] }] }) }
  return { openapi: '3.1.0', info: { title: 'MelodiaAPI', version: '1.0.0', description: 'APIs para bots. Créditos solo por respuestas completadas con éxito. Los archivos usan enlaces temporales firmados.' },
    servers: baseUrl ? [{ url: baseUrl }] : [{ url: '/' }], security: [{ bearerAuth: [] }], paths,
    components: { securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer' }, signedMedia: { type: 'apiKey', in: 'query', name: 'media_token', description: 'Enlace temporal para este archivo' } }, schemas: {
      Response: { type: 'object', required: ['success', 'meta'], properties: {
        success: { type: 'boolean' }, data: {}, error: { type: 'object', properties: { code: { type: 'string' }, message: { type: 'string' } } },
        meta: { type: 'object', required: ['requestId', 'creditsUsed'], properties: { requestId: { type: 'string' }, creditsUsed: { type: 'integer', minimum: 0 } } }
      } }
    } }
  }
}

module.exports = { aliases, catalog, contractMiddleware, openapiDocument }
