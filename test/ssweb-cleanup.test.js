'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const registerSsweb = require('../src/api/tools/ssweb')

test('detachPageRequest supports Puppeteer pages that expose off()', () => {
  let removed = null
  const listener = () => {}
  const page = { off(event, fn) { removed = [event, fn] } }
  assert.doesNotThrow(() => registerSsweb.detachPageRequest(page, listener))
  assert.deepEqual(removed, ['request', listener])
})

test('detachPageRequest is safe after a partially initialized page', () => {
  assert.doesNotThrow(() => registerSsweb.detachPageRequest({}, () => {}))
  assert.doesNotThrow(() => registerSsweb.detachPageRequest(null, null))
})
