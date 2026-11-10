const { trace, propagation, context, SpanStatusCode } = require('@opentelemetry/api')
const { NodeTracerProvider, BatchSpanProcessor } = require('@opentelemetry/sdk-trace-node')
const { OTLPTraceExporter } = require('@opentelemetry/exporter-trace-otlp-http')
let provider

function initializeTelemetry() {
  if (process.env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT && !provider) {
    provider = new NodeTracerProvider({ spanProcessors: [new BatchSpanProcessor(new OTLPTraceExporter({
      url: process.env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT
    }))] })
    provider.register()
  }
}

const metrics = new Map()
function requestTelemetry(req, res, next) {
  const pathname = req.v1Path || req.path
  if (!/^\/(v1|api|tools|ai|download|search|anime|random|stalk|imagecreator)\//.test(pathname)) return next()
  const tracer = trace.getTracer('melodiaapi', '1.0.0')
  const started = process.hrtime.bigint()
  const parent = propagation.extract(context.active(), req.headers)
  return tracer.startActiveSpan('api.request', { attributes: { 'http.request.method': req.method } }, parent, span => {
    let ended = false
    const finish = () => {
      if (ended) return
      ended = true
      const endpoint = req.route?.path || 'unmatched'
      const duration = Number(process.hrtime.bigint() - started) / 1e6
      const key = `${req.method} ${endpoint} ${res.statusCode}`
      const value = metrics.get(key) || { method: req.method, endpoint, status: res.statusCode, requests: 0, durationMs: 0, maxMs: 0, bytes: 0 }
      value.requests += 1; value.durationMs += duration; value.maxMs = Math.max(value.maxMs, duration)
      value.bytes += Number(res.getHeader('content-length') || 0)
      if (metrics.size < 1000 || metrics.has(key)) metrics.set(key, value)
      span.setAttribute('http.route', endpoint)
      span.setAttribute('http.response.status_code', res.statusCode)
      if (res.statusCode >= 500) span.setStatus({ code: SpanStatusCode.ERROR })
      span.end()
      req.log?.info({ event: 'api_request', endpoint, status: res.statusCode, durationMs: Math.round(duration),
        requestId: req.v1RequestId || req.requestId, creditsReserved: req.usageReservation?.credits || 0 }, 'API request completed')
    }
    res.once('finish', finish); res.once('close', finish)
    next()
  })
}
function metricsSnapshot() { return [...metrics.values()].map(value => ({ ...value, averageMs: Math.round(value.durationMs / value.requests) })) }
async function closeTelemetry() { if (provider) await provider.shutdown() }
module.exports = { initializeTelemetry, requestTelemetry, metricsSnapshot, closeTelemetry }
