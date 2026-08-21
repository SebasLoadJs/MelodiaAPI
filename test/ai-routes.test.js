'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')

const routeModules = [
  ['../src/api/ai/ai-openai', '/ai/openai', { text: 'hola' }],
  ['../src/api/ai/ai-venice', '/ai/venicechat', { text: 'hola' }],
  ['../src/api/ai/deepseek', '/ai/deepseek', { prompt: 'hola' }],
  ['../src/api/ai/ai-qwen-Max', '/ai/qwen-max', { text: 'hola' }],
  ['../src/api/ai/ai-hydromind', '/ai/hydromind', { text: 'hola' }]
]

function captureRoute(register, expectedPath) {
  let handler
  register({ get(path, fn) { if (path === expectedPath) handler = fn } })
  assert.equal(typeof handler, 'function')
  return handler
}

function responseRecorder() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this },
    json(body) { this.body = body; return this }
  }
}

for (const [modulePath, routePath, query] of routeModules) {
  test(`${routePath} returns a controlled 503 without provider credentials`, async () => {
    const handler = captureRoute(require(modulePath), routePath)
    const res = responseRecorder()
    await handler({ query }, res)
    assert.equal(res.statusCode, 503)
    assert.equal(res.body.status, false)
    assert.equal(res.body.reason, 'AI_PROVIDER_NOT_CONFIGURED')
  })
}
