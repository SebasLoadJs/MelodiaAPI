'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { wrapHandler } = require('../src/lib/asyncSafety')

test('wrapHandler forwards synchronous errors', () => {
  const expected = new Error('sync')
  const wrapped = wrapHandler(() => { throw expected })
  let received = null
  wrapped({}, {}, (error) => { received = error })
  assert.equal(received, expected)
})

test('wrapHandler forwards rejected async handlers', async () => {
  const expected = new Error('async')
  const wrapped = wrapHandler(async () => { throw expected })
  const received = await new Promise((resolve) => {
    wrapped({}, {}, resolve)
  })
  assert.equal(received, expected)
})

test('wrapHandler preserves Express error-handler arity', () => {
  const wrapped = wrapHandler((error, req, res, next) => next(error))
  assert.equal(wrapped.length, 4)
})
