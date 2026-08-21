'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const registerCatalog = require('../src/api/api/catalog')

function routes() {
  const handlers = new Map()
  registerCatalog({ get(path, handler) { handlers.set(path, handler) } })
  return handlers
}

function recorder() {
  return { body: null, json(value) { this.body = value; return this } }
}

test('/api/categories exposes every category with endpoint counts', () => {
  const res = recorder()
  routes().get('/api/categories')({}, res)
  assert.equal(res.body.status, true)
  assert.ok(res.body.result.length >= 10)
  assert.ok(res.body.result.every(category => category.id && category.name && category.endpoints > 0))
})

test('/api/catalog can filter endpoints by category id', () => {
  const res = recorder()
  routes().get('/api/catalog')({ query: { category: 'search' } }, res)
  assert.equal(res.body.status, true)
  assert.equal(res.body.result.categories.length, 1)
  assert.match(res.body.result.categories[0].name, /search/i)
  assert.ok(res.body.result.categories[0].items.every(item => item.path.startsWith('/search/')))
})
