const test = require('node:test')
const assert = require('node:assert/strict')

test('credits preserve current prices by default and accept bounded per-operation weights', () => {
  const { creditsFor } = require('../src/lib/usageAccounting')
  assert.equal(creditsFor('/tools/uuid', {}), 1)
  assert.equal(creditsFor('/tools/ocr', { '/tools/ocr': 8 }), 8)
  assert.throws(() => creditsFor('/tools/ocr', { '/tools/ocr': -1 }), /credit/i)
})

test('only completed successful responses are billable', () => {
  const { shouldCharge } = require('../src/lib/usageAccounting')
  assert.equal(shouldCharge({ statusCode: 200, completed: true }), true)
  for (const statusCode of [400, 401, 404, 429, 500, 502, 503]) {
    assert.equal(shouldCharge({ statusCode, completed: true }), false)
  }
  assert.equal(shouldCharge({ statusCode: 200, completed: false }), false)
})
