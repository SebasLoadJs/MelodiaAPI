'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('events')
const { LoadController, classifyRequest } = require('../src/lib/loadControl')

class FakeRequest extends EventEmitter {
  constructor(path = '/tools/uuid', query = {}) {
    super()
    this.path = path
    this.url = path
    this.query = query
    this.headers = {}
  }
}

class FakeResponse extends EventEmitter {
  constructor() {
    super()
    this.headers = new Map()
    this.statusCode = 200
    this.headersSent = false
    this.writableEnded = false
    this.writableFinished = false
    this.destroyed = false
    this.body = null
  }

  setHeader(name, value) {
    this.headers.set(String(name).toLowerCase(), String(value))
    return this
  }

  status(code) {
    this.statusCode = Number(code)
    return this
  }

  json(body) {
    this.body = body
    this.headersSent = true
    this.writableEnded = true
    this.writableFinished = true
    this.emit('finish')
    return this
  }

  finish(body = { ok: true }) {
    this.statusCode = 200
    return this.json(body)
  }

  destroy() {
    if (this.destroyed) return
    this.destroyed = true
    this.emit('close')
  }
}

function controllerOptions(overrides = {}) {
  return {
    maxActive: overrides.maxActive ?? 2,
    maxQueue: overrides.maxQueue ?? 2,
    retryAfterMs: 1000,
    groups: {
      standard: {
        maxActive: overrides.groupMaxActive ?? 2,
        maxQueue: overrides.groupMaxQueue ?? 2,
        queueTimeoutMs: overrides.queueTimeoutMs ?? 1000,
        requestTimeoutMs: overrides.requestTimeoutMs ?? 1000
      }
    }
  }
}

test('LoadController caps work before handlers and bounds the queue', async () => {
  const controller = new LoadController(controllerOptions())
  const middleware = controller.middleware()
  const requests = Array.from({ length: 6 }, () => new FakeRequest())
  const responses = requests.map(() => new FakeResponse())
  const admitted = []

  for (let index = 0; index < requests.length; index += 1) {
    middleware(requests[index], responses[index], () => admitted.push(index))
  }

  assert.deepEqual(admitted, [0, 1])
  assert.equal(controller.snapshot().active, 2)
  assert.equal(controller.snapshot().queued, 2)
  assert.equal(responses[4].statusCode, 503)
  assert.equal(responses[5].statusCode, 503)
  assert.equal(responses[4].headers.get('retry-after'), '1')

  responses[0].finish()
  assert.deepEqual(admitted, [0, 1, 2])
  responses[1].finish()
  assert.deepEqual(admitted, [0, 1, 2, 3])

  responses[2].finish()
  responses[3].finish()
  assert.equal(controller.snapshot().active, 0)
  assert.equal(controller.snapshot().queued, 0)
  assert.equal(controller.snapshot().totals.admitted, 4)
  assert.equal(controller.snapshot().totals.rejected, 2)
})

test('LoadController removes a queued request when the client aborts', () => {
  const controller = new LoadController(controllerOptions({ maxActive: 1, groupMaxActive: 1 }))
  const middleware = controller.middleware()
  const activeReq = new FakeRequest()
  const activeRes = new FakeResponse()
  middleware(activeReq, activeRes, () => {})

  const queuedReq = new FakeRequest()
  const queuedRes = new FakeResponse()
  let ran = false
  middleware(queuedReq, queuedRes, () => { ran = true })
  assert.equal(controller.snapshot().queued, 1)

  queuedReq.emit('aborted')
  assert.equal(controller.snapshot().queued, 0)
  activeRes.finish()
  assert.equal(ran, false)
})

test('LoadController returns 503 on queue timeout and recovers', async () => {
  const controller = new LoadController(controllerOptions({
    maxActive: 1,
    groupMaxActive: 1,
    queueTimeoutMs: 20
  }))
  const middleware = controller.middleware()
  const firstRes = new FakeResponse()
  middleware(new FakeRequest(), firstRes, () => {})

  const secondRes = new FakeResponse()
  middleware(new FakeRequest(), secondRes, () => {})
  await new Promise((resolve) => setTimeout(resolve, 40))

  assert.equal(secondRes.statusCode, 503)
  assert.equal(secondRes.body.reason, 'API_QUEUE_TIMEOUT')
  assert.equal(controller.snapshot().queued, 0)

  firstRes.finish()
  const thirdRes = new FakeResponse()
  let ran = false
  middleware(new FakeRequest(), thirdRes, () => { ran = true })
  assert.equal(ran, true)
  thirdRes.finish()
  assert.equal(controller.snapshot().active, 0)
})

test('LoadController enforces a request deadline and frees capacity', async () => {
  const controller = new LoadController(controllerOptions({
    maxActive: 1,
    groupMaxActive: 1,
    requestTimeoutMs: 20
  }))
  const response = new FakeResponse()
  controller.middleware()(new FakeRequest(), response, () => {})

  await new Promise((resolve) => setTimeout(resolve, 40))
  assert.equal(response.statusCode, 504)
  assert.equal(response.body.reason, 'REQUEST_TIMEOUT')
  assert.equal(controller.snapshot().active, 0)
  assert.equal(controller.snapshot().totals.requestTimedOut, 1)
})

test('LoadController rejects new and queued work while draining', () => {
  const controller = new LoadController(controllerOptions({ maxActive: 1, groupMaxActive: 1 }))
  const middleware = controller.middleware()
  const activeRes = new FakeResponse()
  middleware(new FakeRequest(), activeRes, () => {})
  const queuedRes = new FakeResponse()
  middleware(new FakeRequest(), queuedRes, () => {})

  controller.stopAccepting()
  assert.equal(queuedRes.statusCode, 503)
  assert.equal(queuedRes.body.reason, 'API_DRAINING')

  const nextRes = new FakeResponse()
  middleware(new FakeRequest(), nextRes, () => assert.fail('must not run'))
  assert.equal(nextRes.statusCode, 503)
  activeRes.finish()
})

test('classifyRequest assigns expensive routes to isolated groups', () => {
  assert.equal(classifyRequest(new FakeRequest('/api/status')), 'light')
  assert.equal(classifyRequest(new FakeRequest('/ai/openai')), 'ai')
  assert.equal(classifyRequest(new FakeRequest('/tools/ssweb')), 'heavy')
  assert.equal(classifyRequest(new FakeRequest('/download/ytdl')), 'download')
  assert.equal(classifyRequest(new FakeRequest('/download/ytdl', { raw: '1' })), 'stream')
  assert.equal(classifyRequest(new FakeRequest('/search/npm')), 'standard')
})

test('a saturated heavy class does not block standard requests', () => {
  const controller = new LoadController({
    maxActive: 3,
    maxQueue: 4,
    groups: {
      heavy: { maxActive: 1, maxQueue: 2, queueTimeoutMs: 1000, requestTimeoutMs: 1000 },
      standard: { maxActive: 2, maxQueue: 2, queueTimeoutMs: 1000, requestTimeoutMs: 1000 }
    }
  })
  const middleware = controller.middleware()
  const heavyOne = new FakeResponse()
  const heavyTwo = new FakeResponse()
  const standard = new FakeResponse()
  let standardRan = false
  let heavyTwoRan = false

  middleware(new FakeRequest('/tools/ssweb'), heavyOne, () => {})
  middleware(new FakeRequest('/tools/ocr'), heavyTwo, () => { heavyTwoRan = true })
  middleware(new FakeRequest('/search/npm'), standard, () => { standardRan = true })

  assert.equal(standardRan, true)
  assert.equal(heavyTwoRan, false)
  assert.equal(controller.snapshot().groups.heavy.active, 1)
  assert.equal(controller.snapshot().groups.heavy.queued, 1)
  assert.equal(controller.snapshot().groups.standard.active, 1)

  standard.finish()
  heavyOne.finish()
  assert.equal(heavyTwoRan, true)
  heavyTwo.finish()
  assert.equal(controller.snapshot().active, 0)
})
