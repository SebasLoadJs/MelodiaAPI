const crypto = require('node:crypto')
const { normalizeError } = require('./apiErrors')
const { enrich } = require('./responseContracts')
const { enrichNative } = require('./nativeContracts')
const { enrichData } = require('./dataContracts')
const { enrichService } = require('./serviceContracts')
const settings = require('../settings.json')
const commercial = require('./commercialPolicy')
const { taskRoutes } = require('./jobInputs')

const { catalog, describe, queryParameters, readCreditWeights } = require('./operationRegistry')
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
    const declaredFailure = data?.status === false || data?.success === false
    if (declaredFailure && res.statusCode >= 200 && res.statusCode < 300) res.status(502)
    const success = res.statusCode >= 200 && res.statusCode < 300 && !declaredFailure
    const meta = { ...(data?.meta && typeof data.meta === 'object' && !Array.isArray(data.meta) ? data.meta : {}), requestId, creditsUsed: success && !req.deferUsageSettlement ? (req.apiAuth?.credits || 0) : 0 }
    if (success) return originalJson({ success: true, data: data?.data ?? data?.result ?? data, meta })
    return originalJson({ success: false, error: normalizeError(res.statusCode, data, res.getHeader('Retry-After')), meta })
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
  const errorResponse = {description:'API error',content:{'application/json':{schema:{$ref:'#/components/schemas/ErrorResponse'}}}}
  const paths = {}
  const weights = readCreditWeights(env)
  const multipartPaths = new Set(['/tools/upload', '/tools/whatmusic'])
  for (const item of catalog) {
    if (commercialOnly && !commercial.approved(item.legacyPath, env)) continue
    paths['/v1' + item.legacyPath] = { get: {
      operationId: item.operationId,
      tags: [item.category], summary: item.name, description: item.desc,
      parameters: queryParameters(item),
      'x-melodia': describe(item, { env, weights }),
      responses: { 200: response, ...Object.fromEntries([400,401,403,404,405,413,414,415,422,429,500,502,503,504].map(status=>[status,errorResponse])) }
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
    if (['/tools/image-info', '/tools/image-transform', '/tools/audio-metadata', '/tools/audio-cover', '/tools/audio-fingerprint', '/imagecreator/sticker', '/imagecreator/sticker-animated'].includes(item.legacyPath)) {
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
      const c = { type:'string', pattern:'^#?[0-9A-Fa-f]{6}$' }
      const dimensions = { width:{type:'integer',minimum:64,maximum:1600}, height:{type:'integer',minimum:64,maximum:1600} }
      const properties = type === 'tts-local' ? {text:{type:'string',maxLength:300},voice:{enum:['es','en-us','pt-br']},speed:{type:'integer',minimum:100,maximum:220},pitch:{type:'integer',minimum:0,maximum:99}} : type === 'text-card' ? {...dimensions,text:{type:'string',maxLength:160},background:c,foreground:c} : type === 'gradient' ? {...dimensions,from:c,to:c,direction:{enum:['horizontal','vertical','diagonal']}} : {...dimensions,colors:{type:'array',minItems:1,maxItems:8,items:c}}
      const required = type === 'text-card' || type === 'tts-local' ? ['text'] : type === 'color-palette' ? ['colors'] : []
      operation.requestBody = {required:true,content:{'application/json':{schema:{type:'object',properties,required}}}}
      operation.responses[200] = {description:'Local generated file',content:{[type==='tts-local'?'audio/wav':'image/png']:{schema:{type:'string',format:'binary'}}}}
      paths['/v1'+item.legacyPath] = {post:operation}
    }
    if (['/tools/html-metadata','/tools/html-links','/tools/feed-parse','/tools/html-tables'].includes(item.legacyPath)) {
      const operation=paths['/v1'+item.legacyPath].get
      const isFeed=item.legacyPath==='/tools/feed-parse'
      const field=isFeed?'xml':'html'
      operation.requestBody={required:true,content:{'application/json':{schema:{type:'object',required:[field],properties:{[field]:{type:'string',maxLength:65536},baseUrl:{type:'string',format:'uri'}}}}}}
      paths['/v1'+item.legacyPath]={post:operation}
    }
    if (multipartPaths.has(item.legacyPath) || item.legacyPath === '/imagecreator/quote') {
      const operation = paths['/v1' + item.legacyPath].get
      operation.parameters = []
      operation.requestBody = { required: true, content: multipartPaths.has(item.legacyPath)
        ? { 'multipart/form-data': { schema: { type: 'object', required: ['file'], properties: { file: { type: 'string', format: 'binary' } } } } }
        : { 'application/json': { schema: { type: 'object' } } } }
      paths['/v1' + item.legacyPath] = { post: operation }
    }
    const expected = item.method.toLowerCase()
    if (!paths[item.versionedPath][expected]) throw new Error('Missing OpenAPI method: '+item.versionedPath+' '+item.method)
    const op = paths[item.versionedPath][expected]
    op['x-melodia'].schemaStatus='generic'
    enrich(op,item.legacyPath)
    enrichNative(op,item.legacyPath)
    enrichData(op,item.legacyPath)
    enrichService(op,item.legacyPath)
    if (op['x-melodia'].credits===0) op.security=[]
  }
  if (paths['/v1/tools/txt2qr']) paths['/v1/tools/qr'] = { get: { ...paths['/v1/tools/txt2qr'].get, operationId: 'tools_qr', 'x-melodia': { ...paths['/v1/tools/txt2qr'].get['x-melodia'], operationId: 'tools_qr', versionedPath: '/v1/tools/qr' } } }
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
  paths['/v1/usage/requests'] = { get: operation('usage_requests', 'Últimas reservas admitidas de los últimos 30 días; sin coste', {
    parameters:[{name:'projectId',in:'query',required:false,schema:{type:'string',format:'uuid'}},{name:'limit',in:'query',required:false,schema:{type:'integer',minimum:1,maximum:50,default:25}}],
    description:'Historial de reservas propias. No incluye solicitudes rechazadas antes de la reserva, cuerpos ni claves. requestId puede ser null en registros antiguos.',
    responses:{200:{description:'Request history',content:{'application/json':{schema:{type:'object',required:['success','data','meta'],properties:{success:{const:true},meta:{$ref:'#/components/schemas/ResponseMeta'},data:{type:'object',required:['coverage','windowDays','items'],properties:{coverage:{const:'admitted-reservations'},windowDays:{const:30},items:{type:'array',maxItems:50,items:{type:'object',properties:{requestId:{type:['string','null'],format:'uuid'},method:{type:['string','null']},endpoint:{type:'string'},projectId:{type:['string','null']},state:{enum:['reserved','charged','released']},status:{type:['integer','null']},durationMs:{type:['integer','null']},creditsUsed:{type:'integer'},creditsReserved:{type:'integer'},createdAt:{type:'string',format:'date-time'},settledAt:{type:['string','null'],format:'date-time'}}}}}}}}}}},400:response,401:response,403:response,404:response,503:response}
  }) }
  const urlInput = { type: 'object', required: ['url'], additionalProperties: false, properties: { url: { type: 'string', format: 'uri', maxLength: 2048 } } }
  const textInput = { type: 'object', required: ['text'], additionalProperties: false, properties: { text: { type: 'string', minLength: 1, maxLength: 500 }, lang: { type: 'string', pattern: '^[a-z]{2}(-[A-Z]{2})?$' } } }
  const jobSchemas = ['ocr', 'screenshot', 'youtube-audio', 'tts'].filter(kind => !commercialOnly || commercial.approved(taskRoutes[kind], env)).map(kind => ({ type: 'object', required: ['kind', 'input'], additionalProperties: false, properties: { kind: { const: kind }, input: kind === 'tts' ? textInput : urlInput } }))
  if (jobSchemas.length) paths['/v1/jobs'] = { post: operation('jobs_create', 'Reserva créditos y programa trabajo; necesita workers', { requestBody: body({ oneOf: jobSchemas }) }) }
  paths['/v1/jobs/{id}'] = { get: operation('jobs_get', 'Estado y resultado propio', { parameters: [id] }), delete: operation('jobs_cancel', 'Cancela y libera créditos', { parameters: [id] }) }
  paths['/v1/files/{id}'] = { get: operation('files_download', 'Archivo privado temporal', { parameters: [id], security: [{ bearerAuth: [] }, { signedMedia: [] }] }) }
  return { openapi: '3.1.0', info: { title: 'MelodiaAPI', version: '1.0.0', description: 'APIs para bots. Créditos solo por respuestas completadas con éxito. Los archivos usan enlaces temporales firmados.' },
    servers: baseUrl ? [{ url: baseUrl }] : [{ url: '/' }], security: [{ bearerAuth: [] }], paths,
    components: { securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer' }, signedMedia: { type: 'apiKey', in: 'query', name: 'media_token', description: 'Enlace temporal para este archivo' } }, schemas: {
      ErrorResponse:{type:'object',required:['success','error','meta'],properties:{success:{const:false},error:{type:'object',required:['code','reason','message','hint','retryable'],properties:{code:{type:'string'},reason:{type:'string'},message:{type:'string'},hint:{type:'string'},retryable:{type:'boolean'},param:{type:'string'},retryAfterSeconds:{type:'integer',minimum:0}}},meta:{$ref:'#/components/schemas/ResponseMeta'}}},
      ResponseMeta: {type:'object', required:['requestId','creditsUsed'],properties:{requestId:{type:'string'},creditsUsed:{type:'integer',minimum:0}}},
      Response: { type: 'object', required: ['success', 'meta'], properties: {
        success: { type: 'boolean' }, data: {}, error: { type: 'object', properties: { code: { type: 'string' }, reason: { type:'string' }, message: { type: 'string' }, hint: {type:'string'}, retryable:{type:'boolean'}, param:{type:'string'}, retryAfterSeconds:{type:'integer',minimum:0} } },
        meta: { type: 'object', required: ['requestId', 'creditsUsed'], properties: { requestId: { type: 'string' }, creditsUsed: { type: 'integer', minimum: 0 } } }
      } }
    } }
  }
}

module.exports = { aliases, catalog, contractMiddleware, openapiDocument }
