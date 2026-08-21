'use strict'

const fs = require('fs')
const path = require('path')
const test = require('node:test')
const assert = require('node:assert/strict')

const INTERNAL_ROUTES = new Set([
  '/download/spotify-direct',
  '/download/spotify-preview'
])

function implementedRoutes() {
  const root = path.join(__dirname, '..', 'src', 'api')
  const routes = []
  for (const category of fs.readdirSync(root)) {
    const directory = path.join(root, category)
    if (!fs.statSync(directory).isDirectory()) continue
    for (const file of fs.readdirSync(directory).filter(name => name.endsWith('.js'))) {
      const source = fs.readFileSync(path.join(directory, file), 'utf8')
      for (const match of source.matchAll(/app\.(?:get|post|put|patch|delete)\(\s*['"]([^'"]+)/g)) routes.push(match[1])
    }
  }
  return new Set(routes)
}

function documentedRoutes() {
  const settings = require('../src/settings.json')
  return new Set((settings.categories || []).flatMap(category =>
    (category.items || []).map(item => String(item.path || '').split('?')[0]).filter(Boolean)
  ))
}

test('every public implementation appears in the API catalog', () => {
  const implemented = implementedRoutes()
  const documented = documentedRoutes()
  const missing = [...implemented].filter(route => !INTERNAL_ROUTES.has(route) && !documented.has(route))
  assert.deepEqual(missing, [])
})

test('every catalog entry has a loaded implementation', () => {
  const implemented = implementedRoutes()
  const stale = [...documentedRoutes()].filter(route => !implemented.has(route))
  assert.deepEqual(stale, [])
})
